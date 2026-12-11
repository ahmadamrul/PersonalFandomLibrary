/**
 * Helper label bersama (v1.8.0) — satu-satunya tempat mengubah nilai
 * enum mentah (mis. `light_novel`, `on_hold`) jadi teks tampilan.
 *
 * Aman terhadap null/undefined/kosong: nilai yang hilang menghasilkan
 * fallback, TIDAK PERNAH melempar error. Ini penting karena data API
 * bisa saja tidak membawa field label (kasus crash Koleksi: item tanpa
 * `mediaType` membuat `undefined.replaceAll(...)` meledak dan seluruh
 * halaman blank).
 *
 * Modul ini netral: tidak mengimpor apa pun, jadi aman masuk bundle
 * publik (PublicHome, wiki-draft) maupun privat.
 */
export function formatLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
  if (value === null || value === undefined) return fallback;
  const text = value.replaceAll('_', ' ').trim();
  return text === '' ? fallback : text;
}

const MEDIA_TYPE_LABELS: Record<string, string> = {
  novel: 'Novel',
  light_novel: 'Light Novel',
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  anime: 'Anime',
  movie: 'Film',
  series: 'Series',
  drama: 'Drama',
  game: 'Game',
  other: 'Lainnya',
};

/** Label Bahasa Indonesia untuk tipe media karya; nilai tak dikenal
 *  jatuh ke formatLabel (underscore jadi spasi), kosong ke fallback. */
export function formatMediaTypeLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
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
 *  (mis. status karakter "Hidup") diteruskan apa adanya lewat
 *  formatLabel, kosong ke fallback. */
export function formatWorkStatusLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
  if (value === null || value === undefined || value.trim() === '') {
    return fallback;
  }
  return WORK_STATUS_LABELS[value] ?? formatLabel(value, fallback);
}
