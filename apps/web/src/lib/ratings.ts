import { request } from './works';

// Multi-sumber rating (v1.7.6) — client PRIVAT. File ini hanya
// diimpor komponen panel rating yang disuntik router privat ke
// WorkDetail (pola cast admin), jadi endpoint rating tidak masuk
// bundle publik. Rating personal tetap works.rating 0–100 (bintang
// 1–5 dikali 20) lewat PATCH /works/:id yang sudah ada.

export type RatingSource =
  | 'tmdb'
  | 'anilist'
  | 'jikan'
  | 'mangadex'
  | 'netflix'
  | 'wetv'
  | 'mydramalist'
  | 'webtoon'
  | 'lainnya';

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

// Sumber yang di-fetch otomatis (read-only) vs diketik manual.
// Netflix TIDAK terhubung API apa pun: rating dicari user lalu
// diketik manual + URL sumbernya (keputusan user).
export const AUTO_RATING_SOURCES: RatingSource[] = ['tmdb', 'anilist', 'jikan', 'mangadex'];
export const MANUAL_RATING_SOURCES: RatingSource[] = [
  'netflix',
  'wetv',
  'mydramalist',
  'webtoon',
  'lainnya',
];

export interface ExternalRating {
  id: string;
  workId: string;
  source: RatingSource;
  value: number;
  scale: number;
  url: string;
  manual: number;
  fetchedAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface WorkRatings {
  personal: number | null;
  external: ExternalRating[];
}

export interface RatingHistoryEntry {
  id: string;
  workId: string;
  kind: 'personal' | 'external';
  source: string | null;
  oldValue: number | null;
  newValue: number | null;
  scale: number | null;
  actor: string;
  createdAt: number;
}

export interface RatingRefreshSourceResult {
  source: RatingSource;
  status: 'updated' | 'unchanged' | 'no-data' | 'unavailable' | 'no-target' | 'error';
  message?: string;
  value?: number;
  scale?: number;
}

/** Semua rating eksternal (agregat ringan halaman Ranking, v1.8.0). */
export function listExternalRatings(): Promise<{ items: ExternalRating[] }> {
  return request<{ items: ExternalRating[] }>('/ratings/external');
}

export function getWorkRatings(workId: string): Promise<WorkRatings> {
  return request<WorkRatings>(`/works/${encodeURIComponent(workId)}/ratings`);
}

export function getRatingHistory(workId: string): Promise<{ items: RatingHistoryEntry[] }> {
  return request<{ items: RatingHistoryEntry[] }>(
    `/works/${encodeURIComponent(workId)}/ratings/history`,
  );
}

export function refreshRatings(
  workId: string,
): Promise<{ results: RatingRefreshSourceResult[]; external: ExternalRating[] }> {
  return request(`/works/${encodeURIComponent(workId)}/ratings/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export function addManualRating(
  workId: string,
  input: { source: RatingSource; value: number; scale: number; url: string },
): Promise<ExternalRating> {
  return request<ExternalRating>(`/works/${encodeURIComponent(workId)}/ratings/manual`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateManualRating(
  workId: string,
  ratingId: string,
  input: { value?: number; scale?: number; url?: string },
): Promise<ExternalRating> {
  return request<ExternalRating>(
    `/works/${encodeURIComponent(workId)}/ratings/manual/${encodeURIComponent(ratingId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function deleteManualRating(workId: string, ratingId: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(
    `/works/${encodeURIComponent(workId)}/ratings/manual/${encodeURIComponent(ratingId)}`,
    { method: 'DELETE' },
  );
}

/** Rating personal: bintang 1–5 disimpan sebagai 20–100 (×20). */
export function setPersonalRating(workId: string, rating: number | null): Promise<unknown> {
  return request(`/works/${encodeURIComponent(workId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating }),
  });
}
