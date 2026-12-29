import { randomUUID } from 'node:crypto';
import { and, asc, avg, count, desc, eq, sql, sum } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  goals,
  progressHistory,
  readingProgress,
  works,
  type Goal,
  type NewGoal,
  type NewProgressHistory,
  type NewReadingProgress,
  type ReadingProgress,
} from '../db/schema.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { getWorkCompleteness, type CompletenessReport } from '../lib/completeness.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';
import { syncWorkStatusFromProgress } from '../lib/work-status.js';

// ---------------------------------------------------------------------------
// Reading Progress API (Phase 5)
// ---------------------------------------------------------------------------
// One row per work: reading_progress.work_id is UNIQUE in the schema, so a
// work can only ever have one active progress row. POST with a workId that
// already has a row is answered 409 CONFLICT (via the unique constraint,
// like wiki.ts does for one-page-per-work).
//
// Status vocabulary — taken from the Phase 1 schema comment, NOT invented:
//   planned | reading | watching | completed | paused | dropped | on_hold
// The seed (seed-data.json) uses only three of them: reading (2 rows),
// completed (3) and planned (6). There is NO watching / paused / dropped /
// on_hold row in the seed, so filtering by those returns an empty list on
// a fresh seed until a user creates one via POST/PATCH.
//
// GET /api/progress/work/:workId returns 404 NOT_FOUND when the work has
// no progress row yet (instead of a null body), consistent with every
// other GET-by-id endpoint in this API: a missing row is a 404, and the
// client creates it with POST /api/progress.
//
// Rating uses the same 0-100 integer scale as works.rating (Phase 2
// convention); chapter/episode/volume/season counters are integers >= 0.

const progressStatusSchema = z.enum([
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
]);

const ALL_STATUSES = [
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
] as const;

const listQuerySchema = z.object({
  workId: z.string().optional(),
  status: progressStatusSchema.optional(),
  sort: z.enum(['newest', 'oldest']).optional(),
});

const progressInputSchema = z.object({
  workId: z.string().min(1),
  status: progressStatusSchema.optional(),
  currentChapter: z.number().int().min(0).nullable().optional(),
  currentEpisode: z.number().int().min(0).nullable().optional(),
  currentVolume: z.number().int().min(0).nullable().optional(),
  currentSeason: z.number().int().min(0).nullable().optional(),
  currentPage: z.number().int().min(0).nullable().optional(),
  startedAt: z.number().int().nullable().optional(),
  completedAt: z.number().int().nullable().optional(),
  rating: z.number().int().min(0).max(100).nullable().optional(),
  notes: z.string().nullable().optional(),
});

// workId is immutable: a progress row belongs to one work forever, so
// PATCH never accepts it (omitted here; a workId in a PATCH body is
// ignored, not applied).
const progressPatchSchema = progressInputSchema.omit({ workId: true }).partial();

type ProgressInput = z.infer<typeof progressInputSchema>;

// Progress % for one progress row, derived from the work's known totals
// (migration 0009). First available current/total pair wins, in
// chapter → episode → volume → season order — a novel is measured in
// chapters, a drama in episodes, and a row rarely has two counters at
// once. Returns null when the work has no total for any counter the row
// tracks, or when the total is 0 (division by zero). Rounded to 1
// decimal so 33.333… does not leak raw floats. The UI computes the same
// number from the work totals; this field just saves it the join.
function progressPercent(
  progress: ReadingProgress,
  work:
    | {
        totalChapter: number | null;
        totalEpisode: number | null;
        totalVolume: number | null;
        totalSeason: number | null;
        totalPage: number | null;
      }
    | undefined,
): number | null {
  if (work === undefined) return null;
  const pairs: [number | null, number | null][] = [
    [progress.currentChapter, work.totalChapter],
    [progress.currentEpisode, work.totalEpisode],
    [progress.currentVolume, work.totalVolume],
    [progress.currentSeason, work.totalSeason],
    [progress.currentPage, work.totalPage],
  ];
  for (const [current, total] of pairs) {
    if (current !== null && total !== null && total > 0) {
      return Math.round((current / total) * 1000) / 10;
    }
  }
  return null;
}

// --- Goals ---------------------------------------------------------------

const goalKindSchema = z.enum([
  'chapters_per_week',
  'episodes_per_week',
  'works_per_month',
  'custom',
]);

const goalInputSchema = z.object({
  kind: goalKindSchema,
  targetValue: z.number().int().positive(),
  period: z.enum(['week', 'month']).optional(),
  workId: z.string().nullable().optional(),
});

type GoalInput = z.infer<typeof goalInputSchema>;

// --- Progress history ----------------------------------------------------
// Append-only snapshot of a progress row after a change. Written on POST
// (initial snapshot) and on PATCH when chapter/episode/volume/season/
// status actually changes; a PATCH that changes nothing writes nothing.

async function writeHistoryRow(
  progress: ReadingProgress,
  note: string | null = null,
): Promise<void> {
  const values: NewProgressHistory = {
    id: randomUUID(),
    progressId: progress.id,
    chapter: progress.currentChapter ?? null,
    episode: progress.currentEpisode ?? null,
    volume: progress.currentVolume ?? null,
    season: progress.currentSeason ?? null,
    page: progress.currentPage ?? null,
    status: progress.status,
    note,
    createdAt: Date.now(),
  };
  await db.insert(progressHistory).values(values);
}

async function findGoal(id: string): Promise<Goal | undefined> {
  const rows = await db.select().from(goals).where(eq(goals.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findProgress(id: string): Promise<ReadingProgress | undefined> {
  const rows = await db.select().from(readingProgress).where(eq(readingProgress.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findProgressByWork(workId: string): Promise<ReadingProgress | undefined> {
  const rows = await db
    .select()
    .from(readingProgress)
    .where(eq(readingProgress.workId, workId))
    .limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

// --- Gate + lock Selesai (P1-1/P1-2) --------------------------------------
// Transisi menuju `completed` (POST maupun PATCH) hanya boleh bila karya
// lolos getWorkCompleteness — bentuk 422-nya sama persis dengan
// POST /api/works/:id/complete supaya pemanggil dapat daftar kekurangan
// yang sama. Baris yang sudah `completed` TERKUNCI posisinya: chapter /
// episode / volume / season / page tidak boleh diubah lagi (jalan keluar
// tetap ada — status boleh diubah kembali ke reading/watching/dll).
// Rating, catatan, dan timestamp boleh diubah saat completed.

function sendIncompleteWork(reply: FastifyReply, report: CompletenessReport): void {
  const summary = report.missing.map((item) => item.message).join('; ');
  void reply.status(422).send({
    error: {
      code: 'INCOMPLETE_WORK',
      message: `karya belum lengkap (${report.missing.length} kekurangan): ${summary}`,
    },
    missing: report.missing,
    accepted: report.accepted,
    warnings: report.warnings,
  });
}

/** 422 bila karya belum lolos gate; false bila lolos (atau karya tak ada). */
async function rejectIfIncomplete(reply: FastifyReply, workId: string): Promise<boolean> {
  const report = await getWorkCompleteness(workId);
  if (report === null || report.missing.length === 0) return false;
  sendIncompleteWork(reply, report);
  return true;
}

export function progressRoutes(app: FastifyInstance): void {
  app.get('/api/progress', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { workId, status, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (workId !== undefined) {
      conditions.push(eq(readingProgress.workId, workId));
    }
    if (status !== undefined) {
      conditions.push(eq(readingProgress.status, status));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest' ? asc(readingProgress.updatedAt) : desc(readingProgress.updatedAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(readingProgress).where(where),
      db
        .select()
        .from(readingProgress)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  // Registered before /api/progress/:id so the static segment is never
  // shadowed by the param route (Fastify prefers static segments anyway;
  // the order makes the intent explicit).
  app.get('/api/progress/stats', async () => {
    const [totalRows, byStatusRows, chapterRows, episodeRows, ratingRows] = await Promise.all([
      db.select({ value: count() }).from(readingProgress),
      db
        .select({
          status: readingProgress.status,
          value: count(),
        })
        .from(readingProgress)
        .groupBy(readingProgress.status),
      db.select({ value: sum(readingProgress.currentChapter) }).from(readingProgress),
      db.select({ value: sum(readingProgress.currentEpisode) }).from(readingProgress),
      db
        .select({
          // count(column) counts non-NULL ratings only, and unlike a
          // raw sql`count(...)` it comes back as a number, not a
          // BigInt (which Fastify cannot JSON-serialize).
          ratedCount: count(readingProgress.rating),
          average: avg(readingProgress.rating),
        })
        .from(readingProgress),
    ]);

    // Every vocabulary status is present, even with 0 — the client can
    // render a full breakdown without guessing which keys exist.
    const byStatus: Record<string, number> = Object.fromEntries(
      ALL_STATUSES.map((status) => [status, 0]),
    );
    for (const row of byStatusRows) {
      byStatus[row.status] = row.value;
    }

    const ratingRow = ratingRows[0];
    const ratedCount = ratingRow?.ratedCount ?? 0;
    const rawAverage =
      ratingRow?.average === null || ratingRow?.average === undefined
        ? null
        : Number(ratingRow.average);

    return {
      totalTracked: totalRows[0]?.value ?? 0,
      byStatus,
      // sum() comes back as a string from node:sqlite, hence Number().
      totalChaptersRead: Number(chapterRows[0]?.value ?? 0),
      totalEpisodesWatched: Number(episodeRows[0]?.value ?? 0),
      ratedCount,
      // null when nothing has been rated yet (the seed rates nothing);
      // otherwise rounded to 1 decimal so 85.55 does not leak raw floats.
      averageRating: rawAverage === null ? null : Math.round(rawAverage * 10) / 10,
    };
  });

  app.get('/api/progress/work/:workId', async (request, reply) => {
    const { workId } = request.params as { workId: string };
    const row = await findProgressByWork(workId);
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `no reading progress for work ${workId}`);
      return;
    }
    const workRows = await db
      .select({
        totalChapter: works.totalChapter,
        totalEpisode: works.totalEpisode,
        totalVolume: works.totalVolume,
        totalSeason: works.totalSeason,
        totalPage: works.totalPage,
      })
      .from(works)
      .where(eq(works.id, workId))
      .limit(1);
    return { ...row, progressPercent: progressPercent(row, workRows[0]) };
  });

  // Global history (newest first) — used by the Tracker goals section to
  // compute this week/month's chapters and episodes. Static segment, so
  // it must be registered before /api/progress/:id.
  app.get('/api/progress/history', async (request) => {
    const query = request.query as {
      progressId?: string;
      since?: string;
      until?: string;
    };
    const { page, limit } = parsePagination(request.query);
    const conditions = [];
    if (query.progressId !== undefined) {
      conditions.push(eq(progressHistory.progressId, query.progressId));
    }
    const since = Number(query.since);
    if (Number.isFinite(since) && since > 0) {
      conditions.push(sql`${progressHistory.createdAt} >= ${Math.floor(since)}`);
    }
    const until = Number(query.until);
    if (Number.isFinite(until) && until > 0) {
      conditions.push(sql`${progressHistory.createdAt} <= ${Math.floor(until)}`);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(progressHistory).where(where),
      db
        .select()
        .from(progressHistory)
        .where(where)
        .orderBy(desc(progressHistory.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);
    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/progress/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await findProgress(id);
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `reading progress ${id} not found`);
      return;
    }
    return row;
  });

  app.get('/api/progress/:id/history', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findProgress(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `reading progress ${id} not found`);
      return;
    }
    const { page, limit } = parsePagination(request.query);
    const where = eq(progressHistory.progressId, id);
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(progressHistory).where(where),
      db
        .select()
        .from(progressHistory)
        .where(where)
        .orderBy(desc(progressHistory.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);
    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.post('/api/progress', async (request, reply) => {
    const parsed = progressInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: ProgressInput = parsed.data;

    // A progress row points at a real work; an unknown workId is a 404,
    // not a foreign-key 500.
    const workRows = await db
      .select({ id: works.id })
      .from(works)
      .where(eq(works.id, data.workId))
      .limit(1);
    if (workRows.length === 0) {
      sendError(reply, 404, 'NOT_FOUND', `work ${data.workId} not found`);
      return;
    }

    // Gate Selesai (P1-2): baris progress tidak boleh langsung dibuat
    // `completed` bila karya belum lolos kelengkapan.
    if (data.status === 'completed' && (await rejectIfIncomplete(reply, data.workId))) {
      return;
    }

    const now = Date.now();
    const id = randomUUID();
    const values: NewReadingProgress = {
      id,
      workId: data.workId,
      status: data.status ?? 'planned',
      currentChapter: data.currentChapter ?? null,
      currentEpisode: data.currentEpisode ?? null,
      currentVolume: data.currentVolume ?? null,
      currentSeason: data.currentSeason ?? null,
      currentPage: data.currentPage ?? null,
      startedAt: data.startedAt ?? null,
      completedAt: data.completedAt ?? null,
      rating: data.rating ?? null,
      notes: data.notes ?? null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await db.insert(readingProgress).values(values);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `reading progress already exists for work ${data.workId}`,
        );
        return;
      }
      throw err;
    }
    const created = await findProgress(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'reading progress was not created');
      return;
    }
    // Satu sumber kebenaran status (v1.7.9): works.status ikut.
    await syncWorkStatusFromProgress(data.workId, created.status);
    // Initial history snapshot so goals can measure from day one.
    await writeHistoryRow(created);
    return reply.status(201).send(created);
  });

  app.patch('/api/progress/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = progressPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findProgress(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `reading progress ${id} not found`);
      return;
    }
    const data = parsed.data;
    // Gate Selesai (P1-2): transisi menuju `completed` hanya bila karya
    // lolos kelengkapan. Keluar dari `completed` tetap diizinkan.
    if (
      data.status === 'completed' &&
      existing.status !== 'completed' &&
      (await rejectIfIncomplete(reply, existing.workId))
    ) {
      return;
    }
    // Lock Selesai (P1-2): posisi karya yang sudah `completed` tidak
    // boleh diubah lagi — ubah statusnya dulu bila memang belum tamat.
    const positionChangeRequested =
      (data.currentChapter !== undefined && data.currentChapter !== existing.currentChapter) ||
      (data.currentEpisode !== undefined && data.currentEpisode !== existing.currentEpisode) ||
      (data.currentVolume !== undefined && data.currentVolume !== existing.currentVolume) ||
      (data.currentSeason !== undefined && data.currentSeason !== existing.currentSeason) ||
      (data.currentPage !== undefined && data.currentPage !== existing.currentPage);
    if (existing.status === 'completed' && positionChangeRequested) {
      sendError(
        reply,
        422,
        'PROGRESS_LOCKED',
        'posisi karya yang sudah Selesai terkunci — ubah statusnya dulu bila karya ini belum tamat',
      );
      return;
    }
    const patch: Partial<NewReadingProgress> = { updatedAt: Date.now() };
    if (data.status !== undefined) patch.status = data.status;
    if (data.currentChapter !== undefined) {
      patch.currentChapter = data.currentChapter;
    }
    if (data.currentEpisode !== undefined) {
      patch.currentEpisode = data.currentEpisode;
    }
    if (data.currentVolume !== undefined) {
      patch.currentVolume = data.currentVolume;
    }
    if (data.currentSeason !== undefined) {
      patch.currentSeason = data.currentSeason;
    }
    if (data.currentPage !== undefined) {
      patch.currentPage = data.currentPage;
    }
    if (data.startedAt !== undefined) patch.startedAt = data.startedAt;
    if (data.completedAt !== undefined) patch.completedAt = data.completedAt;
    if (data.rating !== undefined) patch.rating = data.rating;
    if (data.notes !== undefined) patch.notes = data.notes;
    // History only when a tracked position/status actually changes —
    // rating/notes-only edits are not progress.
    const positionChanged =
      (data.status !== undefined && data.status !== existing.status) ||
      (data.currentChapter !== undefined && data.currentChapter !== existing.currentChapter) ||
      (data.currentEpisode !== undefined && data.currentEpisode !== existing.currentEpisode) ||
      (data.currentVolume !== undefined && data.currentVolume !== existing.currentVolume) ||
      (data.currentSeason !== undefined && data.currentSeason !== existing.currentSeason) ||
      (data.currentPage !== undefined && data.currentPage !== existing.currentPage);
    await db.update(readingProgress).set(patch).where(eq(readingProgress.id, id));
    const updated = await findProgress(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'reading progress was not updated');
      return;
    }
    if (data.status !== undefined) {
      await syncWorkStatusFromProgress(existing.workId, updated.status);
    }
    if (positionChanged) {
      await writeHistoryRow(updated);
    }
    return updated;
  });

  app.delete('/api/progress/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findProgress(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `reading progress ${id} not found`);
      return;
    }
    await db.delete(readingProgress).where(eq(readingProgress.id, id));
    // Satu sumber kebenaran status (v1.8.16, P1-3): baris progress
    // adalah satu-satunya baris per karya — sesudah dihapus karya
    // tidak lagi di-track, jadi works.status kembali ke `planned`.
    // Tanpa ini, hapus baris `completed` meninggalkan karya Selesai
    // tanpa baris progress (divergensi kelas C-BARU-1).
    await syncWorkStatusFromProgress(existing.workId, 'planned');
    return reply.status(204).send();
  });

  // --- Goals (simple targets, no streaks / gamification) ----------------

  app.get('/api/goals', async () => {
    const rows = await db.select().from(goals).orderBy(desc(goals.createdAt));
    return rows;
  });

  app.post('/api/goals', async (request, reply) => {
    const parsed = goalInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: GoalInput = parsed.data;
    if (data.workId !== undefined && data.workId !== null) {
      const workRows = await db
        .select({ id: works.id })
        .from(works)
        .where(eq(works.id, data.workId))
        .limit(1);
      if (workRows.length === 0) {
        sendError(reply, 404, 'NOT_FOUND', `work ${data.workId} not found`);
        return;
      }
    }
    const now = Date.now();
    const id = randomUUID();
    const values: NewGoal = {
      id,
      kind: data.kind,
      targetValue: data.targetValue,
      period: data.period ?? 'week',
      workId: data.workId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(goals).values(values);
    const created = await findGoal(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'goal was not created');
      return;
    }
    return reply.status(201).send(created);
  });

  app.delete('/api/goals/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findGoal(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `goal ${id} not found`);
      return;
    }
    await db.delete(goals).where(eq(goals.id, id));
    return reply.status(204).send();
  });
}
