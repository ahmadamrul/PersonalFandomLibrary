import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Arsip Buku Gua — read-only Supabase catalog fetch ("Refresh Arsip"
// v1.6.0, enriched v1.6.2). This is the ONLY module in PFL that knows
// about Supabase, and it only ever READS: two core PostgREST GETs
// (comics, then reading_progresses) plus three best-effort enrichment
// GETs (comic_sources, library_labels, comic_labels) with the
// service_role key from the server env — and, since v1.6.4, a
// best-effort Storage list (POST /storage/v1/object/list/covers)
// that finds cover files for comics whose cover_url is empty (the
// web Arsip uploads covers to the PUBLIC "covers" bucket at
// <user-id>/<comic-id>/<slug>-cover-<ts>.webp, while cover_url is
// often left null — verified 10 Dec 2026). A failed list never
// fails the refresh; the comic just stays cover-less.
// PFL never writes to Supabase, never calls Supabase Auth, and never
// uses the anon/publishable key — an anonymous PostgREST query returns
// [] because Row Level Security blocks it (verified 9 Dec 2026), so
// the service_role key is required. No Supabase SDK is used: plain
// global fetch with a 15 s timeout, the same pattern as lib/sources.ts.
// Since v1.6.5 the same listing is also reused as an APPLY-time
// fallback (resolveCoverFromStorageForComic): when a proposal's
// cover URL fails to download, the apply retries with the file from
// the Storage bucket instead of giving up — the refresh itself is
// unchanged (its listing still only runs for empty cover_url).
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
  /**
   * Rating Arsip (comics.rating, 0–5) dikonversi ke skala PFL 0–100
   * (rating × 20) — v1.7.0. Null berarti "tidak ada sinyal": rating
   * Arsip 0, kosong, atau bukan angka. Refresh hanya membuat
   * proposal rating kalau nilai ini tidak null DAN berbeda dengan
   * rating PFL.
   */
  rating: number | null;
  /** ms epoch of the newest progress change (client_updated_at), falling back to the comic row's updated_at. */
  updatedAt: number | null;
  /** Free-form note from Arsip (comics.note) — the comic's description. Null when empty. */
  description: string | null;
  /** Genre names from Arsip labels (library_labels kind='genre' via comic_labels). */
  genres: string[];
  /** Reading links: the comic's primary source first, then its comic_sources rows (deduped by URL). */
  links: ArsipCatalogLink[];
}

export interface ArsipCoverStats {
  /** cover_url was a full http(s) URL, used as-is. */
  fromCoverUrl: number;
  /** cover_url was a storage-relative path, rebuilt into a public URL. */
  fromRelativePath: number;
  /** cover_url was empty; the file was found by listing the bucket. */
  fromStorageListing: number;
  /** Still no cover after all three steps. */
  missing: number;
}

export interface ArsipCatalogResult {
  comics: ArsipCatalogComic[];
  /** Rows skipped while parsing (e.g. empty id/title), reported back as refresh failures. */
  skipped: { title: string; reason: string }[];
  /** Where each comic's cover came from (v1.6.4). */
  coverStats: ArsipCoverStats;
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

// Rating Arsip (comics.rating, 0–5) -> skala PFL 0–100 (rating x 20).
// 0 berarti "belum dinilai" di Arsip, jadi 0 / kosong / bukan angka /
// di luar 0–5 semuanya null ("tidak ada sinyal"), bukan 0 —
// membedakan "belum dinilai" dari "dinilai 0" tidak mungkin, dan
// menimpa rating PFL dengan 0 karena Arsip belum menilai adalah
// salah. Nilai 0–5 di-clamp dulu, lalu dikali 20 dan dibulatkan
// (4 -> 80, 4.5 -> 90).
export function parseArsipRating(value: unknown): number | null {
  let rating: number | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    rating = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseFloat(value.trim());
    rating = Number.isFinite(parsed) ? parsed : null;
  }
  if (rating === null || rating <= 0) return null;
  if (rating > 5) rating = 5;
  return Math.round(rating * 20);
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
// ---------------------------------------------------------------------------
// Cover resolution (v1.6.4) — comics.cover_url is often EMPTY even though
// the cover file exists in Arsip's Supabase Storage bucket "covers"
// (PUBLIC) at <user-id>/<comic-id>/<slug>-cover-<ts>.webp (verified
// 10 Dec 2026 from the user's Supabase dashboard screenshot). The web
// Arsip uploads covers there; the Flutter repo only stores covers
// locally on the device, so there is no local_cover_path to read.
// Resolution order per comic:
//   1. cover_url is a full http(s) URL -> used as-is.
//   2. cover_url is a storage-relative path (e.g. "covers/<uuid>/..."
//      or "<uuid>/<uuid>/file.webp") -> the public Storage URL is
//      built from it.
//   3. cover_url is null/empty -> the Storage bucket is LISTED
//      (POST /storage/v1/object/list/covers, service_role key, same
//      read-only posture as the PostgREST reads) for
//      <user-id>/<comic-id>/ and the first image file wins.
// Listing is best-effort per comic and never fails the refresh: a
// failed list just leaves that comic cover-less. The public URL is
// only BUILT here, never fetched — the actual download still happens
// only at Apply time (downloadCoverToStorage, allowlist-checked).
// ---------------------------------------------------------------------------

const ARSIP_COVERS_BUCKET = 'covers';
const STORAGE_LIST_LIMIT = 100;
const STORAGE_COVER_CONCURRENCY = 5;

const IMAGE_EXTENSIONS = new Set(['webp', 'jpg', 'jpeg', 'png', 'gif', 'avif']);

// Resolve one comic's cover_url into a usable URL (or null) and say
// where it came from. A relative path is rebuilt into the public
// Storage URL of this project; anything that is not a plain path
// (empty, ".." segments, backslashes) is rejected so the built URL
// can never escape the public covers bucket.
function resolveCoverUrl(
  raw: string | null,
  baseUrl: string,
): { url: string | null; source: 'url' | 'path' | null } {
  if (raw === null) return { url: null, source: null };
  if (/^https?:\/\//i.test(raw)) return { url: raw, source: 'url' };
  const cleaned = raw.replace(/^\/+/, '').replace(/^(covers\/)+/, '');
  if (cleaned === '') return { url: null, source: null };
  const segments = cleaned.split('/');
  if (segments.some((segment) => segment === '' || segment === '..' || segment.includes('\\'))) {
    return { url: null, source: null };
  }
  const encoded = segments.map((segment) => encodeURIComponent(segment)).join('/');
  return { url: `${baseUrl}/storage/v1/object/public/covers/${encoded}`, source: 'path' };
}

interface StorageListEntry {
  name: string;
  /** null for folders (official docs: only files have id/metadata). */
  id: string | null;
  metadata: { mimetype?: string } | null;
}

// List one prefix of the covers bucket (POST /storage/v1/object/list
// — request body {prefix, limit, offset, sortBy}, headers apikey +
// Authorization Bearer service_role key, same pattern as the
// PostgREST reads). Best-effort by design: ANY failure (network,
// non-OK, non-array, non-JSON) returns null instead of throwing,
// so a Storage hiccup degrades to "no cover found", never to a
// failed refresh. The key never appears in an error or a log.
async function listStorageObjects(
  baseUrl: string,
  key: string,
  fetchImpl: FetchImpl,
  prefix: string,
): Promise<StorageListEntry[] | null> {
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/storage/v1/object/list/${ARSIP_COVERS_BUCKET}`, {
      method: 'POST',
      signal: AbortSignal.timeout(ARSIP_SUPABASE_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        prefix,
        limit: STORAGE_LIST_LIMIT,
        offset: 0,
        sortBy: { column: 'name', order: 'asc' },
      }),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  try {
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return null;
    const entries: StorageListEntry[] = [];
    for (const item of data) {
      const row = asRecord(item);
      if (row === null) continue;
      const name = strField(row, 'name');
      if (name === null) continue;
      const metadata = asRecord(row.metadata);
      entries.push({
        name,
        id: typeof row.id === 'string' ? row.id : null,
        metadata:
          metadata === null
            ? null
            : {
                mimetype: typeof metadata.mimetype === 'string' ? metadata.mimetype : undefined,
              },
      });
    }
    return entries;
  } catch {
    return null;
  }
}

// Pick the cover file from a comic folder listing: prefer a name
// containing "cover", then a real image extension, then an image
// MIME type. A folder with no files (or only non-images) yields
// null — the comic simply stays cover-less.
function pickStorageCoverFile(entries: StorageListEntry[]): string | null {
  const files = entries.filter((entry) => entry.id !== null);
  if (files.length === 0) return null;
  const scored = files.map((entry) => {
    const lower = entry.name.toLowerCase();
    const ext = lower.split('.').pop() ?? '';
    let score = 0;
    if (!lower.includes('cover')) score += 2;
    if (!IMAGE_EXTENSIONS.has(ext)) score += 2;
    if (entry.metadata?.mimetype !== undefined && !entry.metadata.mimetype.startsWith('image/')) {
      score += 4;
    }
    return { name: entry.name, score };
  });
  scored.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  return scored[0]?.name ?? null;
}

// Resolve covers for the comics whose cover_url was empty, by
// listing the Storage bucket. One root list finds the user folders
// (cached for the whole refresh run); then each comic's folder
// <user-id>/<comic-id>/ is listed, 5 comics at a time. A comic with
// no folder, no file, or a failed list simply stays cover-less —
// the failure is per comic, never per refresh.
async function resolveCoversFromStorage(
  baseUrl: string,
  key: string,
  fetchImpl: FetchImpl,
  comicIds: string[],
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  if (comicIds.length === 0) return resolved;
  const root = await listStorageObjects(baseUrl, key, fetchImpl, '');
  if (root === null) return resolved;
  // Folders have id === null. A stray file at the root is not a user
  // folder and is ignored.
  const userFolders = root.filter((entry) => entry.id === null).map((entry) => entry.name);
  if (userFolders.length === 0) return resolved;

  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= comicIds.length) return;
      const comicId = comicIds[index] as string;
      for (const folder of userFolders) {
        const entries = await listStorageObjects(baseUrl, key, fetchImpl, `${folder}/${comicId}/`);
        if (entries === null) continue;
        const file = pickStorageCoverFile(entries);
        if (file === null) continue;
        const path = [folder, comicId, file]
          .map((segment) => encodeURIComponent(segment))
          .join('/');
        resolved.set(comicId, `${baseUrl}/storage/v1/object/public/covers/${path}`);
        break;
      }
    }
  }
  const workers = Array.from({ length: Math.min(STORAGE_COVER_CONCURRENCY, comicIds.length) }, () =>
    worker(),
  );
  await Promise.all(workers);
  return resolved;
}

export type StorageCoverLookup =
  { status: 'found'; url: string } | { status: 'not-configured' } | { status: 'not-found' };

// Resolve ONE comic's cover from the Storage bucket (v1.6.5,
// apply-time fallback): the same listing resolveCoversFromStorage
// does for the refresh, but for a single comic at apply time —
// used when the proposal's cover URL failed to download, so a cover
// the user DID save in Arsip still gets a second chance instead of
// the proposal failing outright. Read-only like everything else
// here; 'not-configured' when the server env is missing (the caller
// then keeps the original download error), 'not-found' when the
// bucket has no file for this comic — including when a list itself
// fails, since the listing is best-effort by design.
export async function resolveCoverFromStorageForComic(
  arsipComicId: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<StorageCoverLookup> {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const key = config.supabaseServiceRoleKey;
  if (baseUrl === '' || key === '') return { status: 'not-configured' };
  const resolved = await resolveCoversFromStorage(baseUrl, key, fetchImpl, [arsipComicId]);
  const url = resolved.get(arsipComicId);
  if (url === undefined) return { status: 'not-found' };
  return { status: 'found', url };
}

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
    `?select=id,title,cover_url,reading_status,updated_at,note,source_url,source_name,rating,deleted_at` +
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
  // Cover stats (v1.6.4): counted while resolving each comic's
  // cover_url below; the Storage-listing step fills the rest in.
  const coverStats: ArsipCoverStats = {
    fromCoverUrl: 0,
    fromRelativePath: 0,
    fromStorageListing: 0,
    missing: 0,
  };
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
    // Cover resolution, steps 1–2 (v1.6.4): a full URL is used
    // as-is; a storage-relative path is rebuilt into the public
    // Storage URL. Empty cover_url falls through to the listing
    // step below.
    const cover = resolveCoverUrl(strField(row, 'cover_url'), baseUrl);
    if (cover.source === 'url') coverStats.fromCoverUrl += 1;
    else if (cover.source === 'path') coverStats.fromRelativePath += 1;
    comics.push({
      arsipComicId,
      title,
      coverUrl: cover.url,
      status: mapArsipSupabaseStatus(row.reading_status),
      chapter: progress?.chapter ?? null,
      rating: parseArsipRating(row.rating),
      // The chapter-change time when there is progress; otherwise the
      // comic row's own updated_at (cover/status recency).
      updatedAt: progress?.updatedAt ?? parseMsEpoch(row.updated_at),
      description: strField(row, 'note'),
      genres: enrichment.genresByComic.get(arsipComicId) ?? [],
      links,
    });
  }

  // Cover resolution, step 3 (v1.6.4): comics still without a cover
  // get one from the Storage bucket listing. Best-effort — a comic
  // with no file simply stays cover-less (counted in missing).
  const withoutCover = comics.filter((comic) => comic.coverUrl === null);
  const fromStorage = await resolveCoversFromStorage(
    baseUrl,
    key,
    fetchImpl,
    withoutCover.map((comic) => comic.arsipComicId),
  );
  for (const comic of withoutCover) {
    const url = fromStorage.get(comic.arsipComicId);
    if (url !== undefined) {
      comic.coverUrl = url;
      coverStats.fromStorageListing += 1;
    }
  }
  coverStats.missing = comics.filter((comic) => comic.coverUrl === null).length;
  return { comics, skipped, coverStats };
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

/**
 * Link baca satu komik Arsip (v1.7.6, alur resolve watchlist):
 * source_url utama + baris comic_sources, dedupe per URL — bentuk
 * yang sama seperti links di katalog Refresh. Query terarah (bukan
 * katalog penuh) supaya resolve tetap cepat. Mengembalikan null
 * kalau Supabase belum dikonfigurasi atau fetch gagal: resolve
 * TIDAK boleh gagal hanya karena link Arsip tidak terambil
 * (best-effort, seperti enrichment Refresh).
 */
export async function fetchArsipComicLinks(
  arsipComicId: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<ArsipCatalogLink[] | null> {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const key = config.supabaseServiceRoleKey;
  if (baseUrl === '' || key === '') return null;
  try {
    const [comicsData, sourcesData] = await Promise.all([
      fetchPostgrestJson(
        `${baseUrl}/rest/v1/comics?select=source_url,source_name&id=eq.${encodeURIComponent(arsipComicId)}&deleted_at=is.null&limit=1`,
        key,
        fetchImpl,
      ),
      fetchPostgrestJson(
        `${baseUrl}/rest/v1/comic_sources?select=name,url,deleted_at&comic_id=eq.${encodeURIComponent(arsipComicId)}&deleted_at=is.null&order=created_at.asc&limit=50`,
        key,
        fetchImpl,
      ),
    ]);
    const links: ArsipCatalogLink[] = [];
    if (Array.isArray(comicsData) && comicsData.length > 0) {
      const row = comicsData[0] as Record<string, unknown>;
      const primaryUrl = strField(row, 'source_url');
      if (primaryUrl !== null) {
        links.push({
          label: strField(row, 'source_name') ?? urlHostname(primaryUrl),
          url: primaryUrl,
        });
      }
    }
    if (Array.isArray(sourcesData)) {
      for (const item of sourcesData as Record<string, unknown>[]) {
        if (item.deleted_at !== undefined && item.deleted_at !== null) continue;
        const url = strField(item, 'url');
        if (url === null) continue;
        links.push({ label: strField(item, 'name') ?? urlHostname(url), url });
      }
    }
    return dedupeLinks(links);
  } catch {
    return null;
  }
}
