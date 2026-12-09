import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  arsipSyncLinks,
  arsipSyncProposals,
  progressHistory,
  readingProgress,
  works,
  type ArsipSyncProposal,
  type NewArsipSyncLink,
  type NewArsipSyncProposal,
  type NewProgressHistory,
  type NewReadingProgress,
  type NewWork,
  type ReadingProgress,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import {
  fetchArsipCatalog,
  ArsipSupabaseError,
  type ArsipCatalogComic,
} from '../lib/arsip-supabase.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { downloadCoverToStorage } from '../lib/storage.js';
import { normalizeImportTitle } from './imports.js';
import { slugifyName } from './works.js';

// ---------------------------------------------------------------------------
// Arsip sync — POST /api/sync/arsip/chapter,
// GET /api/sync/arsip/chapters (chapter sync v1.5.0), plus the
// Supabase-backed refresh (v1.6.0):
// POST /api/sync/arsip/refresh, GET /api/sync/arsip/proposals,
// POST /api/sync/arsip/proposals/:id/apply,
// POST /api/sync/arsip/proposals/:id/reject.
// ---------------------------------------------------------------------------
// Chapter-only push/pull (v1.5.0) never touches Supabase: the sync is
// initiated from the Arsip side while the phone is on Tailscale —
// Arsip pushes a chapter here, and pulls chapters from here. Outside
// Tailscale the Arsip app keeps working on its local DB + Supabase
// exactly as before, and the sync catches up next time the phone is
// on the Tailnet.
//
// The refresh (v1.6.0) is the ONE exception: it READS the Arsip
// catalog from Supabase (read-only, service_role key from the server
// env — see lib/arsip-supabase.ts and docs/ARSIP_REFRESH.md) so the
// "Refresh dari Arsip" button in PFL can build per-title proposals
// without waiting for the phone. It never writes to Supabase, and
// when the env is missing the refresh answers 503 while everything
// else keeps working.
//
// Matching: a push names the work by workId/slug first, then by a
// previously stored arsipComicId link, then by normalized title
// (normalizeImportTitle from routes/imports.ts — the same key the
// Arsip import uses for duplicate detection). An unknown title is a
// 404 NO_MATCH; a work is NEVER created by a sync push — creating
// works stays a deliberate act in PFL, via the import flow, or by
// applying an 'add' refresh proposal.
//
// Merge rule (v1.6.0, user-approved — STRICTER than the v1.5.0
// last-write-wins): a chapter is only overwritten when the incoming
// chapter is HIGHER than the stored chapter AND the incoming
// timestamp is NEWER than the stored timestamp. Either condition
// failing means "stale" for a push, or a 'conflict' proposal for a
// refresh — never a silent downgrade. When PFL stores no chapter at
// all, there is nothing to protect, so the time check is skipped
// (any incoming chapter is new information). works.latestChapter is
// deliberately NOT touched by any of this: it is the newest chapter
// a source reports, not personal reading progress. Only the
// reading_progress row (personal progress) moves, plus one
// progress_history snapshot when the chapter actually changes —
// the same pattern as routes/progress.ts.
//
// Private-only via the global guard (lib/mode-guard.ts): /api/sync/*
// is not in PUBLIC_GET_PREFIXES, so public mode 404s every endpoint
// here and private mode with a password requires a session. No new
// guard is created here.

const pushBodySchema = z.object({
  arsipComicId: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  workId: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  currentChapter: z.number().int().min(0),
  updatedAt: z.number().int().min(0).optional(),
});

type PushBody = z.infer<typeof pushBodySchema>;

const applyBodySchema = z.object({
  // Only meaningful for 'conflict' proposals: which side wins.
  // Default 'arsip' (apply the Arsip values like an 'update').
  // For 'add'/'update' proposals the side is ignored.
  side: z.enum(['arsip', 'pfl']).optional(),
});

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

// ---------------------------------------------------------------------------
// Refresh merge decision (pure: no DB access, no I/O).
// ---------------------------------------------------------------------------
// PflState is the PFL side for one work: the work row + its progress
// row (progress fields are null when the work has no progress row).
interface PflState {
  workId: string;
  title: string;
  status: string;
  coverPath: string | null;
  progressChapter: number | null;
  progressUpdatedAt: number | null;
}

type ProposalKind = 'add' | 'update' | 'conflict';

interface ProposalDraft {
  kind: ProposalKind;
  oldChapter: number | null;
  newChapter: number | null;
  oldCoverPath: string | null;
  newCoverUrl: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  arsipUpdatedAt: number | null;
  pflUpdatedAt: number | null;
}

// The AND merge rule, applied to one Arsip comic against its PFL
// work (null = the comic is not in PFL yet):
// - No PFL work -> 'add' (title + chapter + cover + status, as-is).
// - Chapter higher AND time newer -> 'update' (both conditions must
//   hold; a stored chapter of null means "no chapter yet", so the
//   time check is skipped — there is nothing to protect).
// - PFL chapter higher AND PFL time newer -> null (PFL already wins,
//   nothing to propose).
// - Any other chapter disagreement (one side higher, the other newer
//   — or the time cannot be proven newer) -> 'conflict' (the user
//   picks a side at apply time; nothing auto-applies).
// - No chapter disagreement: a cover the PFL lacks, or a status that
//   differs, is an 'update' — unless the Arsip time is older than the
//   PFL time (stale info), in which case there is no proposal.
// A cover is only ever "new" when PFL stores no cover at all: an
// existing local cover is never proposed for replacement, because a
// local path cannot be compared with a remote URL.
function decideArsipProposal(
  arsip: ArsipCatalogComic,
  pfl: PflState | null,
): ProposalDraft | null {
  if (pfl === null) {
    return {
      kind: 'add',
      oldChapter: null,
      newChapter: arsip.chapter,
      oldCoverPath: null,
      newCoverUrl: arsip.coverUrl,
      oldStatus: null,
      newStatus: arsip.status,
      arsipUpdatedAt: arsip.updatedAt,
      pflUpdatedAt: null,
    };
  }

  const coverNew = arsip.coverUrl !== null && (pfl.coverPath === null || pfl.coverPath === '');
  const statusNew = arsip.status !== null && arsip.status !== pfl.status;
  const draft: ProposalDraft = {
    kind: 'update',
    oldChapter: pfl.progressChapter,
    newChapter: arsip.chapter,
    oldCoverPath: pfl.coverPath,
    newCoverUrl: coverNew ? arsip.coverUrl : null,
    oldStatus: pfl.status,
    newStatus: statusNew ? arsip.status : null,
    arsipUpdatedAt: arsip.updatedAt,
    pflUpdatedAt: pfl.progressUpdatedAt,
  };

  const chapterWins =
    arsip.chapter !== null &&
    (pfl.progressChapter === null || arsip.chapter > pfl.progressChapter);
  const chapterLoses =
    pfl.progressChapter !== null &&
    arsip.chapter !== null &&
    arsip.chapter < pfl.progressChapter;
  // No stored chapter -> the time check is skipped (see above).
  const timeWins =
    pfl.progressChapter === null ||
    (arsip.updatedAt !== null &&
      (pfl.progressUpdatedAt === null || arsip.updatedAt > pfl.progressUpdatedAt));
  const timeLoses =
    pfl.progressChapter !== null &&
    arsip.updatedAt !== null &&
    pfl.progressUpdatedAt !== null &&
    arsip.updatedAt < pfl.progressUpdatedAt;

  if (chapterWins && timeWins) {
    draft.kind = 'update';
    return draft;
  }
  if (chapterLoses && timeLoses) {
    return null;
  }
  if (chapterWins || chapterLoses) {
    draft.kind = 'conflict';
    return draft;
  }
  // No chapter disagreement: cover/status only, and only when the
  // Arsip side is not older than what PFL already has.
  if ((coverNew || statusNew) && !timeLoses) {
    draft.kind = 'update';
    return draft;
  }
  return null;
}

// Work ids follow the seed convention (id = slug of the title); a
// taken slug gets a -2, -3, ... suffix. Same rule as the Arsip
// import (routes/imports.ts nextWorkId).
async function nextWorkIdForTitle(title: string): Promise<string> {
  const rows = await db.select({ id: works.id }).from(works);
  const taken = new Set(rows.map((row) => row.id));
  const base = slugifyName(title);
  if (!taken.has(base)) return base;
  let n = 2;
  for (;;) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
    n += 1;
  }
}

const PROGRESS_STATUSES = new Set([
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
]);

function toProposalItem(row: ArsipSyncProposal): Record<string, unknown> {
  return {
    id: row.id,
    arsipComicId: row.arsipComicId,
    workId: row.workId,
    title: row.title,
    kind: row.kind,
    oldChapter: row.oldChapter,
    newChapter: row.newChapter,
    oldCoverPath: row.oldCoverPath,
    newCoverUrl: row.newCoverUrl,
    oldStatus: row.oldStatus,
    newStatus: row.newStatus,
    arsipUpdatedAt: row.arsipUpdatedAt,
    pflUpdatedAt: row.pflUpdatedAt,
    status: row.status,
    createdAt: row.createdAt,
  };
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

    // AND merge rule (v1.6.0 — stricter than the v1.5.0
    // last-write-wins): a push applies only when the pushed chapter
    // is HIGHER than the stored chapter AND the pushed timestamp is
    // NEWER than the stored timestamp. Either condition failing
    // means "stale" — this also closes the v1.5.0 hole where a
    // newer-but-lower chapter could overwrite a higher stored
    // chapter. A missing timestamp is the server clock (Date.now());
    // a missing stored chapter means "no chapter yet", so the time
    // check is skipped (any incoming chapter is new information).
    if (existing !== undefined) {
      const storedChapter = existing.currentChapter;
      const chapterWins =
        storedChapter === null || data.currentChapter > storedChapter;
      const timeWins =
        storedChapter === null || (data.updatedAt ?? Date.now()) > existing.updatedAt;
      if (!chapterWins || !timeWins) {
        return { applied: false, reason: 'stale' };
      }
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

  // -----------------------------------------------------------------------
  // Refresh from Arsip (v1.6.0) — read the Arsip catalog from Supabase
  // and build one reviewable proposal per comic that would add a work
  // or change one. The refresh itself changes NO work data: it only
  // (re)writes proposal rows, and only the user applying one changes
  // anything. A refresh overwrites the still-pending proposals for
  // the comics it saw; applied/rejected rows stay as history.
  // -----------------------------------------------------------------------

  app.post('/api/sync/arsip/refresh', async (_request, reply) => {
    let catalog;
    try {
      catalog = await fetchArsipCatalog();
    } catch (err) {
      if (err instanceof ArsipSupabaseError && err.code === 'NOT_CONFIGURED') {
        sendError(reply, 503, 'ARSIP_NOT_CONFIGURED', 'Arsip Supabase belum dikonfigurasi');
        return;
      }
      if (err instanceof ArsipSupabaseError) {
        sendError(reply, 502, 'UPSTREAM_ERROR', err.message);
        return;
      }
      throw err;
    }

    const failures: { title: string; error: string }[] = catalog.skipped.map((row) => ({
      title: row.title,
      error: row.reason,
    }));

    // PFL side, loaded once: works (with cover + status), progress
    // rows, and stored links. Resolution per comic: stored link
    // first (authoritative), then normalized title.
    const allWorks = await db.select().from(works);
    const allProgress = await db.select().from(readingProgress);
    const allLinks = await db.select().from(arsipSyncLinks);
    const progressByWork = new Map(
      allProgress.map((row) => [row.workId, row] as const),
    );
    const workByLink = new Map(allLinks.map((row) => [row.arsipComicId, row.workId] as const));
    const workByTitle = new Map<string, (typeof allWorks)[number]>();
    for (const row of allWorks) {
      const key = normalizeImportTitle(row.title);
      if (key !== '' && !workByTitle.has(key)) workByTitle.set(key, row);
    }

    const seenTitles = new Set<string>();
    const drafts: (NewArsipSyncProposal & { kind: ProposalKind })[] = [];
    // "Checked" counts every catalog row examined, including rows
    // the fetch itself skipped (they are reported in failures).
    let checked = catalog.skipped.length;
    for (const comic of catalog.comics) {
      checked += 1;
      const titleKey = normalizeImportTitle(comic.title);
      if (titleKey !== '' && seenTitles.has(titleKey)) {
        failures.push({
          title: comic.title,
          error: 'duplicate title in Arsip catalog — skipped',
        });
        continue;
      }
      if (titleKey !== '') seenTitles.add(titleKey);

      let workRow: (typeof allWorks)[number] | undefined;
      const linkedWorkId = workByLink.get(comic.arsipComicId);
      if (linkedWorkId !== undefined) {
        workRow = allWorks.find((row) => row.id === linkedWorkId);
      }
      if (workRow === undefined && titleKey !== '') {
        workRow = workByTitle.get(titleKey);
      }

      const pfl: PflState | null =
        workRow === undefined
          ? null
          : {
              workId: workRow.id,
              title: workRow.title,
              status: workRow.status,
              coverPath: workRow.coverPath,
              progressChapter: progressByWork.get(workRow.id)?.currentChapter ?? null,
              progressUpdatedAt: progressByWork.get(workRow.id)?.updatedAt ?? null,
            };
      const draft = decideArsipProposal(comic, pfl);
      if (draft === null) continue;
      drafts.push({
        id: randomUUID(),
        arsipComicId: comic.arsipComicId,
        workId: pfl?.workId ?? null,
        title: comic.title,
        kind: draft.kind,
        oldChapter: draft.oldChapter,
        newChapter: draft.newChapter,
        oldCoverPath: draft.oldCoverPath,
        newCoverUrl: draft.newCoverUrl,
        oldStatus: draft.oldStatus,
        newStatus: draft.newStatus,
        arsipUpdatedAt: draft.arsipUpdatedAt,
        pflUpdatedAt: draft.pflUpdatedAt,
        status: 'pending',
        decidedAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    // Dedupe: drop the still-pending proposals for the comics this
    // refresh saw, then insert the fresh ones — one pending proposal
    // per comic, never a double.
    const seenComicIds = [...new Set(catalog.comics.map((comic) => comic.arsipComicId))];
    db.transaction((tx) => {
      if (seenComicIds.length > 0) {
        tx
          .delete(arsipSyncProposals)
          .where(
            and(
              inArray(arsipSyncProposals.arsipComicId, seenComicIds),
              eq(arsipSyncProposals.status, 'pending'),
            ),
          )
          .run();
      }
      for (const draft of drafts) {
        tx.insert(arsipSyncProposals).values(draft).run();
      }
    });

    return {
      checked,
      added: drafts.filter((draft) => draft.kind === 'add').length,
      updated: drafts.filter((draft) => draft.kind === 'update').length,
      conflicts: drafts.filter((draft) => draft.kind === 'conflict').length,
      failures,
    };
  });

  // Pending proposals only, ordered by title (the review list).
  app.get('/api/sync/arsip/proposals', async () => {
    const rows = await db
      .select()
      .from(arsipSyncProposals)
      .where(eq(arsipSyncProposals.status, 'pending'))
      .orderBy(asc(arsipSyncProposals.title));
    return { items: rows.map((row) => toProposalItem(row)) };
  });

  // Apply one proposal. Idempotent: applying an already-decided
  // proposal is a no-op ({ applied: false, error: 'not pending' }),
  // never a second write. 'add' creates the work + link (+ progress
  // when there is a chapter or a reading status); 'update' applies
  // the Arsip values; 'conflict' applies the side the user picks
  // (default 'arsip'; 'pfl' marks it applied without changing data).
  // Cover downloads happen only here, never at refresh time — and a
  // failed cover download on an 'update'/'conflict' leaves the
  // proposal pending so the user can retry (same convention as
  // routes/updates.ts); on an 'add' the work is still created and
  // the failure is reported as coverError instead.
  app.post('/api/sync/arsip/proposals/:id/apply', async (request, reply) => {
    const parsed = applyBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const side = parsed.data.side ?? 'arsip';
    const proposalId = (request.params as { id: string }).id;
    const rows = await db
      .select()
      .from(arsipSyncProposals)
      .where(eq(arsipSyncProposals.id, proposalId))
      .limit(1);
    const proposal = rows[0];
    if (proposal === undefined) {
      sendError(reply, 404, 'NOT_FOUND', 'proposal not found');
      return;
    }
    if (proposal.status !== 'pending') {
      return { applied: false, error: 'not pending' };
    }

    const now = Date.now();

    // 'conflict' with the PFL side chosen: nothing changes, the
    // proposal is just marked applied (PFL keeps its data).
    if (proposal.kind === 'conflict' && side === 'pfl') {
      await db
        .update(arsipSyncProposals)
        .set({ status: 'applied', decidedAt: now, updatedAt: now })
        .where(eq(arsipSyncProposals.id, proposal.id));
      await logActivity('arsip_refresh_apply', 'works', proposal.workId, {
        proposalId: proposal.id,
        kind: proposal.kind,
        side: 'pfl',
        title: proposal.title,
      });
      return {
        applied: true,
        proposalId: proposal.id,
        workId: proposal.workId,
        kind: proposal.kind,
      };
    }

    if (proposal.kind === 'add') {
      // The comic may have been linked, or its title may have been
      // imported, since the refresh — never create a duplicate.
      const existingLink = await db
        .select()
        .from(arsipSyncLinks)
        .where(eq(arsipSyncLinks.arsipComicId, proposal.arsipComicId))
        .limit(1);
      if (existingLink[0] !== undefined) {
        return { applied: false, error: 'already linked' };
      }
      const titleMatch = await findWorkByNormalizedTitle(proposal.title);
      if (titleMatch !== undefined) {
        return { applied: false, error: 'a work with this title already exists' };
      }

      // Cover first (best-effort): a failed download still creates
      // the work, like the Arsip import — the failure is reported.
      let coverPath: string | null = null;
      let coverError: string | undefined;
      if (proposal.newCoverUrl !== null) {
        const downloaded = await downloadCoverToStorage(proposal.newCoverUrl);
        if ('coverPath' in downloaded) {
          coverPath = downloaded.coverPath;
        } else {
          coverError = downloaded.error;
        }
      }

      const workId = await nextWorkIdForTitle(proposal.title);
      const workStatus = proposal.newStatus ?? 'planned';
      const progressStatus =
        proposal.newStatus !== null && PROGRESS_STATUSES.has(proposal.newStatus)
          ? proposal.newStatus
          : 'planned';
      const needsProgress =
        proposal.newChapter !== null ||
        progressStatus === 'reading' ||
        progressStatus === 'watching' ||
        progressStatus === 'completed';
      const progressId = randomUUID();
      const workValues: NewWork = {
        id: workId,
        title: proposal.title,
        originalTitle: null,
        altTitles: null,
        description: '',
        mediaType: 'manga',
        status: workStatus,
        releaseYear: null,
        author: '',
        artist: '',
        studio: '',
        publisher: '',
        rating: null,
        coverPath,
        createdAt: now,
        updatedAt: now,
      };
      db.transaction((tx) => {
        tx.insert(works).values(workValues).run();
        if (needsProgress) {
          tx
            .insert(readingProgress)
            .values({
              id: progressId,
              workId,
              status: progressStatus,
              currentChapter: proposal.newChapter,
              currentEpisode: null,
              currentVolume: null,
              currentSeason: null,
              startedAt:
                progressStatus === 'reading' ||
                progressStatus === 'watching' ||
                progressStatus === 'completed'
                  ? now
                  : null,
              completedAt: progressStatus === 'completed' ? now : null,
              rating: null,
              notes: null,
              createdAt: proposal.arsipUpdatedAt ?? now,
              updatedAt: proposal.arsipUpdatedAt ?? now,
            })
            .run();
        }
        tx
          .insert(arsipSyncLinks)
          .values({
            id: randomUUID(),
            arsipComicId: proposal.arsipComicId,
            workId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx
          .update(arsipSyncProposals)
          .set({ status: 'applied', workId, decidedAt: now, updatedAt: now })
          .where(eq(arsipSyncProposals.id, proposal.id))
          .run();
      });
      if (needsProgress && proposal.newChapter !== null) {
        await writeHistoryRow({
          id: progressId,
          workId,
          status: progressStatus,
          currentChapter: proposal.newChapter,
          currentEpisode: null,
          currentVolume: null,
          currentSeason: null,
          startedAt: null,
          completedAt: null,
          rating: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      await logActivity('arsip_refresh_apply', 'works', workId, {
        proposalId: proposal.id,
        kind: 'add',
        title: proposal.title,
        ...(coverError !== undefined ? { coverError } : {}),
      });
      return {
        applied: true,
        proposalId: proposal.id,
        workId,
        kind: 'add',
        ...(coverError !== undefined ? { coverError } : {}),
      };
    }

    // 'update' — or 'conflict' with the Arsip side chosen.
    if (proposal.workId === null) {
      return { applied: false, error: 'proposal has no work' };
    }
    const work = await findWorkById(proposal.workId);
    if (work === undefined) {
      return { applied: false, error: 'work not found' };
    }
    const existing = await findProgressByWork(work.id);

    // Cover first: a failed download leaves the proposal pending
    // (retryable) and changes nothing — same convention as the
    // update proposals in routes/updates.ts.
    let newCoverPath: string | null = null;
    if (proposal.newCoverUrl !== null) {
      const workRow = await db
        .select({ coverPath: works.coverPath })
        .from(works)
        .where(eq(works.id, work.id))
        .limit(1);
      if (workRow[0]?.coverPath === null || workRow[0]?.coverPath === undefined) {
        const downloaded = await downloadCoverToStorage(proposal.newCoverUrl);
        if (!('coverPath' in downloaded)) {
          return { applied: false, error: downloaded.error };
        }
        newCoverPath = downloaded.coverPath;
      }
    }

    const workPatch: Partial<NewWork> = { updatedAt: now };
    if (newCoverPath !== null) workPatch.coverPath = newCoverPath;
    if (proposal.newStatus !== null && proposal.newStatus !== work.status) {
      workPatch.status = proposal.newStatus;
    }
    await db.update(works).set(workPatch).where(eq(works.id, work.id));

    let chapterChanged = false;
    if (
      proposal.newChapter !== null &&
      proposal.newChapter !== (existing?.currentChapter ?? null)
    ) {
      const progressUpdatedAt = proposal.arsipUpdatedAt ?? now;
      if (existing === undefined) {
        const progressValues: NewReadingProgress = {
          id: randomUUID(),
          workId: work.id,
          status: work.status === 'completed' ? 'completed' : 'reading',
          currentChapter: proposal.newChapter,
          currentEpisode: null,
          currentVolume: null,
          currentSeason: null,
          startedAt: null,
          completedAt: null,
          rating: null,
          notes: null,
          createdAt: progressUpdatedAt,
          updatedAt: progressUpdatedAt,
        };
        await db.insert(readingProgress).values(progressValues);
        chapterChanged = true;
      } else {
        await db
          .update(readingProgress)
          .set({ currentChapter: proposal.newChapter, updatedAt: progressUpdatedAt })
          .where(eq(readingProgress.id, existing.id));
        chapterChanged = true;
      }
    }
    if (
      proposal.newStatus !== null &&
      existing !== undefined &&
      proposal.newStatus !== existing.status
    ) {
      await db
        .update(readingProgress)
        .set({
          status: proposal.newStatus,
          ...(proposal.newStatus === 'completed' && existing.completedAt === null
            ? { completedAt: now }
            : {}),
        })
        .where(eq(readingProgress.id, existing.id));
    }

    const updatedProgress = await findProgressByWork(work.id);
    if (chapterChanged && updatedProgress !== undefined) {
      await writeHistoryRow(updatedProgress);
    }

    await db
      .update(arsipSyncProposals)
      .set({ status: 'applied', decidedAt: now, updatedAt: now })
      .where(eq(arsipSyncProposals.id, proposal.id));
    await logActivity('arsip_refresh_apply', 'works', work.id, {
      proposalId: proposal.id,
      kind: proposal.kind,
      side: proposal.kind === 'conflict' ? 'arsip' : undefined,
      title: proposal.title,
      oldChapter: proposal.oldChapter,
      newChapter: proposal.newChapter,
      oldStatus: proposal.oldStatus,
      newStatus: proposal.newStatus,
    });
    return {
      applied: true,
      proposalId: proposal.id,
      workId: work.id,
      kind: proposal.kind,
    };
  });

  app.post('/api/sync/arsip/proposals/:id/reject', async (request, reply) => {
    const proposalId = (request.params as { id: string }).id;
    const rows = await db
      .select()
      .from(arsipSyncProposals)
      .where(eq(arsipSyncProposals.id, proposalId))
      .limit(1);
    const proposal = rows[0];
    if (proposal === undefined) {
      sendError(reply, 404, 'NOT_FOUND', 'proposal not found');
      return;
    }
    if (proposal.status !== 'pending') {
      return { rejected: false, error: 'not pending' };
    }
    const now = Date.now();
    await db
      .update(arsipSyncProposals)
      .set({ status: 'rejected', decidedAt: now, updatedAt: now })
      .where(eq(arsipSyncProposals.id, proposal.id));
    return { rejected: true, proposalId: proposal.id };
  });
}
