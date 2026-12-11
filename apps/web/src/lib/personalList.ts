import type { ProgressStatus } from '@pfl/shared';
import { listWorks, type Work } from './works';
import {
  listProgress,
  progressUnitForMedia,
  PROGRESS_UNIT_LABEL,
  workProgressPercent,
  type Progress,
} from './tracking';
import type { ExternalRating } from './ratings';

/**
 * Helper halaman privat Ranking + List Saya (v1.8.0).
 *
 * File ini hanya diimpor dua halaman privat itu (router privat),
 * jadi tidak masuk bundle publik. Data memakai endpoint yang sudah
 * ada: GET /works + GET /progress dipaginasi sampai habis (limit
 * API maks 100/halaman; library pribadi ratusan karya = 1–3 request),
 * rating eksternal dari endpoint agregat ringan
 * GET /ratings/external (lihat lib/ratings.ts).
 */

/* ------------------------------------------------------------------ */
/* Label + filter media                                                */
/* ------------------------------------------------------------------ */

export const MEDIA_TYPE_LABELS: Record<string, string> = {
  drama: 'Drama',
  manhwa: 'Manhwa',
  novel: 'Novel',
  anime: 'Anime',
  manga: 'Manga',
  movie: 'Film',
  series: 'Series',
  game: 'Game',
  manhua: 'Manhua',
  light_novel: 'Light Novel',
  other: 'Lainnya',
};

export function mediaTypeLabel(mediaType: string): string {
  return MEDIA_TYPE_LABELS[mediaType] ?? mediaType;
}

/** Chip filter utama (urutan tampil); tipe lain yang ada di data
 *  ditambahkan di belakangnya oleh `mediaFilterOptions`. */
const PRIMARY_MEDIA_FILTERS = [
  'drama',
  'manhwa',
  'novel',
  'anime',
  'manga',
  'movie',
  'series',
  'game',
] as const;

export interface MediaFilterOption {
  /** '' = semua media. */
  value: string;
  label: string;
}

export function mediaFilterOptions(works: Work[]): MediaFilterOption[] {
  const present = new Set(works.map((work) => work.mediaType));
  const options: MediaFilterOption[] = [{ value: '', label: 'Semua' }];
  for (const type of PRIMARY_MEDIA_FILTERS) {
    if (present.has(type)) options.push({ value: type, label: mediaTypeLabel(type) });
  }
  for (const type of [...present].sort()) {
    if (!(PRIMARY_MEDIA_FILTERS as readonly string[]).includes(type)) {
      options.push({ value: type, label: mediaTypeLabel(type) });
    }
  }
  return options;
}

export function filterWorksByMedia(works: Work[], mediaType: string): Work[] {
  if (!mediaType) return works;
  return works.filter((work) => work.mediaType === mediaType);
}

/* ------------------------------------------------------------------ */
/* Ambil semua halaman (works / progress)                              */
/* ------------------------------------------------------------------ */

const PAGE_LIMIT = 100;

export async function listAllWorks(): Promise<Work[]> {
  const items: Work[] = [];
  let page = 1;
  for (;;) {
    const result = await listWorks({ page, limit: PAGE_LIMIT, sort: 'title' });
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
    page += 1;
  }
  return items;
}

export async function listAllProgress(): Promise<Progress[]> {
  const items: Progress[] = [];
  let page = 1;
  for (;;) {
    const result = await listProgress({ page, limit: PAGE_LIMIT, sort: 'newest' });
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
    page += 1;
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

export type RankingSort = 'personal' | 'external';

/** Rating personal valid = 1–100 (bintang 1–5 × 20). null/0 = belum dinilai. */
export function personalRating(work: Work): number | null {
  return work.rating !== null && work.rating !== undefined && work.rating > 0 ? work.rating : null;
}

/** Rata-rata rating eksternal ternormalisasi ke 0–100; null bila tidak ada. */
export function externalScore(ratings: ExternalRating[] | undefined): number | null {
  if (!ratings || ratings.length === 0) return null;
  const normalized = ratings
    .filter((rating) => rating.scale > 0)
    .map((rating) => (rating.value / rating.scale) * 100);
  if (normalized.length === 0) return null;
  return normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
}

export function groupExternalByWork(ratings: ExternalRating[]): Map<string, ExternalRating[]> {
  const byWork = new Map<string, ExternalRating[]>();
  for (const rating of ratings) {
    const list = byWork.get(rating.workId) ?? [];
    list.push(rating);
    byWork.set(rating.workId, list);
  }
  return byWork;
}

export interface RankedWork {
  work: Work;
  /** Peringkat kompetisi: skor sama = peringkat sama (1, 2, 2, 4). */
  rank: number;
  /** Skor yang dipakai mengurutkan (0–100). */
  score: number;
}

/**
 * Urutkan karya untuk Ranking. Karya tanpa skor (belum dinilai /
 * belum ada rating eksternal) TIDAK dicampur sebagai 0 — dikembalikan
 * terpisah di `unranked` untuk bagian tersendiri di halaman.
 */
export function rankWorks(
  works: Work[],
  externalByWork: Map<string, ExternalRating[]>,
  sort: RankingSort,
): { ranked: RankedWork[]; unranked: Work[] } {
  const scored: Array<{ work: Work; score: number }> = [];
  const unranked: Work[] = [];
  for (const work of works) {
    const score =
      sort === 'personal' ? personalRating(work) : externalScore(externalByWork.get(work.id));
    if (score === null) {
      unranked.push(work);
    } else {
      scored.push({ work, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.work.title.localeCompare(b.work.title, 'id'));
  unranked.sort((a, b) => a.title.localeCompare(b.title, 'id'));

  const ranked: RankedWork[] = [];
  scored.forEach((entry, index) => {
    const previous = ranked[index - 1];
    const rank =
      previous && Math.abs(previous.score - entry.score) < 0.001 ? previous.rank : index + 1;
    ranked.push({ work: entry.work, score: entry.score, rank });
  });
  return { ranked, unranked };
}

/* ------------------------------------------------------------------ */
/* List Saya — pengelompokan status                                    */
/* ------------------------------------------------------------------ */

export interface StatusGroup {
  /** Kunci grup; 'paused' lama digabung ke 'on_hold' (sama-sama Ditahan). */
  key: 'watching' | 'reading' | 'completed' | 'on_hold' | 'dropped' | 'planned';
  label: string;
  items: Array<{ progress: Progress; work: Work }>;
}

const STATUS_GROUPS: Array<{ key: StatusGroup['key']; label: string }> = [
  { key: 'watching', label: 'Lagi Ditonton' },
  { key: 'reading', label: 'Lagi Dibaca' },
  { key: 'completed', label: 'Selesai' },
  { key: 'on_hold', label: 'Ditahan' },
  { key: 'dropped', label: 'Di-drop' },
  { key: 'planned', label: 'Rencana' },
];

function groupKeyForStatus(status: ProgressStatus): StatusGroup['key'] {
  return status === 'paused' ? 'on_hold' : status;
}

/**
 * Kelompokkan progress per status (urutan grup tetap, grup kosong
 * dibuang). Progress yang karyanya tidak ditemukan / terfilter media
 * dilewati. Di dalam grup: yang terakhir diperbarui di atas.
 */
export function groupProgressByStatus(
  progresses: Progress[],
  worksById: Map<string, Work>,
  mediaType: string,
): StatusGroup[] {
  const buckets = new Map<StatusGroup['key'], StatusGroup['items']>();
  for (const progress of progresses) {
    const work = worksById.get(progress.workId);
    if (!work) continue;
    if (mediaType && work.mediaType !== mediaType) continue;
    const key = groupKeyForStatus(progress.status);
    const list = buckets.get(key) ?? [];
    list.push({ progress, work });
    buckets.set(key, list);
  }
  return STATUS_GROUPS.filter((group) => (buckets.get(group.key)?.length ?? 0) > 0).map(
    (group) => ({
      ...group,
      items: (buckets.get(group.key) ?? []).sort((a, b) =>
        String(b.progress.updatedAt ?? '').localeCompare(String(a.progress.updatedAt ?? '')),
      ),
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Posisi progress                                                     */
/* ------------------------------------------------------------------ */

export type ProgressUnitField = 'currentEpisode' | 'currentChapter' | 'currentPage';

export function progressUnitField(mediaType: string): ProgressUnitField {
  const unit = progressUnitForMedia(mediaType);
  return unit === 'episode' ? 'currentEpisode' : unit === 'page' ? 'currentPage' : 'currentChapter';
}

function totalForUnit(work: Work): number | null {
  const unit = progressUnitForMedia(work.mediaType);
  const total =
    unit === 'episode' ? work.totalEpisode : unit === 'page' ? work.totalPage : work.totalChapter;
  return total !== null && total !== undefined && total > 0 ? total : null;
}

const UNIT_FIELDS: Array<{
  field: ProgressUnitField;
  unit: 'episode' | 'chapter' | 'page';
  total: (work: Work) => number | null;
}> = [
  { field: 'currentEpisode', unit: 'episode', total: (work) => work.totalEpisode ?? null },
  { field: 'currentChapter', unit: 'chapter', total: (work) => work.totalChapter ?? null },
  { field: 'currentPage', unit: 'page', total: (work) => work.totalPage ?? null },
];

/**
 * Field posisi yang dipakai karya ini: field sesuai media bila
 * terisi, kalau tidak field lain yang terisi (data lama novel bisa
 * tersimpan sebagai chapter, bukan halaman), terakhir field media.
 */
export function progressPositionField(progress: Progress, work: Work): ProgressUnitField {
  const preferred = progressUnitField(work.mediaType);
  if (progress[preferred] !== null && progress[preferred] !== undefined) {
    return preferred;
  }
  const populated = UNIT_FIELDS.find(
    (entry) => progress[entry.field] !== null && progress[entry.field] !== undefined,
  );
  return populated?.field ?? preferred;
}

/** Label posisi, mis. "Episode 12/24", "Chapter 1302", "Belum mulai". */
export function positionLabel(progress: Progress, work: Work): string {
  const field = progressPositionField(progress, work);
  const current = progress[field];
  if (current === null || current === undefined) return 'Belum mulai';
  const entry = UNIT_FIELDS.find((candidate) => candidate.field === field);
  const total = entry ? entry.total(work) : totalForUnit(work);
  const label = entry ? PROGRESS_UNIT_LABEL[entry.unit] : 'Chapter';
  return `${label} ${current}${total && total > 0 ? `/${total}` : ''}`;
}

export function positionPercent(progress: Progress, work: Work): number | null {
  return workProgressPercent(progress, work);
}
