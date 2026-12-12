/**
 * Helper label bersama (v1.8.0, dirapikan v1.8.1) — satu-satunya
 * tempat mengubah nilai enum mentah (mis. `light_novel`, `on_hold`,
 * `completed`) jadi teks tampilan Title Case / Bahasa Indonesia.
 * Nilai di DB/API tetap slug; yang berubah hanya tampilannya.
 * TIDAK ada label mentah huruf kecil yang boleh tampil ke user —
 * semua dropdown, chip, badge, dan detail lewat helper di sini.
 *
 * Aman terhadap null/undefined/kosong: nilai yang hilang menghasilkan
 * fallback, TIDAK PERNAH melempar error. Ini penting karena data API
 * bisa saja tidak membawa field label (kasus crash Koleksi: item tanpa
 * `mediaType` membuat `undefined.replaceAll(...)` meledak dan seluruh
 * halaman blank).
 *
 * Modul ini netral: tidak mengimpor apa pun, jadi aman masuk bundle
 * publik (PublicHome, Wiki, wiki-draft) maupun privat.
 */

/** Title Case per kata: "light novel" -> "Light Novel",
 *  "sci-fi" -> "Sci-Fi", "di-drop" -> "Di-Drop". Kata yang sudah
 *  mengandung huruf kapital di tengah (mis. "MangaDex") dibiarkan. */
export function toTitleCase(value: string): string {
  return value
    .split(/(\s+|-)/)
    .map((part) => {
      if (part === '' || /^\s+$/.test(part) || part === '-') return part;
      if (/[A-Z]/.test(part.slice(1))) return part;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join('');
}

/**
 * Label generik dari nilai enum mentah: underscore jadi spasi lalu
 * Title Case. `formatLabel('light_novel')` -> "Light Novel",
 * `formatLabel('drama')` -> "Drama". Untuk tipe media / status karya
 * pakai helper spesifik di bawah (ada terjemahan Indonesianya).
 */
export function formatLabel(value: string | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined) return fallback;
  const text = value.replaceAll('_', ' ').trim();
  return text === '' ? fallback : toTitleCase(text);
}

const MEDIA_TYPE_LABELS: Record<string, string> = {
  novel: 'Novel',
  light_novel: 'Light Novel',
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  webtoon: 'Webtoon',
  anime: 'Anime',
  movie: 'Film',
  film: 'Film',
  series: 'Series',
  drama: 'Drama',
  game: 'Game',
  other: 'Lainnya',
};

/** Label Bahasa Indonesia untuk tipe media karya; nilai tak dikenal
 *  jatuh ke formatLabel (Title Case), kosong ke fallback. */
export function formatMediaTypeLabel(value: string | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return MEDIA_TYPE_LABELS[value] ?? formatLabel(value, fallback);
}

const WORK_STATUS_LABELS: Record<string, string> = {
  planned: 'Rencana',
  reading: 'Lagi Dibaca',
  watching: 'Lagi Ditonton',
  completed: 'Selesai',
  paused: 'Ditahan',
  on_hold: 'Ditahan',
  dropped: 'Di-drop',
};

/** Label Bahasa Indonesia untuk status karya/progress; status bebas
 *  (mis. status karakter "Hidup") diteruskan Title Case lewat
 *  formatLabel, kosong ke fallback. */
export function formatWorkStatusLabel(value: string | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return WORK_STATUS_LABELS[value] ?? formatLabel(value, fallback);
}

const CHARACTER_STATUS_LABELS: Record<string, string> = {
  alive: 'Hidup',
  hidup: 'Hidup',
  dead: 'Mati',
  deceased: 'Mati',
  mati: 'Mati',
  unknown: 'Tidak Diketahui',
  'tidak diketahui': 'Tidak Diketahui',
};

/** Status karakter: Hidup/Mati (data lama bisa "alive"/"dead" atau
 *  teks bebas "Hidup"); teks bebas lain diteruskan Title Case. */
export function formatCharacterStatusLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return CHARACTER_STATUS_LABELS[value.trim().toLowerCase()] ?? formatLabel(value, fallback);
}

const RELATIONSHIP_TYPE_LABELS: Record<string, string> = {
  family: 'Keluarga',
  friend: 'Teman',
  enemy: 'Musuh',
  rival: 'Rival',
  mentor: 'Mentor',
  student: 'Murid',
  partner: 'Pasangan',
  other: 'Lainnya',
};

/** Label tipe relasi lama (partner/family/other/...) — label presisi
 *  istri/suami/dll ada di lib/relationships.ts (RELATIONSHIP_LABEL_ID,
 *  sudah Bahasa Indonesia kapital). */
export function formatRelationshipTypeLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return RELATIONSHIP_TYPE_LABELS[value] ?? formatLabel(value, fallback);
}

const CHARACTER_ROLE_LABELS: Record<string, string> = {
  main: 'Utama',
  supporting: 'Pendukung',
  support: 'Pendukung',
  guest: 'Tamu',
  npc: 'NPC',
};

/** Role karakter/pemeran: Utama/Pendukung/Tamu/NPC. */
export function formatCharacterRoleLabel(value: string | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return CHARACTER_ROLE_LABELS[value] ?? formatLabel(value, fallback);
}

/** Negara asal yang tersirat dari tipe komik (slug API): manga->
 *  Jepang, manhwa->Korea Selatan, manhua->China. Novel/light_novel
 *  dan webtoon tidak punya negara tersirat (webtoon global Inggris).
 *  Dipakai form karya untuk mengisi otomatis negara asal saat tipe
 *  dipilih, dan hanya bila negara masih kosong. */
export const MEDIA_TYPE_COUNTRY: Record<string, string> = {
  manga: 'japan',
  manhwa: 'south_korea',
  manhua: 'china',
};

/** Slug negara dari tipe media, atau null bila tidak tersirat. */
export function countryForMediaType(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  return MEDIA_TYPE_COUNTRY[value] ?? null;
}

/** Negara asal karya (slug API -> label Indonesia Title Case).
 *  Wajib untuk Drama/Series di form karya. */
export const COUNTRY_OPTIONS = [
  { value: 'south_korea', label: 'Korea Selatan' },
  { value: 'china', label: 'China' },
  { value: 'japan', label: 'Jepang' },
  { value: 'indonesia', label: 'Indonesia' },
  { value: 'thailand', label: 'Thailand' },
  { value: 'taiwan', label: 'Taiwan' },
  { value: 'hong_kong', label: 'Hong Kong' },
  { value: 'united_states', label: 'Amerika Serikat' },
  { value: 'united_kingdom', label: 'Inggris' },
  { value: 'india', label: 'India' },
  { value: 'philippines', label: 'Filipina' },
  { value: 'vietnam', label: 'Vietnam' },
  { value: 'malaysia', label: 'Malaysia' },
  { value: 'other', label: 'Lainnya' },
] as const;

const COUNTRY_LABELS: Record<string, string> = Object.fromEntries(
  COUNTRY_OPTIONS.map((option) => [option.value, option.label]),
);

/** Label negara asal; slug tak dikenal Title Case, kosong fallback. */
export function formatCountryLabel(value: string | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return COUNTRY_LABELS[value] ?? formatLabel(value, fallback);
}

/** "Drama · China" bila negara ada, kalau tidak cukup tipe medianya. */
export function formatMediaCountryLabel(
  mediaType: string | null | undefined,
  country: string | null | undefined,
): string {
  const media = formatMediaTypeLabel(mediaType);
  return country && country.trim() !== '' ? `${media} · ${formatCountryLabel(country)}` : media;
}
