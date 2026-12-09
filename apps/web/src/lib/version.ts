/**
 * Versi aplikasi — single source of truth: field `version` di
 * package.json root repo, di-inline Vite sebagai literal
 * `__PFL_VERSION__` (lihat vite.config.ts). Dipakai footer sidebar +
 * halaman changelog. Versi ini info publik: boleh tampil di build
 * privat DAN publik.
 */
declare global {
  const __PFL_VERSION__: string;
}

export const APP_VERSION: string = __PFL_VERSION__;
