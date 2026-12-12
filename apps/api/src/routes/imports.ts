import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { externalReferences, readingProgress, works } from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { mapJikanMangaType } from '../lib/media-types.js';
import {
  isOriginCountry,
  originCountryFromIso,
  originCountryFromName,
  requiresOriginCountry,
} from '../lib/origin-countries.js';
import { formatZodError, sendError } from '../lib/errors.js';
import {
  COVER_CONTENT_TYPE_BY_EXTENSION,
  COVER_DOWNLOAD_TIMEOUT_MS,
  downloadCoverToStorage,
  resolveInsideRoot,
} from '../lib/storage.js';
import { replaceWorkGenres, replaceWorkTags, slugifyName, type WorksTransaction } from './works.js';

// ---------------------------------------------------------------------------
// Import API — Arsip JSON import + metadata lookup (Jikan / TMDB)
// ---------------------------------------------------------------------------
// POST /api/import is the native PFL backup import (routes/backup.ts)
// and is NOT touched here. These routes live under /api/import/* and
// are private-only in every mode (only GET /api/covers/:file is
// public — see lib/mode-guard.ts).
//
// - POST /api/import/arsip/preview — dry-run an Arsip JSON payload:
//   per-item validation + duplicate detection, writes nothing.
// - POST /api/import/arsip — import Arsip items, per-item (never
//   all-or-nothing): a bad item fails alone, a duplicate is skipped,
//   a failed cover download still imports the work without a cover.
// - POST /api/import/lookup — search Jikan (no key) or TMDB (needs
//   TMDB_API_KEY); writes nothing.
// - POST /api/import/confirm — create a work from one lookup result.
// - GET  /api/covers/:file — serve a stored cover from
//   STORAGE_ROOT/covers/ (the web uses this for local coverPath
//   values; external cover URLs are used directly).

// Unicode-aware title key: lowercase + NFKC + strip everything that is
// not a letter or number, keeping non-Latin letters (Korean/Japanese/
// Chinese titles must not collapse to an empty key, unlike the
// ASCII-only normalizeTitle in routes/insights.ts, which is untouched).
export function normalizeImportTitle(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

// ---------------------------------------------------------------------------
// Arsip item parsing (tolerant: fields may arrive under several names)
// ---------------------------------------------------------------------------

const PROGRESS_STATUSES = new Set([
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
]);

// Arsip status (Indonesian) -> PFL status. Only "Ingin dibaca" has been
// verified against real Arsip data; the other Arsip spellings are a
// best guess — see docs/IMPORT.md. An unknown value falls back to
// 'planned' rather than failing the item.
const ARSIP_STATUS_MAP: Record<string, string> = {
  'ingin dibaca': 'planned',
  'sedang dibaca': 'reading',
  'sedang ditonton': 'watching',
  selesai: 'completed',
  tamat: 'completed',
  dihentikan: 'dropped',
  dijeda: 'paused',
  ditunda: 'on_hold',
};

const MEDIA_TYPE_MAP: Record<string, string> = {
  'light novel': 'novel',
  ln: 'novel',
  film: 'movie',
  tv: 'drama',
  series: 'drama',
};

const arsipLinkSchema = z.object({
  label: z.string().optional(),
  url: z.string(),
});

// Numeric / list / link fields are typed as unknown on purpose: Arsip
// JSON may carry them as strings ("12") or comma-separated text, and
// the normalizer below coerces them instead of rejecting the item.
const arsipItemSchema = z
  .object({
    title: z.string().optional(),
    name: z.string().optional(),
    type: z.string().optional(),
    mediaType: z.string().optional(),
    originCountry: z.string().optional(),
    country: z.string().optional(),
    status: z.string().optional(),
    currentChapter: z.unknown().optional(),
    chapter: z.unknown().optional(),
    currentEpisode: z.unknown().optional(),
    episode: z.unknown().optional(),
    totalChapters: z.unknown().optional(),
    totalEpisodes: z.unknown().optional(),
    author: z.string().optional(),
    artist: z.string().optional(),
    genres: z.unknown().optional(),
    tags: z.unknown().optional(),
    rating: z.unknown().optional(),
    ratingScale: z.unknown().optional(),
    description: z.string().optional(),
    notes: z.string().optional(),
    coverUrl: z.string().optional(),
    cover: z.string().optional(),
    readingLinks: z.unknown().optional(),
    sources: z.unknown().optional(),
    links: z.unknown().optional(),
  })
  .passthrough();

type ArsipItemInput = z.infer<typeof arsipItemSchema>;

interface NormalizedArsipItem {
  title: string;
  mediaType: string;
  originCountry: string | null;
  status: string;
  currentChapter: number | null;
  currentEpisode: number | null;
  author: string;
  artist: string;
  genres: string[];
  tags: string[];
  rating: number | null;
  description: string;
  coverUrl: string | null;
  links: { label: string; url: string }[];
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function toInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return null;
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => toNonEmptyString(entry))
      .filter((entry): entry is string => entry !== null);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
  }
  return [];
}

function linkLabel(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'Link';
  }
}

function toLinks(value: unknown): { label: string; url: string }[] {
  if (!Array.isArray(value)) return [];
  const out: { label: string; url: string }[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const url = entry.trim();
      if (url !== '') out.push({ label: linkLabel(url), url });
    } else if (typeof entry === 'object' && entry !== null) {
      const record = entry as Record<string, unknown>;
      const url = toNonEmptyString(record.url);
      if (url === null) continue;
      out.push({
        label: toNonEmptyString(record.label) ?? linkLabel(url),
        url,
      });
    }
  }
  return out;
}

// ratingScale 5 | 10 | 100 -> 0-100. 0 / null = no rating. When no
// scale is given, infer one from the value (<=5 -> /5, <=10 -> /10,
// otherwise /100) — the Arsip export is expected to carry ratingScale,
// so inference is only a fallback.
function normalizeRatingValue(rating: unknown, scale: unknown): number | null {
  if (rating === null || rating === undefined) return null;
  const n =
    typeof rating === 'number'
      ? rating
      : typeof rating === 'string'
        ? Number(rating.trim())
        : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  let s: number;
  if (scale === 5 || scale === 10 || scale === 100) {
    s = scale;
  } else if (
    typeof scale === 'string' &&
    (scale.trim() === '5' || scale.trim() === '10' || scale.trim() === '100')
  ) {
    s = Number(scale.trim());
  } else if (n <= 5) {
    s = 5;
  } else if (n <= 10) {
    s = 10;
  } else {
    s = 100;
  }
  return Math.min(100, Math.max(0, Math.round((n * 100) / s)));
}

function mapArsipStatus(raw: unknown): string {
  const s = toNonEmptyString(raw)?.toLowerCase();
  if (s === undefined || s === null) return 'planned';
  const mapped = ARSIP_STATUS_MAP[s];
  if (mapped !== undefined) return mapped;
  if (PROGRESS_STATUSES.has(s)) return s;
  return 'planned';
}

function mapArsipMediaType(raw: unknown): string {
  const s = toNonEmptyString(raw)?.toLowerCase();
  if (s === null || s === undefined) return 'novel';
  return MEDIA_TYPE_MAP[s] ?? s;
}

function normalizeArsipItem(raw: unknown): { item: NormalizedArsipItem | null; errors: string[] } {
  const parsed = arsipItemSchema.safeParse(raw);
  if (!parsed.success) {
    return { item: null, errors: [formatZodError(parsed.error)] };
  }
  const data: ArsipItemInput = parsed.data;
  const title = toNonEmptyString(data.title) ?? toNonEmptyString(data.name);
  if (title === null) {
    return { item: null, errors: ['title is required (title/name)'] };
  }
  const item: NormalizedArsipItem = {
    title,
    mediaType: mapArsipMediaType(data.type ?? data.mediaType),
    // Negara asal bila item membawanya (slug/nama/ISO); tidak ditebak.
    originCountry: originCountryFromName(data.originCountry ?? data.country),
    status: mapArsipStatus(data.status),
    currentChapter: toInt(data.currentChapter ?? data.chapter),
    currentEpisode: toInt(data.currentEpisode ?? data.episode),
    author: toNonEmptyString(data.author) ?? '',
    artist: toNonEmptyString(data.artist) ?? '',
    genres: toStringList(data.genres),
    tags: toStringList(data.tags),
    rating: normalizeRatingValue(data.rating, data.ratingScale),
    description: toNonEmptyString(data.description) ?? toNonEmptyString(data.notes) ?? '',
    coverUrl: toNonEmptyString(data.coverUrl) ?? toNonEmptyString(data.cover),
    links: toLinks(data.readingLinks ?? data.sources ?? data.links),
  };
  return { item, errors: [] };
}

function rawTitle(raw: unknown): string {
  if (typeof raw === 'object' && raw !== null) {
    const record = raw as Record<string, unknown>;
    return toNonEmptyString(record.title) ?? toNonEmptyString(record.name) ?? '';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Shared work creation
// ---------------------------------------------------------------------------

async function loadExistingWorks(): Promise<{
  byTitle: Map<string, string>;
  ids: Set<string>;
}> {
  const rows = await db.select({ id: works.id, title: works.title }).from(works);
  const byTitle = new Map<string, string>();
  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(row.id);
    const key = normalizeImportTitle(row.title);
    if (key !== '' && !byTitle.has(key)) byTitle.set(key, row.id);
  }
  return { byTitle, ids };
}

// Work ids follow the seed convention (id = slug of the title); a taken
// slug gets a -2, -3, ... suffix. A title with no ASCII slug (e.g.
// Korean-only) falls back to a UUID via slugifyName.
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

interface WorkInsertInput {
  id: string;
  title: string;
  originalTitle?: string | null;
  description: string;
  mediaType: string;
  originCountry?: string | null;
  status: string;
  releaseYear: number | null;
  author: string;
  artist: string;
  rating: number | null;
  coverPath: string | null;
  genres: string[];
  tags: string[];
  progress: {
    status: string;
    currentChapter: number | null;
    currentEpisode: number | null;
  } | null;
  references: { label: string; url: string }[];
}

function insertWorkWithRelations(tx: WorksTransaction, input: WorkInsertInput, now: number): void {
  tx.insert(works)
    .values({
      id: input.id,
      title: input.title,
      originalTitle: input.originalTitle ?? null,
      altTitles: null,
      description: input.description,
      mediaType: input.mediaType,
      originCountry: input.originCountry ?? null,
      status: input.status,
      releaseYear: input.releaseYear,
      author: input.author,
      artist: input.artist,
      studio: '',
      publisher: '',
      rating: input.rating,
      coverPath: input.coverPath,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  // Link rows must be inserted AFTER the works row exists, otherwise
  // the work_id foreign key fails.
  if (input.genres.length > 0) {
    replaceWorkGenres(tx, input.id, input.genres, now);
  }
  if (input.tags.length > 0) {
    replaceWorkTags(tx, input.id, input.tags, now);
  }
  if (input.progress !== null) {
    const status = input.progress.status;
    tx.insert(readingProgress)
      .values({
        id: randomUUID(),
        workId: input.id,
        status,
        currentChapter: input.progress.currentChapter,
        currentEpisode: input.progress.currentEpisode,
        currentVolume: null,
        currentSeason: null,
        startedAt:
          status === 'reading' || status === 'watching' || status === 'completed' ? now : null,
        completedAt: status === 'completed' ? now : null,
        rating: null,
        notes: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  for (const ref of input.references) {
    tx.insert(externalReferences)
      .values({
        id: randomUUID(),
        entityType: 'works',
        entityId: input.id,
        label: ref.label,
        url: ref.url,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
}

// ---------------------------------------------------------------------------
// Metadata lookup (Jikan / TMDB)
// ---------------------------------------------------------------------------

interface LookupResult {
  externalId: string;
  title: string;
  originalTitle?: string;
  mediaType: string;
  // 'manga' | 'anime' for Jikan, 'tv' | 'movie' for TMDB — pass it back
  // to /api/import/confirm as mediaTypeHint so confirm fetches the
  // right detail endpoint.
  mediaTypeHint: string;
  /** Negara asal dari metadata (TMDB origin_country), slug PFL. */
  originCountry?: string | null;
  status?: string;
  year?: number;
  author?: string;
  synopsis?: string;
  genres: string[];
  coverUrl?: string;
  sourceUrl: string;
  score?: number;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function strField(record: JsonRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function numField(record: JsonRecord, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function nameList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    const name = record === null ? undefined : strField(record, 'name');
    if (name !== undefined) names.push(name);
  }
  return names;
}

function jikanYear(record: JsonRecord): number | undefined {
  const prop = asRecord(record.published ?? record.aired);
  const from = prop === null ? null : asRecord(prop.prop ?? prop);
  const fromProp = from === null ? null : asRecord(from.from ?? from);
  const year = fromProp === null ? undefined : numField(fromProp, 'year');
  return year;
}

// Valid Jikan /manga `type` values (canonical casing). Lookup input is
// matched case-insensitively; anything outside this map is dropped
// rather than forwarded (Jikan answers an unknown type with 400).
const JIKAN_MANGA_TYPE_BY_LOWER: Record<string, string> = {
  manga: 'Manga',
  novel: 'Novel',
  'one-shot': 'One-shot',
  oneshot: 'One-shot',
  doujinshi: 'Doujinshi',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  oel: 'OEL',
};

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

// mapJikanMangaType pindah ke lib/media-types.ts (v1.8.1) — dipakai
// bersama snapshot Jikan di lib/sources.ts, jangan duplikasi di sini.

function mapJikanItem(data: unknown, isAnime: boolean): LookupResult | null {
  const record = asRecord(data);
  if (record === null) return null;
  const malId = numField(record, 'mal_id');
  const title = strField(record, 'title');
  const sourceUrl = strField(record, 'url');
  if (malId === undefined || title === undefined || sourceUrl === undefined) {
    return null;
  }
  const images = asRecord(record.images);
  const jpg = images === null ? null : asRecord(images.jpg);
  const coverUrl =
    jpg === null ? undefined : (strField(jpg, 'large_image_url') ?? strField(jpg, 'image_url'));
  const score = numField(record, 'score');
  const authors = isAnime ? nameList(record.studios) : nameList(record.authors);
  return {
    externalId: String(malId),
    title: strField(record, 'title_english') ?? title,
    originalTitle: strField(record, 'title_japanese'),
    mediaType: isAnime ? 'anime' : mapJikanMangaType(strField(record, 'type')),
    mediaTypeHint: isAnime ? 'anime' : 'manga',
    status: mapJikanStatus(strField(record, 'status'), isAnime),
    year: jikanYear(record),
    author: authors[0],
    synopsis: strField(record, 'synopsis'),
    genres: [
      ...nameList(record.genres),
      ...nameList(record.themes),
      ...nameList(record.demographics),
    ],
    coverUrl,
    sourceUrl,
    score: score !== undefined && score > 0 ? Math.round(score * 10) : undefined,
  };
}

function tmdbOriginCountry(record: Record<string, unknown>): string | null {
  // TV: origin_country: ["KR"]; movie/detail: production_countries:
  // [{ iso_3166_1: "KR", name: "South Korea" }]. Ambil yang pertama.
  if (Array.isArray(record.origin_country)) {
    for (const code of record.origin_country) {
      const origin = originCountryFromIso(code);
      if (origin !== null) return origin;
    }
  }
  if (Array.isArray(record.production_countries)) {
    for (const entry of record.production_countries) {
      const country = asRecord(entry);
      const origin =
        country === null
          ? null
          : (originCountryFromIso(country.iso_3166_1) ??
            originCountryFromName(country.name));
      if (origin !== null) return origin;
    }
  }
  return null;
}

function mapTmdbItem(data: unknown, isMovie: boolean): LookupResult | null {
  const record = asRecord(data);
  if (record === null) return null;
  const id = numField(record, 'id');
  const title = strField(record, isMovie ? 'title' : 'name');
  if (id === undefined || title === undefined) return null;
  const dateStr = strField(record, isMovie ? 'release_date' : 'first_air_date');
  const year =
    dateStr !== undefined && /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : undefined;
  const poster = strField(record, 'poster_path');
  const vote = numField(record, 'vote_average');
  return {
    externalId: String(id),
    title,
    originalTitle: strField(record, isMovie ? 'original_title' : 'original_name'),
    mediaType: isMovie ? 'movie' : 'drama',
    mediaTypeHint: isMovie ? 'movie' : 'tv',
    originCountry: tmdbOriginCountry(record),
    year,
    synopsis: strField(record, 'overview'),
    // Search results only carry genre_ids, not names; the detail
    // endpoint used by /confirm fills genres in.
    genres: [],
    coverUrl: poster !== undefined ? `https://image.tmdb.org/t/p/w500${poster}` : undefined,
    sourceUrl: `https://www.themoviedb.org/${isMovie ? 'movie' : 'tv'}/${id}`,
    score: vote !== undefined && vote > 0 ? Math.round(vote * 10) : undefined,
  };
}

function mapTmdbDetail(data: unknown, isMovie: boolean): LookupResult | null {
  const base = mapTmdbItem(data, isMovie);
  if (base === null) return null;
  const record = asRecord(data);
  if (record === null) return base;
  const status = strField(record, 'status');
  return {
    ...base,
    genres: nameList(record.genres),
    status: isMovie
      ? status === 'Released'
        ? 'completed'
        : 'planned'
      : status === 'Ended'
        ? 'completed'
        : status === 'Canceled'
          ? 'dropped'
          : 'watching',
  };
}

// Fetch + parse JSON with a 15 s timeout. Throws on network/timeout
// errors so the caller can answer 502; a non-2xx HTTP status is
// returned (not thrown) so the caller can map 429/404 specifically.
async function fetchJson(url: string): Promise<{ status: number; data: unknown }> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(COVER_DOWNLOAD_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON error body (e.g. an empty 404) — status is what matters.
  }
  return { status: res.status, data };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const previewBodySchema = z.object({
  source: z.literal('arsip').optional(),
  items: z.array(z.unknown()),
});

const importBodySchema = z.object({
  items: z.array(z.unknown()),
  downloadCovers: z.boolean().optional().default(true),
  skipDuplicates: z.boolean().optional().default(true),
});

const lookupBodySchema = z.object({
  provider: z.enum(['jikan', 'tmdb']),
  query: z.string().min(1),
  type: z.string().optional(),
  limit: z.number().int().min(1).max(10).optional().default(5),
});

const confirmBodySchema = z.object({
  provider: z.enum(['jikan', 'tmdb']),
  externalId: z.string().min(1),
  mediaTypeHint: z.string().optional(),
  overrides: z
    .object({
      mediaType: z.string().optional(),
      status: z.string().optional(),
      title: z.string().optional(),
      originCountry: z.string().optional(),
    })
    .optional(),
});

export function importsRoutes(app: FastifyInstance): void {
  // GET /api/covers/:file — serve a stored cover. Public on purpose
  // (see PUBLIC_GET_PREFIXES in lib/mode-guard.ts): the public wiki
  // shows work covers. Only files inside STORAGE_ROOT/covers/ are
  // ever served; traversal is rejected with 400 and a missing file
  // answers 404.
  app.get('/api/covers/:file', async (request, reply) => {
    const { file } = request.params as { file: string };
    if (file === '' || file === '.' || file === '..' || file.includes('/') || file.includes('\\')) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'invalid cover file name');
      return;
    }
    const coversDir = join(config.storageRoot, 'covers');
    let target: string;
    try {
      target = resolveInsideRoot(coversDir, file);
    } catch {
      sendError(reply, 400, 'VALIDATION_ERROR', 'invalid cover file name');
      return;
    }
    if (!existsSync(target)) {
      sendError(reply, 404, 'NOT_FOUND', `cover ${file} not found`);
      return;
    }
    const ext = file.split('.').pop()?.toLowerCase() ?? '';
    const contentType = COVER_CONTENT_TYPE_BY_EXTENSION[ext] ?? 'application/octet-stream';
    return reply.type(contentType).send(readFileSync(target));
  });

  // GET /api/portraits/:file — serve a stored actor portrait. Public
  // on purpose (see PUBLIC_GET_PREFIXES in lib/mode-guard.ts): the
  // public wiki shows cast portraits. Only files inside
  // STORAGE_ROOT/portraits/ are ever served; traversal is rejected
  // with 400 and a missing file answers 404. Same shape as covers.
  app.get('/api/portraits/:file', async (request, reply) => {
    const { file } = request.params as { file: string };
    if (file === '' || file === '.' || file === '..' || file.includes('/') || file.includes('\\')) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'invalid portrait file name');
      return;
    }
    const portraitsDir = join(config.storageRoot, 'portraits');
    let target: string;
    try {
      target = resolveInsideRoot(portraitsDir, file);
    } catch {
      sendError(reply, 400, 'VALIDATION_ERROR', 'invalid portrait file name');
      return;
    }
    if (!existsSync(target)) {
      sendError(reply, 404, 'NOT_FOUND', `portrait ${file} not found`);
      return;
    }
    const ext = file.split('.').pop()?.toLowerCase() ?? '';
    const contentType = COVER_CONTENT_TYPE_BY_EXTENSION[ext] ?? 'application/octet-stream';
    return reply.type(contentType).send(readFileSync(target));
  });

  app.post('/api/import/arsip/preview', async (request, reply) => {
    let payload: unknown;
    if (request.isMultipart()) {
      let file: Awaited<ReturnType<typeof request.file>>;
      try {
        file = await request.file();
      } catch {
        sendError(reply, 400, 'INVALID_UPLOAD', 'could not read multipart upload');
        return;
      }
      if (file === undefined) {
        sendError(reply, 400, 'VALIDATION_ERROR', 'file field is required');
        return;
      }
      let buffer: Buffer;
      try {
        buffer = await file.toBuffer();
      } catch {
        sendError(reply, 400, 'INVALID_UPLOAD', 'could not read uploaded file');
        return;
      }
      try {
        payload = JSON.parse(buffer.toString('utf8')) as unknown;
      } catch {
        sendError(reply, 400, 'VALIDATION_ERROR', 'file is not valid JSON');
        return;
      }
    } else {
      payload = request.body;
    }

    const parsed = previewBodySchema.safeParse(payload);
    if (!parsed.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `preview body must be { source: "arsip", items: [...] }: ${formatZodError(parsed.error)}`,
      );
      return;
    }

    const { byTitle } = await loadExistingWorks();
    const items = parsed.data.items.map((raw, index) => {
      const { item, errors } = normalizeArsipItem(raw);
      const title = item?.title ?? rawTitle(raw);
      let duplicate = false;
      let existingWorkId: string | undefined;
      if (item !== null) {
        const key = normalizeImportTitle(item.title);
        const found = key === '' ? undefined : byTitle.get(key);
        if (found !== undefined) {
          duplicate = true;
          existingWorkId = found;
        }
      }
      return {
        index,
        title,
        mediaType: item?.mediaType ?? 'novel',
        status: item?.status ?? 'planned',
        currentChapter: item?.currentChapter ?? null,
        genres: item?.genres ?? [],
        coverUrl: item?.coverUrl ?? null,
        hasCover: item?.coverUrl !== null && item?.coverUrl !== undefined,
        duplicate,
        ...(existingWorkId !== undefined ? { existingWorkId } : {}),
        errors,
      };
    });
    return {
      items,
      duplicates: items.filter((entry) => entry.duplicate).length,
      errors: items.filter((entry) => entry.errors.length > 0).length,
    };
  });

  app.post('/api/import/arsip', async (request, reply) => {
    const parsed = importBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `import body must be { items: [...], downloadCovers?: boolean, skipDuplicates?: boolean }: ${formatZodError(parsed.error)}`,
      );
      return;
    }
    const { items: rawItems, downloadCovers, skipDuplicates } = parsed.data;
    const { byTitle, ids } = await loadExistingWorks();

    let imported = 0;
    let coverDownloaded = 0;
    const skipped: { title: string; reason: string }[] = [];
    const failed: { title: string; error: string }[] = [];
    const coverFailed: { title: string; error: string }[] = [];
    const originCountryMissing: string[] = [];

    // Per-item, never all-or-nothing: one bad item must not abort the
    // rest of the import.
    for (const raw of rawItems) {
      const { item, errors } = normalizeArsipItem(raw);
      if (item === null) {
        failed.push({
          title: rawTitle(raw),
          error: errors.join('; ') || 'invalid item',
        });
        continue;
      }
      const key = normalizeImportTitle(item.title);
      const existingId = key === '' ? undefined : byTitle.get(key);
      if (existingId !== undefined && skipDuplicates) {
        skipped.push({
          title: item.title,
          reason: `duplicate of existing work (${existingId})`,
        });
        continue;
      }

      let coverPath: string | null = null;
      if (downloadCovers && item.coverUrl !== null) {
        const downloaded = await downloadCoverToStorage(item.coverUrl);
        if ('coverPath' in downloaded) {
          coverPath = downloaded.coverPath;
          coverDownloaded += 1;
        } else {
          coverFailed.push({ title: item.title, error: downloaded.error });
        }
      }

      const id = nextWorkId(item.title, ids);
      const now = Date.now();
      const progressStatus = PROGRESS_STATUSES.has(item.status) ? item.status : 'planned';
      const needsProgress =
        item.currentChapter !== null ||
        item.currentEpisode !== null ||
        item.status === 'reading' ||
        item.status === 'watching';
      try {
        db.transaction((tx) => {
          insertWorkWithRelations(
            tx,
            {
              id,
              title: item.title,
              description: item.description,
              mediaType: item.mediaType,
              originCountry: item.originCountry,
              status: item.status,
              releaseYear: null,
              author: item.author,
              artist: item.artist,
              rating: item.rating,
              coverPath,
              genres: item.genres,
              tags: item.tags,
              progress: needsProgress
                ? {
                    status: progressStatus,
                    currentChapter: item.currentChapter,
                    currentEpisode: item.currentEpisode,
                  }
                : null,
              references: item.links,
            },
            now,
          );
        });
      } catch (err) {
        failed.push({
          title: item.title,
          error: err instanceof Error ? err.message : 'could not create work',
        });
        continue;
      }
      if (requiresOriginCountry(item.mediaType) && item.originCountry === null) {
        // Impor tidak digagalkan; negara tidak ditebak, dilaporkan.
        originCountryMissing.push(item.title);
      }
      byTitle.set(key, id);
      imported += 1;
    }

    await logActivity('import', 'library', null, {
      source: 'arsip',
      imported,
      skipped: skipped.length,
      failed: failed.length,
      coverDownloaded,
      coverFailed: coverFailed.length,
    });
    return { imported, skipped, failed, coverDownloaded, coverFailed, originCountryMissing };
  });

  app.post('/api/import/lookup', async (request, reply) => {
    const parsed = lookupBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `lookup body must be { provider: "jikan" | "tmdb", query: string, type?: string, limit?: number }: ${formatZodError(parsed.error)}`,
      );
      return;
    }
    const { provider, query, type, limit } = parsed.data;

    if (provider === 'jikan') {
      const isAnime = type === 'anime';
      const params = new URLSearchParams({
        q: query,
        limit: String(limit),
      });
      // Filter type=Manhwa is NOT verified live against Jikan, so the
      // type is only ever sent when the caller chose it, and results
      // are accepted whatever their type is. Only a valid Jikan manga
      // type is forwarded (canonical casing); anything else — e.g. the
      // UI words "drama" / "film", which Jikan does not know — is
      // dropped instead of sent, because Jikan answers an invalid
      // type with 400.
      if (!isAnime && type !== undefined && type !== '') {
        const canonical = JIKAN_MANGA_TYPE_BY_LOWER[type.toLowerCase()];
        if (canonical !== undefined) params.set('type', canonical);
      }
      const url = `https://api.jikan.moe/v4/${isAnime ? 'anime' : 'manga'}?${params.toString()}`;
      let fetched: { status: number; data: unknown };
      try {
        fetched = await fetchJson(url);
      } catch (err) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `Jikan lookup failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
        return;
      }
      if (fetched.status === 429) {
        sendError(reply, 429, 'RATE_LIMITED', 'Jikan rate limit, coba lagi sebentar');
        return;
      }
      if (fetched.status !== 200) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `Jikan lookup failed with status ${fetched.status}`,
        );
        return;
      }
      const dataRecord = asRecord(fetched.data);
      const rawItems = dataRecord !== null && Array.isArray(dataRecord.data) ? dataRecord.data : [];
      const results: LookupResult[] = [];
      for (const raw of rawItems) {
        const mapped = mapJikanItem(raw, isAnime);
        if (mapped !== null) results.push(mapped);
        if (results.length >= limit) break;
      }
      return { provider, results };
    }

    // TMDB — key required; without one the provider is disabled, not
    // broken: answer 503 with a clear message.
    if (config.tmdbApiKey === '') {
      sendError(reply, 503, 'TMDB_NOT_CONFIGURED', 'TMDB_API_KEY belum diatur');
      return;
    }
    const isMovie = type === 'movie' || type === 'film';
    const params = new URLSearchParams({
      api_key: config.tmdbApiKey,
      query,
      language: 'en-US',
      page: '1',
    });
    const url = `https://api.themoviedb.org/3/search/${isMovie ? 'movie' : 'tv'}?${params.toString()}`;
    let fetched: { status: number; data: unknown };
    try {
      fetched = await fetchJson(url);
    } catch (err) {
      sendError(
        reply,
        502,
        'UPSTREAM_ERROR',
        `TMDB lookup failed: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return;
    }
    if (fetched.status === 401) {
      sendError(
        reply,
        502,
        'UPSTREAM_ERROR',
        'TMDB rejected the API key (401) — check TMDB_API_KEY',
      );
      return;
    }
    if (fetched.status !== 200) {
      sendError(reply, 502, 'UPSTREAM_ERROR', `TMDB lookup failed with status ${fetched.status}`);
      return;
    }
    const dataRecord = asRecord(fetched.data);
    const rawItems =
      dataRecord !== null && Array.isArray(dataRecord.results) ? dataRecord.results : [];
    const results: LookupResult[] = [];
    for (const raw of rawItems) {
      const mapped = mapTmdbItem(raw, isMovie);
      if (mapped !== null) results.push(mapped);
      if (results.length >= limit) break;
    }
    return { provider, results };
  });

  app.post('/api/import/confirm', async (request, reply) => {
    const parsed = confirmBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `confirm body must be { provider: "jikan" | "tmdb", externalId: string, mediaTypeHint?: string, overrides?: { mediaType?: string, status?: string, title?: string } }: ${formatZodError(parsed.error)}`,
      );
      return;
    }
    const { provider, externalId, mediaTypeHint, overrides } = parsed.data;

    let detail: LookupResult | null = null;
    if (provider === 'jikan') {
      // mediaTypeHint (from the lookup result) decides the detail
      // endpoint; overrides.mediaType only changes the stored type.
      // A user re-typing an anime candidate as "manhwa" in the UI
      // must not make confirm fetch /manga/{animeId}/full.
      const isAnime =
        mediaTypeHint !== undefined ? mediaTypeHint === 'anime' : overrides?.mediaType === 'anime';
      const url = `https://api.jikan.moe/v4/${isAnime ? 'anime' : 'manga'}/${encodeURIComponent(externalId)}/full`;
      let fetched: { status: number; data: unknown };
      try {
        fetched = await fetchJson(url);
      } catch (err) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `Jikan detail fetch failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
        return;
      }
      if (fetched.status === 429) {
        sendError(reply, 429, 'RATE_LIMITED', 'Jikan rate limit, coba lagi sebentar');
        return;
      }
      if (fetched.status === 404) {
        sendError(
          reply,
          404,
          'NOT_FOUND',
          `no ${isAnime ? 'anime' : 'manga'} with id ${externalId} on Jikan`,
        );
        return;
      }
      if (fetched.status !== 200) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `Jikan detail fetch failed with status ${fetched.status}`,
        );
        return;
      }
      const dataRecord = asRecord(fetched.data);
      detail = dataRecord === null ? null : mapJikanItem(dataRecord.data, isAnime);
    } else {
      if (config.tmdbApiKey === '') {
        sendError(reply, 503, 'TMDB_NOT_CONFIGURED', 'TMDB_API_KEY belum diatur');
        return;
      }
      const isMovie =
        mediaTypeHint !== undefined ? mediaTypeHint === 'movie' : overrides?.mediaType === 'movie';
      const params = new URLSearchParams({
        api_key: config.tmdbApiKey,
        language: 'en-US',
      });
      const url = `https://api.themoviedb.org/3/${isMovie ? 'movie' : 'tv'}/${encodeURIComponent(externalId)}?${params.toString()}`;
      let fetched: { status: number; data: unknown };
      try {
        fetched = await fetchJson(url);
      } catch (err) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `TMDB detail fetch failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
        return;
      }
      if (fetched.status === 404) {
        sendError(
          reply,
          404,
          'NOT_FOUND',
          `no ${isMovie ? 'movie' : 'tv'} with id ${externalId} on TMDB`,
        );
        return;
      }
      if (fetched.status !== 200) {
        sendError(
          reply,
          502,
          'UPSTREAM_ERROR',
          `TMDB detail fetch failed with status ${fetched.status}`,
        );
        return;
      }
      detail = mapTmdbDetail(fetched.data, isMovie);
    }

    if (detail === null) {
      sendError(
        reply,
        502,
        'UPSTREAM_ERROR',
        `could not parse ${provider} detail for id ${externalId}`,
      );
      return;
    }

    const title = overrides?.title ?? detail.title;
    const mediaType = overrides?.mediaType ?? detail.mediaType;
    const originCountry = isOriginCountry(overrides?.originCountry)
      ? overrides.originCountry
      : (detail.originCountry ?? null);
    const status = overrides?.status ?? detail.status ?? 'planned';

    // Duplicate: same normalized title already exists — 409 with the
    // existing work id, never a second copy.
    const { byTitle, ids } = await loadExistingWorks();
    const key = normalizeImportTitle(title);
    const existingId = key === '' ? undefined : byTitle.get(key);
    if (existingId !== undefined) {
      return reply.status(409).send({
        error: {
          code: 'CONFLICT',
          message: `a work titled "${title}" already exists`,
        },
        existingWorkId: existingId,
      });
    }

    let coverPath: string | null = null;
    let coverDownloaded = false;
    let coverError: string | undefined;
    if (detail.coverUrl !== undefined) {
      const downloaded = await downloadCoverToStorage(detail.coverUrl);
      if ('coverPath' in downloaded) {
        coverPath = downloaded.coverPath;
        coverDownloaded = true;
      } else {
        coverError = downloaded.error;
      }
    }

    const id = nextWorkId(title, ids);
    const now = Date.now();
    try {
      db.transaction((tx) => {
        insertWorkWithRelations(
          tx,
          {
            id,
            title,
            originalTitle: detail.originalTitle ?? null,
            description: detail.synopsis ?? '',
            mediaType,
            originCountry,
            status,
            releaseYear: detail.year ?? null,
            author: detail.author ?? '',
            artist: '',
            rating: detail.score ?? null,
            coverPath,
            genres: detail.genres,
            tags: [],
            progress: null,
            references: [
              { label: provider === 'jikan' ? 'MyAnimeList' : 'TMDB', url: detail.sourceUrl },
            ],
          },
          now,
        );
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

    return reply.status(201).send({
      work: { id, title, mediaType, originCountry, status, coverPath },
      ...(requiresOriginCountry(mediaType) && originCountry === null
        ? {
            originCountryWarning:
              'negara asal tidak ada di metadata — isi manual di form karya (wajib untuk drama/series)',
          }
        : {}),
      coverDownloaded,
      ...(coverError !== undefined ? { coverError } : {}),
    });
  });
}
