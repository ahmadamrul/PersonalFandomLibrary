import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Arsip Buku Gua — read-only Supabase catalog fetch ("Refresh Arsip"
// v1.6.0). This is the ONLY module in PFL that knows about Supabase,
// and it only ever READS: two PostgREST GETs (comics, then
// reading_progresses) with the service_role key from the server env.
// PFL never writes to Supabase, never calls Supabase Auth, and never
// uses the anon/publishable key — an anonymous PostgREST query returns
// [] because Row Level Security blocks it (verified 9 Dec 2026), so
// the service_role key is required. No Supabase SDK is used: plain
// global fetch with a 15 s timeout, the same pattern as lib/sources.ts.
//
// The key itself is NEVER logged and NEVER appears in an error message
// (it only travels in the Authorization header). When the env vars are
// missing, fetchArsipCatalog throws NOT_CONFIGURED and the refresh
// endpoint answers 503 — the rest of PFL keeps working exactly as
// before (no Supabase = no refresh, nothing else breaks).
//
// Schema (verified against the public Arsip repo 9 Dec 2026,
// lib/core/network/cloud_sync_service.dart +
// lib/core/database/app_database.dart):
// - comics: id, title, normalized_title, source_url, source_name,
//   note, cover_url, local_cover_path, rating, reading_status
//   ('wantToRead' | 'reading' | 'completed' | 'dropped'), priority,
//   standalone, created_at, updated_at, deleted_at, revision.
// - reading_progresses: id, comic_id, chapter_label (STRING, e.g.
//   "Chapter 21" or "489.5"), chapter_sort_key, page_index,
//   device_id, revision, client_updated_at, server_updated_at,
//   plus updated_at / created_at / deleted_at on the Supabase table
//   (filled from clientUpdatedAt on push).
// Only the columns the refresh needs are selected. Rows with
// deleted_at set are excluded server-side (deleted_at=is.null).
// ---------------------------------------------------------------------------

export const ARSIP_SUPABASE_TIMEOUT_MS = 15_000;

// PostgREST returns at most 1000 rows per request by default; Arsip
// holds ~132 comics (Dec 2026), so one page each is plenty. If the
// catalog ever outgrows this, the fetch must page with Range headers
// instead of silently truncating — the limit is explicit here so a
// future reader notices it.
const POSTGREST_LIMIT = 1000;

export class ArsipSupabaseError extends Error {
  readonly code: 'NOT_CONFIGURED' | 'UPSTREAM_ERROR';

  constructor(code: 'NOT_CONFIGURED' | 'UPSTREAM_ERROR', message: string) {
    super(message);
    this.name = 'ArsipSupabaseError';
    this.code = code;
  }
}

export interface ArsipCatalogComic {
  arsipComicId: string;
  title: string;
  coverUrl: string | null;
  /** PFL work status, mapped from the Arsip reading_status — null when unknown. */
  status: string | null;
  /** Parsed chapter (floored int) or null when the label cannot be parsed. */
  chapter: number | null;
  /** ms epoch of the newest progress change (client_updated_at), falling back to the comic row's updated_at. */
  updatedAt: number | null;
}

export interface ArsipCatalogResult {
  comics: ArsipCatalogComic[];
  /** Rows skipped while parsing (e.g. empty id/title), reported back as refresh failures. */
  skipped: { title: string; reason: string }[];
}

type FetchImpl = typeof globalThis.fetch;

// Arsip reading_status (Supabase/Drift, camelCase — verified in the
// Arsip web bundle 9 Dec 2026) -> PFL work status. The Indonesian
// labels are accepted defensively (the Arsip JSON import already maps
// them, see routes/imports.ts) in case an older row carries one.
// Anything else maps to null: the status is never guessed.
const ARSIP_SUPABASE_STATUS_MAP: Record<string, string> = {
  wanttoread: 'planned',
  reading: 'reading',
  completed: 'completed',
  dropped: 'dropped',
  'ingin dibaca': 'planned',
  'sedang dibaca': 'reading',
  'sedang ditonton': 'watching',
  selesai: 'completed',
  tamat: 'completed',
  dihentikan: 'dropped',
  dijeda: 'paused',
  ditunda: 'on_hold',
};

export function mapArsipSupabaseStatus(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (key === '') return null;
  return ARSIP_SUPABASE_STATUS_MAP[key] ?? null;
}

// Parse an Arsip chapter_label ("Chapter 21" -> 21, "489.5" -> 489
// via floor, "Special" / "" -> null). The label is a free-form
// string, so only the FIRST number in it counts; a label with no
// number is skipped, never sent as 0. Mirrors the contract the Arsip
// side was given for the v1.5.0 push (docs/ARSIP_SYNC.md).
export function parseArsipChapterLabel(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const match = /(\d+(?:\.\d+)?)/.exec(value);
  if (match?.[1] === undefined) return null;
  const parsed = Number.parseFloat(match[1]);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function strField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function parseMsEpoch(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value.trim());
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

async function fetchPostgrestJson(
  url: string,
  key: string,
  fetchImpl: FetchImpl,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(ARSIP_SUPABASE_TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });
  } catch (err) {
    const timedOut =
      typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError';
    throw new ArsipSupabaseError(
      'UPSTREAM_ERROR',
      timedOut
        ? `Supabase request timed out after ${ARSIP_SUPABASE_TIMEOUT_MS / 1000}s`
        : `Supabase request failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }
  if (!res.ok) {
    // The key and the full URL never go into the message.
    throw new ArsipSupabaseError(
      'UPSTREAM_ERROR',
      `Supabase request failed with status ${res.status}`,
    );
  }
  try {
    return await res.json();
  } catch {
    throw new ArsipSupabaseError('UPSTREAM_ERROR', 'Supabase returned non-JSON data');
  }
}

// Fetch the whole Arsip catalog: every non-deleted comic + its newest
// progress row. One progress row per comic wins — the one with the
// newest client_updated_at (a comic can have one row per device).
// Throws ArsipSupabaseError (NOT_CONFIGURED when the env is missing,
// UPSTREAM_ERROR otherwise). Never logs the key.
export async function fetchArsipCatalog(
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<ArsipCatalogResult> {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const key = config.supabaseServiceRoleKey;
  if (baseUrl === '' || key === '') {
    throw new ArsipSupabaseError(
      'NOT_CONFIGURED',
      'Arsip Supabase belum dikonfigurasi',
    );
  }

  const comicsUrl =
    `${baseUrl}/rest/v1/comics` +
    `?select=id,title,cover_url,reading_status,updated_at` +
    `&deleted_at=is.null&order=title.asc&limit=${POSTGREST_LIMIT}`;
  const comicsData = await fetchPostgrestJson(comicsUrl, key, fetchImpl);
  if (!Array.isArray(comicsData)) {
    throw new ArsipSupabaseError(
      'UPSTREAM_ERROR',
      'Supabase comics response was not a list',
    );
  }

  const progressUrl =
    `${baseUrl}/rest/v1/reading_progresses` +
    `?select=comic_id,chapter_label,client_updated_at` +
    `&deleted_at=is.null&limit=${POSTGREST_LIMIT}`;
  const progressData = await fetchPostgrestJson(progressUrl, key, fetchImpl);
  if (!Array.isArray(progressData)) {
    throw new ArsipSupabaseError(
      'UPSTREAM_ERROR',
      'Supabase reading_progresses response was not a list',
    );
  }

  // Newest progress row per comic (max client_updated_at wins).
  const newestByComic = new Map<string, { chapter: number | null; updatedAt: number | null }>();
  for (const item of progressData) {
    const row = asRecord(item);
    if (row === null) continue;
    const comicId = strField(row, 'comic_id');
    if (comicId === null) continue;
    const updatedAt = parseMsEpoch(row.client_updated_at);
    const chapter = parseArsipChapterLabel(row.chapter_label);
    const current = newestByComic.get(comicId);
    if (
      current === undefined ||
      (updatedAt !== null && (current.updatedAt === null || updatedAt > current.updatedAt))
    ) {
      newestByComic.set(comicId, { chapter, updatedAt });
    }
  }

  const comics: ArsipCatalogComic[] = [];
  const skipped: { title: string; reason: string }[] = [];
  for (const item of comicsData) {
    const row = asRecord(item);
    if (row === null) {
      skipped.push({ title: '', reason: 'row is not an object' });
      continue;
    }
    const arsipComicId = strField(row, 'id');
    const title = strField(row, 'title');
    if (arsipComicId === null || title === null) {
      skipped.push({
        title: title ?? '',
        reason: 'missing id or title',
      });
      continue;
    }
    const progress = newestByComic.get(arsipComicId);
    comics.push({
      arsipComicId,
      title,
      coverUrl: strField(row, 'cover_url'),
      status: mapArsipSupabaseStatus(row.reading_status),
      chapter: progress?.chapter ?? null,
      // The chapter-change time when there is progress; otherwise the
      // comic row's own updated_at (cover/status recency).
      updatedAt: progress?.updatedAt ?? parseMsEpoch(row.updated_at),
    });
  }
  return { comics, skipped };
}
