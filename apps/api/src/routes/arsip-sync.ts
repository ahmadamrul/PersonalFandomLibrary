import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  arsipSyncLinks,
  progressHistory,
  readingProgress,
  works,
  type NewArsipSyncLink,
  type NewProgressHistory,
  type NewReadingProgress,
  type ReadingProgress,
} from '../db/schema.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { normalizeImportTitle } from './imports.js';

// ---------------------------------------------------------------------------
// Arsip chapter sync — POST /api/sync/arsip/chapter,
// GET /api/sync/arsip/chapters.
// ---------------------------------------------------------------------------
// Chapter-only sync with Arsip Buku Gua (Flutter, offline-first:
// Drift/SQLite locally, Supabase cloud sync). The sync is initiated
// from the Arsip side while the phone is on Tailscale: Arsip pushes a
// chapter here, and pulls chapters from here. PFL never talks to
// Supabase — there is no Supabase code, env var, or SDK anywhere in
// this app — and it never calls out to Arsip either; it only serves
// these two endpoints. Outside Tailscale the Arsip app keeps working
// on its local DB + Supabase exactly as before, and the sync catches
// up next time the phone is on the Tailnet.
//
// Matching: a push names the work by workId/slug first, then by a
// previously stored arsipComicId link, then by normalized title
// (normalizeImportTitle from routes/imports.ts — the same key the
// Arsip import uses for duplicate detection). An unknown title is a
// 404 NO_MATCH; a work is NEVER created by a sync push — creating
// works stays a deliberate act in PFL or via the import flow.
//
// Last-write-wins: when the push carries updatedAt (ms epoch, the
// time the chapter changed in Arsip), a push whose updatedAt is not
// newer than the stored reading_progress.updatedAt is answered
// { applied: false, reason: 'stale' } and changes nothing. The stored
// updatedAt is the sender's timestamp when one is given (never the
// server clock), so the comparison stays meaningful across devices.
//
// works.latestChapter is deliberately NOT touched: it is the newest
// chapter a source reports, not personal reading progress. Only the
// reading_progress row (personal progress) moves, plus one
// progress_history snapshot when the chapter actually changes —
// the same pattern as routes/progress.ts.
//
// Private-only via the global guard (lib/mode-guard.ts): /api/sync/*
// is not in PUBLIC_GET_PREFIXES, so public mode 404s both endpoints
// and private mode with a password requires a session. No new guard
// is created here.

const pushBodySchema = z.object({
  arsipComicId: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  workId: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  currentChapter: z.number().int().min(0),
  updatedAt: z.number().int().min(0).optional(),
});

type PushBody = z.infer<typeof pushBodySchema>;

type WorkRef = { id: string; title: string; status: string };

async function findWorkById(id: string): Promise<WorkRef | undefined> {
  const rows = await db
    .select({ id: works.id, title: works.title, status: works.status })
    .from(works)
    .where(eq(works.id, id))
    .limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findWorkByNormalizedTitle(title: string): Promise<WorkRef | undefined> {
  const key = normalizeImportTitle(title);
  if (key === '') return undefined;
  const rows = await db
    .select({ id: works.id, title: works.title, status: works.status })
    .from(works);
  return rows.find((row) => normalizeImportTitle(row.title) === key);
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

// Append-only history snapshot after a progress change — the same
// shape as routes/progress.ts writeHistoryRow (no note: the sync is
// not user-typed progress).
async function writeHistoryRow(progress: ReadingProgress): Promise<void> {
  const values: NewProgressHistory = {
    id: randomUUID(),
    progressId: progress.id,
    chapter: progress.currentChapter ?? null,
    episode: progress.currentEpisode ?? null,
    volume: progress.currentVolume ?? null,
    season: progress.currentSeason ?? null,
    status: progress.status,
    note: null,
    createdAt: Date.now(),
  };
  await db.insert(progressHistory).values(values);
}

export function arsipSyncRoutes(app: FastifyInstance): void {
  app.post('/api/sync/arsip/chapter', async (request, reply) => {
    const parsed = pushBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: PushBody = parsed.data;
    if (
      data.workId === undefined &&
      data.slug === undefined &&
      data.arsipComicId === undefined &&
      data.title === undefined
    ) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'at least one of workId, slug, arsipComicId, title is required',
      );
      return;
    }

    // Resolution, in order: workId/slug, then the stored
    // arsipComicId link, then normalized title. First hit wins.
    let work: WorkRef | undefined;
    if (data.workId !== undefined) {
      work = await findWorkById(data.workId);
    }
    if (work === undefined && data.slug !== undefined) {
      work = await findWorkById(data.slug);
    }
    if (work === undefined && data.arsipComicId !== undefined) {
      const links = await db
        .select()
        .from(arsipSyncLinks)
        .where(eq(arsipSyncLinks.arsipComicId, data.arsipComicId))
        .limit(1);
      const link = links[0];
      if (link !== undefined) {
        work = await findWorkById(link.workId);
      }
    }
    if (work === undefined && data.title !== undefined) {
      work = await findWorkByNormalizedTitle(data.title);
    }
    if (work === undefined) {
      sendError(reply, 404, 'NO_MATCH', 'no work matches this Arsip comic (no work was created)');
      return;
    }

    // Link bookkeeping (only when an Arsip comic id was supplied).
    // A comic id already linked to a different work, or a work
    // already linked to a different comic id, is a real conflict —
    // never silently rewire a link.
    let linkedArsipComicId: string | null = null;
    if (data.arsipComicId !== undefined) {
      const [byComic, byWork] = await Promise.all([
        db
          .select()
          .from(arsipSyncLinks)
          .where(eq(arsipSyncLinks.arsipComicId, data.arsipComicId))
          .limit(1),
        db.select().from(arsipSyncLinks).where(eq(arsipSyncLinks.workId, work.id)).limit(1),
      ]);
      const comicLink = byComic[0];
      const workLink = byWork[0];
      if (comicLink !== undefined && comicLink.workId !== work.id) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `Arsip comic ${data.arsipComicId} is already linked to another work`,
        );
        return;
      }
      if (workLink !== undefined && workLink.arsipComicId !== data.arsipComicId) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `work ${work.id} is already linked to another Arsip comic`,
        );
        return;
      }
      linkedArsipComicId = comicLink?.arsipComicId ?? workLink?.arsipComicId ?? null;
    } else {
      const workLinks = await db
        .select()
        .from(arsipSyncLinks)
        .where(eq(arsipSyncLinks.workId, work.id))
        .limit(1);
      linkedArsipComicId = workLinks[0]?.arsipComicId ?? null;
    }

    const existing = await findProgressByWork(work.id);

    // Last-write-wins: a push that is not newer than what is stored
    // changes nothing — not even the link.
    if (
      data.updatedAt !== undefined &&
      existing !== undefined &&
      data.updatedAt <= existing.updatedAt
    ) {
      return { applied: false, reason: 'stale' };
    }

    const effectiveUpdatedAt = data.updatedAt ?? Date.now();
    const now = Date.now();
    let chapterChanged = false;

    if (existing === undefined) {
      const values: NewReadingProgress = {
        id: randomUUID(),
        workId: work.id,
        // A fresh sync-created row is "in progress" unless the work
        // itself is finished — then it is finished too.
        status: work.status === 'completed' ? 'completed' : 'reading',
        currentChapter: data.currentChapter,
        currentEpisode: null,
        currentVolume: null,
        currentSeason: null,
        startedAt: null,
        completedAt: null,
        rating: null,
        notes: null,
        createdAt: effectiveUpdatedAt,
        updatedAt: effectiveUpdatedAt,
      };
      await db.insert(readingProgress).values(values);
      chapterChanged = true;
    } else {
      chapterChanged = data.currentChapter !== existing.currentChapter;
      await db
        .update(readingProgress)
        .set({ currentChapter: data.currentChapter, updatedAt: effectiveUpdatedAt })
        .where(eq(readingProgress.id, existing.id));
    }

    const updated = await findProgressByWork(work.id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'reading progress was not saved');
      return;
    }
    // History only when the chapter actually moved — same rule as
    // PATCH /api/progress/:id (a creation always counts: the chapter
    // moves from "none" to the pushed value).
    if (chapterChanged) {
      await writeHistoryRow(updated);
    }

    // Create the link now that the push applied (a stale push above
    // returns before this point, so it never creates a link).
    if (data.arsipComicId !== undefined && linkedArsipComicId === null) {
      const linkValues: NewArsipSyncLink = {
        id: randomUUID(),
        arsipComicId: data.arsipComicId,
        workId: work.id,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await db.insert(arsipSyncLinks).values(linkValues);
        linkedArsipComicId = data.arsipComicId;
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          sendError(
            reply,
            409,
            'CONFLICT',
            'Arsip sync link already exists for another work or comic',
          );
          return;
        }
        throw err;
      }
    }

    return {
      applied: true,
      workId: work.id,
      slug: work.id,
      title: work.title,
      currentChapter: data.currentChapter,
      arsipComicId: linkedArsipComicId,
    };
  });

  // Pull direction (PFL -> Arsip): every work that has a progress row,
  // ordered by title, with the linked Arsip comic id when one exists
  // (null otherwise — the Arsip side matches the rest by title).
  app.get('/api/sync/arsip/chapters', async () => {
    const rows = await db
      .select({
        workId: readingProgress.workId,
        title: works.title,
        arsipComicId: arsipSyncLinks.arsipComicId,
        currentChapter: readingProgress.currentChapter,
        currentEpisode: readingProgress.currentEpisode,
        updatedAt: readingProgress.updatedAt,
      })
      .from(readingProgress)
      .innerJoin(works, eq(readingProgress.workId, works.id))
      .leftJoin(arsipSyncLinks, eq(arsipSyncLinks.workId, works.id))
      .orderBy(asc(works.title));
    return rows.map((row) => ({
      workId: row.workId,
      slug: row.workId,
      title: row.title,
      arsipComicId: row.arsipComicId ?? null,
      currentChapter: row.currentChapter,
      currentEpisode: row.currentEpisode,
      updatedAt: row.updatedAt,
    }));
  });
}
