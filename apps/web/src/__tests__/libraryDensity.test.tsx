import { describe, expect, it } from "vitest";
import {
  clampDensityStep,
  DENSITY_STEPS,
  DENSITY_STORAGE_KEY,
  densityStepColumns,
  GRID_MIN_WIDTHS_PX,
  gridMaxWidthPx,
  gridMinWidthPx,
  gridTemplateColumns,
  LIST_SCALES_PERCENT,
  listRowMetrics,
  loadDensityStep,
  saveDensityStep,
} from "../lib/libraryDensity";

/**
 * Kepadatan Library v1.6.1 — pemetaan langkah → kolom grid / skala list,
 * dan persistensi localStorage. Lebar konten desktop 1920 yang dipakai
 * di sini (~1616px: viewport 1920 − sidebar 256 − padding 48).
 */
const DESKTOP_CONTENT_WIDTH_PX = 1616;

describe("libraryDensity — clamp + persistensi", () => {
  it("clampDensityStep membatasi ke 0..5 dan menolak bukan-angka", () => {
    expect(DENSITY_STEPS).toBe(6);
    expect(clampDensityStep(-1)).toBe(0);
    expect(clampDensityStep(0)).toBe(0);
    expect(clampDensityStep(5)).toBe(5);
    expect(clampDensityStep(6)).toBe(5);
    expect(clampDensityStep(2.7)).toBe(2);
    expect(clampDensityStep("3")).toBe(3);
    expect(clampDensityStep("abc")).toBe(0);
    expect(clampDensityStep(Number.NaN)).toBe(0);
    expect(clampDensityStep(undefined)).toBe(0);
  });

  it("save + load round-trip lewat localStorage; nilai rusak → default 0", () => {
    saveDensityStep(4);
    expect(window.localStorage.getItem(DENSITY_STORAGE_KEY)).toBe("4");
    expect(loadDensityStep()).toBe(4);

    window.localStorage.setItem(DENSITY_STORAGE_KEY, "rusak");
    expect(loadDensityStep()).toBe(0);
    window.localStorage.setItem(DENSITY_STORAGE_KEY, "99");
    expect(loadDensityStep()).toBe(5);
    window.localStorage.removeItem(DENSITY_STORAGE_KEY);
    expect(loadDensityStep()).toBe(0);
  });
});

describe("libraryDensity — grid", () => {
  it("lebar minimum per langkah sesuai tabel", () => {
    expect(GRID_MIN_WIDTHS_PX).toEqual([320, 275, 235, 205, 178, 155]);
    expect(gridMinWidthPx(0)).toBe(320);
    expect(gridMinWidthPx(5)).toBe(155);
    expect(gridMinWidthPx(99)).toBe(155);
  });

  it("langkah 0..5 → 4..9 kolom di desktop 1920", () => {
    expect(
      [0, 1, 2, 3, 4, 5].map((step) =>
        densityStepColumns(step, DESKTOP_CONTENT_WIDTH_PX),
      ),
    ).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it("kolom mentok 9 di layar sangat lebar dan mengecil saat jendela sempit", () => {
    expect(densityStepColumns(5, 2560)).toBe(9);
    // Langkah terbesar di layar sangat lebar: 7 kolom (batas 9 hanya
    // mengikat di lebar minimum kecil).
    expect(densityStepColumns(0, 2560)).toBe(7);
    // Laptop 1366 (konten ~1062px): langkah terbesar 3 kolom.
    expect(densityStepColumns(0, 1062)).toBe(3);
    expect(densityStepColumns(5, 1062)).toBe(6);
    // Mobile 360px: tetap minimal 1 kolom.
    expect(densityStepColumns(0, 360)).toBe(1);
    expect(densityStepColumns(5, 360)).toBe(2);
  });

  it("template kolom auto-fill + max-width pembatas 9 kolom", () => {
    expect(gridTemplateColumns(0)).toBe(
      "repeat(auto-fill, minmax(320px, 1fr))",
    );
    expect(gridTemplateColumns(5)).toBe(
      "repeat(auto-fill, minmax(155px, 1fr))",
    );
    expect(gridMaxWidthPx(5)).toBe(9 * 155 + 8 * 16);
    expect(gridMaxWidthPx(0)).toBe(9 * 320 + 8 * 16);
  });
});

describe("libraryDensity — list", () => {
  it("langkah 0 sama persis dengan tampilan list sekarang", () => {
    expect(listRowMetrics(0)).toEqual({
      thumbHeightPx: 80,
      thumbWidthPx: 56,
      paddingPx: 12,
      gapPx: 16,
      titleFontSizePx: 16,
      metaFontSizePx: 14,
      initialsFontSizePx: 20,
    });
  });

  it("langkah 5 = seperempat ukuran thumbnail (skala 25%)", () => {
    const metrics = listRowMetrics(5);
    expect(LIST_SCALES_PERCENT[5]).toBe(25);
    expect(metrics.thumbHeightPx).toBe(20);
    expect(metrics.thumbWidthPx).toBe(14);
    expect(metrics.paddingPx).toBe(3);
    // Teks menyusut lebih pelan supaya tetap terbaca.
    expect(metrics.titleFontSizePx).toBe(12);
    expect(metrics.metaFontSizePx).toBe(10.5);
  });

  it("skala list turun monoton 100% → 25%", () => {
    expect(LIST_SCALES_PERCENT).toEqual([100, 85, 70, 55, 40, 25]);
    const heights = [0, 1, 2, 3, 4, 5].map(
      (step) => listRowMetrics(step).thumbHeightPx,
    );
    expect(heights).toEqual([80, 68, 56, 44, 32, 20]);
  });
});
