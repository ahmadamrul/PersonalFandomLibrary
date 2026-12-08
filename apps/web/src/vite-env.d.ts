/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Varian build web: "public" (wiki read-only) atau "private" (lengkap).
   * Default "private" bila tidak diisi. Diatur lewat env saat
   * `vite build` / `vite dev`, mis. `VITE_APP_MODE=public`.
   * Lihat docs/BUILD_MODES.md.
   */
  readonly VITE_APP_MODE?: string;
}
