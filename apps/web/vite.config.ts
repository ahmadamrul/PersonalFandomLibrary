import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Pemisahan build public vs private (docs/BUILD_MODES.md):
// - VITE_APP_MODE=public  -> entry index-public.html / main-public.tsx
//   (hanya rute wiki read-only). Output tetap dist/index.html.
// - lainnya (default)     -> entry index.html / main.tsx (aplikasi lengkap).
// Di dev, Vite menyajikan index.html di "/" — untuk varian publik buka
// /index-public.html (lihat script `dev:public` + docs/BUILD_MODES.md).
const isPublicBuild = process.env.VITE_APP_MODE === "public";

export default defineConfig({
  plugins: [react()],
  build: isPublicBuild
    ? {
        rollupOptions: {
          input: {
            index: fileURLToPath(new URL("./index-public.html", import.meta.url)),
          },
        },
      }
    : {},
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test-setup.ts",
  },
});
