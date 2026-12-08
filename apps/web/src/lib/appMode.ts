/**
 * Varian build aplikasi — dipilih saat BUILD lewat env `VITE_APP_MODE`,
 * BUKAN runtime toggle.
 *
 * - "private" (default): aplikasi lengkap — tracker, notes, teori,
 *   diskusi, collections, PELY, settings, health, activity, login.
 * - "public": hanya wiki read-only — Beranda, Library, Wiki, Characters,
 *   Universes, Locations, Organizations, Timeline, Graph, Search.
 *
 * Tidak ada cara berpindah varian di dalam aplikasi yang sudah di-build:
 * rute, navigasi, dan komponen privat tidak ikut ter-bundle di varian
 * publik (dua entry Vite terpisah: `main.tsx` privat dan
 * `main-public.tsx` publik; lihat docs/BUILD_MODES.md).
 *
 * Nilai lain / tidak diisi = "private", supaya `pnpm dev` dan
 * `pnpm build` tanpa env tetap berperilaku seperti sekarang.
 */

export type AppMode = "public" | "private";

/** Murni + teruji: ubah nilai env mentah menjadi varian build. */
export function resolveAppMode(raw: string | undefined): AppMode {
  return raw === "public" ? "public" : "private";
}

/** Varian build ini, di-inline Vite sebagai literal saat build. */
export const APP_MODE: AppMode = resolveAppMode(
  import.meta.env.VITE_APP_MODE,
);

/** True hanya di build publik. Dipakai halaman/nav bersama untuk
 *  menyembunyikan tombol tambah/edit/hapus dan query data personal. */
export const IS_PUBLIC_BUILD = APP_MODE === "public";

/** True hanya di build privat (lengkap). */
export const IS_PRIVATE_BUILD = APP_MODE === "private";
