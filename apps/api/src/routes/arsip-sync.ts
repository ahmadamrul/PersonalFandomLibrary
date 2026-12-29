import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  arsipSyncLinks,
  arsipSyncProposals,
  externalReferences,
  genres,
  progressHistory,
  readingProgress,
  workGenres,
  works,
  type ArsipSyncProposal,
  type NewArsipSyncLink,
  type NewArsipSyncProposal,
  type NewExternalReference,
  type NewProgressHistory,
  type NewReadingProgress,
  type NewWork,
  type ReadingProgress,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { classifyComicFromLinks } from '../lib/comic-classification.js';
import {
  fetchArsipCatalog,
  resolveCoverFromStorageForComic,
  ArsipSupabaseError,
  type ArsipCatalogComic,
  type ArsipCatalogLink,
} from '../lib/arsip-supabase.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { checkLinksHealth } from '../lib/link-health.js';
import { logRatingChange } from '../lib/ratings.js';
import { downloadCoverToStorage } from '../lib/storage.js';
import { markWorkCompleted, syncWorkStatusFromProgress } from '../lib/work-status.js';
import { normalizeImportTitle } from './imports.js';
import { replaceWorkGenres, slugifyName } from './works.js';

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
  description: string;
  genres: string[];
  links: ArsipCatalogLink[];
  /** works.rating (0–100) — null = belum dinilai di PFL. */
  rating: number | null;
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
  // v1.6.2 full data: description/genres/links. old_* is the PFL
  // side, new_* is the Arsip side; null means "this proposal does
  // not carry a change for that field".
  oldDescription: string | null;
  newDescription: string | null;
  oldGenres: string[] | null;
  newGenres: string[] | null;
  oldLinks: ArsipCatalogLink[] | null;
  newLinks: ArsipCatalogLink[] | null;
  // v1.7.0 rating: old_* = rating PFL, new_* = rating Arsip (0–5
  // dikali 20). Null = proposal ini tidak membawa perubahan rating
  // (rating Arsip 0/kosong = tidak ada sinyal).
  oldRating: number | null;
  newRating: number | null;
}

// JSON helpers for the genres/links proposal columns (stored as
// TEXT). A malformed stored value degrades to null/empty instead of
// crashing the list endpoint.
function parseJsonStringList(value: string | null): string[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return null;
  }
}

function parseJsonLinks(value: string | null): ArsipCatalogLink[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const links: ArsipCatalogLink[] = [];
    for (const item of parsed) {
      if (
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { label?: unknown }).label === 'string' &&
        typeof (item as { url?: unknown }).url === 'string'
      ) {
        links.push({
          label: (item as { label: string }).label,
          url: (item as { url: string }).url,
        });
      }
    }
    return links;
  } catch {
    return null;
  }
}

// v1.7.6: kesehatan link per URL ({ url: { status, reason } }),
// dihitung saat Refresh dan disimpan di kolom link_health.
function parseJsonLinkHealth(
  value: string | null,
): Record<string, { status: string; reason: string }> | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const health: Record<string, { status: string; reason: string }> = {};
    for (const [url, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { status?: unknown }).status === 'string' &&
        typeof (entry as { reason?: unknown }).reason === 'string'
      ) {
        health[url] = {
          status: (entry as { status: string }).status,
          reason: (entry as { reason: string }).reason,
        };
      }
    }
    return health;
  } catch {
    return null;
  }
}

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, index) => value === sortedB[index]);
}

function sameLinkList(a: ArsipCatalogLink[], b: ArsipCatalogLink[]): boolean {
  if (a.length !== b.length) return false;
  const urlsA = [...a.map((link) => link.url)].sort();
  const urlsB = [...b.map((link) => link.url)].sort();
  return urlsA.every((url, index) => url === urlsB[index]);
}

// Links from Arsip that PFL does not have yet (compared by URL).
function missingLinks(
  arsipLinks: ArsipCatalogLink[],
  pflLinks: ArsipCatalogLink[],
): ArsipCatalogLink[] {
  const have = new Set(pflLinks.map((link) => link.url));
  return arsipLinks.filter((link) => !have.has(link.url));
}

// The AND merge rule, applied to one Arsip comic against its PFL
// work (null = the comic is not in PFL yet):
// - No PFL work -> 'add' (title + chapter + cover + status +
//   description + genres + links, as-is).
// - Chapter higher AND time newer -> 'update' (both conditions must
//   hold; a stored chapter of null means "no chapter yet", so the
//   time check is skipped — there is nothing to protect).
// - PFL chapter higher AND PFL time newer -> null (PFL already wins
//   on the chapter), EXCEPT a missing cover: see cover-only below.
// - Any other chapter disagreement (one side higher, the other newer
//   — or the time cannot be proven newer) -> 'conflict' (the user
//   picks a side at apply time; nothing auto-applies).
// - No chapter disagreement: a status/description/genres/links/
//   RATING (v1.7.0) difference is an 'update' — but only when the
//   Arsip side is not older than what PFL already has (stale info
//   proposes nothing). Rating ikut aturan yang sama seperti status:
//   rating Arsip > 0 DAN berbeda dengan rating PFL -> dibawa di
//   proposal (add, full update, atau menumpang cover-only); rating
//   Arsip 0/kosong = tidak ada sinyal, tidak pernah menimpa rating
//   PFL dengan 0.
// - Cover-only (v1.6.2): a cover the PFL lacks is an 'update' on its
//   own, EVEN when the chapter/time do not trigger an update —
//   including when PFL wins on chapter+time. A missing cover has
//   nothing to protect (there is no local cover to overwrite), so
//   recency does not gate it. The proposal carries ONLY the cover
//   (newChapter/newStatus/newDescription/newGenres/newLinks are all
//   null), so applying it cannot move chapter, status, or anything
//   else — the apply path only touches the cover.
// A cover is only ever "new" when PFL stores no cover at all: an
// existing local cover is never proposed for replacement, because a
// local path cannot be compared with a remote URL.
// Convention: a null new_* means "this proposal does not change that
// field" (the UI hides that diff row); the apply path skips nulls.
function decideArsipProposal(arsip: ArsipCatalogComic, pfl: PflState | null): ProposalDraft | null {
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
      oldDescription: null,
      newDescription:
        arsip.description !== null && arsip.description.trim() !== '' ? arsip.description : null,
      oldGenres: null,
      newGenres: arsip.genres.length > 0 ? arsip.genres : null,
      oldLinks: null,
      newLinks: arsip.links.length > 0 ? arsip.links : null,
      oldRating: null,
      newRating: arsip.rating,
    };
  }

  const coverNew = arsip.coverUrl !== null && (pfl.coverPath === null || pfl.coverPath === '');
  const statusNew = arsip.status !== null && arsip.status !== pfl.status;
  // v1.7.0: rating Arsip hanya dibawa kalau ada sinyal (> 0, sudah
  // jadi null kalau 0/kosong di katalog) DAN berbeda dengan PFL.
  const ratingNew = arsip.rating !== null && arsip.rating !== pfl.rating ? arsip.rating : null;
  const descriptionNew =
    arsip.description !== null && arsip.description !== pfl.description ? arsip.description : null;
  const genresNew =
    arsip.genres.length > 0 && !sameStringList(arsip.genres, pfl.genres) ? arsip.genres : null;
  const linksNew = missingLinks(arsip.links, pfl.links);
  const linksNewOrNull = linksNew.length > 0 ? linksNew : null;

  // Full draft: every Arsip value that differs from PFL (chapter,
  // cover, status, description, genres, links, rating).
  const fullDraft = (kind: ProposalKind): ProposalDraft => ({
    kind,
    oldChapter: pfl.progressChapter,
    newChapter: arsip.chapter,
    oldCoverPath: pfl.coverPath,
    newCoverUrl: coverNew ? arsip.coverUrl : null,
    oldStatus: pfl.status,
    newStatus: statusNew ? arsip.status : null,
    arsipUpdatedAt: arsip.updatedAt,
    pflUpdatedAt: pfl.progressUpdatedAt,
    oldDescription: descriptionNew !== null ? pfl.description : null,
    newDescription: descriptionNew,
    oldGenres: genresNew !== null ? pfl.genres : null,
    newGenres: genresNew,
    oldLinks: linksNewOrNull !== null ? pfl.links : null,
    newLinks: linksNewOrNull,
    oldRating: ratingNew !== null ? pfl.rating : null,
    newRating: ratingNew,
  });

  // Cover-only draft: just the cover, nothing else moves.
  const coverOnlyDraft = (): ProposalDraft => ({
    kind: 'update',
    oldChapter: pfl.progressChapter,
    newChapter: null,
    oldCoverPath: pfl.coverPath,
    newCoverUrl: arsip.coverUrl,
    oldStatus: pfl.status,
    newStatus: null,
    arsipUpdatedAt: arsip.updatedAt,
    pflUpdatedAt: pfl.progressUpdatedAt,
    oldDescription: null,
    newDescription: null,
    oldGenres: null,
    newGenres: null,
    oldLinks: null,
    newLinks: null,
    oldRating: null,
    newRating: null,
  });

  const chapterWins =
    arsip.chapter !== null && (pfl.progressChapter === null || arsip.chapter > pfl.progressChapter);
  const chapterLoses =
    pfl.progressChapter !== null && arsip.chapter !== null && arsip.chapter < pfl.progressChapter;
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
    return fullDraft('update');
  }
  if (chapterLoses && timeLoses) {
    // PFL wins on the chapter — but a missing cover can still be
    // filled (cover-only). Nothing else from the older Arsip side
    // is proposed.
    if (coverNew) return coverOnlyDraft();
    return null;
  }
  if (chapterWins || chapterLoses) {
    return fullDraft('conflict');
  }
  // No chapter disagreement.
  if (coverNew) {
    const draft = coverOnlyDraft();
    if (!timeLoses) {
      // The Arsip side is not older: other fresh fields ride along.
      if (statusNew) draft.newStatus = arsip.status;
      if (descriptionNew !== null) {
        draft.oldDescription = pfl.description;
        draft.newDescription = descriptionNew;
      }
      if (genresNew !== null) {
        draft.oldGenres = pfl.genres;
        draft.newGenres = genresNew;
      }
      if (linksNewOrNull !== null) {
        draft.oldLinks = pfl.links;
        draft.newLinks = linksNewOrNull;
      }
      if (ratingNew !== null) {
        draft.oldRating = pfl.rating;
        draft.newRating = ratingNew;
      }
    }
    return draft;
  }
  if (
    !timeLoses &&
    (statusNew ||
      descriptionNew !== null ||
      genresNew !== null ||
      linksNewOrNull !== null ||
      ratingNew !== null)
  ) {
    const draft = fullDraft('update');
    draft.newChapter = null;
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
    oldDescription: row.oldDescription,
    newDescription: row.newDescription,
    oldGenres: parseJsonStringList(row.oldGenres),
    newGenres: parseJsonStringList(row.newGenres),
    oldLinks: parseJsonLinks(row.oldLinks),
    newLinks: parseJsonLinks(row.newLinks),
    // v1.7.6: kesehatan link yang dihitung saat Refresh
    // ({ url: { status, reason } } | null = belum dicek).
    linkHealth: parseJsonLinkHealth(row.linkHealth),
    oldRating: row.oldRating,
    newRating: row.newRating,
    arsipUpdatedAt: row.arsipUpdatedAt,
    pflUpdatedAt: row.pflUpdatedAt,
    status: row.status,
    lastError: row.lastError,
    createdAt: row.createdAt,
  };
}

// Cover download with a Supabase Storage fallback (v1.6.5).
// The refresh only looks in the Storage bucket for comics whose
// cover_url is empty (v1.6.4), so a comic whose cover_url is SET
// but dead — 404, or a host the homelab cannot reach — never got a
// second chance: the proposal just failed. The apply now retries
// with the file the user saved in Arsip's "covers" bucket, resolved
// by arsipComicId through the same listing the refresh uses
// (list root -> user folders -> <user-id>/<comic-id>/, best-effort).
// The combined error names BOTH attempts, so the card shows what
// was actually tried. When Supabase is not configured the fallback
// is skipped silently and the original error is returned, exactly
// as if the fallback did not exist; when the fallback resolves to
// the very URL that just failed (e.g. cover_url was already a
// Storage public URL) it is not retried either.
export type CoverDownloadWithFallback =
  { coverPath: string; fromStorageFallback: boolean } | { error: string };

export async function downloadCoverWithStorageFallback(
  coverUrl: string,
  arsipComicId: string,
): Promise<CoverDownloadWithFallback> {
  const first = await downloadCoverToStorage(coverUrl);
  if ('coverPath' in first) return { coverPath: first.coverPath, fromStorageFallback: false };
  const lookup = await resolveCoverFromStorageForComic(arsipComicId);
  if (lookup.status === 'not-configured') return { error: first.error };
  if (lookup.status === 'not-found') {
    return { error: `${first.error}; tidak ada file cover di Storage` };
  }
  if (lookup.url === coverUrl) return { error: first.error };
  const second = await downloadCoverToStorage(lookup.url);
  if ('coverPath' in second) return { coverPath: second.coverPath, fromStorageFallback: true };
  return { error: `${first.error}; fallback Storage juga gagal: ${second.error}` };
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
      const chapterWins = storedChapter === null || data.currentChapter > storedChapter;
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

    // PFL side, loaded once: works (with cover + status +
    // description), progress rows, stored links, and the genres +
    // external links each work already has (for the old side of the
    // description/genres/links diff). Resolution per comic: stored
    // link first (authoritative), then normalized title.
    const allWorks = await db.select().from(works);
    const allProgress = await db.select().from(readingProgress);
    const allLinks = await db.select().from(arsipSyncLinks);
    const progressByWork = new Map(allProgress.map((row) => [row.workId, row] as const));
    const workByLink = new Map(allLinks.map((row) => [row.arsipComicId, row.workId] as const));
    const workByTitle = new Map<string, (typeof allWorks)[number]>();
    for (const row of allWorks) {
      const key = normalizeImportTitle(row.title);
      if (key !== '' && !workByTitle.has(key)) workByTitle.set(key, row);
    }
    // One join for every work's genres (no per-work query).
    const genresByWork = new Map<string, string[]>();
    const genreRows = await db
      .select({ workId: workGenres.workId, name: genres.name })
      .from(workGenres)
      .innerJoin(genres, eq(workGenres.genreId, genres.id));
    for (const row of genreRows) {
      const list = genresByWork.get(row.workId) ?? [];
      if (!list.includes(row.name)) list.push(row.name);
      genresByWork.set(row.workId, list);
    }
    const refsByWork = new Map<string, ArsipCatalogLink[]>();
    const allRefs = await db
      .select()
      .from(externalReferences)
      .where(eq(externalReferences.entityType, 'works'));
    for (const ref of allRefs) {
      const list = refsByWork.get(ref.entityId) ?? [];
      list.push({ label: ref.label, url: ref.url });
      refsByWork.set(ref.entityId, list);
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
              description: workRow.description,
              genres: genresByWork.get(workRow.id) ?? [],
              links: refsByWork.get(workRow.id) ?? [],
              rating: workRow.rating,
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
        oldDescription: draft.oldDescription,
        newDescription: draft.newDescription,
        oldGenres: draft.oldGenres === null ? null : JSON.stringify(draft.oldGenres),
        newGenres: draft.newGenres === null ? null : JSON.stringify(draft.newGenres),
        oldLinks: draft.oldLinks === null ? null : JSON.stringify(draft.oldLinks),
        newLinks: draft.newLinks === null ? null : JSON.stringify(draft.newLinks),
        oldRating: draft.oldRating,
        newRating: draft.newRating,
        arsipUpdatedAt: draft.arsipUpdatedAt,
        pflUpdatedAt: draft.pflUpdatedAt,
        status: 'pending',
        decidedAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    // Kesehatan link (v1.7.6): cek link baca yang dibawa proposal
    // (HEAD/GET, timeout pendek) supaya kartu proposal bisa menandai
    // "Link mati" / "Tidak bisa dicek" + alasannya. 403/bot-check =
    // 'unknown', BUKAN mati (lib/link-health.ts). Best-effort dan
    // dibatasi: maks 60 URL per refresh, konkurensi 6, timeout 4
    // detik per link — link di luar batas dibiarkan belum dicek
    // (link_health NULL), refresh tidak pernah gagal karenanya.
    const healthUrls: string[] = [];
    for (const draft of drafts) {
      const links = parseJsonLinks(draft.newLinks ?? null);
      if (links === null) continue;
      for (const link of links) {
        if (healthUrls.length < 60 && !healthUrls.includes(link.url)) {
          healthUrls.push(link.url);
        }
      }
    }
    if (healthUrls.length > 0) {
      try {
        const health = await checkLinksHealth(healthUrls, globalThis.fetch, {
          concurrency: 6,
          timeoutMs: 4_000,
        });
        for (const draft of drafts) {
          const links = parseJsonLinks(draft.newLinks ?? null);
          if (links === null) continue;
          const perUrl: Record<string, { status: string; reason: string }> = {};
          for (const link of links) {
            const entry = health.get(link.url);
            if (entry !== undefined) perUrl[link.url] = entry;
          }
          if (Object.keys(perUrl).length > 0) {
            draft.linkHealth = JSON.stringify(perUrl);
          }
        }
      } catch (err) {
        console.warn('link health check during refresh failed', err);
      }
    }

    // Dedupe: drop the still-pending proposals for the comics this
    // refresh saw, then insert the fresh ones — one pending proposal
    // per comic, never a double.
    const seenComicIds = [...new Set(catalog.comics.map((comic) => comic.arsipComicId))];
    db.transaction((tx) => {
      if (seenComicIds.length > 0) {
        tx.delete(arsipSyncProposals)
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
      // Cover stats (v1.6.4): where each checked comic's cover came
      // from — full URL, storage-relative path, Storage listing, or
      // still missing. Shown in the refresh summary on the page.
      coverStats: catalog.coverStats,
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

  // Shared apply logic for one proposal (single apply + apply-all).
  // The caller guarantees the proposal exists and is still pending.
  // Returns the same shape the single-apply endpoint returns.
  // 'add' creates the work + link (+ progress, genres, external
  // references); 'update' applies the Arsip values; 'conflict' applies
  // the side the caller picks ('pfl' marks it applied without changing
  // data). A failed cover download on 'update'/'conflict' returns
  // applied:false and changes nothing (retryable); on 'add' the work is
  // still created and the failure is reported as coverError.
  interface ApplyProposalResult {
    applied: boolean;
    proposalId?: string;
    workId?: string | null;
    kind?: ProposalKind;
    error?: string;
    coverError?: string;
    /** True when the cover came from the Storage fallback (v1.6.5). */
    coverFromStorageFallback?: boolean;
    /** Tipe komik hasil inferensi link saat apply 'add' (v1.8.1). */
    mediaType?: string;
    mediaTypeEvidence?: string;
    /** Konflik/gagal inferensi — apply tetap jalan, fallback manga. */
    mediaTypeWarning?: string;
    /**
     * Status Arsip 'completed' tidak diterapkan (v1.8.16, P1-2):
     * karya baru dari Arsip tidak pernah lolos gate (tanpa karakter/
     * cast) — karya dibuat sebagai Rencana, user menandai Selesai
     * sesudah data lengkap. Apply tetap jalan (applied: true).
     */
    statusWarning?: string;
  }

  // v1.6.3 — persistent apply errors: a failed apply stores its
  // message on the proposal (last_error), so the card can show WHY it
  // failed even after a reload. Best-effort on purpose: persisting
  // the error must never mask the apply outcome, so a failure to
  // write it is swallowed here.
  async function saveApplyError(proposalId: string, error: string): Promise<void> {
    try {
      await db
        .update(arsipSyncProposals)
        .set({ lastError: error, updatedAt: Date.now() })
        .where(eq(arsipSyncProposals.id, proposalId));
    } catch {
      // The apply result is what matters; a lost error note is not.
    }
  }

  // Wrapper around the real apply logic: on success the stored error
  // (if any) is cleared, on failure it is saved. A thrown error is
  // also recorded before it propagates to the caller.
  async function applyProposalRow(
    proposal: ArsipSyncProposal,
    side: 'arsip' | 'pfl',
  ): Promise<ApplyProposalResult> {
    try {
      const result = await applyProposalRowInner(proposal, side);
      if (result.applied) {
        await db
          .update(arsipSyncProposals)
          .set({ lastError: null, updatedAt: Date.now() })
          .where(eq(arsipSyncProposals.id, proposal.id));
      } else if (result.error !== undefined) {
        await saveApplyError(proposal.id, result.error);
      }
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      await saveApplyError(proposal.id, message);
      throw err;
    }
  }

  async function applyProposalRowInner(
    proposal: ArsipSyncProposal,
    side: 'arsip' | 'pfl',
  ): Promise<ApplyProposalResult> {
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
        kind: proposal.kind as ProposalKind,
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
      // v1.6.5: a failed primary URL retries from the Storage bucket
      // before giving up (downloadCoverWithStorageFallback).
      let coverPath: string | null = null;
      let coverError: string | undefined;
      let usedStorageFallback = false;
      if (proposal.newCoverUrl !== null) {
        const downloaded = await downloadCoverWithStorageFallback(
          proposal.newCoverUrl,
          proposal.arsipComicId,
        );
        if ('coverPath' in downloaded) {
          coverPath = downloaded.coverPath;
          usedStorageFallback = downloaded.fromStorageFallback;
        } else {
          coverError = downloaded.error;
        }
      }

      const workId = await nextWorkIdForTitle(proposal.title);
      // Gate Selesai (v1.8.16, P1-2): status Arsip 'completed' TIDAK
      // boleh langsung jadi status PFL — karya baru dari Arsip tidak
      // punya karakter/cast, jadi gate pasti gagal. Karya dibuat
      // sebagai Rencana; user menandai Selesai sesudah data lengkap.
      const statusWarning =
        proposal.newStatus === 'completed'
          ? "status Arsip 'completed' tidak diterapkan — karya baru belum lolos gate kelengkapan; tandai Selesai sesudah data lengkap"
          : undefined;
      const workStatus = statusWarning !== undefined ? 'planned' : (proposal.newStatus ?? 'planned');
      const progressStatus =
        statusWarning !== undefined
          ? 'planned'
          : proposal.newStatus !== null && PROGRESS_STATUSES.has(proposal.newStatus)
            ? proposal.newStatus
            : 'planned';
      const needsProgress =
        proposal.newChapter !== null ||
        progressStatus === 'reading' ||
        progressStatus === 'watching' ||
        progressStatus === 'completed';
      const progressId = randomUUID();
      // Full data (v1.6.2): the proposal carries the Arsip note as
      // description, the Arsip genre labels, and the reading links —
      // same shape the Arsip import stores (external_references).
      const newGenres = parseJsonStringList(proposal.newGenres);
      const newLinks = parseJsonLinks(proposal.newLinks);
      // v1.8.1: inferensi manga/manhwa/manhua dari link baca Arsip
      // (classifier yang sama dengan bulk-apply; Shinigami tanpa
      // fetch = manhwa). Dulu hardcode 'manga' — akar salah label.
      // Inferensi TIDAK PERNAH menggagalkan apply: konflik/tak
      // dikenali/fetch gagal -> fallback 'manga' + warning di hasil
      // dan activity log, karya tetap dibuat.
      let inferredMediaType = 'manga';
      let mediaTypeEvidence: string | undefined;
      let mediaTypeWarning: string | undefined;
      try {
        const classification = await classifyComicFromLinks(
          (newLinks ?? []).map((link) => link.url),
        );
        if (classification.mediaType !== null) {
          inferredMediaType = classification.mediaType;
          mediaTypeEvidence = classification.evidence
            .map((item) => `${item.mediaType} (${item.evidence})`)
            .join('; ');
        } else if (classification.conflict) {
          mediaTypeWarning =
            'bukti link bertentangan (' +
            classification.evidence
              .map((item) => `${item.mediaType} (${item.evidence})`)
              .join('; ') +
            ') — disimpan sebagai manga, cek manual';
        } else if ((newLinks ?? []).length > 0) {
          const reasons = [
            ...classification.unknownLinks.map((url) => `link tak dikenal: ${url}`),
            ...classification.failures,
          ];
          mediaTypeWarning =
            'asal komik tidak terbukti dari link' +
            (reasons.length > 0 ? ` (${reasons.join('; ')})` : '') +
            ' — disimpan sebagai manga, cek manual';
        }
      } catch (err) {
        mediaTypeWarning = `inferensi tipe komik gagal (${err instanceof Error ? err.message : 'unknown error'}) — disimpan sebagai manga`;
      }
      const workValues: NewWork = {
        id: workId,
        title: proposal.title,
        originalTitle: null,
        altTitles: null,
        description: proposal.newDescription ?? '',
        mediaType: inferredMediaType,
        status: workStatus,
        releaseYear: null,
        author: '',
        artist: '',
        studio: '',
        publisher: '',
        rating: proposal.newRating,
        coverPath,
        createdAt: now,
        updatedAt: now,
      };
      db.transaction((tx) => {
        tx.insert(works).values(workValues).run();
        if (newGenres !== null && newGenres.length > 0) {
          replaceWorkGenres(tx, workId, newGenres, now);
        }
        if (newLinks !== null) {
          for (const ref of newLinks) {
            tx.insert(externalReferences)
              .values({
                id: randomUUID(),
                entityType: 'works',
                entityId: workId,
                label: ref.label,
                url: ref.url,
                createdAt: now,
                updatedAt: now,
              })
              .run();
          }
        }
        if (needsProgress) {
          tx.insert(readingProgress)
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
        tx.insert(arsipSyncLinks)
          .values({
            id: randomUUID(),
            arsipComicId: proposal.arsipComicId,
            workId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.update(arsipSyncProposals)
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
          currentPage: null,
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
        mediaType: inferredMediaType,
        ...(mediaTypeEvidence !== undefined ? { mediaTypeEvidence } : {}),
        ...(mediaTypeWarning !== undefined ? { mediaTypeWarning } : {}),
        ...(coverError !== undefined ? { coverError } : {}),
        ...(usedStorageFallback ? { coverFromStorageFallback: true } : {}),
        ...(statusWarning !== undefined ? { statusWarning } : {}),
      });
      // Log rating (v1.7.6): karya baru dari Arsip yang membawa
      // rating tercatat riwayatnya (aktor Arsip Refresh).
      if (proposal.newRating !== null) {
        await logRatingChange({
          workId,
          kind: 'personal',
          source: null,
          oldValue: null,
          newValue: proposal.newRating,
          scale: 100,
          actor: 'Arsip Refresh',
        });
      }
      return {
        applied: true,
        proposalId: proposal.id,
        workId,
        kind: 'add',
        mediaType: inferredMediaType,
        ...(mediaTypeEvidence !== undefined ? { mediaTypeEvidence } : {}),
        ...(mediaTypeWarning !== undefined ? { mediaTypeWarning } : {}),
        ...(coverError !== undefined ? { coverError } : {}),
        ...(usedStorageFallback ? { coverFromStorageFallback: true } : {}),
        ...(statusWarning !== undefined ? { statusWarning } : {}),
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
    // update proposals in routes/updates.ts. v1.6.5: a failed
    // primary URL retries from the Storage bucket before giving up
    // (downloadCoverWithStorageFallback); only when BOTH attempts
    // fail does the proposal stay pending, with the combined error.
    let newCoverPath: string | null = null;
    let usedStorageFallback = false;
    const workRow = await db
      .select({ coverPath: works.coverPath, description: works.description, rating: works.rating })
      .from(works)
      .where(eq(works.id, work.id))
      .limit(1);
    if (proposal.newCoverUrl !== null) {
      if (workRow[0]?.coverPath === null || workRow[0]?.coverPath === undefined) {
        const downloaded = await downloadCoverWithStorageFallback(
          proposal.newCoverUrl,
          proposal.arsipComicId,
        );
        if (!('coverPath' in downloaded)) {
          return { applied: false, error: downloaded.error };
        }
        newCoverPath = downloaded.coverPath;
        usedStorageFallback = downloaded.fromStorageFallback;
      }
    }

    // Lock Selesai (v1.8.16, P1-1): chapter karya yang sudah Selesai
    // terkunci — proposal yang mengubah chapter-nya ditolak utuh
    // sebelum ada yang ditulis, supaya proposal tetap pending.
    if (
      proposal.newChapter !== null &&
      existing !== undefined &&
      existing.status === 'completed' &&
      proposal.newChapter !== existing.currentChapter
    ) {
      return {
        applied: false,
        error:
          'posisi karya yang sudah Selesai terkunci (PROGRESS_LOCKED) — ubah statusnya dulu bila karya ini belum tamat',
      };
    }

    const workPatch: Partial<NewWork> = { updatedAt: now };
    if (newCoverPath !== null) workPatch.coverPath = newCoverPath;
    if (
      proposal.newDescription !== null &&
      proposal.newDescription !== (workRow[0]?.description ?? '')
    ) {
      workPatch.description = proposal.newDescription;
    }
    // v1.7.0 rating: proposal hanya membawa rating kalau Arsip punya
    // sinyal DAN berbeda — terapkan apa adanya (tidak pernah 0).
    if (proposal.newRating !== null && proposal.newRating !== (workRow[0]?.rating ?? null)) {
      workPatch.rating = proposal.newRating;
    }
    await db.update(works).set(workPatch).where(eq(works.id, work.id));
    // Log rating (v1.7.6): perubahan rating dari Arsip tercatat
    // riwayatnya; nilai sama tidak menulis log.
    if (workPatch.rating !== undefined) {
      await logRatingChange({
        workId: work.id,
        kind: 'personal',
        source: null,
        oldValue: workRow[0]?.rating ?? null,
        newValue: workPatch.rating,
        scale: 100,
        actor: 'Arsip Refresh',
      });
    }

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
    // Full data (v1.6.2): genres replace only when the proposal
    // carries a non-empty list that differs from the stored old side
    // (an empty Arsip genre list never wipes PFL genres); links are
    // add-missing-only — user-made links are never deleted.
    const updGenres = parseJsonStringList(proposal.newGenres);
    const oldGenres = parseJsonStringList(proposal.oldGenres) ?? [];
    if (updGenres !== null && updGenres.length > 0 && !sameStringList(updGenres, oldGenres)) {
      db.transaction((tx) => {
        replaceWorkGenres(tx, work.id, updGenres, now);
      });
    }
    const updLinks = parseJsonLinks(proposal.newLinks);
    const oldLinks = parseJsonLinks(proposal.oldLinks) ?? [];
    if (updLinks !== null) {
      const toAdd = missingLinks(updLinks, oldLinks);
      if (toAdd.length > 0) {
        db.transaction((tx) => {
          for (const ref of toAdd) {
            tx.insert(externalReferences)
              .values({
                id: randomUUID(),
                entityType: 'works',
                entityId: work.id,
                label: ref.label,
                url: ref.url,
                createdAt: now,
                updatedAt: now,
              })
              .run();
          }
        });
      }
    }

    // Transisi status PALING AKHIR (v1.8.16, P1-2): gate dicek pada
    // state sesudah cover/deskripsi/genre/link proposal diterapkan,
    // supaya proposal yang sekaligus melengkapi kekurangan terakhir
    // tidak ditolak sia-sia. Bila gate gagal, perubahan lain SUDAH
    // diterapkan dan proposal tetap pending — terapkan lagi sesudah
    // karya dilengkapi (field non-status idempotent).
    const currentProgress = await findProgressByWork(work.id);
    if (proposal.newStatus !== null && proposal.newStatus !== work.status) {
      if (proposal.newStatus === 'completed') {
        const done = await markWorkCompleted(work.id);
        if (!done.ok) {
          const summary = done.report.missing.map((item) => item.message).join('; ');
          return {
            applied: false,
            error:
              `status Selesai ditolak gate (${done.report.missing.length} kekurangan): ${summary} — ` +
              'perubahan lain proposal ini sudah diterapkan; lengkapi karya lalu terapkan lagi',
          };
        }
      } else {
        await db.update(works).set({ status: proposal.newStatus, updatedAt: now }).where(eq(works.id, work.id));
        if (currentProgress !== undefined && currentProgress.status !== proposal.newStatus) {
          await db
            .update(readingProgress)
            .set({ status: proposal.newStatus, updatedAt: now })
            .where(eq(readingProgress.id, currentProgress.id));
        }
        await syncWorkStatusFromProgress(work.id, proposal.newStatus);
      }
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
      oldRating: proposal.oldRating,
      newRating: proposal.newRating,
      ...(usedStorageFallback ? { coverFromStorageFallback: true } : {}),
    });
    return {
      applied: true,
      proposalId: proposal.id,
      workId: work.id,
      kind: proposal.kind as ProposalKind,
      ...(usedStorageFallback ? { coverFromStorageFallback: true } : {}),
    };
  }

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
    return applyProposalRow(proposal, side);
  });

  // Apply ALL pending proposals (v1.6.2) — one server-side loop, not
  // one request per proposal from the client. 'conflict' proposals
  // are SKIPPED (they need an explicit side choice — never
  // auto-resolved); a failed cover download on an 'update' leaves
  // that proposal pending and records it in `failed`, and the loop
  // continues with the next one. Nothing is rolled back: proposals
  // applied before a failure stay applied, and the summary says so.
  // v1.6.3: the /sync-arsip page drives the same work per proposal
  // from the client instead (so it can show live progress), but this
  // endpoint stays as the API equivalent — same semantics, same
  // summary shape.
  app.post('/api/sync/arsip/proposals/apply-all', async () => {
    const pending = await db
      .select()
      .from(arsipSyncProposals)
      .where(eq(arsipSyncProposals.status, 'pending'))
      .orderBy(asc(arsipSyncProposals.title));
    let applied = 0;
    let skipped = 0;
    const failed: { id: string; title: string; error: string }[] = [];
    for (const row of pending) {
      if (row.kind === 'conflict') {
        skipped += 1;
        continue;
      }
      const fresh = await db
        .select()
        .from(arsipSyncProposals)
        .where(eq(arsipSyncProposals.id, row.id))
        .limit(1);
      const proposal = fresh[0];
      if (proposal === undefined || proposal.status !== 'pending') {
        skipped += 1;
        continue;
      }
      try {
        const result = await applyProposalRow(proposal, 'arsip');
        if (result.applied) {
          applied += 1;
        } else {
          failed.push({
            id: proposal.id,
            title: proposal.title,
            error: result.error ?? 'tidak bisa diterapkan',
          });
        }
      } catch (err) {
        failed.push({
          id: proposal.id,
          title: proposal.title,
          error: err instanceof Error ? err.message : 'unknown error',
        });
      }
    }
    return { applied, failed, skipped, total: pending.length };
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
      .set({ status: 'rejected', lastError: null, decidedAt: now, updatedAt: now })
      .where(eq(arsipSyncProposals.id, proposal.id));
    return { rejected: true, proposalId: proposal.id };
  });
}
