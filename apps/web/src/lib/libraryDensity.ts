/**
 * Kepadatan tampilan Library (v1.6.1) — satu slider untuk mode grid dan
 * list, ala zoom Windows Explorer.
 *
 * Satu nilai langkah (0..5) tersimpan di localStorage key
 * "pfl-library-density"; default 0 = tampilan sekarang (tidak berubah
 * buat user lama). Berlaku di kedua mode:
 *
 * - Grid: langkah memetakan ke lebar minimum kartu
 *   `repeat(auto-fill, minmax(<min>px, 1fr))` — dikecilin, kolom nambah
 *   (langkah 0 ≈ 4 kolom di desktop 1920, konten ~1616px: sidebar 256 +
 *   padding 48; langkah 5 mentok 9 kolom, dibatasi max-width wadah).
 *   Responsif otomatis: jendela disempitin → kolom ngurang sendiri.
 * - List: langkah memetakan ke skala 100% → 25% yang diterapkan ke
 *   thumbnail (dari h-20 w-14 turun proporsional sampai seperempat),
 *   padding, gap, dan ukuran teks baris. Teks menyusut lebih pelan
 *   (100% → 75%) supaya tetap terbaca di langkah terkecil.
 *
 * Murni client-side, tidak ada endpoint baru, tidak ada migrasi.
 *
 * Catatan build publik: halaman Library juga dipakai build publik
 * (router-public), jadi kontrol slider + localStorage + Ctrl+scroll
 * hanya aktif di build privat (Library.tsx mengunci density ke 0 kalau
 * IS_PUBLIC_BUILD). Di build publik grid tetap pakai auto-fill langkah 0
 * dan list tetap ukuran sekarang — tidak ada string fitur ini yang ikut
 * ter-bundle di varian publik.
 */

export const DENSITY_STEPS = 6;

/** Langkah default = tampilan sekarang. */
export const DEFAULT_DENSITY_STEP = 0;

export const DENSITY_STORAGE_KEY = "pfl-library-density";

/** Jarak antar kartu grid (Tailwind `gap-4`). */
export const GRID_GAP_PX = 16;

/** Batas kolom grid — sesuai permintaan user, mentok 9. */
export const GRID_MAX_COLUMNS = 9;

/**
 * Lebar minimum kartu grid per langkah (px).
 * Dihitung supaya di desktop 1920 (lebar konten ~1616px) langkah 0..5
 * menghasilkan 4..9 kolom — lihat densityStepColumns().
 */
export const GRID_MIN_WIDTHS_PX: readonly number[] = [
  320, 275, 235, 205, 178, 155,
];

/** Skala ukuran baris list per langkah (% dari ukuran sekarang). */
export const LIST_SCALES_PERCENT: readonly number[] = [100, 85, 70, 55, 40, 25];

/** Skala ukuran teks baris list — menyusut lebih pelan dari thumbnail. */
const LIST_TEXT_SCALES: readonly number[] = [1, 0.95, 0.9, 0.85, 0.8, 0.75];

/** Nilai apa pun (localStorage, event) → langkah valid 0..5. */
export function clampDensityStep(value: unknown): number {
  const parsed =
    typeof value === "number"
      ? Math.floor(value)
      : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_DENSITY_STEP;
  return Math.min(DENSITY_STEPS - 1, Math.max(0, parsed));
}

export function loadDensityStep(): number {
  if (typeof window === "undefined") return DEFAULT_DENSITY_STEP;
  try {
    return clampDensityStep(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    return DEFAULT_DENSITY_STEP;
  }
}

export function saveDensityStep(step: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DENSITY_STORAGE_KEY,
      String(clampDensityStep(step)),
    );
  } catch {
    // localStorage penuh / diblokir — kepadatan tetap jalan di sesi ini.
  }
}

export function gridMinWidthPx(step: number): number {
  return GRID_MIN_WIDTHS_PX[clampDensityStep(step)] ?? 320;
}

export function gridTemplateColumns(step: number): string {
  return `repeat(auto-fill, minmax(${gridMinWidthPx(step)}px, 1fr))`;
}

/**
 * Lebar maksimum wadah grid — pembatas supaya kolom tidak lebih dari 9
 * di layar sangat lebar (auto-fill saja tidak membatasi jumlah kolom).
 */
export function gridMaxWidthPx(step: number): number {
  return (
    GRID_MAX_COLUMNS * gridMinWidthPx(step) +
    (GRID_MAX_COLUMNS - 1) * GRID_GAP_PX
  );
}

/**
 * Jumlah kolom hasil auto-fill untuk lebar konten tertentu. Lebar
 * efektif dibatasi gridMaxWidthPx() — jadi di layar berapa pun lebarnya,
 * hasilnya mentok 9 kolom.
 */
export function densityStepColumns(
  step: number,
  contentWidthPx: number,
): number {
  const min = gridMinWidthPx(step);
  const effective = Math.min(contentWidthPx, gridMaxWidthPx(step));
  return Math.max(
    1,
    Math.min(
      GRID_MAX_COLUMNS,
      Math.floor((effective + GRID_GAP_PX) / (min + GRID_GAP_PX)),
    ),
  );
}

export interface ListRowMetrics {
  /** Tinggi thumbnail (80px di langkah 0 → 20px di langkah 5). */
  thumbHeightPx: number;
  /** Lebar thumbnail (56px di langkah 0 → 14px di langkah 5). */
  thumbWidthPx: number;
  /** Padding kartu (12px → 3px). */
  paddingPx: number;
  /** Jarak thumbnail–teks (16px → 4px). */
  gapPx: number;
  /** Ukuran judul (16px → 12px). */
  titleFontSizePx: number;
  /** Ukuran baris meta tahun/rating (14px → 10.5px). */
  metaFontSizePx: number;
  /** Ukuran inisial placeholder cover (20px → 15px). */
  initialsFontSizePx: number;
}

export function listRowMetrics(step: number): ListRowMetrics {
  const clamped = clampDensityStep(step);
  const scale = (LIST_SCALES_PERCENT[clamped] ?? 100) / 100;
  const textScale = LIST_TEXT_SCALES[clamped] ?? 1;
  return {
    thumbHeightPx: Math.round(80 * scale),
    thumbWidthPx: Math.round(56 * scale),
    paddingPx: Math.max(3, Math.round(12 * scale)),
    gapPx: Math.max(4, Math.round(16 * scale)),
    titleFontSizePx: Math.round(16 * textScale * 10) / 10,
    metaFontSizePx: Math.round(14 * textScale * 10) / 10,
    initialsFontSizePx: Math.round(20 * textScale),
  };
}
