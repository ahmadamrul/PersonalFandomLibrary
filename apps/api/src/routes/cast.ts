// Cast / pemeran (v1.7.0; entri manual v1.7.1).
//
// Dua langkah, sesuai aturan PFL (tidak ada yang diterapkan
// diam-diam):
//   POST /api/works/:id/cast/fetch   — preview pemeran (TANPA tulis DB)
//   POST /api/works/:id/cast/confirm — simpan pilihan user
//   POST /api/works/:id/cast/manual  — tambah satu pemeran manual
//                                      (data diketik, TANPA fetch sumber)
//   DELETE /api/works/:id/cast/:castId — hapus satu baris pemeran
//   GET  /api/works/:id/cast         — daftar pemeran karya (read-only)
//   GET  /api/persons               — daftar pemeran (v1.8.6, read-only)
//   GET  /api/persons/:id            — detail orang + filmografi (read-only)
//   GET  /api/persons/:id/socials    — daftar media sosial orang (read-only)
//   PATCH /api/persons/:id           — edit infobox/bio orang (v1.7.8)
//   POST /api/persons/backfill       — lengkapi bio & tanggal lahir
//                                      pemeran utama/penting (v1.7.8)
//   POST /api/persons/:id/socials    — tambah satu tautan sosmed (manual)
//   DELETE /api/persons/:id/socials/:socialId — hapus satu tautan sosmed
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
import { and, asc, count, eq, inArray, like } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  externalReferences,
  personCredits,
  personSocialLinks,
  persons,
  workCast,
  workExternalRatings,
  works,
  type NewPerson,
  type NewPersonCredit,
  type NewPersonSocialLink,
  type NewWorkCast,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { manualCreditShowId, mergeFilmography, type CreditRating } from '../lib/filmography.js';
export { manualCreditShowId } from '../lib/filmography.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';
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
import { matchWorkExactFilmography, normalizeTitle, parseSourceUrl } from '../lib/resolve.js';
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

// Maks kredit per orang 40 (v1.8.6; dulu 20): filmografi lengkap
// pemeran produktif melebihi 20 — mis. Deng Kai 28 peran drama
// bertanggal (TMDB). Batas ini dipakai confirm (slice) + manual
// (ruang sisa) + script apply-person-credits.
const MAX_CREDITS_PER_PERSON = 40;

/** Peran pemeran — dipakai fetch/confirm (v1.7.0) dan entri manual (v1.7.1). */
const castRoleSchema = z.enum(['main', 'support', 'guest']);
export type CastRole = z.infer<typeof castRoleSchema>;

/**
 * Parse mdlId dari link halaman orang MyDramaList
 * (/people/{id}-{slug}). Null kalau URL-nya bukan halaman orang —
 * pemanggil yang memutuskan (400), jangan tebak id dari URL lain.
 */
export function parseMdlPersonId(mdlUrl: string): number | null {
  const parsed = parseSourceUrl(mdlUrl);
  if (parsed === null || parsed.source !== 'mydramalist' || parsed.kind !== 'person') {
    return null;
  }
  const match = /^(\d+)-/.exec(parsed.externalId);
  if (match?.[1] === undefined) return null;
  return Number.parseInt(match[1], 10);
}

const manualCreditSchema = z.object({
  title: z.string().trim().min(1).max(300),
  character: z.string().trim().max(300).nullable().optional(),
  year: z.number().int().min(1900).max(2100).nullable().optional(),
});

const birthDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'tanggal lahir harus YYYY-MM-DD')
  .nullable()
  .optional();

const manualBodySchema = z.object({
  name: z.string().trim().min(1).max(300),
  characterName: z.string().trim().min(1).max(300),
  role: castRoleSchema.default('support'),
  photoUrl: z.string().url().nullable().optional(),
  mdlUrl: z.string().url().nullable().optional(),
  credits: z.array(manualCreditSchema).max(20).optional(),
  // Infobox opsional (v1.7.8) — hanya mengisi field yang masih kosong.
  biography: z.string().trim().max(10000).nullable().optional(),
  birthDate: birthDateSchema,
  birthPlace: z.string().trim().max(300).nullable().optional(),
  nationality: z.string().trim().max(200).nullable().optional(),
  occupation: z.string().trim().max(200).nullable().optional(),
  detailImportant: z.boolean().optional(),
});

// Edit infobox orang (v1.7.8) — semua field opsional; string kosong
// berarti dikosongkan (null). detailImportant menandai pemeran
// pendukung yang perannya besar (tetap detail + bisa diklik).
const personPatchSchema = z.object({
  biography: z.string().trim().max(10000).nullable().optional(),
  birthDate: birthDateSchema,
  birthPlace: z.string().trim().max(300).nullable().optional(),
  nationality: z.string().trim().max(200).nullable().optional(),
  occupation: z.string().trim().max(200).nullable().optional(),
  altNames: z.array(z.string().trim().min(1).max(200)).max(20).nullable().optional(),
  detailImportant: z.boolean().optional(),
  // Pemeran favorit (v1.8.6): toggle cepat sekali klik, bukan
  // bagian form edit — lewat PATCH yang sama seperti
  // detailImportant (pola setCharacterFavorite di characters).
  isFavorite: z.boolean().optional(),
});

const backfillBodySchema = z.object({
  personId: z.string().min(1).optional(),
});

/** Kewarganegaraan MDL (Inggris) -> Bahasa Indonesia untuk infobox. */
const NATIONALITY_ID: Record<string, string> = {
  chinese: 'Tiongkok',
  'south korean': 'Korea Selatan',
  korean: 'Korea Selatan',
  japanese: 'Jepang',
  thai: 'Thailand',
  taiwanese: 'Taiwan',
  'hong kong': 'Hong Kong',
  american: 'Amerika Serikat',
  british: 'Inggris',
};

export function nationalityId(value: string | null): string | null {
  if (value === null) return null;
  return NATIONALITY_ID[value.trim().toLowerCase()] ?? value;
}

interface PersonFacts {
  biography: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  nationality: string | null;
  occupation: string | null;
  altNames: string[];
}

const EMPTY_FACTS: PersonFacts = {
  biography: null,
  birthDate: null,
  birthPlace: null,
  nationality: null,
  occupation: null,
  altNames: [],
};

function isBlank(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === '';
}

/** Patch hanya field kosong dari fakta sumber; kembalikan nama field terisi. */
function fillEmptyPersonFields(
  existing: typeof persons.$inferSelect,
  facts: PersonFacts,
  patch: Partial<NewPerson>,
): string[] {
  const filled: string[] = [];
  const pairs: [keyof PersonFacts, string | null][] = [
    ['biography', existing.biography],
    ['birthDate', existing.birthDate],
    ['birthPlace', existing.birthPlace],
    ['nationality', existing.nationality],
    ['occupation', existing.occupation],
  ];
  for (const [field, current] of pairs) {
    const value = facts[field];
    if (typeof value === 'string' && value.trim() !== '' && isBlank(current)) {
      (patch as Record<string, unknown>)[field] = value.trim();
      filled.push(field);
    }
  }
  if (facts.altNames.length > 0 && (existing.altNames === null || existing.altNames.length === 0)) {
    patch.altNames = facts.altNames;
    filled.push('altNames');
  }
  return filled;
}

// ---------------------------------------------------------------------------
// Media sosial orang (v1.7.4)
// ---------------------------------------------------------------------------
// Platform yang dikenal — dipakai form tambah di UI. 'other' untuk
// platform di luar daftar (mis. agensi / situs resmi). Daftar ini
// harus sama dengan SOCIAL_PLATFORMS di apps/web/src/lib/cast.ts.
const socialPlatformSchema = z.enum([
  'instagram',
  'weibo',
  'douyin',
  'xiaohongshu',
  'x',
  'tiktok',
  'youtube',
  'other',
]);
export type SocialPlatform = z.infer<typeof socialPlatformSchema>;

const socialBodySchema = z.object({
  platform: socialPlatformSchema,
  handle: z.string().trim().max(200).nullable().optional(),
  url: z
    .string()
    .trim()
    .url()
    .refine((value) => value.startsWith('http://') || value.startsWith('https://'), {
      message: 'url harus memakai http:// atau https://',
    }),
  verified: z.boolean().optional(),
});

/** Bentuk satu tautan sosmed untuk API (verified sebagai boolean). */
function toSocialJson(row: typeof personSocialLinks.$inferSelect): {
  id: string;
  platform: string;
  handle: string | null;
  url: string;
  verified: boolean;
} {
  return {
    id: row.id,
    platform: row.platform,
    handle: row.handle,
    url: row.url,
    verified: row.verified === 1,
  };
}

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
async function resolveMdlDrama(work: typeof works.$inferSelect): Promise<{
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
  // Peran billing (v1.7.8): pemeran utama ditandai detail_important.
  role: castRoleSchema.optional(),
});

const confirmBodySchema = z.object({
  source: z.enum(['mydramalist', 'tmdb']),
  dramaUrl: z.string().url().optional(),
  dramaTitle: z.string().optional(),
  members: z.array(confirmMemberSchema).min(1).max(100),
});

/** Favorit tidak pernah keluar dari API publik (data pribadi user). */
function stripFavorite<T extends { isFavorite?: number }>(row: T): Omit<T, 'isFavorite'> {
  const { isFavorite: _isFavorite, ...rest } = row;
  void _isFavorite;
  return rest;
}

// Daftar pemeran (v1.8.6): q cari nama, ?favorite=true hanya
// favorit (privat saja), ?occupation=Aktris|Aktor pemisah
// Aktris/Aktor di tab Favorit (kolom Pekerjaan — lihat Persons.tsx).
const personListQuerySchema = z.object({
  q: z.string().optional(),
  favorite: z.enum(['true', 'false']).optional(),
  occupation: z.string().trim().min(1).max(200).optional(),
});

export function castRoutes(app: FastifyInstance): void {
  // GET /api/persons — daftar pemeran. Read-only; di mode publik
  // isFavorite di-strip dan filter favorit 404 (pola /api/characters
  // v1.8.4). Urut nama (direktori pemeran), paginasi standar.
  app.get('/api/persons', async (request, reply) => {
    const parsed = personListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, favorite, occupation } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    // Favorit itu data pribadi: di mode publik filter ini tidak ada
    // (404, preseden /api/characters v1.8.4).
    if (favorite === 'true' && config.pflMode === 'public') {
      sendError(reply, 404, 'NOT_FOUND', 'not found');
      return;
    }

    const conditions = [];
    if (q !== undefined && q !== '') {
      conditions.push(like(persons.name, `%${q}%`));
    }
    if (occupation !== undefined) {
      conditions.push(eq(persons.occupation, occupation));
    }
    if (favorite === 'true') conditions.push(eq(persons.isFavorite, 1));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(persons).where(where),
      db
        .select()
        .from(persons)
        .where(where)
        .orderBy(asc(persons.name))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);
    const items = rows.map((person) => ({
      id: person.id,
      name: person.name,
      profilePath: person.profilePath,
      birthDate: person.birthDate,
      birthPlace: person.birthPlace,
      nationality: person.nationality,
      occupation: person.occupation,
      altNames: person.altNames,
      detailImportant: person.detailImportant,
      isFavorite: person.isFavorite,
    }));
    const isPublic = config.pflMode === 'public';
    return paginatedResponse(
      isPublic ? items.map(stripFavorite) : items,
      totalRows[0]?.value ?? 0,
      page,
      limit,
    );
  });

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
        id: workCast.id,
        personId: persons.id,
        name: persons.name,
        profilePath: persons.profilePath,
        characterName: workCast.characterName,
        role: workCast.role,
        orderIndex: workCast.orderIndex,
        detailImportant: persons.detailImportant,
      })
      .from(workCast)
      .innerJoin(persons, eq(workCast.personId, persons.id))
      .where(eq(workCast.workId, id))
      .orderBy(asc(workCast.orderIndex));
    return { items: rows };
  });

  // Parse ratings_json person_credits jadi CreditRating[] (v1.8.6).
  // Baris rusak / bentuk tak dikenal -> [] (bukan 500): rating
  // hilang lebih baik daripada halaman orang mati.
  function parseCreditRatingsJson(raw: string | null): CreditRating[] {
    if (raw === null || raw === '') return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const ratings: CreditRating[] = [];
      for (const entry of parsed) {
        if (typeof entry !== 'object' || entry === null) continue;
        const { source, value, scale } = entry as Record<string, unknown>;
        if (
          typeof source !== 'string' ||
          source === '' ||
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          typeof scale !== 'number' ||
          !Number.isFinite(scale) ||
          scale <= 0
        ) {
          continue;
        }
        ratings.push({ source, value, scale });
      }
      return ratings;
    } catch {
      return [];
    }
  }

  // GET /api/persons/:id — detail orang + filmografi. Read-only,
  // publik ('/api/persons' ditambahkan ke PUBLIC_GET_PREFIXES).
  // Filmografi = gabungan (v1.8.6, lib/filmography.ts): cast
  // library dari work_cast (sumber 'library', judul bisa diklik)
  // + kredit eksternal dari person_credits (MDL/TMDB/manual).
  // Dulu hanya person_credits yang dibaca, jadi pemeran yang
  // cast-nya masuk lewat work-additions/manual tampil (0).
  // Tiap kredit eksternal ikut workId library HANYA bila judulnya
  // cocok persis (matchWorkExactFilmography, v1.8.14) — BUKAN
  // matchWork: skor 85-substring-nya tanpa pengaman panjang minimum
  // pernah menautkan kredit satu huruf "W" ke "Twelve Letters"
  // ("w" di dalam "tWelve"; bug 28 Des 2026). Di sini match langsung
  // jadi link tanpa konfirmasi manusia, jadi hanya kecocokan pasti
  // yang boleh jadi link; alur resolve link yang dikonfirmasi
  // manusia tetap memakai matchWork seperti semula.
  app.get('/api/persons/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const personRows = await db.select().from(persons).where(eq(persons.id, id)).limit(1);
    const person = personRows[0];
    if (person === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const creditRows = await db.select().from(personCredits).where(eq(personCredits.personId, id));
    const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
    const libraryRows = await db
      .select({
        id: workCast.id,
        workId: workCast.workId,
        title: works.title,
        characterName: workCast.characterName,
        year: works.releaseYear,
        mediaType: works.mediaType,
        coverPath: works.coverPath,
        rating: works.rating,
      })
      .from(workCast)
      .innerJoin(works, eq(workCast.workId, works.id))
      .where(eq(workCast.personId, id));
    // Rating multi-sumber per karya library: baris
    // work_external_ratings (apa adanya) + rating personal PFL
    // (works.rating 0–100 -> /10). Poster library = cover karya
    // yang sudah ada — tidak pernah ditimpa poster eksternal.
    const libraryRatings = new Map<string, CreditRating[]>();
    const libraryWorkIds = [...new Set(libraryRows.map((row) => row.workId))];
    if (libraryWorkIds.length > 0) {
      const extRows = await db
        .select({
          workId: workExternalRatings.workId,
          source: workExternalRatings.source,
          value: workExternalRatings.value,
          scale: workExternalRatings.scale,
        })
        .from(workExternalRatings)
        .where(inArray(workExternalRatings.workId, libraryWorkIds));
      for (const row of extRows) {
        const list = libraryRatings.get(row.workId) ?? [];
        list.push({ source: row.source, value: row.value, scale: row.scale });
        libraryRatings.set(row.workId, list);
      }
    }
    for (const row of libraryRows) {
      // Mode publik: rating personal PFL tidak boleh keluar (P1-5).
      // Rating eksternal (MDL/TMDB/dll) tetap tampil apa adanya.
      if (config.pflMode === 'public') continue;
      if (row.rating !== null && row.rating !== undefined) {
        const list = libraryRatings.get(row.workId) ?? [];
        list.push({ source: 'PFL', value: row.rating / 10, scale: 10 });
        libraryRatings.set(row.workId, list);
      }
    }
    // Tanpa filter peran: FL/ML (role 'main') maupun pendukung/
    // tamu semuanya masuk filmografi — yang dihitung adalah
    // baris work_cast-nya, bukan role-nya.
    const credits = mergeFilmography(
      creditRows.map((credit) => ({
        id: credit.id,
        source: credit.source,
        title: credit.title,
        character: credit.character,
        year: credit.year,
        mediaType: credit.mediaType,
        posterLocalPath: credit.posterLocalPath,
        ratings: parseCreditRatingsJson(credit.ratingsJson),
        workId: matchWorkExactFilmography(credit.title, allWorks)?.workId ?? null,
      })),
      libraryRows.map((row) => ({
        ...row,
        ratings: libraryRatings.get(row.workId) ?? [],
      })),
    );
    const castRows = await db
      .select({ role: workCast.role })
      .from(workCast)
      .where(eq(workCast.personId, id));
    // isFavorite hanya keluar di mode privat (v1.8.6).
    const detail = {
      id: person.id,
      name: person.name,
      biography: person.biography,
      profilePath: person.profilePath,
      birthDate: person.birthDate,
      birthPlace: person.birthPlace,
      nationality: person.nationality,
      occupation: person.occupation,
      altNames: person.altNames,
      detailImportant: person.detailImportant === 1,
      isFavorite: person.isFavorite,
      isMainCast: castRows.some((row) => row.role === 'main'),
      credits,
    };
    return config.pflMode === 'public' ? stripFavorite(detail) : detail;
  });

  // GET /api/persons/:id/socials — daftar media sosial orang.
  // Read-only, publik ('/api/persons' sudah ada di
  // PUBLIC_GET_PREFIXES). Urut: platform lalu waktu tambah.
  app.get('/api/persons/:id/socials', async (request, reply) => {
    const { id } = request.params as { id: string };
    const personRows = await db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.id, id))
      .limit(1);
    if (personRows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(personSocialLinks)
      .where(eq(personSocialLinks.personId, id))
      .orderBy(asc(personSocialLinks.platform), asc(personSocialLinks.createdAt));
    return { items: rows.map(toSocialJson) };
  });

  // PATCH /api/persons/:id — edit infobox/bio orang (v1.7.8).
  // Private-only (guard global). String kosong = dikosongkan.
  app.patch('/api/persons/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = personPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const personRows = await db.select().from(persons).where(eq(persons.id, id)).limit(1);
    const person = personRows[0];
    if (person === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewPerson> = { updatedAt: Date.now() };
    const textFields = [
      'biography',
      'birthDate',
      'birthPlace',
      'nationality',
      'occupation',
    ] as const;
    for (const field of textFields) {
      const value = data[field];
      if (value !== undefined) {
        patch[field] = value === null || value.trim() === '' ? null : value.trim();
      }
    }
    if (data.altNames !== undefined) patch.altNames = data.altNames;
    if (data.detailImportant !== undefined) {
      patch.detailImportant = data.detailImportant ? 1 : 0;
    }
    if (data.isFavorite !== undefined) {
      patch.isFavorite = data.isFavorite ? 1 : 0;
    }
    await db.update(persons).set(patch).where(eq(persons.id, id));
    await logActivity('person_detail_update', 'persons', id, {
      fields: Object.keys(patch).filter((key) => key !== 'updatedAt'),
    });
    const updated = (await db.select().from(persons).where(eq(persons.id, id)).limit(1))[0];
    return {
      id,
      name: updated?.name ?? person.name,
      biography: updated?.biography ?? null,
      birthDate: updated?.birthDate ?? null,
      birthPlace: updated?.birthPlace ?? null,
      nationality: updated?.nationality ?? null,
      occupation: updated?.occupation ?? null,
      altNames: updated?.altNames ?? null,
      detailImportant: updated?.detailImportant === 1,
      isFavorite: updated?.isFavorite ?? person.isFavorite,
    };
  });

  // POST /api/persons/backfill — lengkapi bio & tanggal lahir (v1.7.8).
  // HANYA pemeran utama (work_cast.role='main') atau yang ditandai
  // detail_important — pendukung yang tidak terlalu penting tidak
  // di-backfill (keputusan user). Body { personId } membatasi ke
  // satu orang (tetap harus utama/penting). Sumber: MDL dulu
  // (halaman orang by mdl_id), TMDB cadangan bila key ada dan field
  // masih kosong. Hanya field kosong yang diisi. Jeda sopan antar
  // orang supaya tidak membebani MDL. Laporan per orang:
  // filled / no-data / failed (+alasan, mis. MDL 403 Cloudflare) —
  // tidak pernah gagal diam-diam. Private-only.
  app.post('/api/persons/backfill', async (request, reply) => {
    const parsed = backfillBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const mainRows = await db
      .select({ personId: workCast.personId })
      .from(workCast)
      .where(eq(workCast.role, 'main'));
    const mainIds = new Set(mainRows.map((row) => row.personId));
    let targets = (await db.select().from(persons)).filter(
      (person) => mainIds.has(person.id) || person.detailImportant === 1,
    );
    if (parsed.data.personId !== undefined) {
      targets = targets.filter((person) => person.id === parsed.data.personId);
      if (targets.length === 0) {
        sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          'orang ini bukan pemeran utama/penting — backfill hanya untuk pemeran utama',
        );
        return;
      }
    }
    targets.sort((a, b) => a.name.localeCompare(b.name));

    const results: {
      personId: string;
      name: string;
      status: 'filled' | 'no-data' | 'failed' | 'skipped';
      filled: string[];
      source: string | null;
      error: string | null;
    }[] = [];

    for (const [index, person] of targets.entries()) {
      if (index > 0) {
        // Jeda sopan antar request ke sumber luar.
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      const needsFill =
        isBlank(person.biography) ||
        isBlank(person.birthDate) ||
        isBlank(person.birthPlace) ||
        isBlank(person.nationality) ||
        isBlank(person.occupation);
      if (!needsFill) {
        results.push({
          personId: person.id,
          name: person.name,
          status: 'skipped',
          filled: [],
          source: null,
          error: null,
        });
        continue;
      }
      if (person.mdlId === null && person.tmdbId === null) {
        results.push({
          personId: person.id,
          name: person.name,
          status: 'no-data',
          filled: [],
          source: null,
          error: 'tidak punya mdl_id/tmdb_id — isi manual lewat form edit',
        });
        continue;
      }
      const patch: Partial<NewPerson> = { updatedAt: Date.now() };
      const filled: string[] = [];
      const sources: string[] = [];
      const errors: string[] = [];
      let current: typeof persons.$inferSelect = person;

      if (person.mdlId !== null) {
        try {
          const detail = await fetchMdlPerson(mdlPersonUrl(person.mdlId));
          const facts: PersonFacts = {
            biography: detail.biography,
            birthDate: detail.birthDate,
            birthPlace: detail.birthPlace,
            nationality: nationalityId(detail.nationality),
            occupation: null,
            altNames: detail.altNames,
          };
          const got = fillEmptyPersonFields(current, facts, patch);
          if (got.length > 0) sources.push('MyDramaList');
          filled.push(...got);
          current = { ...current, ...patch } as typeof persons.$inferSelect;
        } catch (error) {
          errors.push(
            error instanceof MdlError
              ? `MyDramaList: ${error.message}`
              : `MyDramaList: ${error instanceof Error ? error.message : 'gagal'}`,
          );
        }
      }
      const stillMissing =
        isBlank(current.biography) ||
        isBlank(current.birthDate) ||
        isBlank(current.birthPlace) ||
        isBlank(current.occupation);
      if (stillMissing && person.tmdbId !== null && config.tmdbApiKey !== '') {
        try {
          const detail = await fetchTmdbPerson(person.tmdbId);
          const facts: PersonFacts = {
            biography: detail.biography,
            birthDate: detail.birthDate,
            birthPlace: detail.birthPlace,
            nationality: null,
            occupation: detail.occupation,
            altNames: detail.altNames,
          };
          const got = fillEmptyPersonFields(current, facts, patch);
          if (got.length > 0) sources.push('TMDB');
          filled.push(...got);
        } catch (error) {
          errors.push(
            error instanceof TmdbError
              ? `TMDB: ${error.message}`
              : `TMDB: ${error instanceof Error ? error.message : 'gagal'}`,
          );
        }
      } else if (stillMissing && person.tmdbId !== null && config.tmdbApiKey === '') {
        errors.push('TMDB: TMDB_API_KEY belum diatur, cadangan tidak tersedia');
      }

      if (filled.length > 0) {
        await db.update(persons).set(patch).where(eq(persons.id, person.id));
        results.push({
          personId: person.id,
          name: person.name,
          status: 'filled',
          filled,
          source: sources.join(' + '),
          error: errors.length > 0 ? errors.join('; ') : null,
        });
      } else if (errors.length > 0) {
        results.push({
          personId: person.id,
          name: person.name,
          status: 'failed',
          filled: [],
          source: null,
          error: errors.join('; '),
        });
      } else {
        results.push({
          personId: person.id,
          name: person.name,
          status: 'no-data',
          filled: [],
          source: null,
          error: 'sumber tidak punya data bio/tanggal lahir untuk orang ini',
        });
      }
    }

    const summary = {
      total: results.length,
      filled: results.filter((r) => r.status === 'filled').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      noData: results.filter((r) => r.status === 'no-data').length,
      failed: results.filter((r) => r.status === 'failed').length,
    };
    await logActivity('person_backfill', 'persons', parsed.data.personId ?? null, {
      ...summary,
    });
    return { summary, results };
  });

  // POST /api/persons/:id/socials — tambah SATU tautan sosmed manual
  // (v1.7.4). Data diketik user di UI halaman orang; TIDAK ada fetch
  // ke platform mana pun. Private-only: mode publik menjawab 404
  // (guard global, POST tidak pernah masuk PUBLIC_GET_PREFIXES) dan
  // mode privat tanpa sesi menjawab 401. Duplikat (orang, platform,
  // url) ditolak 409.
  app.post('/api/persons/:id/socials', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = socialBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const personRows = await db.select().from(persons).where(eq(persons.id, id)).limit(1);
    const person = personRows[0];
    if (person === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const { platform, url } = parsed.data;
    const dup = await db
      .select({ id: personSocialLinks.id })
      .from(personSocialLinks)
      .where(
        and(
          eq(personSocialLinks.personId, id),
          eq(personSocialLinks.platform, platform),
          eq(personSocialLinks.url, url),
        ),
      )
      .limit(1);
    if (dup[0] !== undefined) {
      sendError(reply, 409, 'CONFLICT', `${person.name} sudah punya tautan ${platform} ini`);
      return;
    }
    const now = Date.now();
    const values: NewPersonSocialLink = {
      id: randomUUID(),
      personId: id,
      platform,
      handle: parsed.data.handle ?? null,
      url,
      verified: parsed.data.verified === true ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(personSocialLinks).values(values);
    await logActivity('person_social_add', 'persons', id, {
      platform,
      url,
      verified: values.verified === 1,
    });
    // Balas dari nilai yang baru ditulis (bukan toSocialJson(values):
    // tipe insert membuat handle/verified opsional, tipe select tidak).
    return {
      id: values.id,
      platform,
      handle: values.handle ?? null,
      url,
      verified: values.verified === 1,
    };
  });

  // DELETE /api/persons/:id/socials/:socialId — hapus SATU tautan
  // sosmed (v1.7.4, koreksi salah ketik / akun ternyata bukan resmi).
  // Private-only. Tautan milik orang lain → 404 (jangan bocorkan
  // keberadaannya lewat pesan yang berbeda).
  app.delete('/api/persons/:id/socials/:socialId', async (request, reply) => {
    const { id, socialId } = request.params as { id: string; socialId: string };
    const personRows = await db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.id, id))
      .limit(1);
    if (personRows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `person ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(personSocialLinks)
      .where(eq(personSocialLinks.id, socialId))
      .limit(1);
    const row = rows[0];
    if (row === undefined || row.personId !== id) {
      sendError(reply, 404, 'NOT_FOUND', `social link ${socialId} not found`);
      return;
    }
    await db.delete(personSocialLinks).where(eq(personSocialLinks.id, socialId));
    await logActivity('person_social_delete', 'persons', id, {
      platform: row.platform,
      url: row.url,
    });
    return { deleted: true };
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
      let facts: PersonFacts = { ...EMPTY_FACTS };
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
          facts = {
            biography: detail.biography,
            birthDate: detail.birthDate,
            birthPlace: detail.birthPlace,
            nationality: nationalityId(detail.nationality),
            occupation: null,
            altNames: detail.altNames,
          };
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
          facts = {
            biography: detail.biography,
            birthDate: detail.birthDate,
            birthPlace: detail.birthPlace,
            nationality: null,
            occupation: detail.occupation,
            altNames: detail.altNames,
          };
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
          birthDate: facts.birthDate,
          birthPlace: facts.birthPlace,
          nationality: facts.nationality,
          occupation: facts.occupation,
          altNames: facts.altNames.length > 0 ? facts.altNames : null,
          detailImportant: member.role === 'main' ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        };
        await db.insert(persons).values(values);
      } else {
        personId = existing.id;
        const patch: Partial<NewPerson> = { updatedAt: now };
        if (mdlId !== null && existing.mdlId === null) patch.mdlId = mdlId;
        if (tmdbId !== null && existing.tmdbId === null) patch.tmdbId = tmdbId;
        fillEmptyPersonFields(existing, facts, patch);
        if (member.role === 'main' && existing.detailImportant !== 1) {
          patch.detailImportant = 1;
        }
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

  // POST /api/works/:id/cast/manual — tambah SATU pemeran manual
  // (v1.7.1). Data datang dari body, TANPA fetch ke MDL/TMDB:
  // LYNX membaca halaman MDL lewat browser lalu mengetiknya ke sini
  // (fetch server-side MDL diblokir Cloudflare dari homelab).
  // Private-only. Satu-satunya tulis eksplisit: endpoint ini hanya
  // menulis saat dipanggil dari UI manual.
  app.post('/api/works/:id/cast/manual', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = manualBodySchema.safeParse(request.body ?? {});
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
    const { name, characterName, role } = parsed.data;
    const now = Date.now();
    const notes: string[] = [];

    // mdlId dari link halaman orang MDL (opsional). Link yang bukan
    // halaman orang ditolak dengan pesan jelas — jangan tebak id dari
    // URL lain. Tanpa link, upsert hanya by nama (migrasi 0017
    // menghapus CHECK yang memaksa satu id terisi).
    let mdlId: number | null = null;
    if (parsed.data.mdlUrl !== undefined && parsed.data.mdlUrl !== null) {
      mdlId = parseMdlPersonId(parsed.data.mdlUrl);
      if (mdlId === null) {
        sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          'mdlUrl harus link halaman orang MyDramaList (/people/{id}-...)',
        );
        return;
      }
    }

    // Foto profil (opsional): unduh ke storage/portraits/ dengan
    // aturan yang sama seperti confirm. Gagal = simpan tanpa foto +
    // photoFailed, BUKAN gagal total.
    let portraitPath: string | null = null;
    let photoFailed = false;
    let photoError: string | null = null;
    if (parsed.data.photoUrl !== undefined && parsed.data.photoUrl !== null) {
      const downloaded = await downloadPortraitToStorage(parsed.data.photoUrl);
      if ('portraitPath' in downloaded) {
        portraitPath = downloaded.portraitPath;
      } else {
        photoFailed = true;
        photoError = downloaded.error;
      }
    }

    // Upsert orang (by mdlId, fallback nama sama persis — helper
    // yang sama seperti confirm). Nama yang dikembalikan adalah nama
    // tersimpan (kapitalisasi asli), bukan nama ketikan.
    const existing = await findPersonForUpsert(mdlId, null, name);
    let personId: string;
    const displayName = existing?.name ?? name;
    if (existing === undefined) {
      personId = randomUUID();
      const values: NewPerson = {
        id: personId,
        tmdbId: null,
        mdlId,
        name,
        profilePath: portraitPath,
        biography: parsed.data.biography ?? null,
        birthDate: parsed.data.birthDate ?? null,
        birthPlace: parsed.data.birthPlace ?? null,
        nationality: parsed.data.nationality ?? null,
        occupation: parsed.data.occupation ?? null,
        detailImportant: parsed.data.detailImportant === true || role === 'main' ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(persons).values(values);
    } else {
      personId = existing.id;
      const patch: Partial<NewPerson> = { updatedAt: now };
      if (mdlId !== null && existing.mdlId === null) patch.mdlId = mdlId;
      fillEmptyPersonFields(
        existing,
        {
          biography: parsed.data.biography ?? null,
          birthDate: parsed.data.birthDate ?? null,
          birthPlace: parsed.data.birthPlace ?? null,
          nationality: parsed.data.nationality ?? null,
          occupation: parsed.data.occupation ?? null,
          altNames: [],
        },
        patch,
      );
      if (
        (parsed.data.detailImportant === true || role === 'main') &&
        existing.detailImportant !== 1
      ) {
        patch.detailImportant = 1;
      }
      if (existing.profilePath === null && portraitPath !== null) {
        patch.profilePath = portraitPath;
      }
      if (Object.keys(patch).length > 1) {
        await db.update(persons).set(patch).where(eq(persons.id, personId));
      }
    }

    // Duplikat (karya, orang, karakter) ditolak 409 — jangan dobel.
    const dup = await db
      .select({ id: workCast.id })
      .from(workCast)
      .where(
        and(
          eq(workCast.workId, work.id),
          eq(workCast.personId, personId),
          eq(workCast.characterName, characterName),
        ),
      )
      .limit(1);
    if (dup[0] !== undefined) {
      sendError(
        reply,
        409,
        'CONFLICT',
        `${name} sudah tercatat sebagai ${characterName} di karya ini`,
      );
      return;
    }

    // Urutan: tempel di akhir daftar pemeran karya ini.
    const existingOrders = await db
      .select({ orderIndex: workCast.orderIndex })
      .from(workCast)
      .where(eq(workCast.workId, work.id));
    const orderIndex = existingOrders.reduce((max, row) => Math.max(max, row.orderIndex), -1) + 1;

    const castId = randomUUID();
    await db.insert(workCast).values({
      id: castId,
      workId: work.id,
      personId,
      characterName,
      role,
      orderIndex,
      createdAt: now,
      updatedAt: now,
    });

    // Filmografi manual: GABUNG, bukan ganti — kredit 'manual' yang
    // sudah ada dipertahankan (entri parsial tidak boleh menghapus
    // yang sudah diketik sebelumnya); maks 40 kredit per orang
    // (MAX_CREDITS_PER_PERSON, v1.8.6).
    // source 'manual', external_show_id = hash judul (lihat
    // manualCreditShowId); media_type 'drama' (entri manual adalah
    // filmografi drama).
    const submittedCredits = parsed.data.credits ?? [];
    let creditsAdded = 0;
    let creditsSkipped = 0;
    if (submittedCredits.length > 0) {
      const existingManual = await db
        .select({ externalShowId: personCredits.externalShowId })
        .from(personCredits)
        .where(and(eq(personCredits.personId, personId), eq(personCredits.source, 'manual')));
      const seen = new Set(existingManual.map((row) => row.externalShowId));
      const room = Math.max(0, MAX_CREDITS_PER_PERSON - seen.size);
      const fresh: NewPersonCredit[] = [];
      for (const credit of submittedCredits) {
        const showId = manualCreditShowId(credit.title);
        if (seen.has(showId)) {
          creditsSkipped += 1;
          continue;
        }
        if (fresh.length >= room) {
          creditsSkipped += 1;
          continue;
        }
        seen.add(showId);
        fresh.push({
          id: randomUUID(),
          personId,
          source: 'manual',
          externalShowId: showId,
          mediaType: 'drama',
          title: credit.title,
          character: credit.character ?? null,
          year: credit.year ?? null,
          posterPath: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      if (fresh.length > 0) {
        await db.insert(personCredits).values(fresh);
        creditsAdded = fresh.length;
      }
      if (creditsSkipped > 0) {
        notes.push(
          `${creditsSkipped} kredit dilewati (sudah ada atau filmografi sudah ${MAX_CREDITS_PER_PERSON} kredit)`,
        );
      }
    }

    await logActivity('cast_manual_add', 'works', work.id, {
      personId,
      characterName,
      role,
      photoFailed,
      creditsAdded,
    });

    return {
      personId,
      castId,
      name: displayName,
      characterName,
      role,
      profilePath: portraitPath,
      photoFailed,
      photoError,
      creditsAdded,
      creditsSkipped,
      notes,
    };
  });

  // DELETE /api/works/:id/cast/:castId — hapus SATU baris pemeran
  // (v1.7.1, untuk koreksi salah ketik). Private-only. Hanya baris
  // work_cast yang dihapus — orang + filmografinya tetap.
  app.delete('/api/works/:id/cast/:castId', async (request, reply) => {
    const { id, castId } = request.params as { id: string; castId: string };
    const workRows = await db.select({ id: works.id }).from(works).where(eq(works.id, id)).limit(1);
    if (workRows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db.select().from(workCast).where(eq(workCast.id, castId)).limit(1);
    const row = rows[0];
    if (row === undefined || row.workId !== id) {
      sendError(reply, 404, 'NOT_FOUND', `cast ${castId} not found`);
      return;
    }
    await db.delete(workCast).where(eq(workCast.id, castId));
    await logActivity('cast_delete', 'works', id, {
      personId: row.personId,
      characterName: row.characterName,
    });
    return { deleted: true };
  });
}
