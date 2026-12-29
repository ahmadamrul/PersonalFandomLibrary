import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characters,
  externalReferences,
  genres,
  tags,
  workCompletenessMarks,
  workGenres,
  workTags,
  works,
  type NewWork,
  type Work,
} from '../db/schema.js';
import { logActivity, logEntityChange } from '../lib/activity.js';
import { findFirstGalleryImages } from '../lib/character-galleries.js';
import {
  getWorkCompleteness,
  isMarkableCode,
  MARKABLE_CODES,
  scrubCompletenessReportForPublic,
} from '../lib/completeness.js';
import {
  deleteEntityAttachmentRows,
  getWorkDeleteImpact,
  removeStoredFiles,
} from '../lib/delete-impact.js';
import { MEDIA_TYPE_VALUES } from '../lib/media-types.js';
import {
  ORIGIN_COUNTRY_VALUES,
  isOriginCountry,
  requiresOriginCountry,
} from '../lib/origin-countries.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';
import { logRatingChange } from '../lib/ratings.js';
import { ALLOWED_COVER_MIME_TYPES, CoverError, saveCoverBuffer } from '../lib/storage.js';
import {
  getIncompleteReport,
  markWorkCompleted,
  sendIncompleteWork,
  syncProgressStatusFromWork,
  syncWorkStatusFromProgress,
} from '../lib/work-status.js';

// ---------------------------------------------------------------------------
// Works CRUD + tags/genres + cover upload
// ---------------------------------------------------------------------------
// Notes on the Phase 1 schema:
// - JSON columns (alt_titles, ...) use mode: 'json', so Drizzle parses
//   them on select: rows already carry real arrays, no manual parsing.
// - Genres are linked per work through work_genres (migration 0002,
//   added in Phase 2 because Phase 1 shipped genres as vocabulary only).

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type WorksTransaction = Transaction;

// Media-type vocabulary: lib/media-types.ts (cermin MEDIA_TYPES di
// packages/shared; API tidak depend ke @pfl/shared).

const originCountrySchema = z.enum(ORIGIN_COUNTRY_VALUES, {
  errorMap: () => ({
    message: `originCountry tidak valid (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
  }),
});

const listQuerySchema = z.object({
  q: z.string().optional(),
  type: z.string().optional(),
  // v1.8.1: filter negara asal (?originCountry=china).
  originCountry: originCountrySchema.optional(),
  // Alias web v1.8.1: ?country=china (sama dengan originCountry).
  country: originCountrySchema.optional(),
  status: z.string().optional(),
  tag: z.string().optional(),
  genre: z.string().optional(),
  minRating: z.coerce.number().int().min(0).max(100).optional(),
  year: z.coerce.number().int().optional(),
  sort: z.enum(['newest', 'oldest', 'title', 'rating', 'recent', 'updated']).optional(),
});

const workInputSchema = z.object({
  title: z.string().min(1),
  originalTitle: z.string().nullable().optional(),
  altTitles: z.array(z.string()).optional(),
  description: z.string().optional(),
  // v1.8.1: mediaType wajib enum valid — kosong/tidak dikenal ditolak
  // 400 jelas, tidak lagi tersimpan sebagai slug bebas. Jalur internal
  // (impor/Arsip/seed/create-from-link) insert langsung ke DB dan
  // tidak melewati skema ini, jadi tidak ikut rusak.
  mediaType: z.enum(MEDIA_TYPE_VALUES, {
    errorMap: () => ({
      message: `mediaType tidak valid (pilihan: ${MEDIA_TYPE_VALUES.join(', ')})`,
    }),
  }),
  status: z.string().min(1),
  // Negara asal (v1.8.1): wajib valid untuk drama/series (dicek di
  // handler POST/PATCH karena PATCH perlu nilai efektif), opsional
  // untuk media lain; bila diisi harus slug yang dikenal.
  originCountry: originCountrySchema.nullable().optional(),
  // Alias web v1.8.1: input `country` = originCountry.
  country: originCountrySchema.nullable().optional(),
  releaseYear: z.number().int().nullable().optional(),
  author: z.string().optional(),
  artist: z.string().optional(),
  studio: z.string().optional(),
  publisher: z.string().optional(),
  rating: z.number().int().min(0).max(100).nullable().optional(),
  // Known totals for progress % (migration 0009). NULL = total not
  // known yet; never a guessed number. Integer >= 0 or null.
  totalChapter: z.number().int().min(0).nullable().optional(),
  totalEpisode: z.number().int().min(0).nullable().optional(),
  totalVolume: z.number().int().min(0).nullable().optional(),
  totalSeason: z.number().int().min(0).nullable().optional(),
  totalPage: z.number().int().min(0).nullable().optional(),
  tags: z.array(z.string().min(1)).optional(),
  genres: z.array(z.string().min(1)).optional(),
});

const workPatchSchema = workInputSchema.partial().extend({
  // Cover removal: PATCH { coverPath: null } clears the cover. POST never
  // accepts a cover path (covers go through POST /:id/cover).
  coverPath: z.string().nullable().optional(),
});

type WorkInput = z.infer<typeof workInputSchema>;

export function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? randomUUID() : slug;
}

async function findWork(id: string): Promise<Work | undefined> {
  const rows = await db.select().from(works).where(eq(works.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findWorkTags(workId: string): Promise<string[]> {
  const rows = await db
    .select({ name: tags.name })
    .from(workTags)
    .innerJoin(tags, eq(workTags.tagId, tags.id))
    .where(eq(workTags.workId, workId))
    .orderBy(tags.name);
  return rows.map((row) => row.name);
}

// Upsert vocabulary rows (genres or tags) and return id by name.
// Exported: the import routes reuse it so genre/tag ids stay consistent.
export function upsertVocabulary(
  tx: Transaction,
  table: typeof genres | typeof tags,
  names: string[],
  now: number,
): Map<string, string> {
  const idByName = new Map<string, string>();
  const unique = [...new Set(names)];
  for (const name of unique) idByName.set(name, slugifyName(name));
  if (unique.length > 0) {
    tx.insert(table)
      .values(
        unique.map((name) => ({
          id: idByName.get(name) ?? slugifyName(name),
          name,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing()
      .run();
  }
  return idByName;
}

export function replaceWorkTags(
  tx: Transaction,
  workId: string,
  tagNames: string[],
  now: number,
): void {
  tx.delete(workTags).where(eq(workTags.workId, workId)).run();
  if (tagNames.length === 0) return;
  const idByName = upsertVocabulary(tx, tags, tagNames, now);
  tx.insert(workTags)
    .values(
      [...new Set(tagNames)].map((name) => ({
        id: randomUUID(),
        workId,
        tagId: idByName.get(name) ?? slugifyName(name),
        createdAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
}

async function findWorkGenres(workId: string): Promise<string[]> {
  const rows = await db
    .select({ name: genres.name })
    .from(workGenres)
    .innerJoin(genres, eq(workGenres.genreId, genres.id))
    .where(eq(workGenres.workId, workId))
    .orderBy(genres.name);
  return rows.map((row) => row.name);
}

export function replaceWorkGenres(
  tx: Transaction,
  workId: string,
  genreNames: string[],
  now: number,
): void {
  tx.delete(workGenres).where(eq(workGenres.workId, workId)).run();
  if (genreNames.length === 0) return;
  const idByName = upsertVocabulary(tx, genres, genreNames, now);
  tx.insert(workGenres)
    .values(
      [...new Set(genreNames)].map((name) => ({
        id: randomUUID(),
        workId,
        genreId: idByName.get(name) ?? slugifyName(name),
        createdAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
}

export function worksRoutes(app: FastifyInstance): void {
  app.get('/api/works', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, type, status, tag, genre, minRating, year, sort } = parsed.data;
    const originCountry = parsed.data.originCountry ?? parsed.data.country;
    const { page, limit } = parsePagination(request.query);
    // Mode publik: rating personal tidak boleh keluar (P1-5) — juga
    // tidak boleh bisa dienumerasi lewat filter/sortir rating.
    const isPublic = config.pflMode === 'public';

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(works.title, pattern), like(works.description, pattern)));
    }
    // `type` accepts one media type or a comma-separated list
    // (?type=manga,manhwa,manhua). Each value is validated against the
    // media-type vocabulary; an unknown value is a 400. A single value
    // behaves exactly as before (eq → inArray with one element).
    // A blank `type` is ignored (no filter) rather than matching nothing.
    if (type !== undefined && type.trim() !== '') {
      const requested = type
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t !== '');
      const unknown = requested.filter(
        (t) => !(MEDIA_TYPE_VALUES as readonly string[]).includes(t),
      );
      if (unknown.length > 0) {
        sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          `type: unknown media type(s): ${unknown.join(', ')} (allowed: ${MEDIA_TYPE_VALUES.join(', ')})`,
        );
        return;
      }
      conditions.push(inArray(works.mediaType, [...new Set(requested)]));
    }
    if (originCountry !== undefined) {
      conditions.push(eq(works.originCountry, originCountry));
    }
    if (status !== undefined) conditions.push(eq(works.status, status));
    if (minRating !== undefined && !isPublic) {
      // rating NULL never satisfies >=, so unrated works are excluded.
      // Di mode publik filter ini diabaikan: kalau diterapkan, jawaban
      // ya/tidak-nya membocorkan ada-tidaknya rating personal.
      conditions.push(sql`${works.rating} >= ${minRating}`);
    }
    if (year !== undefined) conditions.push(eq(works.releaseYear, year));
    if (tag !== undefined) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM work_tags wt
        JOIN tags t ON t.id = wt.tag_id
        WHERE wt.work_id = ${works.id}
          AND (t.name = ${tag} OR t.id = ${tag})
      )`);
    }
    if (genre !== undefined) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM work_genres wg
        JOIN genres g ON g.id = wg.genre_id
        WHERE wg.work_id = ${works.id}
          AND (g.name = ${genre} OR g.id = ${genre})
      )`);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(works.createdAt)
        : sort === 'title'
          ? asc(works.title)
          : sort === 'rating' && !isPublic
            ? desc(works.rating)
            : // Di mode publik ?sort=rating jatuh ke default (newest):
              // mengurutkan berdasarkan rating membocorkan urutannya.
              sort === 'updated'
              ? desc(works.updatedAt)
              : // 'newest' and 'recent' both mean latest created first.
                desc(works.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(works).where(where),
      db
        .select()
        .from(works)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(
      rows.map((row) => ({
        ...row,
        rating: isPublic ? null : row.rating,
        country: row.originCountry,
      })),
      totalRows[0]?.value ?? 0,
      page,
      limit,
    );
  });

  app.get('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    return {
      ...work,
      // Mode publik: rating personal disembunyikan (P1-5), seperti
      // galeri wiki (routes/wiki.ts) yang mengirim rating: null.
      rating: config.pflMode === 'public' ? null : work.rating,
      country: work.originCountry,
      tags: await findWorkTags(id),
      genres: await findWorkGenres(id),
    };
  });

  // Laporan kelengkapan karya (aturan-upload.md): butir WAJIB yang
  // belum terpenuhi + peringatan yang tercatat eksplisit. GET publik
  // (prefix /api/works lolos guard publik) — isinya data wiki biasa.
  app.get('/api/works/:id/completeness', async (request, reply) => {
    const { id } = request.params as { id: string };
    const report = await getWorkCompleteness(id);
    if (report === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    if (config.pflMode === 'public') {
      // P1-E1/P1-11: catatan mark privat (markId + note) dan path storage
      // internal tidak boleh keluar di mode publik. scrubCompleteness-
      // ReportForPublic mengganti SEMUA pesan `*-file-missing` dengan
      // pesan generik tanpa path + menghapus pola path storage di pesan
      // mana pun — bukan hanya cover. Kode/pesan butirnya tetap tampil.
      const scrubbed = scrubCompletenessReportForPublic(report);
      return {
        ...scrubbed,
        accepted: scrubbed.accepted.map((issue) => {
          const { markId: _markId, note: _note, ...rest } = issue;
          return rest;
        }),
      };
    }
    return report;
  });

  // Characters of one work, with their role in that work — the data
  // behind the per-work wiki tab (grouped Main / Supporting / NPC).
  // Ordered main first, then supporting, then npc, then by name. A NULL
  // role (legacy row) is reported as 'supporting', the default.
  app.get('/api/works/:id/characters', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select({
        id: characterAppearances.id,
        characterId: characterAppearances.characterId,
        name: characters.name,
        portraitPath: characters.portraitPath,
        role: characterAppearances.role,
        firstAppearance: characterAppearances.firstAppearance,
      })
      .from(characterAppearances)
      .innerJoin(characters, eq(characterAppearances.characterId, characters.id))
      .where(eq(characterAppearances.workId, id));
    const roleOrder: Record<string, number> = {
      main: 0,
      supporting: 1,
      npc: 2,
    };
    // Preferensi stills tab Wiki: still pertama tiap karakter dari
    // galeri (satu query untuk semua karakter, bukan N+1) — null
    // bila karakter itu tidak punya galeri.
    const firstGalleryImages = await findFirstGalleryImages(rows.map((row) => row.characterId));
    return rows
      .map((row) => ({
        ...row,
        role: row.role ?? 'supporting',
        firstGalleryImagePath: firstGalleryImages.get(row.characterId) ?? null,
      }))
      .sort(
        (a, b) =>
          (roleOrder[a.role] ?? 1) - (roleOrder[b.role] ?? 1) || a.name.localeCompare(b.name),
      );
  });

  app.post('/api/works', async (request, reply) => {
    const parsed = workInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: WorkInput = parsed.data;
    const originCountry = data.originCountry ?? data.country ?? null;
    if (requiresOriginCountry(data.mediaType) && !isOriginCountry(originCountry)) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `originCountry wajib diisi untuk ${data.mediaType} (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
      );
      return;
    }
    const now = Date.now();
    const id = randomUUID();

    db.transaction((tx) => {
      tx.insert(works)
        .values({
          id,
          title: data.title,
          originalTitle: data.originalTitle ?? null,
          altTitles: data.altTitles ?? null,
          description: data.description ?? '',
          mediaType: data.mediaType,
          originCountry,
          status: data.status,
          releaseYear: data.releaseYear ?? null,
          author: data.author ?? '',
          artist: data.artist ?? '',
          studio: data.studio ?? '',
          publisher: data.publisher ?? '',
          rating: data.rating ?? null,
          totalChapter: data.totalChapter ?? null,
          totalEpisode: data.totalEpisode ?? null,
          totalVolume: data.totalVolume ?? null,
          totalSeason: data.totalSeason ?? null,
          totalPage: data.totalPage ?? null,
          coverPath: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      // Link rows must be inserted AFTER the works row exists, otherwise
      // the work_id foreign key fails.
      if (data.genres !== undefined) {
        replaceWorkGenres(tx, id, data.genres, now);
      }
      if (data.tags !== undefined) {
        replaceWorkTags(tx, id, data.tags, now);
      }
    });

    const created = await findWork(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'work was not created');
      return;
    }
    // Gate Selesai (v1.8.16, P0-1): karya baru tidak boleh lahir
    // langsung `completed` — gate dibaca dari state DB sesudah
    // insert supaya daftar kekurangannya akurat (genre dari body
    // ikut terhitung). Bila gagal, karya yang barusan dibuat
    // dihapus lagi supaya 422 benar-benar tidak mengubah state.
    if (data.status === 'completed') {
      const incomplete = await getIncompleteReport(id);
      if (incomplete !== null) {
        db.transaction((tx) => {
          tx.delete(workTags).where(eq(workTags.workId, id)).run();
          tx.delete(workGenres).where(eq(workGenres.workId, id)).run();
          tx.delete(works).where(eq(works.id, id)).run();
        });
        sendIncompleteWork(reply, incomplete);
        return;
      }
      await markWorkCompleted(id);
    }
    await logEntityChange({
      action: 'create',
      entityType: 'work',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    if (created.rating !== null) {
      await logRatingChange({
        workId: id,
        kind: 'personal',
        source: null,
        oldValue: null,
        newValue: created.rating,
        scale: 100,
        actor: 'pengguna',
      });
    }
    return reply.status(201).send({
      ...created,
      country: created.originCountry,
      tags: await findWorkTags(id),
      genres: await findWorkGenres(id),
    });
  });

  // Tandai karya selesai (aturan-upload.md): karya baru boleh dibuat
  // sebagai draf lewat POST /api/works, tapi baru boleh dinyatakan
  // selesai setelah lolos SEMUA butir WAJIB. Yang belum lengkap
  // DITOLAK 422 INCOMPLETE_WORK dengan daftar kekurangan yang persis
  // (bukan sekadar "belum lengkap") — pemanggil tahu apa saja yang
  // harus dilengkapi. Peringatan (warnings) dicatat tapi tidak
  // memblokir. Karya yang lolos dicatat di activity log.
  //
  // P1-1: endpoint ini dulu HANYA mencatat log + mengembalikan laporan
  // tanpa mengubah state apa pun — karya "Selesai" hanya bisa diatur
  // lewat PATCH /api/progress yang tidak mengecek gate. Sekarang gate
  // yang lolos BENAR-BENAR menandai Selesai lewat jalur sync yang sama
  // (progress -> works): baris progress dibuat/dinaikkan ke completed,
  // lalu works.status ikut.
  app.post('/api/works/:id/complete', async (request, reply) => {
    const { id } = request.params as { id: string };
    const report = await getWorkCompleteness(id);
    if (report === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    if (report.missing.length > 0) {
      sendIncompleteWork(reply, report);
      return;
    }
    // Penanda Selesai resmi: gate + buat/naikkan baris progress +
    // sync works.status, semua lewat satu helper (v1.8.16).
    await markWorkCompleted(id);
    await logActivity('work.complete', 'work', id, {
      title: report.title,
      mediaType: report.mediaType,
      warnings: report.warnings.length,
      accepted: report.accepted.length,
    });
    return report;
  });

  // Tanda "sudah dicari, tidak ketemu" (aturan-upload.md §7): jalan
  // lolos eksplisit PER BUTIR untuk kekurangan yang memang hasil
  // pencarian eksternal (sosmed + foto). Satu POST = satu butir
  // (code + subjectId) — TIDAK ada tombol "lewati semua". Tanda hanya
  // bisa dibuat untuk butir yang (a) kodenya ada di MARKABLE_CODES dan
  // (b) saat ini benar-benar ada di laporan `missing` karya itu —
  // jadi tidak bisa menandai butir yang tidak ada / yang datanya
  // dipegang penambah karya sendiri. Butir yang ditandai tetap tampil
  // di laporan sebagai `accepted` (lengkap dengan note), bukan hilang.
  // Idempotent: menandai butir yang sama lagi mengembalikan tanda yang
  // sudah ada (200).
  const completenessMarkSchema = z.object({
    code: z.string().min(1),
    subjectId: z.string().min(1).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
  });
  app.post('/api/works/:id/completeness/marks', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = completenessMarkSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { code, subjectId, note } = parsed.data;
    if (!isMarkableCode(code)) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `code ${code} tidak bisa ditandai sudah-dicari-tidak-ketemu — ` +
          `hanya butir hasil pencarian eksternal yang bisa ditandai: ${[...MARKABLE_CODES].join(', ')}`,
      );
      return;
    }
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const subject = subjectId ?? null;
    // Idempotent: menandai butir yang sama lagi mengembalikan tanda
    // yang sudah ada (200) — dicek DULU, sebelum pemeriksaan
    // kekurangan, karena butir yang sudah ditandai tidak lagi muncul
    // di daftar `missing` laporan.
    const existingRows = await db
      .select()
      .from(workCompletenessMarks)
      .where(
        and(
          eq(workCompletenessMarks.workId, id),
          eq(workCompletenessMarks.code, code),
          subject === null
            ? sql`${workCompletenessMarks.subjectId} IS NULL`
            : eq(workCompletenessMarks.subjectId, subject),
        ),
      )
      .limit(1);
    if (existingRows[0] !== undefined) {
      return existingRows[0];
    }
    const report = await getWorkCompleteness(id);
    if (report === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const issue = report.missing.find(
      (item) => item.code === code && (item.subjectId ?? null) === subject,
    );
    if (issue === undefined) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `tidak ada kekurangan ${code} yang belum terpenuhi untuk karya ini saat ini`,
      );
      return;
    }
    const now = Date.now();
    const markId = randomUUID();
    await db.insert(workCompletenessMarks).values({
      id: markId,
      workId: id,
      code,
      subjectId: subject,
      subjectName: issue.subjectName ?? null,
      note: note ?? null,
      createdAt: now,
      updatedAt: now,
    });
    // Tanda tercatat di activity log (P1-3): penghapusan/refresh tanda
    // "sudah dicari" tidak boleh diam-diam — log menyimpan markId,
    // code, subject, dan note supaya jejaknya bisa ditelusuri.
    await logActivity('completeness.mark.create', 'work', id, {
      markId,
      code,
      subjectId: subject,
      subjectName: issue.subjectName ?? null,
      note: note ?? null,
    });
    const created = await db
      .select()
      .from(workCompletenessMarks)
      .where(eq(workCompletenessMarks.id, markId))
      .limit(1);
    return reply.status(201).send(created[0]);
  });

  // Daftar semua tanda sudah-dicari-tidak-ketemu untuk satu karya,
  // lengkap dengan flag `active` (butirnya masih kosong saat ini) —
  // tanda yang butirnya sudah terisi (basi) tidak berpengaruh apa-apa
  // dan bisa dihapus lewat DELETE di bawah.
  app.get('/api/works/:id/completeness/marks', async (request, reply) => {
    const { id } = request.params as { id: string };
    const report = await getWorkCompleteness(id);
    if (report === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(workCompletenessMarks)
      .where(eq(workCompletenessMarks.workId, id))
      .orderBy(asc(workCompletenessMarks.createdAt));
    const activeKeys = new Set(report.accepted.map((item) => item.markId));
    return {
      items: rows.map((row) => ({ ...row, active: activeKeys.has(row.id) })),
    };
  });

  // Hapus satu tanda (mis. datanya akhirnya ketemu dan terisi, atau
  // tanda dibuat keliru). Butirnya kembali memblokir penanda selesai
  // selama masih kosong.
  app.delete('/api/works/:id/completeness/marks/:markId', async (request, reply) => {
    const { id, markId } = request.params as { id: string; markId: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(workCompletenessMarks)
      .where(and(eq(workCompletenessMarks.workId, id), eq(workCompletenessMarks.id, markId)))
      .limit(1);
    if (rows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `mark ${markId} not found`);
      return;
    }
    const mark = rows[0];
    await db.delete(workCompletenessMarks).where(eq(workCompletenessMarks.id, markId));
    // Dicatat (P1-3): pencabutan tanda mengembalikan blokir butirnya,
    // jadi harus ada jejaknya — siapa pun tidak bisa diam-diam
    // menghapus "sudah dicari" lalu menandai karya selesai.
    await logActivity('completeness.mark.delete', 'work', id, {
      markId,
      code: mark.code,
      subjectId: mark.subjectId,
      subjectName: mark.subjectName,
      note: mark.note,
    });
    return { ok: true };
  });

  // Refresh note satu tanda (P1-4): jalur resmi pengganti tulis
  // langsung DB — mis. pencarian lanjutan untuk pemeran yang sama.
  // Hanya note yang berubah (code/subject tidak bisa diganti lewat
  // sini); updatedAt ikut naik dan refresh-nya dicatat di activity
  // log dengan note lama + baru.
  const completenessMarkPatchSchema = z.object({
    note: z.string().max(500),
  });
  app.patch('/api/works/:id/completeness/marks/:markId', async (request, reply) => {
    const { id, markId } = request.params as { id: string; markId: string };
    const parsed = completenessMarkPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(workCompletenessMarks)
      .where(and(eq(workCompletenessMarks.workId, id), eq(workCompletenessMarks.id, markId)))
      .limit(1);
    if (rows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `mark ${markId} not found`);
      return;
    }
    const mark = rows[0];
    const now = Date.now();
    await db
      .update(workCompletenessMarks)
      .set({ note: parsed.data.note, updatedAt: now })
      .where(eq(workCompletenessMarks.id, markId));
    await logActivity('completeness.mark.update', 'work', id, {
      markId,
      code: mark.code,
      subjectId: mark.subjectId,
      subjectName: mark.subjectName,
      oldNote: mark.note,
      note: parsed.data.note,
    });
    const updated = await db
      .select()
      .from(workCompletenessMarks)
      .where(eq(workCompletenessMarks.id, markId))
      .limit(1);
    return updated[0];
  });

  app.patch('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = workPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findWork(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const data = parsed.data;
    // Negara asal wajib untuk drama/series pada keadaan akhir PATCH:
    // mengubah tipe jadi drama/series tanpa negara ditolak, dan
    // drama/series lama yang belum bernegara harus diisi saat diedit.
    const effectiveMediaType = data.mediaType ?? existing.mediaType;
    const patchOriginCountry = data.originCountry !== undefined ? data.originCountry : data.country;
    const effectiveOriginCountry =
      patchOriginCountry !== undefined ? patchOriginCountry : existing.originCountry;
    if (requiresOriginCountry(effectiveMediaType) && !isOriginCountry(effectiveOriginCountry)) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `originCountry wajib diisi untuk ${effectiveMediaType} (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
      );
      return;
    }
    // Gate Selesai (v1.8.16, P0-1): ubah status ke `completed` lewat
    // form edit HANYA bila karya lolos kelengkapan — sama seperti
    // PATCH /api/progress dan POST /complete. Dicek pada state saat
    // ini (konsisten dengan pola progress.ts); bila edit ini sekaligus
    // melengkapi kekurangan terakhir, simpan dulu lalu tandai Selesai.
    if (data.status === 'completed' && existing.status !== 'completed') {
      const incomplete = await getIncompleteReport(id);
      if (incomplete !== null) {
        sendIncompleteWork(reply, incomplete);
        return;
      }
    }
    const now = Date.now();

    const patch: Partial<NewWork> = { updatedAt: now };
    if (data.title !== undefined) patch.title = data.title;
    if (data.originalTitle !== undefined) {
      patch.originalTitle = data.originalTitle;
    }
    if (data.altTitles !== undefined) {
      patch.altTitles = data.altTitles;
    }
    if (data.description !== undefined) patch.description = data.description;
    if (data.mediaType !== undefined) patch.mediaType = data.mediaType;
    if (patchOriginCountry !== undefined) patch.originCountry = patchOriginCountry;
    if (data.status !== undefined) patch.status = data.status;
    if (data.releaseYear !== undefined) patch.releaseYear = data.releaseYear;
    if (data.author !== undefined) patch.author = data.author;
    if (data.artist !== undefined) patch.artist = data.artist;
    if (data.studio !== undefined) patch.studio = data.studio;
    if (data.publisher !== undefined) patch.publisher = data.publisher;
    if (data.rating !== undefined) patch.rating = data.rating;
    if (data.totalChapter !== undefined) {
      patch.totalChapter = data.totalChapter;
    }
    if (data.totalEpisode !== undefined) {
      patch.totalEpisode = data.totalEpisode;
    }
    if (data.totalVolume !== undefined) {
      patch.totalVolume = data.totalVolume;
    }
    if (data.totalSeason !== undefined) {
      patch.totalSeason = data.totalSeason;
    }
    if (data.totalPage !== undefined) {
      patch.totalPage = data.totalPage;
    }
    if (data.coverPath !== undefined) patch.coverPath = data.coverPath;

    db.transaction((tx) => {
      if (data.genres !== undefined) {
        replaceWorkGenres(tx, id, data.genres, now);
      }
      tx.update(works).set(patch).where(eq(works.id, id)).run();
      if (data.tags !== undefined) {
        replaceWorkTags(tx, id, data.tags, now);
      }
    });

    const updated = await findWork(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'work was not updated');
      return;
    }
    // Satu sumber kebenaran status (v1.7.9): progress ikut edit karya.
    // Bila menuju `completed`, baris progress harus DIBUAT bila belum
    // ada (v1.8.16, P0-1) — sync lama hanya UPDATE baris yang sudah
    // ada, sehingga bypass lama meninggalkan karya Selesai tanpa
    // baris progress sama sekali.
    if (data.status !== undefined) {
      if (data.status === 'completed') {
        const done = await markWorkCompleted(id);
        if (!done.ok) {
          // Seharusnya tidak terjadi (gate sudah dicek di atas);
          // bila state berubah di tengah jalan, kembalikan status
          // karya ke semula daripada meninggalkan Selesai tanpa gate.
          await db.update(works).set({ status: existing.status }).where(eq(works.id, id));
          sendIncompleteWork(reply, done.report);
          return;
        }
      } else {
        await syncProgressStatusFromWork(id, data.status);
      }
    }
    // Menu Log (v1.7.6): catat edit dengan detail field lama -> baru.
    await logEntityChange({
      action: 'update',
      entityType: 'work',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    // Log rating (v1.7.6): rating personal berubah -> riwayat.
    if (existing.rating !== updated.rating) {
      await logRatingChange({
        workId: id,
        kind: 'personal',
        source: null,
        oldValue: existing.rating,
        newValue: updated.rating,
        scale: 100,
        actor: 'pengguna',
      });
    }
    return {
      ...updated,
      country: updated.originCountry,
      tags: await findWorkTags(id),
      genres: await findWorkGenres(id),
    };
  });

  // Dampak hapus karya (P1-6): angka nyata untuk dialog konfirmasi —
  // berapa karakter yang jadi tanpa karya, berapa lampiran + cover
  // yang ikut terhapus.
  app.get('/api/works/:id/delete-impact', async (request, reply) => {
    const { id } = request.params as { id: string };
    const impact = await getWorkDeleteImpact(id);
    if (impact === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    return impact;
  });

  app.delete('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findWork(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    // Kumpulkan + hapus baris lampiran milik karya SEBELUM karya
    // dihapus (polimorfik, tanpa FK — tidak ikut cascade). Karakter
    // karya ini TIDAK dihapus: FK `set null` mengubah mereka jadi
    // karakter tanpa karya; portrait/galeri/lampiran mereka tetap
    // milik mereka (lihat lib/delete-impact.ts).
    const attachmentPaths = await deleteEntityAttachmentRows('work', id);
    db.transaction((tx) => {
      tx.delete(workTags).where(eq(workTags.workId, id)).run();
      tx.delete(workGenres).where(eq(workGenres.workId, id)).run();
      // Link baca milik karya (polimorfik, tanpa FK — seperti
      // lampiran, tidak ikut cascade).
      tx.delete(externalReferences)
        .where(and(eq(externalReferences.entityType, 'works'), eq(externalReferences.entityId, id)))
        .run();
      tx.delete(works).where(eq(works.id, id)).run();
    });
    // File ikut terhapus sesudah DB sukses: cover + file lampiran.
    // File yang sudah hilang tidak menggagalkan hapus (P1-6).
    removeStoredFiles([existing.coverPath, ...attachmentPaths]);
    await logEntityChange({
      action: 'delete',
      entityType: 'work',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Link baca (external_references) -----------------------------------
  // GET/POST/DELETE /api/works/:id/references[/:refId] (v1.7.6).
  // Link baca karya: dari Arsip (Refresh/resolve) atau diketik user.
  // Link user tidak pernah ditimpa/dihapus otomatis — hanya user yang
  // menghapus lewat endpoint ini. Privat: GET menolak di mode publik
  // (prefix /api/works lolos guard publik), mutasi sudah 404 oleh
  // guard global. POST idempoten per URL: URL yang sudah ada
  // dikembalikan apa adanya (200), bukan duplikat.
  app.get('/api/works/:id/references', async (request, reply) => {
    if (config.pflMode === 'public') {
      sendError(reply, 404, 'NOT_FOUND', 'not found');
      return;
    }
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const items = await db
      .select()
      .from(externalReferences)
      .where(and(eq(externalReferences.entityType, 'works'), eq(externalReferences.entityId, id)))
      .orderBy(asc(externalReferences.createdAt));
    return { items };
  });

  app.post('/api/works/:id/references', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const parsed = z
      .object({ label: z.string().min(1).max(120), url: z.string().url() })
      .safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(parsed.data.url);
    } catch {
      sendError(reply, 400, 'VALIDATION_ERROR', 'url tidak valid');
      return;
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      sendError(reply, 400, 'VALIDATION_ERROR', 'url harus http(s)');
      return;
    }
    const existing = await db
      .select()
      .from(externalReferences)
      .where(
        and(
          eq(externalReferences.entityType, 'works'),
          eq(externalReferences.entityId, id),
          eq(externalReferences.url, parsed.data.url),
        ),
      )
      .limit(1);
    if (existing[0] !== undefined) {
      return existing[0];
    }
    const now = Date.now();
    const refId = randomUUID();
    await db.insert(externalReferences).values({
      id: refId,
      entityType: 'works',
      entityId: id,
      label: parsed.data.label,
      url: parsed.data.url,
      createdAt: now,
      updatedAt: now,
    });
    await logActivity('update', 'work', id, {
      actor: 'pengguna',
      title: work.title,
      changes: [{ field: 'link baca', old: null, new: `${parsed.data.label}: ${parsed.data.url}` }],
    });
    const created = await db
      .select()
      .from(externalReferences)
      .where(eq(externalReferences.id, refId))
      .limit(1);
    return reply.status(201).send(created[0]);
  });

  app.delete('/api/works/:id/references/:refId', async (request, reply) => {
    const { id, refId } = request.params as { id: string; refId: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(externalReferences)
      .where(
        and(
          eq(externalReferences.id, refId),
          eq(externalReferences.entityType, 'works'),
          eq(externalReferences.entityId, id),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `reference ${refId} not found`);
      return;
    }
    await db.delete(externalReferences).where(eq(externalReferences.id, refId));
    await logActivity('update', 'work', id, {
      actor: 'pengguna',
      title: work.title,
      changes: [{ field: 'link baca', old: `${row.label}: ${row.url}`, new: null }],
    });
    return { ok: true };
  });

  app.get('/api/tags', async () => {
    const rows = await db
      .select({
        id: tags.id,
        name: tags.name,
        worksCount: count(workTags.id),
      })
      .from(tags)
      .leftJoin(workTags, eq(workTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(tags.name);
    return rows;
  });

  app.get('/api/genres', async () => {
    const rows = await db
      .select({
        id: genres.id,
        name: genres.name,
        worksCount: count(workGenres.id),
      })
      .from(genres)
      .leftJoin(workGenres, eq(workGenres.genreId, genres.id))
      .groupBy(genres.id)
      .orderBy(genres.name);
    return rows;
  });

  app.post('/api/works/:id/cover', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }

    let file: Awaited<ReturnType<typeof request.file>>;
    try {
      file = await request.file();
    } catch (err) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'statusCode' in err &&
        typeof err.statusCode === 'number'
          ? err.statusCode
          : 400;
      sendError(
        reply,
        status,
        status === 413 ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        'could not read multipart upload',
      );
      return;
    }
    if (file === undefined) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'cover file is required');
      return;
    }
    if (!ALLOWED_COVER_MIME_TYPES.has(file.mimetype)) {
      sendError(
        reply,
        400,
        'INVALID_FILE_TYPE',
        `cover must be image/jpeg, image/png or image/webp (got ${file.mimetype})`,
      );
      return;
    }

    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch (err) {
      const isTooLarge =
        typeof err === 'object' &&
        err !== null &&
        (('statusCode' in err && err.statusCode === 413) ||
          ('code' in err && err.code === 'FST_REQ_FILE_TOO_LARGE'));
      sendError(
        reply,
        isTooLarge ? 413 : 400,
        isTooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        isTooLarge
          ? `cover exceeds the ${config.maxUploadBytes} byte limit`
          : 'could not read uploaded cover',
      );
      return;
    }

    // Validation + persistence live in lib/storage.ts (shared with the
    // import routes); the MIME check above keeps the error identical
    // to the pre-refactor behaviour for a wrong file type.
    let coverPath: string;
    try {
      coverPath = saveCoverBuffer(buffer, file.mimetype, file.filename);
    } catch (err) {
      if (err instanceof CoverError) {
        sendError(reply, err.status, err.code, err.message);
        return;
      }
      sendError(reply, 500, 'INTERNAL_ERROR', 'could not save cover');
      return;
    }

    await db.update(works).set({ coverPath, updatedAt: Date.now() }).where(eq(works.id, id));
    return { coverPath };
  });
}
