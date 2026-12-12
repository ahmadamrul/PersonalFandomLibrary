import { toTitleCase } from './labels';

/**
 * Pilihan standar genre/tag form karya (v1.8.1) — dropdown
 * multi-select, bukan ketik bebas pisah koma. Daftar standar ini
 * digabung dengan genre/tag yang sudah ada di DB (listGenres() /
 * listTags()) supaya pilihan lama tetap muncul.
 *
 * Label tampil Title Case; nilai simpan konsisten dengan data lama:
 * pencocokan case-insensitive ke nama yang sudah ada di DB (jadi
 * "isekai" lama tidak dobel dengan "Isekai"), nama baru disimpan
 * Title Case.
 */
export const STANDARD_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Game',
  'Harem',
  'Historical',
  'Horror',
  'Isekai',
  'Martial Arts',
  'Mystery',
  'Regression',
  'Reincarnation',
  'Romance',
  'School',
  'Sci-Fi',
  'Slice of Life',
  'Supernatural',
  'Thriller',
  'Cultivation',
  'Dungeon',
  'Magic',
  'Mecha',
  'Military',
  'Murim',
  'Psychological',
  'Sports',
  'Tragedy',
  'Wuxia',
  'Xianxia',
] as const;

export const STANDARD_TAGS = [
  'Overpowered',
  'Isekai',
  'Regression',
  'Reincarnation',
  'System',
  'Leveling',
  'Hunter',
  'Dungeon',
  'Tower',
  'Murim',
  'Cultivation',
  'Magic Academy',
  'Swordsmanship',
  'Necromancer',
  'Summoner',
  'Time Travel',
  'Second Chance',
  'Revenge',
  'Kingdom Building',
  'Slow Life',
  'Cute',
  'Wholesome',
  'Dark',
  'Gore',
  'Harem',
  'Romance',
  'Comedy',
  'Completed',
  'Ongoing',
] as const;

/** Kunci pencocokan case-insensitive (+ rapikan spasi/underscore). */
export function optionKey(name: string): string {
  return name.trim().replaceAll('_', ' ').replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Gabung daftar standar + nama dari DB + nilai terpilih saat ini
 * (data lama koma terbaca jadi chip dan tetap ada di daftar walau
 * belum ada di DB/standar). Dedupe case-insensitive; ejaan DB menang
 * atas standar supaya nilai simpan tidak berubah kapitalisasi.
 * Urut alfabet.
 */
export function mergeOptions(
  standard: readonly string[],
  fromDb: readonly string[],
  selected: readonly string[] = [],
): string[] {
  const byKey = new Map<string, string>();
  for (const name of standard) {
    const trimmed = name.trim();
    if (trimmed) byKey.set(optionKey(trimmed), trimmed);
  }
  for (const name of [...fromDb, ...selected]) {
    const trimmed = name.trim();
    if (trimmed) byKey.set(optionKey(trimmed), trimmed);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'id'));
}

/**
 * Nilai simpan untuk nama yang diketik/dipilih: cocokkan
 * case-insensitive ke opsi yang sudah ada (pakai ejaan opsi itu);
 * nama yang benar-benar baru disimpan Title Case.
 */
export function canonicalOptionName(name: string, options: readonly string[]): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const existing = options.find((option) => optionKey(option) === optionKey(trimmed));
  return existing ?? toTitleCase(trimmed);
}

/** Label tampil opsi: Title Case, kecuali akronim/kapital tengah. */
export function optionLabel(name: string): string {
  return toTitleCase(name.trim().replaceAll('_', ' '));
}
