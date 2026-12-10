// Cast / pemeran (v1.7.0).
//
// Dua langkah, sesuai aturan PFL (tidak ada yang diterapkan
// diam-diam):
//   POST /api/works/:id/cast/fetch   — preview pemeran (TANPA tulis DB)
//   POST /api/works/:id/cast/confirm — simpan pilihan user
//   GET  /api/works/:id/cast         — daftar pemeran karya (read-only)
//   GET  /api/persons/:id            — detail orang + filmografi (read-only)
//
// Sumber UTAMA: MyDramaList (HTML publik, tanpa key/login). TMDB
// hanya CADANGAN, dipakai hanya kalau TMDB_API_KEY sudah terpasang;
// tanpa key, jalur TMDB dilewati (bukan 503 yang menggagalkan MDL).
// MDL di balik Cloudflare dan dari VM diblokir (403) — dari homelab
// (IP residensial) kemungkinan lolos, tapi tidak dijamin: fetch MDL
// yang gagal dijawab dengan pesan jelas, bukan crash, dan fallback
// TMDB dicoba bila key ada.
//
// Foto profil aktor DIUNDUH ke storage/portraits/ saat confirm dan
// DB hanya menyimpan path relatif (portraitPath) — tidak pernah
// hotlink URL MDL/TMDB di UI tersimpan. Preview SEBELUM confirm boleh
// menampilkan foto dari URL sumber langsung (hanya preview).
// Satu foto gagal diunduh TIDAK menggagalkan confirm: orang itu
// disimpan tanpa foto (fallback inisial di UI) dan namanya masuk
// photoFailures beserta alasannya.
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  externalReferences,
  personCredits,
  persons,
  workCast,
  works,
  type NewPerson,
  type NewPersonCredit,
  type NewWorkCast,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import {
  fetchMdlCast,
  fetchMdlPerson,
  MdlError,
  mdlDramaUrl,
  mdlPersonUrl,
  pickMdlTitleMatch,
  searchMdlTitles,
  type MdlCastMember,
  type MdlPersonDetail,
} from '../lib/mydramalist.js';
import { matchWork, normalizeTitle, parseSourceUrl } from '../lib/resolve.js';
import { downloadPortraitToStorage } from '../lib/storage.js';
import {
  fetchTmdbCredits,
  fetchTmdbPerson,
  fetchTmdbPersonCredits,
  pickTmdbTitleMatch,
  searchTmdbTitle,
  TmdbError,
  tmdbProfileImageUrl,
  type TmdbCastMember,
  type TmdbMediaKind,
} from '../lib/tmdb.js';

/** Satu baris preview pemeran (bentuk yang sama untuk MDL dan TMDB). */
export interface CastPreviewMember {
  /** mdlPersonId (MDL) atau tmdbPersonId (TMDB). */
  sourcePersonId: number;
  /** URL halaman orang sumber (MDL) / themoviedb.org/person/{id}. */
  personUrl: string;
  name: string;
  character: string;
  role: 'main' | 'support' | 'guest';
  order: number;
  /** URL foto untuk PREVIEW saja — yang disimpan harus file lokal. */
  photoUrl: string | null;
}

export interface CastPreview {
  source: 'mydramalist' | 'tmdb';
  /** Judul drama menurut sumber (untuk verifikasi user di preview). */
  dramaTitle: string;
  dramaUrl: string;
  /** 'link' = dari external reference tersimpan; 'search' = dari search judul. */
  matchedVia: 'link' | 'search';
  members: CastPreviewMember[];
}

const MAX_CREDITS_PER_PERSON = 20;

// ---------------------------------------------------------------------------
// Resolusi drama di sumber
// ---------------------------------------------------------------------------

interface MdlDramaRef {
  externalId: string;
  url: string;
}

interface TmdbShowRef {
  tmdbId: number;
  kind: TmdbMediaKind;
  url: string;
}

function tmdbTitleUrl(tmdbId: number, kind: TmdbMediaKind): string {
  return `https://www.themoviedb.org/${kind}/${tmdbId}`;
}

function tmdbPersonPageUrl(tmdbPersonId: number): string {
  return `https://www.themoviedb.org/person/${tmdbPersonId}`;
}

/** Cari referensi MDL drama yang tersimpan untuk karya ini. */
async function storedMdlDramaRef(workId: string): Promise<MdlDramaRef | null> {
  const refs = await db
    .select()
    .from(externalReferences)
    .where(eq(externalReferences.entityId, workId));
  for (const ref of refs) {
    if (ref.entityType !== 'works' && ref.entityType !== 'work') continue;
    const parsed = parseSourceUrl(ref.url);
    if (parsed !== null && parsed.source === 'mydramalist' && parsed.kind !== 'person') {
      return { externalId: parsed.externalId, url: ref.url };
    }
  }
  return null;
}

/** Cari referensi TMDB (tv/movie) yang tersimpan untuk karya ini. */
async function storedTmdbShowRef(workId: string): Promise<TmdbShowRef | null> {
  const refs = await db
    .select()
    .from(externalReferences)
    .where(eq(externalReferences.entityId, workId));
  for (const ref of refs) {
    if (ref.entityType !== 'works' && ref.entityType !== 'work') continue;
    const match = /themoviedb\.org\/(tv|movie)\/(\d+)/.exec(ref.url);
    if (match?.[1] !== undefined && match?.[2] !== undefined) {
      return {
        tmdbId: Number.parseInt(match[2], 10),
        kind: match[1] as TmdbMediaKind,
        url: ref.url,
      };
    }
  }
  return null;
}

/**
 * Resolusi drama MDL: (1) external reference tersimpan, (2) search
 * judul (judul PFL, lalu originalTitle kalau ada dan berbeda).
 * Mengembalikan null kalau tidak ada yang cocok (bukan error);
 * throw MdlError kalau pencarian/fetch-nya sendiri gagal (mis.
 * diblokir Cloudflare).
 */
async function resolveMdlDrama(
  work: typeof works.$inferSelect,
): Promise<{
  externalId: string;
  url: string;
  title: string;
  matchedVia: 'link' | 'search';
} | null> {
  const stored = await storedMdlDramaRef(work.id);
  if (stored !== null) {
    return { ...stored, title: work.title, matchedVia: 'link' };
  }
  const titles = [work.title];
  if (work.originalTitle !== null && work.originalTitle.trim() !== '') {
    titles.push(work.originalTitle.trim());
  }
  for (const title of titles) {
    const candidates = await searchMdlTitles(title);
    const best = pickMdlTitleMatch(title, candidates);
    if (best !== null) {
      return {
        externalId: `${best.mdlId}-${best.slug}`,
        url: best.url,
        title: best.title,
        matchedVia: 'search',
      };
    }
  }
  return null;
}

/**
 * Resolusi acara TMDB: (1) external reference tersimpan, (2) search
 * judul (tv dulu untuk drama, movie dulu untuk film; kalau tidak
 * cocok, coba jenis satunya). Null kalau tidak ada yang cocok.
 */
async function resolveTmdbShow(work: typeof works.$inferSelect): Promise<TmdbShowRef | null> {
  const stored = await storedTmdbShowRef(work.id);
  if (stored !== null) return stored;
  const kinds: TmdbMediaKind[] = work.mediaType === 'movie' ? ['movie', 'tv'] : ['tv', 'movie'];
  const year = work.releaseYear ?? undefined;
  const titles = [work.title];
  if (work.originalTitle !== null && work.originalTitle.trim() !== '') {
    titles.push(work.originalTitle.trim());
  }
  for (const kind of kinds) {
    for (const title of titles) {
      const candidates = await searchTmdbTitle(title, kind, year);
      const best = pickTmdbTitleMatch(title, candidates);
      if (best !== null) {
        return { tmdbId: best.tmdbId, kind, url: tmdbTitleUrl(best.tmdbId, kind) };
      }
    }
  }
  return null;
}

function mdlMemberToPreview(member: MdlCastMember): CastPreviewMember {
  return {
    sourcePersonId: member.mdlPersonId,
    personUrl: member.personUrl,
    name: member.name,
    character: member.character,
    role: member.role,
    order: member.order,
    photoUrl: member.photoUrl,
  };
}

function tmdbMemberToPreview(member: TmdbCastMember): CastPreviewMember {
  return {
    sourcePersonId: member.tmdbPersonId,
    personUrl: tmdbPersonPageUrl(member.tmdbPersonId),
    name: member.name,
    character: member.character,
    // TMDB tidak punya label peran: 3 teratas billing = main.
    role: member.order < 3 ? 'main' : 'support',
    order: member.order,
    photoUrl: member.profilePath !== null ? tmdbProfileImageUrl(member.profilePath) : null,
  };
}

// ---------------------------------------------------------------------------
// Confirm: upsert orang + foto + kredit
// ---------------------------------------------------------------------------

/** Cari orang berdasarkan mdlId/tmdbId; fallback: satu nama yang sama persis. */
async function findPersonForUpsert(
  mdlId: number | null,
  tmdbId: number | null,
  name: string,
): Promise<typeof persons.$inferSelect | undefined> {
  if (mdlId !== null) {
    const rows = await db.select().from(persons).where(eq(persons.mdlId, mdlId)).limit(1);
    if (rows[0] !== undefined) return rows[0];
  }
  if (tmdbId !== null) {
    const rows = await db.select().from(persons).where(eq(persons.tmdbId, tmdbId)).limit(1);
    if (rows[0] !== undefined) return rows[0];
  }
  // Nama sama persis (satu kandidat): orang yang sama yang sebelumnya
  // disimpan lewat sumber lain — tempelkan id sumber baru ke baris
  // itu, jangan bikin duplikat. Kalau namanya ambigu (>1), jangan
  // tebak — buat baris baru.
  const needle = normalizeTitle(name);
  if (needle === '') return undefined;
  const all = await db.select().from(persons);
  const sameName = all.filter((row) => normalizeTitle(row.name) === needle);
  if (sameName.length === 1) return sameName[0];
  return undefined;
}

const confirmMemberSchema = z.object({
  sourcePersonId: z.number().int().positive(),
  personUrl: z.string().url(),
  name: z.string().min(1),
  character: z.string().min(1),
  order: z.number().int().min(0),
  photoUrl: z.string().url().nullable().optional(),
});

const confirmBodySchema = z.object({
  source: z.enum(['mydramalist', 'tmdb']),
  dramaUrl: z.string().url().optional(),
  dramaTitle: z.string().optional(),
  members: z.array(confirmMemberSchema).min(1).max(100),
});

export function castRoutes(app: FastifyInstance): void {
  // GET /api/works/:id/cast — daftar pemeran karya. Read-only, jadi
  // publik (prefix /api/works sudah ada di PUBLIC_GET_PREFIXES).
  app.get('/api/works/:id/cast', async (request, reply) => {
    const { id } = request.params as { id: string };
    const workRows = await db.select({ id: works.id }).from(works).where(eq(works.id, id)).limit(1);
    if (workRows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select({
        personId: persons.id,
        name: persons.name,
        profilePath: persons.profilePath,
        characterName: workCast.characterName,
        orderIndex: workCast.orderIndex,
      })
      .from(workCast)
      .innerJoin(persons, eq(workCast.personId, persons.id))
      .where(eq(workCast.workId, id))
      .orderBy(asc(workCast.orderIndex));
    return { items: rows };
  });

  // GET /api/persons/:id — detail orang + filmografi. Read-only,
  // publik ('/api/persons' ditambahkan ke PUBLIC_GET_PREFIXES).
  // Tiap kredit ikut workId library bila judulnya match (matchWork,
  // ambang 60 yang sama seperti resolve link).
  app.get('/api/persons/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const personRows = await db.select().from(persons).where(eq(persons.id, id)).limit(1);
    const person = personRows[0];
    if (person === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const creditRows = await db.select().from(personCredits).where(eq(personCredits.personId, id));
    // Urut: tahun terbaru dulu (null terakhir), lalu judul.
    creditRows.sort((a, b) => {
      if (a.year === null && b.year !== null) return 1;
      if (a.year !== null && b.year === null) return -1;
      if (a.year !== null && b.year !== null && a.year !== b.year) return b.year - a.year;
      return a.title.localeCompare(b.title);
    });
    const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
    const credits = creditRows.map((credit) => ({
      id: credit.id,
      source: credit.source,
      title: credit.title,
      character: credit.character,
      year: credit.year,
      mediaType: credit.mediaType,
      posterPath: credit.posterPath,
      workId: matchWork(credit.title, allWorks)?.workId ?? null,
    }));
    return {
      id: person.id,
      name: person.name,
      biography: person.biography,
      profilePath: person.profilePath,
      credits,
    };
  });

  // POST /api/works/:id/cast/fetch — preview pemeran, TANPA tulis DB.
  // Private-only (POST tidak pernah masuk PUBLIC_GET_PREFIXES, jadi
  // mode public menjawab 404).
  app.post('/api/works/:id/cast/fetch', async (request, reply) => {
    const { id } = request.params as { id: string };
    const workRows = await db.select().from(works).where(eq(works.id, id)).limit(1);
    const work = workRows[0];
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const failures: string[] = [];

    // (a) MDL dulu — sumber utama, tanpa key.
    try {
      const mdl = await resolveMdlDrama(work);
      if (mdl !== null) {
        const members = await fetchMdlCast(mdl.url);
        const preview: CastPreview = {
          source: 'mydramalist',
          dramaTitle: mdl.title,
          dramaUrl: mdl.url,
          matchedVia: mdl.matchedVia,
          members: members.map(mdlMemberToPreview),
        };
        return preview;
      }
      failures.push('MyDramaList: tidak menemukan drama yang cocok dari judul/link tersimpan');
    } catch (error) {
      failures.push(
        error instanceof MdlError
          ? `MyDramaList: ${error.message}`
          : `MyDramaList: ${error instanceof Error ? error.message : 'gagal mengambil data'}`,
      );
    }

    // (b) Fallback TMDB — hanya kalau key sudah terpasang.
    if (config.tmdbApiKey !== '') {
      try {
        const tmdb = await resolveTmdbShow(work);
        if (tmdb !== null) {
          const members = await fetchTmdbCredits(tmdb.tmdbId, tmdb.kind);
          const preview: CastPreview = {
            source: 'tmdb',
            dramaTitle: work.title,
            dramaUrl: tmdb.url,
            matchedVia: 'search',
            members: members.map(tmdbMemberToPreview),
          };
          return preview;
        }
        failures.push('TMDB: tidak menemukan acara yang cocok dari judul/link tersimpan');
      } catch (error) {
        failures.push(
          error instanceof TmdbError
            ? `TMDB: ${error.message}`
            : `TMDB: ${error instanceof Error ? error.message : 'gagal mengambil data'}`,
        );
      }
    } else {
      failures.push('TMDB: TMDB_API_KEY belum diatur, cadangan tidak tersedia');
    }

    sendError(reply, 502, 'UPSTREAM_ERROR', `tidak bisa mengambil pemeran: ${failures.join('; ')}`);
  });

  // POST /api/works/:id/cast/confirm — simpan pilihan user.
  // Private-only. Satu foto gagal TIDAK menggagalkan confirm.
  app.post('/api/works/:id/cast/confirm', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = confirmBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const workRows = await db.select().from(works).where(eq(works.id, id)).limit(1);
    const work = workRows[0];
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const { source, dramaUrl } = parsed.data;
    const now = Date.now();
    const photoFailures: { name: string; reason: string }[] = [];
    const notes: string[] = [];
    const savedCast: { personId: string; characterName: string; orderIndex: number }[] = [];

    for (const member of parsed.data.members) {
      let displayName = member.name;
      let biography: string | null = null;
      let photoCandidates: (string | null)[] = [member.photoUrl ?? null];
      let credits: NewPersonCredit[] = [];
      let mdlId: number | null = null;
      let tmdbId: number | null = null;

      if (source === 'mydramalist') {
        mdlId = member.sourcePersonId;
        let detail: MdlPersonDetail | null = null;
        try {
          detail = await fetchMdlPerson(member.personUrl);
        } catch (error) {
          notes.push(
            `detail ${member.name} tidak bisa diambil (${error instanceof Error ? error.message : 'gagal'}) — filmografi kosong`,
          );
        }
        if (detail !== null) {
          displayName = detail.name;
          biography = detail.biography;
          photoCandidates = [detail.photoUrl, member.photoUrl ?? null];
          credits = detail.credits.slice(0, MAX_CREDITS_PER_PERSON).map((credit) => ({
            id: randomUUID(),
            personId: '', // diisi setelah personId diketahui
            source: 'mydramalist' as const,
            externalShowId: credit.mdlShowId,
            mediaType: credit.mediaKind === 'movie' ? 'movie' : 'drama',
            title: credit.title,
            character: credit.character,
            year: credit.year,
            posterPath: null,
            createdAt: now,
            updatedAt: now,
          }));
        }
      } else {
        tmdbId = member.sourcePersonId;
        const detail = await fetchTmdbPerson(member.sourcePersonId).catch(() => null);
        if (detail !== null) {
          displayName = detail.name;
          biography = detail.biography;
          photoCandidates = [
            detail.profilePath !== null ? tmdbProfileImageUrl(detail.profilePath) : null,
            member.photoUrl ?? null,
          ];
        } else {
          notes.push(`detail ${member.name} tidak bisa diambil — biografi kosong`);
        }
        const tmdbCredits = await fetchTmdbPersonCredits(member.sourcePersonId).catch(() => []);
        if (tmdbCredits.length === 0 && detail !== null) {
          notes.push(`filmografi ${member.name} kosong atau gagal diambil`);
        }
        credits = tmdbCredits.slice(0, MAX_CREDITS_PER_PERSON).map((credit) => ({
          id: randomUUID(),
          personId: '',
          source: 'tmdb' as const,
          externalShowId: credit.tmdbShowId,
          mediaType: credit.mediaKind === 'movie' ? 'movie' : 'drama',
          title: credit.title,
          character: credit.character,
          year: credit.year,
          posterPath: credit.posterPath,
          createdAt: now,
          updatedAt: now,
        }));
      }

      // Foto profil: unduh ke storage/portraits/ (coba kandidat
      // berurutan). Gagal semua -> simpan tanpa foto, laporkan.
      let portraitPath: string | null = null;
      let photoError: string | null = null;
      for (const candidate of photoCandidates) {
        if (candidate === null) continue;
        const downloaded = await downloadPortraitToStorage(candidate);
        if ('portraitPath' in downloaded) {
          portraitPath = downloaded.portraitPath;
          break;
        }
        photoError = downloaded.error;
      }
      if (portraitPath === null && photoCandidates.some((url) => url !== null)) {
        photoFailures.push({
          name: displayName,
          reason: photoError ?? 'tidak ada foto dari sumber',
        });
      }

      // Upsert orang (by mdlId/tmdbId, fallback nama sama persis).
      const existing = await findPersonForUpsert(mdlId, tmdbId, displayName);
      let personId: string;
      if (existing === undefined) {
        personId = randomUUID();
        const values: NewPerson = {
          id: personId,
          tmdbId,
          mdlId,
          name: displayName,
          profilePath: portraitPath,
          biography,
          createdAt: now,
          updatedAt: now,
        };
        await db.insert(persons).values(values);
      } else {
        personId = existing.id;
        const patch: Partial<NewPerson> = { updatedAt: now };
        if (mdlId !== null && existing.mdlId === null) patch.mdlId = mdlId;
        if (tmdbId !== null && existing.tmdbId === null) patch.tmdbId = tmdbId;
        if (existing.biography === null && biography !== null) patch.biography = biography;
        if (existing.profilePath === null && portraitPath !== null) {
          patch.profilePath = portraitPath;
        }
        if (Object.keys(patch).length > 1) {
          await db.update(persons).set(patch).where(eq(persons.id, personId));
        }
      }

      // Ganti kredit sumber ini untuk orang itu (sumber lain dipertahankan).
      await db
        .delete(personCredits)
        .where(and(eq(personCredits.personId, personId), eq(personCredits.source, source)));
      if (credits.length > 0) {
        for (const credit of credits) {
          credit.personId = personId;
        }
        await db.insert(personCredits).values(credits);
      }

      savedCast.push({
        personId,
        characterName: member.character,
        orderIndex: member.order,
      });
    }

    // Ganti pemeran karya ini dengan pilihan user (dedupe orang+
    // karakter yang sama — baris ganda akan melanggar unique).
    const seenCast = new Set<string>();
    const castRows: NewWorkCast[] = [];
    for (const row of savedCast) {
      const key = `${row.personId}|${row.characterName}`;
      if (seenCast.has(key)) continue;
      seenCast.add(key);
      castRows.push({
        id: randomUUID(),
        workId: work.id,
        personId: row.personId,
        characterName: row.characterName,
        orderIndex: row.orderIndex,
        createdAt: now,
        updatedAt: now,
      });
    }
    db.transaction((tx) => {
      tx.delete(workCast).where(eq(workCast.workId, work.id)).run();
      if (castRows.length > 0) {
        tx.insert(workCast).values(castRows).run();
      }
    });

    // Simpan referensi drama sumber bila belum ada (supaya fetch
    // berikutnya langsung pakai link, tanpa search ulang).
    if (dramaUrl !== undefined) {
      const existingRef = await storedMdlDramaRef(work.id);
      const existingTmdbRef = source === 'tmdb' ? await storedTmdbShowRef(work.id) : null;
      const alreadyStored =
        source === 'mydramalist' ? existingRef !== null : existingTmdbRef !== null;
      if (!alreadyStored) {
        await db.insert(externalReferences).values({
          id: randomUUID(),
          entityType: 'works',
          entityId: work.id,
          label: source === 'mydramalist' ? 'MyDramaList' : 'TMDB',
          url: dramaUrl,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    await logActivity('cast_confirm', 'works', work.id, {
      source,
      saved: castRows.length,
      photoFailures: photoFailures.length,
    });

    return {
      saved: castRows.length,
      photoFailures,
      notes,
    };
  });
}
