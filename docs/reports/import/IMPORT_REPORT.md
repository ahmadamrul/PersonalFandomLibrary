# Laporan Integrasi — Import + Auto-Metadata (Personal Fandom Library)

Tanggal: 9 Des 2026 (dini hari, ~00:30 WIB). Ditulis untuk disampaikan ke user yang sedang tidur.
Repo: `ahmadamrul/PersonalFandomLibrary` (public). Semua push ke `main` via GitHub API (Contents API, tanpa force-push, tanpa rewrite history).

## Ringkasnya

Fitur **Import + Auto-Metadata** selesai, terverifikasi, dan sudah ter-push ke `main`.
Yang bisa dilakukan sekarang (halaman **Import**, privat saja):

- Import karya dari file JSON **Arsip Buku Gua** (upload file atau paste JSON), dengan pratinjau dulu: duplikat terdeteksi dan tidak dicentang otomatis.
- Cari metadata otomatis dari **Jikan** (MyAnimeList, gratis tanpa key) atau **TMDB** (butuh key), lalu buat karya dari salah satu hasil pencarian.
- Cover karya ikut di-download ke storage lokal dan ditampilkan di Library, detail karya, dan wiki publik.

## Commit hasil push

- Commit fitur (18 file): `2a6c3b71638c33f42661b2a824e50fe35a9d4fd4` — 8 Des 2026 16:29:22 UTC, pesan "Import + auto-metadata: Arsip JSON import, Jikan/TMDB lookup, local covers (docs/IMPORT.md)".
- Commit sinkronisasi docs (3 file): `ae14d01933ca9ae202c82afa37ea97e77cde409f` — pesan "Docs: sync DATABASE/PRIVATE_AUTH/architecture with migrations 0007-0010, FTS5 10 entities, PELY 21 intents, /api/covers".
- Laporan ini (`IMPORT_REPORT.md`) di-push sebagai commit terpisah sesudahnya; verifikasi akhir diff lokal vs remote: bersih (0 file beda).

Catatan penting: sebelum push ini, `main` di GitHub sedang **rusak** — `works.ts` dan `Library.tsx` di remote sudah mengimpor `lib/storage.ts` dan `lib/covers.ts`, tapi kedua file itu belum pernah ter-push. Push ini memperbaikinya (kedua file ikut ter-push). Bukan kesalahan user; kemungkinan push parsial dari sesi sebelumnya.

## Yang dibangun

### API (`apps/api/src/`)

- `routes/imports.ts` (baru): `POST /api/import/arsip/preview`, `POST /api/import/arsip`, `POST /api/import/lookup`, `POST /api/import/confirm`, `GET /api/covers/:file`.
- `lib/storage.ts` (baru): helper cover (`saveCoverBuffer`, `downloadCoverToStorage`, allowlist host `cdn.myanimelist.net`, `image.tmdb.org`, `*.supabase.co`, timeout 15 detik, batas 10 MB).
- `routes/works.ts`: upload cover sekarang memakai `lib/storage.ts`.
- `routes/index.ts`: `importsRoutes` didaftarkan.
- `lib/mode-guard.ts`: `GET /api/covers` masuk `PUBLIC_GET_PREFIXES` (publik, sengaja — wiki publik menampilkan cover); `POST /api/import/*` tetap private-only.
- `config.ts` + `.env.example`: `TMDB_API_KEY` opsional.
- `routes/search.ts`: **satu baris duplikat `const DEFAULT_LIMIT = 20;` dihapus** — baris itu merusak build esbuild.
- `__tests__/import.test.ts` (baru): 12 test.

### Web (`apps/web/src/`)

- `pages/Import.tsx` (baru): halaman `/import` (route privat, di dalam `AuthGuard`; nav "Import" di section Sistem).
- `lib/import.ts` (baru): client preview/import/lookup/confirm + parse JSON Arsip.
- `lib/covers.ts` (baru): `resolveCoverSrc` — `coverPath` lokal `covers/<file>` jadi `/api/covers/<file>`, URL eksternal dipakai langsung.
- `router.tsx`, `components/Layout.tsx`, `pages/Library.tsx`, `pages/WorkDetail.tsx`, `components/WorkWikiTab.tsx`, `pages/PublicHome.tsx`: cover karya lewat `resolveCoverSrc`.
- `__tests__/import.test.tsx` (baru): 10 test.

### Docs

- `docs/IMPORT.md` (baru): dokumentasi lengkap endpoint, format JSON, mapping status/rating, allowlist cover.
- `docs/API.md`: 5 endpoint baru ditambahkan ke tabel; `README.md`: bagian "Import dari Arsip + auto-metadata" + hitungan route/test diperbarui (104 route, 290 test).

### Perbaikan integrator (saat penggabungan, bukan dari agen implementasi)

Ditemukan 2 mismatch kecil antara API dan UI, diperbaiki sebelum push:

1. **Tipe lookup tidak cocok.** Dropdown UI memakai `manga, manhwa, anime, drama, film`, sedangkan API/Jikan/TMDB mengharapkan kosakata lain. Akibat sebelum diperbaiki: pilih "film" untuk TMDB akan mencari di TV (bukan movie), dan pilih "drama"/"film" untuk Jikan akan membuat Jikan jawab 400 → API 502. Perbaikan: `lib/import.ts` menerjemahkan tipe UI ke tipe API per provider (`film` → `movie` untuk TMDB; `drama`/`film` dihilangkan untuk Jikan), dan API sekarang hanya meneruskan tipe manga Jikan yang valid (dengan huruf besar/kecil yang benar: `Manhwa`, dst) serta menerima `film` sebagai alias `movie` untuk TMDB.
2. **`mediaTypeHint` tidak diteruskan UI ke `/confirm`.** Akibat sebelum diperbaiki: user yang mengganti tipe kandidat di dropdown (mis. kandidat anime diubah jadi "manhwa") akan membuat confirm memanggil endpoint detail yang salah (`/manga/{id anime}/full` → 404). Perbaikan: UI mengirim `mediaTypeHint` dari hasil lookup, dan API menjadikannya penentu endpoint detail (lebih diutamakan dari `overrides.mediaType`).

Kedua perbaikan dicover test baru (API +3 test, web +3 test).

## Hasil verifikasi (diulang sendiri oleh integrator, bukan percaya klaim agen)

| Pemeriksaan                                                     | Hasil                                                                                                                                                                            |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck root (`pnpm -r run typecheck`)                        | Bersih (API + web)                                                                                                                                                               |
| Test API (`vitest run --hookTimeout=60000 --testTimeout=30000`) | **17 file / 179 test, semua lolos** (46,7 detik)                                                                                                                                 |
| Test API dengan timeout default (`vitest run`)                  | **17 file / 179 test, semua lolos** (29,2 detik) — klaim "default flaky" dari agen API **tidak ter-reproduksi** di run ini; run bertimeout naik tetap yang dijadikan patokan     |
| Test web (`vitest run --hookTimeout=60000 --testTimeout=30000`) | **16 file / 111 test, semua lolos** (62,7 detik). Catatan: klaim agen UI adalah 15 file / 95 test — angka itu sudah tidak akurat; yang terverifikasi 16 file / 111 test          |
| Build privat (`pnpm build:private`)                             | Bersih, JS 586,08 kB                                                                                                                                                             |
| Build publik (`pnpm build:public`)                              | Bersih, JS 439,57 kB                                                                                                                                                             |
| Grep bundle publik                                              | `"Import dari Arsip"`: **0**, `"/import"`: **0**. (Satu-satunya kemunculan kata "Import"/"import" adalah `hasImportantModifier`/`importance` dari Tailwind — bukan fitur Import) |
| Total route API                                                 | 104 (99 + 5 endpoint baru)                                                                                                                                                       |

## Smoke test live (DB fresh di /tmp, bukan data asli)

API dijalankan di port 3101 dengan database + storage sementara, lalu dimatikan dan `/tmp` dibersihkan.

- **Preview** 3 item — OK: `Overgeared` terdeteksi duplikat (`duplicate: true`, `existingWorkId: "overgeared"`); `Solo Leveling` baru dengan cover; `Judul Rusak` baru dengan cover rusak. `duplicates: 1, errors: 0`.
- **Import** item yang sama — OK: `imported: 2`, `skipped: 1` (Overgeared, duplikat), `failed: 0`, `coverDownloaded: 1`, `coverFailed: 1` (Judul Rusak — host `example.invalid` tidak diizinkan, karya tetap ter-import tanpa cover).
- **Cover ter-download** — OK: file `covers/7fe16beb-…-222295.jpg` (42.873 byte) ada di storage; `GET /api/covers/<file>` → **200 `image/jpeg`**; `GET /api/works/solo-leveling` menunjukkan `coverPath` benar dan `mediaType: manhwa, status: completed`; `Judul Rusak` punya `coverPath: null`. Traversal (`/api/covers/..%2Ftest.db`) → **400**; file tak ada → **404**.
- **Lookup TMDB tanpa key** — OK: **503** `TMDB_API_KEY belum diatur`.
- **Lookup Jikan live — GAGAL, bukan karena kode.** `POST /api/import/lookup` provider jikan query "Overgeared" dijawab API dengan **502** `Jikan lookup failed: The operation was aborted due to timeout` (timeout 15 detik). Cek langsung dari VM: `api.jikan.moe` tidak bisa dijangkau sama sekali (curl `http:000` setelah ~20 detik), sementara `cdn.myanimelist.net` hidup normal (200 dalam 0,85 detik). Jadi host API Jikan terblokir/tidak terjangkau dari VM ini — lookup Jikan **belum terverifikasi live**. Test mock (tanpa network) tetap lolos.
- **Halaman `/import` visual — BELUM terverifikasi.** Integrator tidak punya browser live; halaman hanya terverifikasi lewat test komponen + typecheck + build.

## Cara pakai di PC user

Tidak ada migrasi database di fitur ini — **tidak perlu `pnpm db:migrate`**.

```bash
git pull
pnpm install
pnpm dev
```

Lalu buka `http://localhost:5173/import` (atau klik **Import** di menu Sistem, sidebar kiri). Halaman ini hanya ada di build privat; di build publik tidak ada.

**Import file JSON Arsip:**

1. Di Arsip Buku Gua, export datamu sebagai JSON (lihat batasan di bawah soal format export).
2. Di halaman Import, pilih **File JSON** lalu pilih file export itu — atau **Paste JSON** dan tempel isinya.
3. Pratinjau muncul: centang item yang mau diimpor (duplikat tidak dicentang otomatis; klik "Ya — lihat karya" untuk melihat karya yang sudah ada).
4. Atur centang **Download cover ke storage lokal** (bawaan nyala) dan **Lewati duplikat** (bawaan nyala), lalu klik **Import yang dipilih**.
5. Hasilnya tampil: berapa berhasil/dilewati/gagal + cover yang gagal di-download (karya tetap ter-import tanpa cover).

**Cari metadata otomatis (Jikan / TMDB):**

1. Di bagian bawah halaman yang sama, isi **Judul**, pilih **Provider** (Jikan untuk manga/manhwa/anime; TMDB untuk film/drama) dan **Tipe**.
2. Klik **Cari**. Jikan gratis tanpa key (batas resmi 3 request/detik, 60/menit — jangan spam).
3. Di tiap kandidat, atur **Tipe** dan **Status** bila perlu, lalu klik **Pakai ini**. Karya dibuat + cover di-download; duplikat judul ditolak (409).

**TMDB (opsional):** tanpa key, provider TMDB menjawab 503. Untuk mengaktifkannya, isi `TMDB_API_KEY` di file `.env` di root repo (lihat `.env.example`; key didapat gratis di https://www.themoviedb.org/settings/api — jangan commit file `.env`). Lalu restart `pnpm dev`.

## Batasan yang masih ada

- **Format JSON export resmi Arsip belum terverifikasi.** Parser dibuat toleran (banyak nama field diterima, status Indonesia dipetakan), tapi belum pernah dicoba dengan file export sungguhan dari menu Export di Arsip. Perlu cek: nama field dan ejaan status di file export asli. Dari data nyata, hanya status `"Ingin dibaca"` yang terverifikasi pemetaannya; status lain (`"Sedang dibaca"`, `"Selesai"`, dst) masih perkiraan — lihat tabel di `docs/IMPORT.md`.
- **Lookup Jikan live belum terverifikasi** (host `api.jikan.moe` tidak terjangkau dari VM; lihat smoke test). Di PC user kemungkinan besar jalan, tapi belum dibuktikan. Filter `type=Manhwa` ke Jikan juga belum terverifikasi live.
- **TMDB live belum dites sama sekali** (belum ada key; hanya 503-nya yang terverifikasi).
- **Confirm dari lookup live belum dites end-to-end** (sengaja tidak dilakukan di smoke test supaya tidak membuat duplikat; confirm ter-cover oleh test mock + unit test).
- **Halaman `/import` belum dilihat secara visual** (tidak ada browser live di integrator).
- Cover hanya bisa di-download dari host yang diizinkan (`cdn.myanimelist.net`, `image.tmdb.org`, `*.supabase.co`). Cover Arsip yang di-host di tempat lain akan gagal di-download (karya tetap ter-import tanpa cover, dan kegagalannya dilaporkan).
- `totalChapters` / `totalEpisodes` dari Arsip diterima tapi **tidak disimpan** (skema tidak punya kolom total).
