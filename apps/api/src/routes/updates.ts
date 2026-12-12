import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  arsipSyncLinks,
  externalReferences,
  updateProposals,
  watchlist,
  works,
  type NewWork,
  type Work,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { MEDIA_TYPE_VALUES } from '../lib/media-types.js';
import {
  ORIGIN_COUNTRY_VALUES,
  requiresOriginCountry,
} from '../lib/origin-countries.js';
import { fetchArsipComicLinks } from '../lib/arsip-supabase.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { checkLinksHealth } from '../lib/link-health.js';
import {
  matchWork,
  parseSourceUrl,
  type ParsedSourceUrl,
  type TitleMatch,
} from '../lib/resolve.js';
import {
  fetchSourceSnapshot,
  SourceError,
  type SourceSnapshot,
  type UpdateSource,
} from '../lib/sources.js';
import { downloadCoverToStorage } from '../lib/storage.js';
import { slugifyName } from './works.js';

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

const SOURCE_VALUES = [
  'mangadex',
  'jikan',
  'anilist',
  'shinigami',
  'komiku',
  'mydramalist',
] as const;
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
  status: z
    .enum([...PROPOSAL_STATUSES, 'all'])
    .optional()
    .default('pending'),
});

const proposalIdsBodySchema = z.object({
  proposalIds: z.array(z.string().min(1)),
});

// Media-type vocabulary: lib/media-types.ts (cermin MEDIA_TYPES di
// packages/shared; API tidak depend ke @pfl/shared).

const WORK_STATUS_VALUES = [
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
] as const;

const resolveBodySchema = z.object({
  sourceUrl: z.string().url(),
});

const createFromLinkBodySchema = z.object({
  sourceUrl: z.string().url(),
  mediaType: z.enum(MEDIA_TYPE_VALUES).optional(),
  // Negara asal (wajib drama/series di form karya; di jalur link ini
  // opsional supaya tempel link MDL tidak gagal — bila kosong karya
  // tetap dibuat dan respons membawa originCountryWarning).
  originCountry: z.enum(ORIGIN_COUNTRY_VALUES).optional(),
});

function toWatchlistItem(
  row: typeof watchlist.$inferSelect,
  workTitle: string,
): {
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

// ---------------------------------------------------------------------------
// Link-only flow — resolve one pasted link (shared by /resolve and
// /create-from-link; writes nothing). Steps: parse the URL, fetch the
// source snapshot, require a title. A source failure is a 502 with
// the SourceError message (per-source, never a crash); an
// unrecognized link is a 400; a snapshot without a title is a 502 —
// the title is never guessed or left empty.
//
// ONE exception: when the snapshot fetch fails but the link itself
// already identifies a work in the library (a stored external
// reference pointing at the same source+id, or the title slug in a
// MangaDex link matching a work title), resolve still answers 200
// with that match plus `snapshotError` — the client pre-selects the
// work and shows the fetch failure as a warning instead of losing
// the match entirely (live 10 Des 2026: api.mangadex.org
// unreachable from the homelab, dropdown stayed empty even though
// the pasted link was Damn Reincarnation).
// ---------------------------------------------------------------------------

interface ResolvedLink {
  source: UpdateSource;
  externalId: string;
  sourceUrl: string;
  title: string;
  mediaType: string;
  snapshot: SourceSnapshot;
}

type ResolveLinkResult =
  | { ok: true; resolved: ResolvedLink; snapshotError?: string }
  | { ok: false; status: number; code: string; message: string };

/**
 * Identify a work from a pasted link WITHOUT fetching the source
 * snapshot — used only when the snapshot fetch failed. Two signals,
 * in order:
 * (a) a stored external reference (entityType 'work') whose URL
 * parses to the same source + external id;
 * (b) the title slug carried by the link (MangaDex /title/<uuid>/<slug>,
 * Komiku's slug is already its external id) matched against work
 * titles with the same >= 60 scoring as matchWork.
 * A slug hit only ever pre-selects the work in the UI (the user can
 * still change it and must click "Tambah pantauan"); it never
 * creates or updates anything by itself.
 */
async function matchWorkWithoutSnapshot(parsed: ParsedSourceUrl): Promise<TitleMatch | null> {
  const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
  const refs = await db
    .select({ entityId: externalReferences.entityId, url: externalReferences.url })
    .from(externalReferences)
    .where(eq(externalReferences.entityType, 'work'));
  const wantedId = parsed.externalId.toLowerCase();
  for (const ref of refs) {
    const refParsed = parseSourceUrl(ref.url);
    if (
      refParsed !== null &&
      refParsed.source === parsed.source &&
      refParsed.externalId.toLowerCase() === wantedId
    ) {
      const work = allWorks.find((item) => item.id === ref.entityId);
      if (work !== undefined) {
        return { workId: work.id, title: work.title, score: 100 };
      }
    }
  }
  if (parsed.slug !== undefined && parsed.slug !== '') {
    return matchWork(parsed.slug.replace(/-/g, ' '), allWorks);
  }
  return null;
}

async function resolveLink(sourceUrl: string): Promise<ResolveLinkResult> {
  const parsed = parseSourceUrl(sourceUrl);
  if (parsed === null) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message:
        `unrecognized source link: ${sourceUrl} ` +
        '(expected a MangaDex, MyAnimeList, AniList, Shinigami, Komiku, or MyDramaList title link)',
    };
  }
  // Link orang MyDramaList (/people/...) bukan link judul: tidak ada
  // karya yang bisa dibuat/dipantau dari situ. Pesan ini yang tampil
  // di UI — bukan "tidak dikenali" (link-nya dikenali sebagai MDL).
  if (parsed.kind === 'person') {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message:
        'tautan orang MyDramaList bukan tautan judul — ' +
        'tempel tautan drama (mydramalist.com/<id>-<judul>) untuk membuat/mantau karya',
    };
  }
  // The media type the fetch needs: /manga/ vs /anime/ for Jikan and
  // AniList, "manhwa" for Shinigami, "drama" for MyDramaList, "manga"
  // for MangaDex and Komiku (Komiku's own "Tipe:" hint only decides
  // the stored type, below).
  const fetchMediaType =
    parsed.source === 'jikan' || parsed.source === 'anilist'
      ? (parsed.kind ?? 'manga')
      : parsed.source === 'shinigami'
        ? 'manhwa'
        : parsed.source === 'mydramalist'
          ? 'drama'
          : 'manga';
  let snapshot: SourceSnapshot;
  try {
    snapshot = await fetchSourceSnapshot(parsed.source, parsed.externalId, fetchMediaType);
  } catch (err) {
    const message =
      err instanceof SourceError
        ? err.message
        : err instanceof Error
          ? `${parsed.source}: ${err.message}`
          : `${parsed.source}: unknown error`;
    // Snapshot unreachable — but the link itself may already identify
    // a work in the library. Return that match (plus the fetch error)
    // instead of a bare 502, so the client can pre-select the work.
    const fallback = await matchWorkWithoutSnapshot(parsed);
    if (fallback !== null) {
      return {
        ok: true,
        resolved: {
          source: parsed.source,
          externalId: parsed.externalId,
          sourceUrl,
          title: fallback.title,
          mediaType: fetchMediaType,
          snapshot: {},
        },
        snapshotError: message,
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'UPSTREAM_ERROR',
      message,
    };
  }
  const title = snapshot.title?.trim();
  if (title === undefined || title === '') {
    return {
      ok: false,
      status: 502,
      code: 'UPSTREAM_ERROR',
      message: `${parsed.source} did not return a title for ${parsed.externalId}`,
    };
  }
  // v1.8.1: hint asal dari snapshot dipakai untuk SEMUA sumber komik
  // (MangaDex originalLanguage, AniList countryOfOrigin, Jikan type,
  // Shinigami manhwa, Komiku Tipe) — dulu hanya Komiku, sisanya
  // selalu 'manga' sehingga manhwa/manhua salah label. Anime/drama
  // tidak pernah ditimpa hint komik; override user di create-from-link
  // tetap menang di atas ini.
  const mediaType =
    fetchMediaType === 'anime' || fetchMediaType === 'drama'
      ? fetchMediaType
      : (snapshot.mediaTypeHint ?? fetchMediaType);
  return {
    ok: true,
    resolved: {
      source: parsed.source,
      externalId: parsed.externalId,
      sourceUrl,
      title,
      mediaType,
      snapshot,
    },
  };
}

// Work ids follow the seed convention (id = slug of the title); a
// taken slug gets a -2, -3, ... suffix — same logic as
// routes/imports.ts (which this file must not depend on).
function nextWorkId(title: string, taken: Set<string>): string {
  const base = slugifyName(title);
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  let n = 2;
  for (;;) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
    n += 1;
  }
}

// works.latest/total columns are integers; a snapshot decimal (e.g.
// Komiku 489.5) is stored floored, the same convention the apply
// step uses (Number.parseInt). Undefined stays null.
function floorOrNull(value: number | undefined): number | null {
  return value === undefined ? null : Math.floor(value);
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
  if (snapshot.latestChapter !== undefined && snapshot.latestChapter !== work.latestChapter) {
    out.push({
      field: 'latest_chapter',
      oldValue: numOrNull(work.latestChapter),
      newValue: String(snapshot.latestChapter),
    });
  }
  if (snapshot.latestEpisode !== undefined && snapshot.latestEpisode !== work.latestEpisode) {
    out.push({
      field: 'latest_episode',
      oldValue: numOrNull(work.latestEpisode),
      newValue: String(snapshot.latestEpisode),
    });
  }
  if (snapshot.status !== undefined && snapshot.status !== work.status) {
    out.push({ field: 'status', oldValue: work.status, newValue: snapshot.status });
  }
  if (snapshot.totalChapter !== undefined && snapshot.totalChapter !== work.totalChapter) {
    out.push({
      field: 'total_chapter',
      oldValue: numOrNull(work.totalChapter),
      newValue: String(snapshot.totalChapter),
    });
  }
  if (snapshot.totalEpisode !== undefined && snapshot.totalEpisode !== work.totalEpisode) {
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
      sendError(reply, 409, 'CONFLICT', `work ${workId} is already watched on ${source}`);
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
        sendError(reply, 409, 'CONFLICT', `work ${workId} is already watched on ${source}`);
        return;
      }
      throw err;
    }
    const created = (await db.select().from(watchlist).where(eq(watchlist.id, id)).limit(1))[0];
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'watchlist entry was not created');
      return;
    }
    return reply.status(201).send(toWatchlistItem(created, work.title));
  });

  app.delete('/api/updates/watchlist/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = await db
      .select({ id: watchlist.id })
      .from(watchlist)
      .where(eq(watchlist.id, id))
      .limit(1);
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
            isEnding: candidate.field === 'status' && candidate.newValue === 'completed' ? 1 : 0,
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
      .where(status === 'all' ? undefined : eq(updateProposals.status, status))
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

  // -----------------------------------------------------------------------
  // Link-only flow — resolve a pasted link, then optionally create the
  // work from it. Both endpoints are private-only like the rest of
  // /api/updates (not in PUBLIC_GET_PREFIXES, lib/mode-guard.ts).
  //
  // POST /api/updates/resolve — no DB writes: parse the link, fetch
  // the source snapshot, match the source title against the works in
  // the DB, and return the snapshot + the best match (or null).
  // POST /api/updates/create-from-link — same resolve, then: a title
  // match (score >= 60) is a 409 duplicate, never a second copy;
  // otherwise create the work + an externalReferences row + a
  // watchlist row and answer 201. A failed cover download never
  // blocks creation (same best-effort rule as the import routes).
  // -----------------------------------------------------------------------

  app.post('/api/updates/resolve', async (request, reply) => {
    const parsed = resolveBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const result = await resolveLink(parsed.data.sourceUrl);
    if (!result.ok) {
      sendError(reply, result.status, result.code, result.message);
      return;
    }
    const { resolved } = result;
    const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
    const match = matchWork(resolved.title, allWorks);

    // Link baca Arsip + kesehatan link (v1.7.6): kalau karya yang
    // cocok sudah tertaut ke Arsip (arsip_sync_links), ambil link
    // bacanya dari Arsip supaya ikut terisi otomatis di UI (user
    // tinggal menekan "Tambah link Arsip" — link PFL yang sudah ada
    // tidak pernah ditimpa/dihapus). Kesehatan link yang ditempel +
    // link Arsip dicek sekalian (403/bot-check = 'unknown', bukan
    // mati). Semuanya best-effort: kegagalan di sini tidak pernah
    // menggagalkan resolve.
    let arsipLinks: { label: string; url: string }[] | null = null;
    if (match !== null) {
      const linkRows = await db
        .select()
        .from(arsipSyncLinks)
        .where(eq(arsipSyncLinks.workId, match.workId))
        .limit(1);
      if (linkRows[0] !== undefined) {
        arsipLinks = await fetchArsipComicLinks(linkRows[0].arsipComicId);
      }
    }
    let linkHealth: Record<string, { status: string; reason: string }> | null = null;
    try {
      const urlsToCheck = [
        parsed.data.sourceUrl,
        ...(arsipLinks ?? []).map((link) => link.url),
      ].slice(0, 8);
      const health = await checkLinksHealth(urlsToCheck, globalThis.fetch, {
        concurrency: 4,
        timeoutMs: 5_000,
      });
      linkHealth = Object.fromEntries(health);
    } catch (err) {
      console.warn('link health check during resolve failed', err);
    }

    return {
      source: resolved.source,
      externalId: resolved.externalId,
      title: resolved.title,
      ...(resolved.snapshot.status !== undefined ? { status: resolved.snapshot.status } : {}),
      ...(resolved.snapshot.latestChapter !== undefined
        ? { latestChapter: resolved.snapshot.latestChapter }
        : {}),
      ...(resolved.snapshot.latestEpisode !== undefined
        ? { latestEpisode: resolved.snapshot.latestEpisode }
        : {}),
      ...(resolved.snapshot.totalChapter !== undefined
        ? { totalChapter: resolved.snapshot.totalChapter }
        : {}),
      ...(resolved.snapshot.totalEpisode !== undefined
        ? { totalEpisode: resolved.snapshot.totalEpisode }
        : {}),
      ...(resolved.snapshot.coverUrl !== undefined ? { coverUrl: resolved.snapshot.coverUrl } : {}),
      mediaType: resolved.mediaType,
      originCountry: null,
      ...(requiresOriginCountry(resolved.mediaType)
        ? {
            originCountryWarning:
              'negara asal wajib untuk drama/series — pilih saat membuat karya',
          }
        : {}),
      ...(resolved.snapshot.mediaTypeEvidence !== undefined
        ? { mediaTypeEvidence: resolved.snapshot.mediaTypeEvidence }
        : {}),
      match:
        match === null ? null : { workId: match.workId, title: match.title, score: match.score },
      // v1.7.6: link baca Arsip karya yang cocok (null = karya belum
      // tertaut Arsip / Supabase belum dikonfigurasi) + kesehatan
      // link yang ditempel dan link Arsip itu.
      arsipLinks,
      linkHealth,
      // Partial resolve (snapshot fetch failed but the link matched a
      // work): the client pre-selects the match and shows this as a
      // warning, not a failed resolve.
      ...(result.snapshotError !== undefined ? { snapshotError: result.snapshotError } : {}),
    };
  });

  app.post('/api/updates/create-from-link', async (request, reply) => {
    const parsed = createFromLinkBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const result = await resolveLink(parsed.data.sourceUrl);
    if (!result.ok) {
      sendError(reply, result.status, result.code, result.message);
      return;
    }
    const { resolved } = result;

    const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
    const match = matchWork(resolved.title, allWorks);
    if (match !== null) {
      return reply.status(409).send({
        error: {
          code: 'CONFLICT',
          message: `a work titled "${match.title}" already exists (match score ${match.score})`,
        },
        existingWorkId: match.workId,
      });
    }

    const mediaType = parsed.data.mediaType ?? resolved.mediaType;
    const status =
      resolved.snapshot.status !== undefined &&
      (WORK_STATUS_VALUES as readonly string[]).includes(resolved.snapshot.status)
        ? resolved.snapshot.status
        : 'planned';
    const latestChapter = floorOrNull(resolved.snapshot.latestChapter);
    const latestEpisode = floorOrNull(resolved.snapshot.latestEpisode);
    const totalChapter = floorOrNull(resolved.snapshot.totalChapter);
    const totalEpisode = floorOrNull(resolved.snapshot.totalEpisode);

    // Cover download is best-effort: a failure leaves coverPath null
    // and is reported as coverError, never a failed creation.
    let coverPath: string | null = null;
    let coverError: string | undefined;
    if (resolved.snapshot.coverUrl !== undefined) {
      const downloaded = await downloadCoverToStorage(resolved.snapshot.coverUrl);
      if ('coverPath' in downloaded) {
        coverPath = downloaded.coverPath;
      } else {
        coverError = downloaded.error;
      }
    }

    const ids = new Set(allWorks.map((work) => work.id));
    const id = nextWorkId(resolved.title, ids);
    const now = Date.now();
    const watchlistId = randomUUID();
    try {
      db.transaction((tx) => {
        tx.insert(works)
          .values({
            id,
            title: resolved.title,
            originalTitle: null,
            altTitles: null,
            description: '',
            mediaType,
            originCountry: parsed.data.originCountry ?? null,
            status,
            releaseYear: null,
            author: '',
            artist: '',
            studio: '',
            publisher: '',
            rating: null,
            coverPath,
            totalChapter,
            totalEpisode,
            latestChapter,
            latestEpisode,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(externalReferences)
          .values({
            id: randomUUID(),
            entityType: 'works',
            entityId: id,
            label: resolved.source,
            url: resolved.sourceUrl,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(watchlist)
          .values({
            id: watchlistId,
            workId: id,
            source: resolved.source,
            externalId: resolved.externalId,
            sourceUrl: resolved.sourceUrl,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      });
    } catch (err) {
      sendError(
        reply,
        500,
        'INTERNAL_ERROR',
        `could not create work: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return;
    }

    const createdWatchlist = (
      await db.select().from(watchlist).where(eq(watchlist.id, watchlistId)).limit(1)
    )[0];
    if (createdWatchlist === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'watchlist entry was not created');
      return;
    }
    return reply.status(201).send({
      work: {
        id,
        title: resolved.title,
        mediaType,
        originCountry: parsed.data.originCountry ?? null,
        status,
        coverPath,
        latestChapter,
        latestEpisode,
        totalChapter,
        totalEpisode,
      },
      watchlist: toWatchlistItem(createdWatchlist, resolved.title),
      ...(requiresOriginCountry(mediaType) && parsed.data.originCountry === undefined
        ? {
            originCountryWarning:
              'negara asal belum diisi (wajib untuk drama/series) — isi di form karya',
          }
        : {}),
      ...(coverError !== undefined ? { coverError } : {}),
    });
  });
}
