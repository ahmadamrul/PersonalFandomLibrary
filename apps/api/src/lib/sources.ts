import { setTimeout as sleep } from 'node:timers/promises';
import { mapJikanMangaType } from './media-types.js';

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
// - shinigami: GET api.shinigami.io/v1/manga/detail/{uuid}
//              (+ GET api.shinigami.io/v1/chapter/{uuid}/list as a
//              fallback for the latest chapter, cursor pages — see
//              fetchShinigamiSnapshot below)
// - komiku:    GET komiku.org/manga/{slug}/ (server-rendered HTML,
//              no API — see fetchKomikuSnapshot below)
// - mydramalist: GET mydramalist.com/{id}-{slug} (server-rendered
//              HTML, no API — see fetchMydramalistSnapshot below).
//              MDL butuh slug di URL: URL numerik saja
//              (mydramalist.com/760711) mengembalikan HTTP 500
//              (terverifikasi 10 Des 2026), jadi externalId MDL
//              adalah segmen path lengkap "{id}-{slug}", bukan id
//              numerik saja. Foto/poster MDL ada di i.mydramalist.com
//              (lihat COVER_DOWNLOAD_ALLOWED_HOSTS di lib/storage.ts).
//              MDL di balik Cloudflare: dari VM diblokir HTTP 403
//              (terverifikasi 10 Des 2026), dari IP residensial
//              kemungkinan lolos seperti Komiku dulu — TIDAK DIJAMIN.
//              fetch MDL wajib gagal graceful (SourceError), bukan
//              crash; caller mencatatnya sebagai failure per karya.
//
// Komiku cover: NO proposal is ever made for a Komiku cover in this
// build. There is no evidence of an og:image tag in the title-page
// HTML observed 9 Dec 2026, so a cover URL is never assumed —
// fetchKomikuSnapshot simply never sets coverUrl.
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
// Shinigami status is numeric — verified live 9 Dec 2026, never
// guessed: 1 -> reading ("Surviving On The Northern Front With
// Gukbap", status 1, latest ch 6; the site lists it Ongoing),
// 2 -> completed ("The Greatest Estate Developer", status 2, latest
// ch 222; Wikipedia / MAL / ChapterBrief confirm it ended at ch 222),
// 3 -> reading (PFL has no hiatus status, same convention as the
// MangaDex/AniList hiatus mapping above: "Mercenary Enrollment",
// status 3, latest ch 280, on hiatus since Apr 2026 per ChapterBrief
// and not finished; "Reaper Of The Drifting Moon", status 3, listed
// "On hiatus" on Tappytoon). Any other value maps to nothing.
//
// Every request uses global fetch (injected via fetchImpl so tests can
// mock it with vi.stubGlobal('fetch', ...)) with a 15 s timeout.
// Jikan asks callers to stay under ~3 req/s, so calls are spaced at
// least 350 ms apart (module-level timestamp, shared by all callers).
// HTTP errors and timeouts throw SourceError (named with the source)
// so the caller can record a per-work failure instead of crashing.
// This lib never detects new relationships / wives / ending details —
// that is explicitly out of scope for this feature.

export const UPDATE_SOURCES = [
  'mangadex',
  'jikan',
  'anilist',
  'shinigami',
  'komiku',
  'mydramalist',
] as const;
export type UpdateSource = (typeof UPDATE_SOURCES)[number];

export interface SourceSnapshot {
  // The title as the source reports it — never guessed. Resolve
  // (routes/updates.ts) requires it: a snapshot without a title is a
  // resolve error, not an empty title.
  title?: string;
  latestChapter?: number;
  latestEpisode?: number;
  status?: string;
  totalChapter?: number;
  totalEpisode?: number;
  coverUrl?: string;
  // Rating publik sumber (v1.7.6, multi-sumber rating): nilai dalam
  // skala sumbernya (Jikan 0–10, AniList 0–100). Hanya diisi adapter
  // yang API-nya memang membawa rating; sumber lain membiarkannya
  // kosong (tidak pernah dikarang).
  rating?: { value: number; scale: number };
  // Tipe media menurut sumbernya sendiri (v1.8.1, digeneralisasi dari
  // yang dulu hanya Komiku): MangaDex originalLanguage, AniList
  // countryOfOrigin, Jikan type, Shinigami (manhwa), Komiku "Tipe:".
  // Nilai manga | manhwa | manhua (Jikan Novel/Light Novel -> novel).
  // Sumber yang tidak melaporkan asal (MyDramaList, anime) membiarkan
  // kosong — tidak pernah ditebak; resolve yang memutuskan default.
  mediaTypeHint?: string;
  // Bukti di balik mediaTypeHint, mis. "MangaDex originalLanguage=ko".
  // Dipakai classifier komik + log supaya keputusan bisa diaudit.
  mediaTypeEvidence?: string;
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
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

// A finite non-negative number, integer or not (ratings: 8.61).
function numField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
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

// Diekspor (v1.7.6) supaya lib/ratings.ts bisa mengambil statistik
// rating MangaDex dengan timeout/error yang sama seperti adapter.
export async function fetchJsonOrThrow(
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

// HTML variant of fetchJsonOrThrow: same timeout / error behaviour,
// but reads res.text(). Used by Komiku, whose title page is
// server-rendered HTML with no JSON API behind it.
async function fetchTextOrThrow(
  source: UpdateSource,
  url: string,
  fetchImpl: FetchImpl,
  init: RequestInit = {},
): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      headers: { Accept: 'text/html', ...(init.headers ?? {}) },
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
  try {
    return await res.text();
  } catch {
    throw new SourceError(source, `request to ${url} returned unreadable data`);
  }
}

// ---------------------------------------------------------------------------
// MangaDex
// ---------------------------------------------------------------------------

function fetchMangadexSnapshot(externalId: string, fetchImpl: FetchImpl): Promise<SourceSnapshot> {
  const url = `https://api.mangadex.org/manga/${encodeURIComponent(externalId)}?includes[]=cover_art`;
  return fetchJsonOrThrow('mangadex', url, fetchImpl).then(({ data }) => {
    const record = asRecord(data);
    const manga = record === null ? null : asRecord(record.data);
    const attrs = manga === null ? null : asRecord(manga.attributes);
    const snapshot: SourceSnapshot = {};
    if (attrs !== null) {
      // Title: attributes.title is a { lang: title } map — prefer
      // "en", otherwise take the first non-empty value. Never guessed.
      const titleRecord = asRecord(attrs.title);
      if (titleRecord !== null) {
        const enTitle = strField(titleRecord, 'en');
        if (enTitle !== undefined) {
          snapshot.title = enTitle;
        } else {
          for (const value of Object.values(titleRecord)) {
            if (typeof value === 'string' && value !== '') {
              snapshot.title = value;
              break;
            }
          }
        }
      }
      const status = strField(attrs, 'status');
      if (status === 'ongoing') snapshot.status = 'reading';
      else if (status === 'completed') snapshot.status = 'completed';
      // 'hiatus' is not a PFL status — the work is still ongoing.
      else if (status === 'hiatus') snapshot.status = 'reading';
      const lastChapter = parseCount(attrs.lastChapter);
      if (lastChapter !== undefined) snapshot.latestChapter = lastChapter;
      // Asal komik dari bahasa asli (v1.8.1): ja=manga (Jepang),
      // ko=manhwa (Korea), zh/zh-hk=manhua (Cina/Hong Kong). Bahasa
      // lain tidak dipetakan — hint kosong, bukan tebakan.
      const originalLanguage = strField(attrs, 'originalLanguage')?.toLowerCase();
      const mangadexHint =
        originalLanguage === 'ja'
          ? 'manga'
          : originalLanguage === 'ko'
            ? 'manhwa'
            : originalLanguage === 'zh' || originalLanguage === 'zh-hk'
              ? 'manhua'
              : undefined;
      if (mangadexHint !== undefined) {
        snapshot.mediaTypeHint = mangadexHint;
        snapshot.mediaTypeEvidence = `MangaDex originalLanguage=${originalLanguage}`;
      }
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
  const title = strField(item, 'title');
  if (title !== undefined) snapshot.title = title;
  const status = strField(item, 'status');
  if (status !== undefined) snapshot.status = mapJikanStatus(status, isAnime);
  const totalChapter = intField(item, 'chapters');
  if (totalChapter !== undefined) snapshot.totalChapter = totalChapter;
  const totalEpisode = intField(item, 'episodes');
  if (totalEpisode !== undefined) snapshot.totalEpisode = totalEpisode;
  const images = asRecord(item.images);
  const jpg = images === null ? null : asRecord(images.jpg);
  const coverUrl =
    jpg === null ? undefined : (strField(jpg, 'large_image_url') ?? strField(jpg, 'image_url'));
  if (coverUrl !== undefined) snapshot.coverUrl = coverUrl;
  // Rating MAL (skala 0–10); null/0 = belum ada rating, tidak dibawa.
  const score = numField(item, 'score');
  if (score !== undefined && score > 0) snapshot.rating = { value: score, scale: 10 };
  // Tipe komik dari field type MAL (v1.8.1) — logika yang sama dengan
  // impor Jikan (mapJikanMangaType di lib/media-types.ts). Hanya untuk
  // endpoint manga dan hanya bila type memang dilaporkan: type kosong
  // tidak menghasilkan hint (default 'manga' dari mapper bukan bukti).
  if (!isAnime) {
    const jikanType = strField(item, 'type');
    if (jikanType !== undefined) {
      snapshot.mediaTypeHint = mapJikanMangaType(jikanType);
      snapshot.mediaTypeEvidence = `Jikan type=${jikanType}`;
    }
  }
  return snapshot;
}

// ---------------------------------------------------------------------------
// AniList (GraphQL, no key)
// ---------------------------------------------------------------------------

const ANILIST_QUERY = `
  query ($id: Int, $type: MediaType) {
    Media(id: $id, type: $type) {
      title { romaji english native }
      countryOfOrigin
      status
      chapters
      episodes
      averageScore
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
  // Title: romaji first, then english, then native — never guessed.
  const titleRecord = asRecord(item.title);
  if (titleRecord !== null) {
    const title =
      strField(titleRecord, 'romaji') ??
      strField(titleRecord, 'english') ??
      strField(titleRecord, 'native');
    if (title !== undefined) snapshot.title = title;
  }
  const status = mapAnilistStatus(strField(item, 'status'));
  if (status !== undefined) snapshot.status = status;
  const totalChapter = intField(item, 'chapters');
  if (totalChapter !== undefined) snapshot.totalChapter = totalChapter;
  const totalEpisode = intField(item, 'episodes');
  if (totalEpisode !== undefined) snapshot.totalEpisode = totalEpisode;
  const coverImage = asRecord(item.coverImage);
  const coverUrl = coverImage === null ? undefined : strField(coverImage, 'large');
  if (coverUrl !== undefined) snapshot.coverUrl = coverUrl;
  // Rating AniList (skala 0–100); null/0 = belum ada rating.
  const averageScore = numField(item, 'averageScore');
  if (averageScore !== undefined && averageScore > 0) {
    snapshot.rating = { value: averageScore, scale: 100 };
  }
  // Asal komik dari countryOfOrigin (v1.8.1): JP=manga, KR=manhwa,
  // CN=manhua. Keputusan TW: Taiwan -> manhua, karena komik Taiwan
  // berbahasa Mandarin dan di katalog Indonesia/AniList digolongkan
  // manhua; evidence-nya menyebut TW secara eksplisit supaya bisa
  // diaudit/dibalik manual. HK diperlakukan sama. Hanya endpoint
  // MANGA — anime tidak pernah ditimpa hint komik.
  if (workMediaType !== 'anime') {
    const country = strField(item, 'countryOfOrigin')?.toUpperCase();
    const anilistHint =
      country === 'JP'
        ? 'manga'
        : country === 'KR'
          ? 'manhwa'
          : country === 'CN' || country === 'TW' || country === 'HK'
            ? 'manhua'
            : undefined;
    if (anilistHint !== undefined) {
      snapshot.mediaTypeHint = anilistHint;
      snapshot.mediaTypeEvidence =
        country === 'TW'
          ? 'AniList countryOfOrigin=TW (Taiwan, komik Mandarin -> manhua)'
          : `AniList countryOfOrigin=${country}`;
    }
  }
  return snapshot;
}

// ---------------------------------------------------------------------------
// Shinigami (manhwa only; external id is the series UUID)
// ---------------------------------------------------------------------------
// GET api.shinigami.io/v1/manga/detail/{uuid} ->
//   { retcode: 0, data: { manga_id, title, status: number,
//     latest_chapter_number: number, total_chapters: number,
//     cover_image_url: "https://cdn.shinigami.gg/thumbnail/cover/..." } }
// GET api.shinigami.io/v1/chapter/{uuid}/list ->
//   { retcode: 0, meta: { has_next: bool, limit: 12, next_cursor },
//     data: [{ chapter_number: number, ... }] } — newest first.
//
// Pagination is cursor-based, verified live 9 Dec 2026 on "Mercenary
// Enrollment" (280 chapters): meta.next_cursor is passed back as
// ?cursor=<value> and the next page starts where the previous ended
// (ch 280..269, then 268..257, ...). ?page=2 and ?offset=12 are
// IGNORED by the API — both return page 1 again (same first/last
// chapter, same next_cursor) — so they must not be used. A full walk
// of that title is 24 pages / 281 rows (incl. a chapter 0).
// The chapter list is only fetched when the detail's
// latest_chapter_number is not a valid integer (e.g. a decimal like
// 112.3 for "Eternally Regressing Knight", which parseCount skips) —
// when the detail already gives a valid number, no list request is
// made. The walk stops at has_next === false or after
// SHINIGAMI_MAX_CHAPTER_PAGES pages, whichever comes first.
// A retcode !== 0 throws SourceError (per-work failure, not a crash).

const SHINIGAMI_MAX_CHAPTER_PAGES = 50;

function mapShinigamiStatus(raw: number | undefined): string | undefined {
  if (raw === 2) return 'completed';
  if (raw === 1 || raw === 3) return 'reading';
  return undefined;
}

function shinigamiDataOrThrow(data: unknown, url: string): Record<string, unknown> {
  const record = asRecord(data);
  if (record === null) {
    throw new SourceError('shinigami', `request to ${url} returned an unexpected body`);
  }
  if (record.retcode !== 0) {
    throw new SourceError(
      'shinigami',
      `request to ${url} failed with retcode ${String(record.retcode)}`,
    );
  }
  const inner = asRecord(record.data);
  if (inner === null) {
    throw new SourceError('shinigami', `request to ${url} returned no data object`);
  }
  return inner;
}

async function fetchShinigamiLatestChapterFromList(
  externalId: string,
  fetchImpl: FetchImpl,
): Promise<number | undefined> {
  let cursor: string | undefined;
  let max: number | undefined;
  for (let page = 0; page < SHINIGAMI_MAX_CHAPTER_PAGES; page++) {
    const url =
      `https://api.shinigami.io/v1/chapter/${encodeURIComponent(externalId)}/list` +
      (cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`);
    const { data } = await fetchJsonOrThrow('shinigami', url, fetchImpl);
    const record = asRecord(data);
    if (record === null || record.retcode !== 0) {
      throw new SourceError(
        'shinigami',
        `chapter list request to ${url} failed with retcode ${record === null ? 'unknown' : String(record.retcode)}`,
      );
    }
    if (Array.isArray(record.data)) {
      for (const item of record.data) {
        const chapter = asRecord(item);
        if (chapter === null) continue;
        // Decimals (e.g. 112.3) are skipped by parseCount, never guessed.
        const number = parseCount(chapter.chapter_number);
        if (number !== undefined && (max === undefined || number > max)) max = number;
      }
    }
    const meta = asRecord(record.meta);
    const hasNext = meta !== null && meta.has_next === true;
    const nextCursor = meta === null ? undefined : strField(meta, 'next_cursor');
    if (!hasNext || nextCursor === undefined) break;
    cursor = nextCursor;
  }
  return max;
}

async function fetchShinigamiSnapshot(
  externalId: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const url = `https://api.shinigami.io/v1/manga/detail/${encodeURIComponent(externalId)}`;
  const { data } = await fetchJsonOrThrow('shinigami', url, fetchImpl);
  const detail = shinigamiDataOrThrow(data, url);
  const snapshot: SourceSnapshot = {};
  const title = strField(detail, 'title');
  if (title !== undefined) snapshot.title = title;
  const status = mapShinigamiStatus(intField(detail, 'status'));
  if (status !== undefined) snapshot.status = status;
  const latestChapter = parseCount(detail.latest_chapter_number);
  if (latestChapter !== undefined) {
    snapshot.latestChapter = latestChapter;
  } else {
    // Detail gave no usable chapter (e.g. a decimal) — fall back to
    // walking the chapter list for the highest integer chapter.
    const fromList = await fetchShinigamiLatestChapterFromList(externalId, fetchImpl);
    if (fromList !== undefined) snapshot.latestChapter = fromList;
  }
  const totalChapter = intField(detail, 'total_chapters');
  if (totalChapter !== undefined) snapshot.totalChapter = totalChapter;
  const coverUrl = strField(detail, 'cover_image_url');
  if (coverUrl !== undefined) snapshot.coverUrl = coverUrl;
  // Shinigami katalognya manhwa (v1.8.1) — hint selalu manhwa.
  snapshot.mediaTypeHint = 'manhwa';
  snapshot.mediaTypeEvidence = 'Shinigami (katalog manhwa)';
  return snapshot;
}

// ---------------------------------------------------------------------------
// Komiku (manga/manhwa/manhua; external id is the title slug, e.g.
// "fairy-tail" for https://komiku.org/manga/fairy-tail/)
// ---------------------------------------------------------------------------
// The title page is server-rendered HTML — there is NO API (a search
// for "/api/" in the page finds nothing), so the snapshot is parsed
// out of the HTML string. Verified live 9 Dec 2026 on Fairy Tail:
// the info table holds "Status: End", the "Daftar Chapter" table is
// two columns (Chapter / Tanggal Rilis), newest first (545, 544, ...
// 1), chapter links look like
// https://komiku.org/fairy-tail-chapter-545/, and decimal chapters
// exist ("Chapter 489.5").
//
// Two things are deliberately NOT trusted:
// - Dates: every row in the chapter table shows the same bulk date
//   (25/08/2020), so dates are never parsed or used for anything.
// - Cover: no og:image tag was observed, so no coverUrl is ever set
//   (see the header comment) — Komiku never proposes a cover.
//
// Fetching from this VM is BLOCKED by Cloudflare (HTTP 403
// "Attention Required!"); a live fetch from an Indonesian IP (the
// user's PC / homelab) is expected to pass but is UNVERIFIED. A
// block is a per-work SourceError (the check records it in
// failures[], it never crashes), detected two ways: a non-OK status,
// or a 200 body containing a Cloudflare challenge marker.
//
// Status: "End" -> completed, "Ongoing" -> reading. Any other value
// (or no status at all) leaves status absent — never guessed.
// Title: a "Komik <Judul>" heading, or the <title> tag
// "Komik <Judul> - Komiku". "Tipe:" from the info table gives a
// mediaTypeHint (Manga | Manhwa | Manhua); anything else leaves the
// hint absent and the caller falls back to "manga".
// Latest chapter = the maximum numeric chapter number found in any
// chapter href (decimals allowed, so 489.5 > 489). totalChapter is
// that same maximum — NOT the row count, because the row count can
// exceed the max when decimal chapters exist (Fairy Tail: 546 rows
// but max 545, so the correct total is 545).
//
// NOTE on decimals: SourceSnapshot.latestChapter may be a decimal
// (e.g. 489.5) and the proposal carries the exact string ("489.5"),
// but works.latestChapter in the DB is an integer and the apply step
// in routes/updates.ts uses Number.parseInt — so an applied decimal
// proposal is stored as the floored integer. That apply behaviour is
// intentionally left unchanged.

const KOMIKU_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const CLOUDFLARE_CHALLENGE_MARKERS = ['Attention Required', 'cf-challenge', 'Just a moment'];

function mapKomikuStatus(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim().toLowerCase();
  if (value === 'end') return 'completed';
  if (value === 'ongoing') return 'reading';
  return undefined;
}

// Status from the info table. Primary pattern is the observed cell
// layout <td>Status:</td><td>VALUE</td>; the fallback takes "Status:"
// followed by the next text node, for markup that does not use that
// exact cell layout.
function parseKomikuStatus(html: string): string | undefined {
  const cellMatch = /<td[^>]*>\s*Status:\s*<\/td>\s*<td[^>]*>\s*([^<]+?)\s*<\/td>/i.exec(html);
  if (cellMatch?.[1] !== undefined) return mapKomikuStatus(cellMatch[1]);
  const textMatch = /Status:\s*(?:<[^>]+>\s*)*([^<]+)/i.exec(html);
  if (textMatch?.[1] !== undefined) return mapKomikuStatus(textMatch[1]);
  return undefined;
}

// Maximum numeric chapter from every chapter href, absolute or
// relative, e.g. https://komiku.org/fairy-tail-chapter-545/ or
// /fairy-tail-chapter-489.5/. Decimals are allowed. Returns
// undefined when no chapter href exists at all.
function parseKomikuLatestChapter(html: string): number | undefined {
  let max: number | undefined;
  const hrefPattern = /href\s*=\s*["']([^"']+)["']/gi;
  let hrefMatch: RegExpExecArray | null;
  while ((hrefMatch = hrefPattern.exec(html)) !== null) {
    const chapterMatch = /-chapter-(\d+(?:\.\d+)?)(?:\/|$|\?|#)/.exec(hrefMatch[1] ?? '');
    if (chapterMatch?.[1] === undefined) continue;
    const number = Number(chapterMatch[1]);
    if (Number.isFinite(number) && number >= 0 && (max === undefined || number > max)) {
      max = number;
    }
  }
  return max;
}

// Title from the title page, in priority order:
// 1. a heading "Komik <Judul>" (e.g. <h1>Komik Fairy Tail</h1>),
// 2. the <title> tag "Komik <Judul> - Komiku".
// The "Komik " prefix and " - Komiku" suffix are stripped; anything
// else is left untouched. Returns undefined when neither pattern is
// present — the title is never guessed.
function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function parseKomikuTitle(html: string): string | undefined {
  const heading = /<h1[^>]*>\s*Komik\s+([^<]+?)\s*<\/h1>/i.exec(html);
  if (heading?.[1] !== undefined) {
    const title = decodeHtmlEntities(heading[1]).trim();
    if (title !== '') return title;
  }
  const titleTag = /<title[^>]*>\s*Komik\s+(.+?)\s*-\s*Komiku\s*<\/title>/i.exec(html);
  if (titleTag?.[1] !== undefined) {
    const title = decodeHtmlEntities(titleTag[1]).trim();
    if (title !== '') return title;
  }
  return undefined;
}

// Media-type hint from the info table's "Tipe:" row ("Manga" |
// "Manhwa" | "Manhua"). Same cell layout as parseKomikuStatus, with
// the same "Tipe:" text fallback. Any other value (or no row) leaves
// the hint absent — the caller falls back to "manga", never a guess.
function parseKomikuMediaTypeHint(html: string): string | undefined {
  const cellMatch = /<td[^>]*>\s*Tipe:\s*<\/td>\s*<td[^>]*>\s*([^<]+?)\s*<\/td>/i.exec(html);
  const raw = cellMatch?.[1] ?? /Tipe:\s*(?:<[^>]+>\s*)*([^<]+)/i.exec(html)?.[1];
  if (raw === undefined) return undefined;
  const value = raw.trim().toLowerCase();
  if (value === 'manga') return 'manga';
  if (value === 'manhwa') return 'manhwa';
  if (value === 'manhua') return 'manhua';
  return undefined;
}

async function fetchKomikuSnapshot(
  externalId: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const url = `https://komiku.org/manga/${encodeURIComponent(externalId)}/`;
  const html = await fetchTextOrThrow('komiku', url, fetchImpl, {
    headers: { 'User-Agent': KOMIKU_USER_AGENT },
  });
  if (CLOUDFLARE_CHALLENGE_MARKERS.some((marker) => html.includes(marker))) {
    throw new SourceError('komiku', `request to ${url} was blocked by a Cloudflare challenge`);
  }
  const latestChapter = parseKomikuLatestChapter(html);
  if (latestChapter === undefined) {
    throw new SourceError(
      'komiku',
      `request to ${url} returned a page with no chapter links (unexpected structure)`,
    );
  }
  const snapshot: SourceSnapshot = {
    latestChapter,
    // totalChapter is the max chapter, not the row count — see the
    // header comment above (decimal chapters inflate the row count).
    totalChapter: latestChapter,
  };
  const status = parseKomikuStatus(html);
  if (status !== undefined) snapshot.status = status;
  const title = parseKomikuTitle(html);
  if (title !== undefined) snapshot.title = title;
  const mediaTypeHint = parseKomikuMediaTypeHint(html);
  if (mediaTypeHint !== undefined) {
    snapshot.mediaTypeHint = mediaTypeHint;
    snapshot.mediaTypeEvidence = `Komiku Tipe: ${mediaTypeHint[0]?.toUpperCase()}${mediaTypeHint.slice(1)}`;
  }
  // No coverUrl: no og:image evidence — never assumed (see header).
  return snapshot;
}

// ---------------------------------------------------------------------------
// MyDramaList (v1.7.0) — drama snapshot untuk alur tempel link +
// watchlist drama. HTML publik, tanpa key/login.
// ---------------------------------------------------------------------------
// Halaman judul MDL (server-rendered) yang dipakai:
//   GET https://mydramalist.com/{externalId}
// dengan externalId = segmen path lengkap "{id}-{slug}" (mis.
// "760711-solar-rain-today"). URL numerik saja (mydramalist.com/760711)
// mengembalikan HTTP 500 — terverifikasi 10 Des 2026 — jadi slug
// WAJIB ada di externalId; parseSourceUrl (lib/resolve.ts) yang
// menjaminnya.
//
// Yang diparse (semuanya best-effort kecuali judul):
// - Judul: <meta property="og:title" content="Sunshine through the
//   Rain (2026) - MyDramaList"> — akhiran " (YYYY) - MyDramaList"
//   dibuang. Fallback: <title>. Tanpa judul, snapshot gagal
//   (resolve butuh judul).
// - Status: teks badge "Completed" / "Ongoing" / "Not Yet Aired" di
//   dekat awal halaman (info box judul, sebelum review) — kemunculan
//   pertama pola >...< yang cocok. Completed -> completed,
//   Ongoing -> reading, Not Yet Aired -> planned. Tidak ketemu =
//   status tidak ada, bukan tebakan.
// - Total episode: label "Episodes:" di daftar detail
//   ("Episodes: 32"). Tidak ketemu = tidak ada.
// - Cover: <meta property="og:image"> — hanya dipakai kalau host-nya
//   i.mydramalist.com (host foto MDL terverifikasi); URL lain
//   diabaikan, bukan ditebak.
// Sama seperti Komiku: diblokir Cloudflare (403 dari VM, terverifikasi
// 10 Des 2026; dari IP residensial kemungkinan lolos, belum terbukti)
//   -> SourceError per karya, bukan crash.

const MDL_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function parseMdlMetaContent(html: string, property: string): string | undefined {
  const re = new RegExp(`<meta\\s+property="${property}"\\s+content="([^"]+)"`, 'i');
  const match = re.exec(html);
  if (match?.[1] === undefined) return undefined;
  const value = decodeHtmlEntities(match[1]).trim();
  return value === '' ? undefined : value;
}

function parseMdlTitle(html: string): string | undefined {
  const ogTitle = parseMdlMetaContent(html, 'og:title');
  if (ogTitle !== undefined) {
    const cleaned = ogTitle
      .replace(/\s*\(\d{4}\)\s*-\s*MyDramaList\s*$/i, '')
      .replace(/\s*-\s*MyDramaList\s*$/i, '')
      .trim();
    if (cleaned !== '') return cleaned;
  }
  const titleTag = /<title[^>]*>\s*(.+?)\s*<\/title>/is.exec(html);
  if (titleTag?.[1] !== undefined) {
    const cleaned = decodeHtmlEntities(titleTag[1])
      .replace(/\s*\(\d{4}\)\s*-\s*MyDramaList\s*$/i, '')
      .replace(/\s*-\s*MyDramaList\s*$/i, '')
      .trim();
    if (cleaned !== '') return cleaned;
  }
  return undefined;
}

function parseMdlStatus(html: string): string | undefined {
  const match = />\s*(Completed|Ongoing|Not Yet Aired)\s*</.exec(html);
  if (match?.[1] === undefined) return undefined;
  if (match[1] === 'Completed') return 'completed';
  if (match[1] === 'Ongoing') return 'reading';
  return 'planned';
}

function parseMdlTotalEpisodes(html: string): number | undefined {
  const labelled = /Episodes:\s*(?:<\/[^>]+>\s*)*(\d+)/i.exec(html);
  if (labelled?.[1] !== undefined) return Number.parseInt(labelled[1], 10);
  return undefined;
}

function parseMdlCover(html: string): string | undefined {
  const ogImage = parseMdlMetaContent(html, 'og:image');
  if (ogImage === undefined) return undefined;
  let host = '';
  try {
    host = new URL(ogImage).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return host === 'i.mydramalist.com' ? ogImage : undefined;
}

async function fetchMydramalistSnapshot(
  externalId: string,
  fetchImpl: FetchImpl,
): Promise<SourceSnapshot> {
  const url = `https://mydramalist.com/${encodeURIComponent(externalId)}`;
  const html = await fetchTextOrThrow('mydramalist', url, fetchImpl, {
    headers: { 'User-Agent': MDL_USER_AGENT },
  });
  if (CLOUDFLARE_CHALLENGE_MARKERS.some((marker) => html.includes(marker))) {
    throw new SourceError(
      'mydramalist',
      `request to ${url} was blocked by a Cloudflare challenge (MyDramaList menolak akses dari server ini)`,
    );
  }
  const title = parseMdlTitle(html);
  if (title === undefined) {
    throw new SourceError(
      'mydramalist',
      `request to ${url} returned a page with no recognizable title (unexpected structure)`,
    );
  }
  const snapshot: SourceSnapshot = { title };
  const status = parseMdlStatus(html);
  if (status !== undefined) snapshot.status = status;
  const totalEpisode = parseMdlTotalEpisodes(html);
  if (totalEpisode !== undefined) snapshot.totalEpisode = totalEpisode;
  const coverUrl = parseMdlCover(html);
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
    case 'shinigami':
      return fetchShinigamiSnapshot(externalId, fetchImpl);
    case 'komiku':
      return fetchKomikuSnapshot(externalId, fetchImpl);
    case 'mydramalist':
      return fetchMydramalistSnapshot(externalId, fetchImpl);
    default:
      throw new SourceError(
        source,
        `unknown source ${String(source)} (expected one of: ${UPDATE_SOURCES.join(', ')})`,
      );
  }
}
