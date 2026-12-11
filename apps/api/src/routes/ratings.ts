// Multi-sumber rating (v1.7.6).
//
//   GET    /api/ratings/external                      — SEMUA rating
//                                                       eksternal (agregat
//                                                       ringan halaman
//                                                       Ranking v1.8.0)
//   GET    /api/works/:id/ratings                     — rating personal +
//                                                       daftar rating eksternal
//   GET    /api/works/:id/ratings/history             — log rating karya
//   POST   /api/works/:id/ratings/refresh             — fetch ulang rating
//                                                       otomatis (TMDB/AniList/
//                                                       Jikan/MangaDex)
//   POST   /api/works/:id/ratings/manual              — tambah rating manual
//                                                       (Netflix/WeTV/MDL/
//                                                       Webtoon/lainnya)
//   PATCH  /api/works/:id/ratings/manual/:ratingId    — edit rating manual
//   DELETE /api/works/:id/ratings/manual/:ratingId    — hapus rating manual
//
// Rating personal TIDAK diubah di sini — tetap PATCH /api/works/:id
// (bintang 1–5 dikali 20 jadi works.rating 0–100). Rating otomatis
// READ-ONLY: PATCH/DELETE atas baris manual=0 dijawab 403, hanya
// berubah lewat fetch ulang. Netflix tidak terhubung API apa pun:
// rating diketik user + URL sumbernya wajib (keputusan user).
//
// Semua endpoint PRIVAT: mutasi sudah 404 di mode publik oleh guard
// global; GET di bawah /api/works lolos prefix publik, jadi handler
// menolak sendiri di mode publik (pola routes/health.ts).
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { ratingHistory, workExternalRatings, works } from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import {
  AUTO_RATING_SOURCES,
  logRatingChange,
  MANUAL_RATING_SOURCES,
  RATING_SOURCE_LABELS,
  refreshWorkRatings,
  type ManualRatingSource,
} from '../lib/ratings.js';

const manualRatingSchema = z.object({
  source: z.enum(MANUAL_RATING_SOURCES),
  value: z.number().min(0),
  scale: z.number().positive().max(1000),
  url: z.string().url(),
});

const manualRatingPatchSchema = z.object({
  value: z.number().min(0).optional(),
  scale: z.number().positive().max(1000).optional(),
  url: z.string().url().optional(),
});

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function findWork(id: string) {
  const rows = await db.select().from(works).where(eq(works.id, id)).limit(1);
  return rows[0];
}

async function listExternalRatings(workId: string) {
  return db
    .select()
    .from(workExternalRatings)
    .where(eq(workExternalRatings.workId, workId))
    .orderBy(workExternalRatings.source, workExternalRatings.createdAt);
}

export function ratingsRoutes(app: FastifyInstance): void {
  // Agregat rating eksternal semua karya (v1.8.0, halaman Ranking).
  // Sengaja di luar prefix /api/works: guard mode publik hanya
  // meloloskan GET prefix publik, jadi endpoint ini 404 di publik
  // tanpa cek tambahan. Library pribadi = ratusan baris, satu query.
  app.get('/api/ratings/external', async (request, reply) => {
    if (config.pflMode === 'public') {
      sendError(reply, 404, 'NOT_FOUND', 'not found');
      return;
    }
    const items = await db
      .select()
      .from(workExternalRatings)
      .orderBy(workExternalRatings.workId, workExternalRatings.source);
    return { items };
  });

  app.get('/api/works/:id/ratings', async (request, reply) => {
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
    return { personal: work.rating, external: await listExternalRatings(id) };
  });

  app.get('/api/works/:id/ratings/history', async (request, reply) => {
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
      .from(ratingHistory)
      .where(eq(ratingHistory.workId, id))
      .orderBy(desc(ratingHistory.createdAt), desc(ratingHistory.id))
      .limit(100);
    return { items };
  });

  app.post('/api/works/:id/ratings/refresh', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const results = await refreshWorkRatings(work);
    const changed = results.filter((result) => result.status === 'updated');
    if (changed.length > 0) {
      await logActivity('update', 'work', id, {
        actor: 'fetch',
        title: work.title,
        changes: changed.map((result) => ({
          field: `rating ${RATING_SOURCE_LABELS[result.source]}`,
          old: null,
          new: result.value === undefined ? null : `${result.value}/${result.scale ?? ''}`,
        })),
      });
    }
    return { results, external: await listExternalRatings(id) };
  });

  app.post('/api/works/:id/ratings/manual', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    // Sumber otomatis tidak boleh diketik manual — arahkan ke refresh.
    const rawSource = (request.body as { source?: unknown } | null)?.source;
    if (
      typeof rawSource === 'string' &&
      (AUTO_RATING_SOURCES as readonly string[]).includes(rawSource)
    ) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `rating ${RATING_SOURCE_LABELS[rawSource as keyof typeof RATING_SOURCE_LABELS]} otomatis — pakai tombol refresh, bukan form manual`,
      );
      return;
    }
    const parsed = manualRatingSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    if (!isHttpUrl(data.url)) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'url harus http(s) dan menunjuk sumber rating');
      return;
    }
    if (data.value > data.scale) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'nilai tidak boleh melebihi skala');
      return;
    }
    const existing = await db
      .select()
      .from(workExternalRatings)
      .where(
        and(
          eq(workExternalRatings.workId, id),
          eq(workExternalRatings.source, data.source),
          eq(workExternalRatings.url, data.url),
        ),
      )
      .limit(1);
    if (existing[0] !== undefined) {
      sendError(
        reply,
        409,
        'CONFLICT',
        'rating sumber + URL yang sama sudah ada untuk karya ini — edit yang sudah ada',
      );
      return;
    }
    const now = Date.now();
    const ratingId = randomUUID();
    await db.insert(workExternalRatings).values({
      id: ratingId,
      workId: id,
      source: data.source,
      value: data.value,
      scale: data.scale,
      url: data.url,
      manual: 1,
      fetchedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await logRatingChange({
      workId: id,
      kind: 'external',
      source: data.source,
      oldValue: null,
      newValue: data.value,
      scale: data.scale,
      actor: 'pengguna',
    });
    await logActivity('update', 'work', id, {
      actor: 'pengguna',
      title: work.title,
      changes: [
        {
          field: `rating ${RATING_SOURCE_LABELS[data.source as ManualRatingSource]} (manual)`,
          old: null,
          new: `${data.value}/${data.scale}`,
        },
      ],
    });
    const created = await db
      .select()
      .from(workExternalRatings)
      .where(eq(workExternalRatings.id, ratingId))
      .limit(1);
    return reply.status(201).send(created[0]);
  });

  app.patch('/api/works/:id/ratings/manual/:ratingId', async (request, reply) => {
    const { id, ratingId } = request.params as { id: string; ratingId: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(workExternalRatings)
      .where(and(eq(workExternalRatings.id, ratingId), eq(workExternalRatings.workId, id)))
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `rating ${ratingId} not found`);
      return;
    }
    if (row.manual === 0) {
      sendError(
        reply,
        403,
        'FORBIDDEN',
        'rating otomatis read-only — hanya berubah lewat fetch ulang (tombol refresh)',
      );
      return;
    }
    const parsed = manualRatingPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    const next = {
      value: data.value ?? row.value,
      scale: data.scale ?? row.scale,
      url: data.url ?? row.url,
    };
    if (!isHttpUrl(next.url)) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'url harus http(s) dan menunjuk sumber rating');
      return;
    }
    if (next.value > next.scale) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'nilai tidak boleh melebihi skala');
      return;
    }
    const now = Date.now();
    await db
      .update(workExternalRatings)
      .set({ ...next, fetchedAt: now, updatedAt: now })
      .where(eq(workExternalRatings.id, ratingId));
    if (next.value !== row.value || next.scale !== row.scale) {
      await logRatingChange({
        workId: id,
        kind: 'external',
        source: row.source,
        oldValue: row.value,
        newValue: next.value,
        scale: next.scale,
        actor: 'pengguna',
      });
      await logActivity('update', 'work', id, {
        actor: 'pengguna',
        title: work.title,
        changes: [
          {
            field: `rating ${RATING_SOURCE_LABELS[row.source as ManualRatingSource]} (manual)`,
            old: `${row.value}/${row.scale}`,
            new: `${next.value}/${next.scale}`,
          },
        ],
      });
    }
    const updated = await db
      .select()
      .from(workExternalRatings)
      .where(eq(workExternalRatings.id, ratingId))
      .limit(1);
    return updated[0];
  });

  app.delete('/api/works/:id/ratings/manual/:ratingId', async (request, reply) => {
    const { id, ratingId } = request.params as { id: string; ratingId: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(workExternalRatings)
      .where(and(eq(workExternalRatings.id, ratingId), eq(workExternalRatings.workId, id)))
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `rating ${ratingId} not found`);
      return;
    }
    if (row.manual === 0) {
      sendError(reply, 403, 'FORBIDDEN', 'rating otomatis read-only — tidak bisa dihapus manual');
      return;
    }
    await db.delete(workExternalRatings).where(eq(workExternalRatings.id, ratingId));
    await logRatingChange({
      workId: id,
      kind: 'external',
      source: row.source,
      oldValue: row.value,
      newValue: null,
      scale: row.scale,
      actor: 'pengguna',
    });
    await logActivity('update', 'work', id, {
      actor: 'pengguna',
      title: work.title,
      changes: [
        {
          field: `rating ${RATING_SOURCE_LABELS[row.source as ManualRatingSource]} (manual)`,
          old: `${row.value}/${row.scale}`,
          new: null,
        },
      ],
    });
    return { ok: true };
  });
}
