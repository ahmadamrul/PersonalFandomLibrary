import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  updateProposals,
  watchlist,
  works,
  type NewWork,
  type Work,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { fetchSourceSnapshot, SourceError, type SourceSnapshot } from '../lib/sources.js';
import { downloadCoverToStorage } from '../lib/storage.js';

// ---------------------------------------------------------------------------
// "Pembaruan" v1 — update watchlist + proposals (diff-review, never auto)
// ---------------------------------------------------------------------------
// A watchlist row says "check this work on this source". POST
// /api/updates/check fetches a snapshot per row and turns every
// difference into a pending proposal — it NEVER applies anything.
// The user then applies or rejects proposals one by one; applying a
// cover proposal is the only step that downloads a cover (via
// lib/storage.ts: host allowlist, MIME check, 10 MB cap, timeout).
// Private-only in every mode: /api/updates is not in
// PUBLIC_GET_PREFIXES (lib/mode-guard.ts), so public mode 404s it.

const SOURCE_VALUES = ['mangadex', 'jikan', 'anilist', 'shinigami', 'komiku'] as const;
const FIELD_VALUES = [
  'latest_chapter',
  'latest_episode',
  'status',
  'total_chapter',
  'total_episode',
  'cover',
] as const;
const PROPOSAL_STATUSES = ['pending', 'applied', 'rejected'] as const;

type ProposalField = (typeof FIELD_VALUES)[number];

const watchlistBodySchema = z.object({
  workId: z.string().min(1),
  source: z.enum(SOURCE_VALUES),
  externalId: z.string().min(1),
  sourceUrl: z.string().url().nullable().optional(),
});

const checkBodySchema = z.object({
  workId: z.string().min(1).optional(),
});

const proposalsQuerySchema = z.object({
  status: z.enum([...PROPOSAL_STATUSES, 'all']).optional().default('pending'),
});

const proposalIdsBodySchema = z.object({
  proposalIds: z.array(z.string().min(1)),
});

function toWatchlistItem(row: typeof watchlist.$inferSelect, workTitle: string): {
  id: string;
  workId: string;
  workTitle: string;
  source: string;
  externalId: string;
  sourceUrl: string | null;
  createdAt: number;
} {
  return {
    id: row.id,
    workId: row.workId,
    workTitle,
    source: row.source,
    externalId: row.externalId,
    sourceUrl: row.sourceUrl,
    createdAt: row.createdAt,
  };
}

function toProposalItem(
  row: typeof updateProposals.$inferSelect,
  workTitle: string,
): {
  id: string;
  workId: string;
  workTitle: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  source: string;
  sourceUrl: string | null;
  status: string;
  isEnding: boolean;
  detectedAt: number;
} {
  return {
    id: row.id,
    workId: row.workId,
    workTitle,
    field: row.field,
    oldValue: row.oldValue,
    newValue: row.newValue,
    source: row.source,
    sourceUrl: row.sourceUrl,
    status: row.status,
    isEnding: row.isEnding === 1,
    detectedAt: row.detectedAt,
  };
}

async function findWork(id: string): Promise<Work | undefined> {
  const rows = await db.select().from(works).where(eq(works.id, id)).limit(1);
  return rows[0];
}

function numOrNull(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

// One candidate difference: { field, oldValue, newValue } when the
// snapshot disagrees with the works row, null when they agree (or the
// snapshot does not report the field). Cover compares the source URL
// against the stored local path — after a cover proposal is applied,
// the stored path is local, so dedupe (below) is what stops the same
// URL being proposed again.
function diffCandidates(
  work: Work,
  snapshot: SourceSnapshot,
): { field: ProposalField; oldValue: string | null; newValue: string }[] {
  const out: { field: ProposalField; oldValue: string | null; newValue: string }[] = [];
  if (
    snapshot.latestChapter !== undefined &&
    snapshot.latestChapter !== work.latestChapter
  ) {
    out.push({
      field: 'latest_chapter',
      oldValue: numOrNull(work.latestChapter),
      newValue: String(snapshot.latestChapter),
    });
  }
  if (
    snapshot.latestEpisode !== undefined &&
    snapshot.latestEpisode !== work.latestEpisode
  ) {
    out.push({
      field: 'latest_episode',
      oldValue: numOrNull(work.latestEpisode),
      newValue: String(snapshot.latestEpisode),
    });
  }
  if (snapshot.status !== undefined && snapshot.status !== work.status) {
    out.push({ field: 'status', oldValue: work.status, newValue: snapshot.status });
  }
  if (
    snapshot.totalChapter !== undefined &&
    snapshot.totalChapter !== work.totalChapter
  ) {
    out.push({
      field: 'total_chapter',
      oldValue: numOrNull(work.totalChapter),
      newValue: String(snapshot.totalChapter),
    });
  }
  if (
    snapshot.totalEpisode !== undefined &&
    snapshot.totalEpisode !== work.totalEpisode
  ) {
    out.push({
      field: 'total_episode',
      oldValue: numOrNull(work.totalEpisode),
      newValue: String(snapshot.totalEpisode),
    });
  }
  if (snapshot.coverUrl !== undefined && snapshot.coverUrl !== work.coverPath) {
    out.push({ field: 'cover', oldValue: work.coverPath, newValue: snapshot.coverUrl });
  }
  return out;
}

export function updatesRoutes(app: FastifyInstance): void {
  app.get('/api/updates/watchlist', async () => {
    const rows = await db
      .select({ entry: watchlist, title: works.title })
      .from(watchlist)
      .innerJoin(works, eq(watchlist.workId, works.id))
      .orderBy(desc(watchlist.createdAt));
    return { items: rows.map((row) => toWatchlistItem(row.entry, row.title)) };
  });

  app.post('/api/updates/watchlist', async (request, reply) => {
    const parsed = watchlistBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { workId, source, externalId, sourceUrl } = parsed.data;
    const work = await findWork(workId);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${workId} not found`);
      return;
    }
    const existing = await db
      .select({ id: watchlist.id })
      .from(watchlist)
      .where(and(eq(watchlist.workId, workId), eq(watchlist.source, source)))
      .limit(1);
    if (existing.length > 0) {
      sendError(
        reply,
        409,
        'CONFLICT',
        `work ${workId} is already watched on ${source}`,
      );
      return;
    }
    const now = Date.now();
    const id = randomUUID();
    try {
      db.insert(watchlist)
        .values({
          id,
          workId,
          source,
          externalId,
          sourceUrl: sourceUrl ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `work ${workId} is already watched on ${source}`,
        );
        return;
      }
      throw err;
    }
    const created = (
      await db.select().from(watchlist).where(eq(watchlist.id, id)).limit(1)
    )[0];
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'watchlist entry was not created');
      return;
    }
    return reply.status(201).send(toWatchlistItem(created, work.title));
  });

  app.delete('/api/updates/watchlist/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = await db.select({ id: watchlist.id }).from(watchlist).where(eq(watchlist.id, id)).limit(1);
    if (rows.length === 0) {
      sendError(reply, 404, 'NOT_FOUND', `watchlist entry ${id} not found`);
      return;
    }
    db.delete(watchlist).where(eq(watchlist.id, id)).run();
    return reply.status(204).send();
  });

  app.post('/api/updates/check', async (request, reply) => {
    const parsed = checkBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { workId } = parsed.data;
    if (workId !== undefined) {
      const work = await findWork(workId);
      if (work === undefined) {
        sendError(reply, 404, 'NOT_FOUND', `work ${workId} not found`);
        return;
      }
    }

    const entries = await db
      .select({ entry: watchlist, work: works })
      .from(watchlist)
      .innerJoin(works, eq(watchlist.workId, works.id))
      .where(workId !== undefined ? eq(watchlist.workId, workId) : undefined)
      .orderBy(watchlist.createdAt);

    let checked = 0;
    let proposalsCreated = 0;
    const failures: { workId: string; workTitle: string; source: string; error: string }[] = [];

    // Per row, never all-or-nothing: a dead source fails that row
    // alone and the check continues with the next row.
    for (const { entry, work } of entries) {
      checked += 1;
      let snapshot: SourceSnapshot;
      try {
        snapshot = await fetchSourceSnapshot(
          entry.source as (typeof SOURCE_VALUES)[number],
          entry.externalId,
          work.mediaType,
        );
      } catch (err) {
        failures.push({
          workId: work.id,
          workTitle: work.title,
          source: entry.source,
          error:
            err instanceof SourceError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'unknown error',
        });
        continue;
      }

      const now = Date.now();
      for (const candidate of diffCandidates(work, snapshot)) {
        // Dedupe: no new proposal when the same work + field + new
        // value already has a pending or applied proposal.
        const dup = await db
          .select({ id: updateProposals.id })
          .from(updateProposals)
          .where(
            and(
              eq(updateProposals.workId, work.id),
              eq(updateProposals.field, candidate.field),
              eq(updateProposals.newValue, candidate.newValue),
              inArray(updateProposals.status, ['pending', 'applied']),
            ),
          )
          .limit(1);
        if (dup.length > 0) continue;
        db.insert(updateProposals)
          .values({
            id: randomUUID(),
            workId: work.id,
            watchlistId: entry.id,
            field: candidate.field,
            oldValue: candidate.oldValue,
            newValue: candidate.newValue,
            source: entry.source,
            sourceUrl: entry.sourceUrl,
            status: 'pending',
            isEnding:
              candidate.field === 'status' && candidate.newValue === 'completed' ? 1 : 0,
            detectedAt: now,
            decidedAt: null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        proposalsCreated += 1;
      }
    }

    return { checked, proposalsCreated, failures };
  });

  app.get('/api/updates/proposals', async (request, reply) => {
    const parsed = proposalsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { status } = parsed.data;
    const rows = await db
      .select({ proposal: updateProposals, title: works.title })
      .from(updateProposals)
      .innerJoin(works, eq(updateProposals.workId, works.id))
      .where(
        status === 'all' ? undefined : eq(updateProposals.status, status),
      )
      .orderBy(desc(updateProposals.detectedAt));
    return { items: rows.map((row) => toProposalItem(row.proposal, row.title)) };
  });

  app.get('/api/updates/pending-count', async () => {
    const rows = await db
      .select({ value: count() })
      .from(updateProposals)
      .where(eq(updateProposals.status, 'pending'));
    return { count: rows[0]?.value ?? 0 };
  });

  app.post('/api/updates/apply', async (request, reply) => {
    const parsed = proposalIdsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const results: { id: string; applied: boolean; error?: string }[] = [];
    for (const id of parsed.data.proposalIds) {
      const rows = await db
        .select()
        .from(updateProposals)
        .where(eq(updateProposals.id, id))
        .limit(1);
      const proposal = rows[0];
      if (proposal === undefined) {
        results.push({ id, applied: false, error: 'not found' });
        continue;
      }
      if (proposal.status !== 'pending') {
        results.push({ id, applied: false, error: 'not pending' });
        continue;
      }
      const work = await findWork(proposal.workId);
      if (work === undefined) {
        results.push({ id, applied: false, error: 'work not found' });
        continue;
      }

      // Cover is the only field that downloads anything, and only at
      // apply time (check never downloads). A failed download leaves
      // the proposal pending so the user can retry it later.
      const now = Date.now();
      const patch: Partial<NewWork> = { updatedAt: now };
      if (proposal.field === 'cover') {
        const downloaded = await downloadCoverToStorage(proposal.newValue);
        if (!('coverPath' in downloaded)) {
          results.push({ id, applied: false, error: downloaded.error });
          continue;
        }
        patch.coverPath = downloaded.coverPath;
      } else if (proposal.field === 'latest_chapter') {
        patch.latestChapter = Number.parseInt(proposal.newValue, 10);
      } else if (proposal.field === 'latest_episode') {
        patch.latestEpisode = Number.parseInt(proposal.newValue, 10);
      } else if (proposal.field === 'status') {
        patch.status = proposal.newValue;
      } else if (proposal.field === 'total_chapter') {
        patch.totalChapter = Number.parseInt(proposal.newValue, 10);
      } else if (proposal.field === 'total_episode') {
        patch.totalEpisode = Number.parseInt(proposal.newValue, 10);
      } else {
        results.push({ id, applied: false, error: `unknown field ${proposal.field}` });
        continue;
      }

      db.transaction((tx) => {
        tx.update(works).set(patch).where(eq(works.id, work.id)).run();
        tx.update(updateProposals)
          .set({ status: 'applied', decidedAt: now, updatedAt: now })
          .where(eq(updateProposals.id, id))
          .run();
      });
      await logActivity('update_apply', 'works', work.id, {
        proposalId: id,
        field: proposal.field,
        oldValue: proposal.oldValue,
        newValue: proposal.newValue,
        source: proposal.source,
      });
      results.push({ id, applied: true });
    }
    return { results };
  });

  app.post('/api/updates/reject', async (request, reply) => {
    const parsed = proposalIdsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const results: { id: string; rejected: boolean; error?: string }[] = [];
    for (const id of parsed.data.proposalIds) {
      const rows = await db
        .select()
        .from(updateProposals)
        .where(eq(updateProposals.id, id))
        .limit(1);
      const proposal = rows[0];
      if (proposal === undefined) {
        results.push({ id, rejected: false, error: 'not found' });
        continue;
      }
      if (proposal.status !== 'pending') {
        results.push({ id, rejected: false, error: 'not pending' });
        continue;
      }
      const now = Date.now();
      db.update(updateProposals)
        .set({ status: 'rejected', decidedAt: now, updatedAt: now })
        .where(eq(updateProposals.id, id))
        .run();
      results.push({ id, rejected: true });
    }
    return { results };
  });
}
