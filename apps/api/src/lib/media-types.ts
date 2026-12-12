// Kosakata tipe media karya (v1.8.1) — satu sumber kebenaran di sisi
// API, cermin MEDIA_TYPES di packages/shared/src/index.ts (API tidak
// depend ke @pfl/shared; ubah keduanya bersamaan). Sebelumnya daftar
// ini diduplikasi di routes/works.ts dan routes/updates.ts, dan
// logika tipe komik Jikan hanya ada di routes/imports.ts — sekarang
// dipakai bersama oleh works/updates/wiki/characters, snapshot
// sumber (lib/sources.ts), dan classifier komik
// (lib/comic-classification.ts).

export const MEDIA_TYPE_VALUES = [
  'novel',
  'light_novel',
  'manga',
  'manhwa',
  'manhua',
  // v1.8.3: komik web berbahasa Inggris/global tanpa asal JP/KR/CN
  // (mis. WEBTOON Canvas self-published) — bukan manga/manhwa/manhua.
  'webtoon',
  'anime',
  'movie',
  'series',
  'drama',
  'game',
  'other',
] as const;

export type MediaTypeValue = (typeof MEDIA_TYPE_VALUES)[number];

/**
 * Tipe komik yang dibedakan dari negara asal: Jepang/Korea/Cina,
 * ditambah webtoon — komik web berbahasa Inggris/global yang
 * asalnya tidak bisa dipetakan ke JP/KR/CN (WEBTOON Canvas).
 */
export const COMIC_MEDIA_TYPES = ['manga', 'manhwa', 'manhua', 'webtoon'] as const;

export type ComicMediaType = (typeof COMIC_MEDIA_TYPES)[number];

export function isMediaTypeValue(value: unknown): value is MediaTypeValue {
  return typeof value === 'string' && (MEDIA_TYPE_VALUES as readonly string[]).includes(value);
}

export function isComicMediaType(value: unknown): value is ComicMediaType {
  return typeof value === 'string' && (COMIC_MEDIA_TYPES as readonly string[]).includes(value);
}

/** Label tampil Title Case — jangan pernah tampilkan slug mentah ke user. */
export const MEDIA_TYPE_LABELS: Record<string, string> = {
  novel: 'Novel',
  light_novel: 'Light Novel',
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  webtoon: 'Webtoon',
  anime: 'Anime',
  movie: 'Movie',
  series: 'Series',
  drama: 'Drama',
  game: 'Game',
  other: 'Other',
};

export function mediaTypeLabel(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === '') return 'Lainnya';
  return (
    MEDIA_TYPE_LABELS[value] ??
    value
      .split('_')
      .map((word) => (word === '' ? word : word[0]?.toUpperCase() + word.slice(1)))
      .join(' ')
  );
}

/**
 * Tipe komik dari field `type` Jikan/MyAnimeList (Manga | Manhwa |
 * Manhua | Novel | Light Novel | One-shot | Doujinshi | ...).
 * Dipindah dari routes/imports.ts (v1.8.1) supaya snapshot Jikan di
 * lib/sources.ts memakai logika yang sama, bukan salinan kedua.
 * Nilai tak dikenal/kosong jatuh ke 'manga' — perilaku lama impor;
 * pemanggil yang butuh bukti kuat (classifier) memeriksa sendiri
 * apakah type-nya memang dilaporkan sumber.
 */
export function mapJikanMangaType(raw: string | undefined): string {
  switch (raw) {
    case 'Manhwa':
      return 'manhwa';
    case 'Manhua':
      return 'manhua';
    case 'Novel':
    case 'Light Novel':
      return 'novel';
    default:
      return 'manga';
  }
}
