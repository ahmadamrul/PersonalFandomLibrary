/**
 * Layout konten tab halaman detail karya (Ringkasan + Wiki) — SATU
 * konstanta bersama supaya lebar kolom kiri tidak bisa drift lagi.
 * Dulu Ringkasan pakai `md:grid-cols-[240px_...]` sedangkan Wiki
 * `lg:grid-cols-[280px_...]` — kolom kiri Wiki lebih lebar + breakpoint
 * beda, jadi pindah tab menggeser konten ("makin membesar").
 * Dipakai kedua tab; tampilan default (Ringkasan) tidak berubah.
 */
export const WORK_DETAIL_CONTENT_GRID_CLASS =
  'grid min-w-0 gap-6 md:grid-cols-[240px_minmax(0,1fr)]';
