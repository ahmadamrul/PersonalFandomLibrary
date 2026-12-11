import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  externalReferences,
  ratingHistory,
  watchlist,
  workExternalRatings,
  type Work,
  type WorkExternalRating,
} from '../db/schema.js';
import { config } from '../config.js';
import { fetchJsonOrThrow, fetchSourceSnapshot, SourceError } from './sources.js';
import { fetchTmdbRating, pickTmdbTitleMatch, searchTmdbTitle, TmdbError } from './tmdb.js';

// ---------------------------------------------------------------------------
// Multi-sumber rating (v1.7.6)
// ---------------------------------------------------------------------------
// Rating personal tetap works.rating 0–100 (bintang 1–5 dikali 20) —
// satu sumber kebenaran dengan rating Arsip yang mengalir lewat
// Refresh. Modul ini mengurus rating EKSTERNAL (work_external_ratings)
// + riwayatnya (rating_history):
//
// - Otomatis (manual = 0, READ-ONLY): TMDB (opsional — tanpa
//   TMDB_API_KEY hasilnya "tidak tersedia", bukan error), AniList,
//   Jikan/MAL, MangaDex. Di-fetch saat tombol refresh ditekan, dari
//   sumber yang tertaut ke karya (watchlist + link baca yang sudah
//   ada; TMDB dicari dari judul). Adapter yang sudah ada dipakai
//   ulang (lib/sources.ts snapshot kini membawa rating Jikan/AniList;
//   MangaDex lewat endpoint statistics-nya; TMDB vote_average).
// - Manual (manual = 1, boleh edit/hapus): Netflix, WeTV,
//   MyDramaList, Webtoon, lainnya — tidak ada API publik / ke-block
//   Cloudflare dari homelab. Netflix TIDAK terhubung ke API/scraping
//   apa pun (keputusan user): rating dicari user, diketik manual,
//   URL sumbernya wajib dicantumkan.
//
// Riwayat (log rating): setiap perubahan nilai — personal maupun
// eksternal — ditulis ke rating_history; fetch yang nilainya tidak
// berubah TIDAK menulis log.
export const AUTO_RATING_SOURCES = ['tmdb', 'anilist', 'jikan', 'mangadex'] as const;
export const MANUAL_RATING_SOURCES = [
  'netflix',
  'wetv',
  'mydramalist',
  'webtoon',
  'lainnya',
] as const;
export type AutoRatingSource = (typeof AUTO_RATING_SOURCES)[number];
export type ManualRatingSource = (typeof MANUAL_RATING_SOURCES)[number];
export type RatingSource = AutoRatingSource | ManualRatingSource;

export const RATING_SOURCE_LABELS: Record<RatingSource, string> = {
  tmdb: 'TMDB',
  anilist: 'AniList',
  jikan: 'MyAnimeList',
  mangadex: 'MangaDex',
  netflix: 'Netflix',
  wetv: 'WeTV',
  mydramalist: 'MyDramaList',
  webtoon: 'Webtoon',
  lainnya: 'Lainnya',
};

type FetchImpl = typeof globalThis.fetch;

/**
 * Tulis satu baris riwayat rating. Best-effort seperti activity log:
 * kegagalan menulis riwayat tidak boleh menggagalkan perubahan
 * rating itu sendiri.
 */
export async function logRatingChange(input: {
  workId: string;
  kind: 'personal' | 'external';
  source: string | null;
  oldValue: number | null;
  newValue: number | null;
  scale: number | null;
  actor: string;
}): Promise<void> {
  try {
    await db.insert(ratingHistory).values({
      id: randomUUID(),
      workId: input.workId,
      kind: input.kind,
      source: input.source,
      oldValue: input.oldValue,
      newValue: input.newValue,
      scale: input.scale,
      actor: input.actor,
      createdAt: Date.now(),
    });
  } catch (err) {
    console.warn('rating history write failed', err);
  }
}

export interface FetchedRating {
  value: number;
  scale: number;
  url: string;
}

function canonicalRatingUrl(source: AutoRatingSource, externalId: string, work: Work): string {
  switch (source) {
    case 'mangadex':
      return `https://mangadex.org/title/${externalId}`;
    case 'jikan':
      return `https://myanimelist.net/${work.mediaType === 'anime' ? 'anime' : 'manga'}/${externalId}`;
    case 'anilist':
      return `https://anilist.co/${work.mediaType === 'anime' ? 'anime' : 'manga'}/${externalId}`;
    case 'tmdb':
      return `https://www.themoviedb.org/${work.mediaType === 'movie' ? 'movie' : 'tv'}/${externalId}`;
  }
}

/**
 * Ambil rating satu sumber otomatis. Mengembalikan null kalau sumber
 * tidak punya rating untuk judul itu (belum ada yang memberi rating)
 * — tidak pernah dikarang. Melempar SourceError/TmdbError kalau
 * fetch gagal; caller menerjemahkannya per sumber.
 */
export async function fetchExternalRating(
  source: AutoRatingSource,
  externalId: string,
  work: Work,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<FetchedRating | null> {
  if (source === 'mangadex') {
    // Rating MangaDex tidak ada di payload manga biasa — endpoint
    // statistics terpisah: data.statistics.{id}.rating.average.
    const url = `https://api.mangadex.org/statistics/manga/${encodeURIComponent(externalId)}`;
    const { data } = await fetchJsonOrThrow('mangadex', url, fetchImpl);
    const record =
      typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
    const statistics =
      record !== null && typeof record.statistics === 'object' && record.statistics !== null
        ? (record.statistics as Record<string, unknown>)
        : null;
    const entry =
      statistics !== null &&
      typeof statistics[externalId] === 'object' &&
      statistics[externalId] !== null
        ? (statistics[externalId] as Record<string, unknown>)
        : null;
    const rating =
      entry !== null && typeof entry.rating === 'object' && entry.rating !== null
        ? (entry.rating as Record<string, unknown>)
        : null;
    const average =
      rating !== null && typeof rating.average === 'number' ? rating.average : undefined;
    if (average === undefined || average <= 0) return null;
    return { value: average, scale: 10, url: canonicalRatingUrl(source, externalId, work) };
  }
  if (source === 'tmdb') {
    const tmdbId = Number.parseInt(externalId, 10);
    if (!Number.isInteger(tmdbId)) {
      throw new TmdbError('UPSTREAM_ERROR', `external id ${externalId} bukan id TMDB numerik`);
    }
    return fetchTmdbRating(tmdbId, work.mediaType === 'movie' ? 'movie' : 'tv', fetchImpl);
  }
  // jikan / anilist: snapshot adapter yang sudah ada kini membawa
  // rating (score MAL 0–10 / averageScore AniList 0–100).
  const snapshot = await fetchSourceSnapshot(source, externalId, work.mediaType, fetchImpl);
  if (snapshot.rating === undefined) return null;
  return {
    value: snapshot.rating.value,
    scale: snapshot.rating.scale,
    url: canonicalRatingUrl(source, externalId, work),
  };
}

// Link baca yang sudah tersimpan (external_references) bisa menunjuk
// ke sumber otomatis; kenali pola URL-nya supaya refresh tahu id-nya
// tanpa user mengisi apa pun. Pola sama seperti parseSourceUrl di web.
const AUTO_SOURCE_URL_PATTERNS: { source: AutoRatingSource; pattern: RegExp }[] = [
  {
    source: 'mangadex',
    pattern:
      /mangadex\.org\/title\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i,
  },
  { source: 'jikan', pattern: /myanimelist\.net\/(?:manga|anime)\/(\d+)/i },
  { source: 'anilist', pattern: /anilist\.co\/(?:manga|anime)\/(\d+)/i },
  { source: 'tmdb', pattern: /themoviedb\.org\/(?:tv|movie)\/(\d+)/i },
];

export function parseAutoRatingSourceUrl(
  url: string,
): { source: AutoRatingSource; externalId: string } | null {
  for (const { source, pattern } of AUTO_SOURCE_URL_PATTERNS) {
    const match = pattern.exec(url);
    if (match !== null && match[1] !== undefined) {
      return { source, externalId: match[1] };
    }
  }
  return null;
}

export interface RatingRefreshSourceResult {
  source: AutoRatingSource;
  status: 'updated' | 'unchanged' | 'no-data' | 'unavailable' | 'no-target' | 'error';
  message?: string;
  value?: number;
  scale?: number;
}

// Media layar yang masuk akal dicari di TMDB (film/serial/anime);
// komik/novel tidak dicari — hasilnya 'no-target' dengan penjelasan.
const TMDB_MEDIA_TYPES = new Set(['drama', 'series', 'anime', 'movie']);

/**
 * Upsert satu rating otomatis + riwayatnya. Nilai sama -> hanya
 * fetched_at yang diperbarui, TANPA baris riwayat (fetch yang tidak
 * mengubah nilai tidak menulis log).
 */
export async function upsertAutoRating(
  workId: string,
  source: AutoRatingSource,
  fetched: FetchedRating,
): Promise<{ changed: boolean; row: WorkExternalRating }> {
  const now = Date.now();
  const existing = await db
    .select()
    .from(workExternalRatings)
    .where(
      and(
        eq(workExternalRatings.workId, workId),
        eq(workExternalRatings.source, source),
        eq(workExternalRatings.url, fetched.url),
      ),
    )
    .limit(1);
  const row = existing[0];
  if (row === undefined) {
    const id = randomUUID();
    await db.insert(workExternalRatings).values({
      id,
      workId,
      source,
      value: fetched.value,
      scale: fetched.scale,
      url: fetched.url,
      manual: 0,
      fetchedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await logRatingChange({
      workId,
      kind: 'external',
      source,
      oldValue: null,
      newValue: fetched.value,
      scale: fetched.scale,
      actor: 'fetch',
    });
    const created = await db
      .select()
      .from(workExternalRatings)
      .where(eq(workExternalRatings.id, id))
      .limit(1);
    return { changed: true, row: created[0] as WorkExternalRating };
  }
  if (row.value === fetched.value && row.scale === fetched.scale) {
    await db
      .update(workExternalRatings)
      .set({ fetchedAt: now, updatedAt: now })
      .where(eq(workExternalRatings.id, row.id));
    return { changed: false, row: { ...row, fetchedAt: now, updatedAt: now } };
  }
  await db
    .update(workExternalRatings)
    .set({ value: fetched.value, scale: fetched.scale, fetchedAt: now, updatedAt: now })
    .where(eq(workExternalRatings.id, row.id));
  await logRatingChange({
    workId,
    kind: 'external',
    source,
    oldValue: row.value,
    newValue: fetched.value,
    scale: fetched.scale,
    actor: 'fetch',
  });
  return {
    changed: true,
    row: { ...row, value: fetched.value, scale: fetched.scale, fetchedAt: now, updatedAt: now },
  };
}

/**
 * Refresh rating otomatis satu karya: kumpulkan target per sumber
 * dari watchlist + link baca yang tertaut (TMDB dicari dari judul
 * kalau belum tertaut), fetch tiap target, upsert yang berubah.
 * Satu sumber gagal tidak menggagalkan sumber lain; TMDB tanpa key
 * dilaporkan 'unavailable', bukan error.
 */
export async function refreshWorkRatings(
  work: Work,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<RatingRefreshSourceResult[]> {
  const targets = new Map<AutoRatingSource, Set<string>>();
  const addTarget = (source: AutoRatingSource, externalId: string): void => {
    const set = targets.get(source) ?? new Set<string>();
    set.add(externalId);
    targets.set(source, set);
  };

  const watchRows = await db.select().from(watchlist).where(eq(watchlist.workId, work.id));
  for (const row of watchRows) {
    if ((AUTO_RATING_SOURCES as readonly string[]).includes(row.source)) {
      addTarget(row.source as AutoRatingSource, row.externalId);
    }
  }
  const refs = await db
    .select()
    .from(externalReferences)
    .where(
      and(eq(externalReferences.entityType, 'works'), eq(externalReferences.entityId, work.id)),
    );
  for (const ref of refs) {
    const parsed = parseAutoRatingSourceUrl(ref.url);
    if (parsed !== null) addTarget(parsed.source, parsed.externalId);
  }

  const results: RatingRefreshSourceResult[] = [];
  for (const source of AUTO_RATING_SOURCES) {
    const ids = targets.get(source);
    if (source === 'tmdb' && (ids === undefined || ids.size === 0)) {
      // TMDB belum tertaut: cari dari judul (film/serial/anime saja).
      if (!TMDB_MEDIA_TYPES.has(work.mediaType)) {
        results.push({
          source,
          status: 'no-target',
          message: 'TMDB hanya untuk film/serial/anime',
        });
        continue;
      }
      if (config.tmdbApiKey === '') {
        results.push({
          source,
          status: 'unavailable',
          message: 'TMDB_API_KEY belum diatur — rating TMDB tidak tersedia',
        });
        continue;
      }
      try {
        const kind = work.mediaType === 'movie' ? 'movie' : 'tv';
        const candidates = await searchTmdbTitle(
          work.title,
          kind,
          work.releaseYear ?? undefined,
          fetchImpl,
        );
        const match = pickTmdbTitleMatch(work.title, candidates);
        if (match === null) {
          results.push({ source, status: 'no-target', message: 'tidak ketemu di TMDB' });
          continue;
        }
        addTarget('tmdb', String(match.tmdbId));
      } catch (err) {
        if (err instanceof TmdbError && err.code === 'NOT_CONFIGURED') {
          results.push({
            source,
            status: 'unavailable',
            message: 'TMDB_API_KEY belum diatur — rating TMDB tidak tersedia',
          });
        } else {
          results.push({
            source,
            status: 'error',
            message: err instanceof Error ? err.message : 'gagal mencari di TMDB',
          });
        }
        continue;
      }
    }

    const sourceIds = targets.get(source);
    if (sourceIds === undefined || sourceIds.size === 0) {
      results.push({
        source,
        status: 'no-target',
        message: 'belum ada link sumber tertaut (watchlist/link baca)',
      });
      continue;
    }
    for (const externalId of sourceIds) {
      try {
        const fetched = await fetchExternalRating(source, externalId, work, fetchImpl);
        if (fetched === null) {
          results.push({
            source,
            status: 'no-data',
            message: 'sumber belum punya rating untuk judul ini',
          });
          continue;
        }
        const { changed } = await upsertAutoRating(work.id, source, fetched);
        results.push({
          source,
          status: changed ? 'updated' : 'unchanged',
          value: fetched.value,
          scale: fetched.scale,
        });
      } catch (err) {
        if (err instanceof TmdbError && err.code === 'NOT_CONFIGURED') {
          results.push({
            source,
            status: 'unavailable',
            message: 'TMDB_API_KEY belum diatur — rating TMDB tidak tersedia',
          });
        } else {
          results.push({
            source,
            status: 'error',
            message:
              err instanceof SourceError || err instanceof TmdbError
                ? err.message
                : err instanceof Error
                  ? err.message
                  : 'fetch rating gagal',
          });
        }
      }
    }
  }
  return results;
}
