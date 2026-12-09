import { setTimeout as sleep } from 'node:timers/promises';

// ---------------------------------------------------------------------------
// External sources for "Pembaruan" v1 — snapshot fetchers (free, no key)
// ---------------------------------------------------------------------------
// fetchSourceSnapshot(source, externalId, workMediaType) asks one
// source for the current state of a work: newest chapter/episode,
// status, known totals, cover URL. It returns a partial snapshot —
// only the fields the source actually reports — and never guesses:
// a missing or non-numeric value is simply absent, and the caller
// (routes/updates.ts) only proposes fields that are present.
//
// Sources (all free, no API key):
// - mangadex: GET api.mangadex.org/manga/{id}?includes[]=cover_art
// - jikan:    GET api.jikan.moe/v4/manga/{id} | /anime/{id}
// - anilist:  POST graphql.anilist.co (Media query)
//
// Status values are PFL work statuses (WORK_STATUSES in
// packages/shared: planned | reading | watching | completed | paused |
// dropped | on_hold). There is NO 'hiatus' status in PFL, so a source
// 'hiatus' maps to 'reading' (still ongoing, not finished) — never
// invent a status value the app does not know. The status mapping for
// Jikan is the same logic as mapJikanStatus in routes/imports.ts.
// AniList CANCELLED / NOT_YET_RELEASED fall back to 'planned', the
// same fallback mapJikanStatus uses for unknown values.
//
// Every request uses global fetch (injected via fetchImpl so tests can
// mock it with vi.stubGlobal('fetch', ...)) with a 15 s timeout.
// Jikan asks callers to stay under ~3 req/s, so calls are spaced at
// least 350 ms apart (module-level timestamp, shared by all callers).
// HTTP errors and timeouts throw SourceError (named with the source)
// so the caller can record a per-work failure instead of crashing.
// This lib never detects new relationships / wives / ending details —
// that is explicitly out of scope for this feature.

export const UPDATE_SOURCES = ['mangadex', 'jikan', 'anilist'] as const;
export type UpdateSource = (typeof UPDATE_SOURCES)[number];

export interface SourceSnapshot {
  latestChapter?: number;
  latestEpisode?: number;
  status?: string;
  totalChapter?: number;
  totalEpisode?: number;
  coverUrl?: string;
}

export class SourceError extends Error {
  readonly source: UpdateSource;

  constructor(source: UpdateSource, message: string) {
    super(`${source}: ${message}`);
    this.name = 'SourceError';
    this.source = source;
  }
}

export const SOURCE_TIMEOUT_MS = 15_000;
const JIKAN_MIN_GAP_MS = 350;

type FetchImpl = typeof globalThis.fetch;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function strField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function intField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}

// A chapter/episode number reported as a string ("250", "12.5", "Oneshot").
// Only a plain non-negative integer counts; anything else (a decimal,
// "Oneshot", "Extra", ...) is skipped, never guessed.
function parseCount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return undefined;
}

async function fetchJsonOrThrow(
  source: UpdateSource,
  url: string,
  fetchImpl: FetchImpl,
  init: RequestInit = {},
): Promise<{ status: number; data: unknown }> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    });
  } catch (err) {
    const timedOut =
      typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError';
    throw new SourceError(
      source,
      timedOut
        ? `request to ${url} timed out after ${SOURCE_TIMEOUT_MS / 1000}s`
        : `request to ${url} failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }
  if (!res.ok) {
    throw new SourceError(source, `request to ${url} failed with status ${res.status}`);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    throw new SourceError(source, `request to ${url} returned non-JSON data`);
  }
  return { status: res.status, data };
}

// ---------------------------------------------------------------------------
// MangaDex
// ---------------------------------------------------------------------------

function fetchMangadexSnapshot(
  externalId: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const url = `https://api.mangadex.org/manga/${encodeURIComponent(externalId)}?includes[]=cover_art`;
  return fetchJsonOrThrow('mangadex', url, fetchImpl).then(({ data }) => {
    const record = asRecord(data);
    const manga = record === null ? null : asRecord(record.data);
    const attrs = manga === null ? null : asRecord(manga.attributes);
    const snapshot: SourceSnapshot = {};
    if (attrs !== null) {
      const status = strField(attrs, 'status');
      if (status === 'ongoing') snapshot.status = 'reading';
      else if (status === 'completed') snapshot.status = 'completed';
      // 'hiatus' is not a PFL status — the work is still ongoing.
      else if (status === 'hiatus') snapshot.status = 'reading';
      const lastChapter = parseCount(attrs.lastChapter);
      if (lastChapter !== undefined) snapshot.latestChapter = lastChapter;
    }
    if (manga !== null && Array.isArray(manga.relationships)) {
      for (const rel of manga.relationships) {
        const relRecord = asRecord(rel);
        if (relRecord === null || relRecord.type !== 'cover_art') continue;
        const relAttrs = asRecord(relRecord.attributes);
        const fileName = relAttrs === null ? undefined : strField(relAttrs, 'fileName');
        if (fileName !== undefined) {
          snapshot.coverUrl = `https://uploads.mangadex.org/covers/${externalId}/${fileName}`;
        }
        break;
      }
    }
    return snapshot;
  });
}

// ---------------------------------------------------------------------------
// Jikan (same status logic as mapJikanStatus in routes/imports.ts)
// ---------------------------------------------------------------------------

let lastJikanCallAt = 0;

async function throttleJikan(): Promise<void> {
  const now = Date.now();
  const wait = JIKAN_MIN_GAP_MS - (now - lastJikanCallAt);
  if (wait > 0) await sleep(wait);
  lastJikanCallAt = Date.now();
}

function mapJikanStatus(raw: string | undefined, isAnime: boolean): string {
  if (raw === undefined) return 'planned';
  if (isAnime) {
    if (raw === 'Finished Airing') return 'completed';
    if (raw === 'Currently Airing') return 'reading';
    return 'planned';
  }
  if (raw === 'Finished') return 'completed';
  if (raw === 'Publishing') return 'reading';
  return 'planned';
}

async function fetchJikanSnapshot(
  externalId: string,
  workMediaType: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const isAnime = workMediaType === 'anime';
  const url = `https://api.jikan.moe/v4/${isAnime ? 'anime' : 'manga'}/${encodeURIComponent(externalId)}`;
  await throttleJikan();
  const { data } = await fetchJsonOrThrow('jikan', url, fetchImpl);
  const record = asRecord(data);
  const item = record === null ? null : asRecord(record.data);
  const snapshot: SourceSnapshot = {};
  if (item === null) return snapshot;
  const status = strField(item, 'status');
  if (status !== undefined) snapshot.status = mapJikanStatus(status, isAnime);
  const totalChapter = intField(item, 'chapters');
  if (totalChapter !== undefined) snapshot.totalChapter = totalChapter;
  const totalEpisode = intField(item, 'episodes');
  if (totalEpisode !== undefined) snapshot.totalEpisode = totalEpisode;
  const images = asRecord(item.images);
  const jpg = images === null ? null : asRecord(images.jpg);
  const coverUrl =
    jpg === null
      ? undefined
      : (strField(jpg, 'large_image_url') ?? strField(jpg, 'image_url'));
  if (coverUrl !== undefined) snapshot.coverUrl = coverUrl;
  return snapshot;
}

// ---------------------------------------------------------------------------
// AniList (GraphQL, no key)
// ---------------------------------------------------------------------------

const ANILIST_QUERY = `
  query ($id: Int, $type: MediaType) {
    Media(id: $id, type: $type) {
      status
      chapters
      episodes
      coverImage { large }
    }
  }
`;

function mapAnilistStatus(raw: string | undefined): string | undefined {
  switch (raw) {
    case 'FINISHED':
      return 'completed';
    case 'RELEASING':
      return 'reading';
    // 'hiatus' is not a PFL status — the work is still ongoing.
    case 'HIATUS':
      return 'reading';
    case 'CANCELLED':
    case 'NOT_YET_RELEASED':
      return 'planned';
    default:
      return undefined;
  }
}

async function fetchAnilistSnapshot(
  externalId: string,
  workMediaType: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const id = Number.parseInt(externalId, 10);
  if (!Number.isInteger(id)) {
    throw new SourceError('anilist', `external id ${externalId} is not a numeric AniList id`);
  }
  const url = 'https://graphql.anilist.co';
  const { data } = await fetchJsonOrThrow('anilist', url, fetchImpl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: ANILIST_QUERY,
      variables: { id, type: workMediaType === 'anime' ? 'ANIME' : 'MANGA' },
    }),
  });
  const record = asRecord(data);
  const media = record === null ? null : asRecord(record.data)?.Media;
  const item = asRecord(media as unknown);
  const snapshot: SourceSnapshot = {};
  if (item === null) return snapshot;
  const status = mapAnilistStatus(strField(item, 'status'));
  if (status !== undefined) snapshot.status = status;
  const totalChapter = intField(item, 'chapters');
  if (totalChapter !== undefined) snapshot.totalChapter = totalChapter;
  const totalEpisode = intField(item, 'episodes');
  if (totalEpisode !== undefined) snapshot.totalEpisode = totalEpisode;
  const coverImage = asRecord(item.coverImage);
  const coverUrl = coverImage === null ? undefined : strField(coverImage, 'large');
  if (coverUrl !== undefined) snapshot.coverUrl = coverUrl;
  return snapshot;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function fetchSourceSnapshot(
  source: UpdateSource,
  externalId: string,
  workMediaType: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<SourceSnapshot> {
  switch (source) {
    case 'mangadex':
      return fetchMangadexSnapshot(externalId, fetchImpl);
    case 'jikan':
      return fetchJikanSnapshot(externalId, workMediaType, fetchImpl);
    case 'anilist':
      return fetchAnilistSnapshot(externalId, workMediaType, fetchImpl);
    default:
      throw new SourceError(
        source,
        `unknown source ${String(source)} (expected one of: ${UPDATE_SOURCES.join(', ')})`,
      );
  }
}
