import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Arsip Buku Gua — read-only Supabase catalog fetch ("Refresh Arsip"
// v1.6.0, enriched v1.6.2). This is the ONLY module in PFL that knows
// about Supabase, and it only ever READS: two core PostgREST GETs
// (comics, then reading_progresses) plus three best-effort enrichment
// GETs (comic_sources, library_labels, comic_labels) with the
// service_role key from the server env.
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
// deleted_at set are excluded server-side (deleted_at=is.null) AND
// skipped client-side (the field is selected for that) — the code
// must not depend on the server filter alone.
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

export interface ArsipCatalogLink {
  label: string;
  url: string;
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
  /** Free-form note from Arsip (comics.note) — the comic's description. Null when empty. */
  description: string | null;
  /** Genre names from Arsip labels (library_labels kind='genre' via comic_labels). */
  genres: string[];
  /** Reading links: the comic's primary source first, then its comic_sources rows (deduped by URL). */
  links: ArsipCatalogLink[];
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

// Hostname of a URL for a link label fallback ("Link Baca" when the
// URL cannot be parsed at all). Never throws.
function urlHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Link Baca';
  }
}

function dedupeLinks(links: ArsipCatalogLink[]): ArsipCatalogLink[] {
  const seen = new Set<string>();
  const out: ArsipCatalogLink[] = [];
  for (const link of links) {
    const url = link.url.trim();
    if (url === '' || seen.has(url)) continue;
    seen.add(url);
    out.push({ label: link.label.trim() === '' ? urlHostname(url) : link.label.trim(), url });
  }
  return out;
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
//
// Enrichment (v1.6.2): the comic's note (description), its reading
// links (primary source + comic_sources rows), and its genre labels
// (library_labels kind='genre' via comic_labels). Genre in Arsip is
// labels, not a column — verified in the Arsip repo
// (lib/features/library/data/drift_comic_repository.dart: label kinds
// are only 'genre' and 'collection'; 'collection' labels are NOT
// mapped to PFL — PFL collections are separate entities. Arsip has
// no tags at all, so PFL tags stay empty on an Arsip import.
// The enrichment queries are best-effort: if one of them fails the
// catalog still comes back (with empty genres/links for every comic)
// instead of failing the whole refresh — the core catalog (comics +
// progress) is what must not fail.
export async function fetchArsipCatalog(
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<ArsipCatalogResult> {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const key = config.supabaseServiceRoleKey;
  if (baseUrl === '' || key === '') {
    throw new ArsipSupabaseError('NOT_CONFIGURED', 'Arsip Supabase belum dikonfigurasi');
  }

  const comicsUrl =
    `${baseUrl}/rest/v1/comics` +
    `?select=id,title,cover_url,reading_status,updated_at,note,source_url,source_name,deleted_at` +
    `&deleted_at=is.null&order=title.asc&limit=${POSTGREST_LIMIT}`;
  const comicsData = await fetchPostgrestJson(comicsUrl, key, fetchImpl);
  if (!Array.isArray(comicsData)) {
    throw new ArsipSupabaseError('UPSTREAM_ERROR', 'Supabase comics response was not a list');
  }

  const progressUrl =
    `${baseUrl}/rest/v1/reading_progresses` +
    `?select=comic_id,chapter_label,client_updated_at,deleted_at` +
    `&deleted_at=is.null&limit=${POSTGREST_LIMIT}`;
  const progressData = await fetchPostgrestJson(progressUrl, key, fetchImpl);
  if (!Array.isArray(progressData)) {
    throw new ArsipSupabaseError(
      'UPSTREAM_ERROR',
      'Supabase reading_progresses response was not a list',
    );
  }

  // Best-effort enrichment (see the note above): a failed query
  // degrades to "no data for this table", never to a failed refresh.
  const enrichment = await fetchEnrichment(baseUrl, key, fetchImpl);

  // Newest progress row per comic (max client_updated_at wins).
  const newestByComic = new Map<string, { chapter: number | null; updatedAt: number | null }>();
  for (const item of progressData) {
    const row = asRecord(item);
    if (row === null) continue;
    if (row.deleted_at !== undefined && row.deleted_at !== null) continue;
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
    // Soft-deleted comics are skipped silently (not an error, not
    // counted in `skipped`) — same client-side guard as the
    // enrichment tables.
    if (row.deleted_at !== undefined && row.deleted_at !== null) continue;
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
    const primaryLink = strField(row, 'source_url');
    const links = dedupeLinks([
      ...(primaryLink === null
        ? []
        : [{ label: strField(row, 'source_name') ?? urlHostname(primaryLink), url: primaryLink }]),
      ...(enrichment.linksByComic.get(arsipComicId) ?? []),
    ]);
    comics.push({
      arsipComicId,
      title,
      coverUrl: strField(row, 'cover_url'),
      status: mapArsipSupabaseStatus(row.reading_status),
      chapter: progress?.chapter ?? null,
      // The chapter-change time when there is progress; otherwise the
      // comic row's own updated_at (cover/status recency).
      updatedAt: progress?.updatedAt ?? parseMsEpoch(row.updated_at),
      description: strField(row, 'note'),
      genres: enrichment.genresByComic.get(arsipComicId) ?? [],
      links,
    });
  }
  return { comics, skipped };
}

interface ArsipEnrichment {
  genresByComic: Map<string, string[]>;
  linksByComic: Map<string, ArsipCatalogLink[]>;
}

// Best-effort enrichment for fetchArsipCatalog: comic_sources rows
// (reading links) and genre labels (library_labels kind='genre' via
// comic_labels). Any failed query degrades to an empty map — the
// refresh must not fail just because an enrichment table is
// unreachable. Column shapes verified in the Arsip repo
// (lib/core/database/app_database.dart +
// lib/core/network/cloud_sync_service.dart): comic_sources has
// comic_id/name/url/deleted_at; library_labels has id/name/kind;
// comic_labels has comic_id/label_id.
async function fetchEnrichment(
  baseUrl: string,
  key: string,
  fetchImpl: FetchImpl,
): Promise<ArsipEnrichment> {
  const genresByComic = new Map<string, string[]>();
  const linksByComic = new Map<string, ArsipCatalogLink[]>();
  const empty: ArsipEnrichment = { genresByComic, linksByComic };

  async function fetchList(path: string): Promise<Record<string, unknown>[] | null> {
    try {
      const data = await fetchPostgrestJson(`${baseUrl}${path}`, key, fetchImpl);
      return Array.isArray(data) ? (data as Record<string, unknown>[]) : null;
    } catch {
      return null;
    }
  }

  const [sources, labels, comicLabels] = await Promise.all([
    fetchList(
      `/rest/v1/comic_sources?select=comic_id,name,url,deleted_at&deleted_at=is.null&order=created_at.asc&limit=${POSTGREST_LIMIT}`,
    ),
    fetchList(
      `/rest/v1/library_labels?select=id,name,kind,deleted_at&deleted_at=is.null&limit=${POSTGREST_LIMIT}`,
    ),
    fetchList(
      `/rest/v1/comic_labels?select=comic_id,label_id,deleted_at&deleted_at=is.null&limit=${POSTGREST_LIMIT}`,
    ),
  ]);

  if (sources !== null) {
    for (const item of sources) {
      // Soft-deleted rows are skipped client-side too (the PostgREST
      // filter does this live, but the code must not depend on it —
      // a mock or a future query change must not resurrect them).
      if (item.deleted_at !== undefined && item.deleted_at !== null) continue;
      const comicId = strField(item, 'comic_id');
      const url = strField(item, 'url');
      if (comicId === null || url === null) continue;
      const list = linksByComic.get(comicId) ?? [];
      list.push({ label: strField(item, 'name') ?? urlHostname(url), url });
      linksByComic.set(comicId, list);
    }
    for (const [comicId, list] of linksByComic) {
      linksByComic.set(comicId, dedupeLinks(list));
    }
  }

  if (labels !== null && comicLabels !== null) {
    const genreNameById = new Map<string, string>();
    for (const item of labels) {
      if (item.deleted_at !== undefined && item.deleted_at !== null) continue;
      const id = strField(item, 'id');
      const name = strField(item, 'name');
      const kind = strField(item, 'kind');
      if (id !== null && name !== null && kind === 'genre') {
        genreNameById.set(id, name);
      }
    }
    for (const item of comicLabels) {
      if (item.deleted_at !== undefined && item.deleted_at !== null) continue;
      const comicId = strField(item, 'comic_id');
      const labelId = strField(item, 'label_id');
      if (comicId === null || labelId === null) continue;
      const name = genreNameById.get(labelId);
      if (name === undefined) continue;
      const list = genresByComic.get(comicId) ?? [];
      if (!list.includes(name)) list.push(name);
      genresByComic.set(comicId, list);
    }
    for (const list of genresByComic.values()) {
      list.sort((a, b) => a.localeCompare(b));
    }
  }

  return empty;
}
