import { formatMediaTypeLabel } from './labels';

/**
 * Chip filter tipe media bersama (v1.8.1) — dipakai List Saya,
 * Ranking, dan Wiki. Modul netral (hanya mengimpor labels.ts) supaya
 * aman masuk bundle publik lewat halaman Wiki; lib/personalList.ts
 * yang privat mengimpor ulang dari sini.
 *
 * Urutan chip utama sejajar: Drama, Manga, Manhwa, Manhua, Webtoon,
 * Novel, Light Novel, Anime, Film, Series, Game. Chip hanya muncul
 * bila ada datanya; tipe lain yang ada di data ditambahkan di belakang.
 */
export const PRIMARY_MEDIA_FILTERS = [
  'drama',
  'manga',
  'manhwa',
  'manhua',
  'webtoon',
  'novel',
  'light_novel',
  'anime',
  'movie',
  'series',
  'game',
] as const;

export interface MediaFilterOption {
  /** '' = semua media. */
  value: string;
  label: string;
  /** Jumlah item tipe ini; undefined = hitungan tidak ditampilkan. */
  count?: number;
}

/**
 * Opsi chip dari hitungan per tipe media. `counts` = peta
 * mediaType -> jumlah (dari data yang sudah diambil halaman, atau
 * total API per tipe). Label membawa hitungan, mis. "Manhwa (12)";
 * chip "Semua" membawa total keseluruhan.
 */
export function mediaFilterOptionsFromCounts(
  counts: ReadonlyMap<string, number>,
  /** Total keseluruhan bila beda dari jumlah per tipe (mis. halaman
   *  wiki tanpa karya terkait tidak masuk tipe mana pun). */
  totalOverride?: number,
): MediaFilterOption[] {
  const total = totalOverride ?? [...counts.values()].reduce((sum, count) => sum + count, 0);
  const options: MediaFilterOption[] = [{ value: '', label: `Semua (${total})`, count: total }];
  const seen = new Set<string>();
  for (const type of PRIMARY_MEDIA_FILTERS) {
    const count = counts.get(type) ?? 0;
    if (count > 0) {
      options.push({ value: type, label: `${formatMediaTypeLabel(type)} (${count})`, count });
      seen.add(type);
    }
  }
  for (const type of [...counts.keys()].sort()) {
    const count = counts.get(type) ?? 0;
    if (!seen.has(type) && count > 0) {
      options.push({ value: type, label: `${formatMediaTypeLabel(type)} (${count})`, count });
    }
  }
  return options;
}

/** Opsi chip dari daftar karya (List Saya/Ranking sudah memuat semua
 *  karya, jadi hitungan per chip gratis dari data yang ada). */
export function mediaFilterOptions(
  works: ReadonlyArray<{ mediaType: string }>,
): MediaFilterOption[] {
  const counts = new Map<string, number>();
  for (const work of works) {
    counts.set(work.mediaType, (counts.get(work.mediaType) ?? 0) + 1);
  }
  return mediaFilterOptionsFromCounts(counts);
}
