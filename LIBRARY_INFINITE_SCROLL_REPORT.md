# PFL v1.7.2 — Library Infinite Scroll — Laporan

**Versi:** 1.7.2 (dari 1.7.1) · **Head remote sebelum push:** `7f8dec9` (v1.7.1)
**Tanggal:** 10 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

Keluhan user (10 Des 2026, pakai screenshot): halaman Library menampilkan
ruang putih kosong besar di bawah baris kartu terakhir — "ini kosong, isi
sama yang selanjutnya lah". Saat itu Library memakai pagination (137 karya,
12 halaman) — user harus klik "Berikutnya". v1.7.2 menggantinya dengan
infinite scroll: grid terus terisi karya berikutnya saat scroll ke bawah.

## Yang dibangun

### Infinite scroll (`apps/web/src/pages/Library.tsx`)

- `useQuery` + state `page` diganti `useInfiniteQuery` (TanStack Query v5):
  `queryFn` memakai ulang endpoint listing berbasis halaman yang sama
  (`page` + `limit: 12`), `initialPageParam: 1`, `getNextPageParam` =
  `page + 1` selama `page < totalPages`. **Tidak ada endpoint baru,
  tidak ada migrasi, tidak ada perubahan data, semantik pagination API
  tidak diubah.**
- Halaman-halaman yang sudah dimuat diratakan jadi satu daftar (dedupe by
  `id` sebagai pengaman bila data berubah saat scroll).
- Sentinel tak terlihat di bawah grid + `IntersectionObserver`
  (`rootMargin: 600px`): saat mendekati bawah, halaman berikutnya dimuat
  otomatis. Guard `typeof IntersectionObserver === 'undefined'` untuk
  lingkungan tanpa DOM observer (mis. jsdom) — di sana tombol fallback
  yang bekerja.
- Tombol **"Muat lagi"** selalu tampil selama masih ada halaman berikutnya
  (fallback kalau auto-load gagal atau dimatikan). Saat memuat tampil
  "Memuat karya berikutnya…" dengan spinner.
- Hitungan **"Menampilkan X dari Y karya"** ter-update setiap halaman baru
  dimuat. Kalau semua karya sudah tampil: "Semua karya sudah ditampilkan."
- Ganti filter (tab kategori, tipe/status/tag/genre/rating/tahun), sort,
  atau pencarian kembali ke halaman pertama — `queryKey` tidak lagi memuat
  nomor halaman, jadi query baru otomatis mulai dari halaman 1. Semua
  `setPage(1)` dihapus.
- Error halaman pertama tetap tampil sebagai EmptyState layar penuh; error
  halaman berikutnya TIDAK menghapus daftar yang sudah tampil — pesannya
  tampil di footer dengan tombol "Coba lagi".
- Berlaku di tampilan grid dan list, dan di build privat maupun publik
  (komponen Library dipakai bersama di kedua router). String baru
  ("Muat lagi", "Menampilkan X dari Y karya", "Semua karya sudah
  ditampilkan.") adalah label UI generik — bukan string privat — dan
  sengaja tampil di kedua build.

### Versi

- `package.json` + `README.md` + `apps/web/src/lib/changelog.ts` +
  `CHANGELOG.md`: 1.7.1 → 1.7.2 (entri changelog diparafrase tanpa path
  endpoint literal, seperti pola sebelumnya).

## Verifikasi

- Typecheck API + web bersih.
- Test API **316 lolos** (tidak berubah — API tidak disentuh).
- Test web **199 lolos** (baseline 196 + 3 baru), 24 file:
  - `Muat lagi memuat halaman berikutnya dan menambahkan item tanpa
    duplikat` — 25 karya (limit 12): 12 → 24 → 25, hitungan
    "Menampilkan X dari 25 karya" ikut bertambah, tombol hilang di akhir.
  - `filter berubah me-reset ke halaman pertama` — setelah muat 24 karya,
    klik tab Manga: kembali ke "Menampilkan 5 dari 5 karya" (hanya
    manhwa), tanpa duplikat.
  - `tidak ada request halaman berikutnya saat sudah di halaman terakhir`
    — 2 karya / 1 halaman: tidak ada tombol "Muat lagi", tidak ada
    request `page=2`.
  - Dua assert lama yang menyebut "Halaman 1 dari 1 · N karya" diperbarui
    ke hitungan baru. Satu test density yang sempat tertimpa saat
    penulisan blok test baru sudah dikembalikan utuh.
- Satu perbaikan saat tes: indikator loading sempat memakai `<p>` yang
  membungkus `<Spinner>` (div) → warning `validateDOMNesting`; diganti
  `<div>`.
- Prettier bersih (3 file diformat ulang: test, `package.json`, `README.md`).
- Build privat bersih (662 kB JS) + publik bersih (468 kB JS).
- Grep bundle publik = 0 untuk `cast/fetch`, `cast/confirm`,
  `Ambil Pemeran`, `cast-admin`, `sync/arsip`, `arsip-sync`, `Pembaruan`,
  `pending-count`, `Tambah pemeran`, `cast/manual`, `/api/sync`,
  `Terapkan Semua`, `apply-all`. String `1.7.2` ada 2× (versi, wajar);
  "Muat lagi" 1× (label UI generik Library yang dipakai kedua build).
- Smoke test live `~/workspace/smoke-pfl-v172/smoke.mts` (DB segar + seed
  11 karya + 14 karya baru via API, server API HTTP asli, tanpa key):
  **20/20 lolos** — page 1/2/3 limit 12: 12 + 12 + 1 item, 25 id unik
  (disjoin antar halaman), filter `type=novel` konsisten
  (totalPages = ceil(total/12)), page 99 → 200 + items kosong + total
  tetap 25.

## Yang BELUM terverifikasi (langkah berikut, bukan bagian tugas ini)

1. **Deploy homelab** — perlu prompt Gemini: backup `pfl-data`,
   `git pull --ff-only origin main`, rebuild, verifikasi footer 1.7.2.
2. **Cek visual live** bahwa ruang putih kosong di bawah grid Library
   sudah terisi karya berikutnya saat scroll (butuh browser + 137 karya
   di homelab; di VM hanya dibuktikan lewat unit test + smoke API).
3. Perilaku auto-load saat pengguna mematikan JavaScript observer atau
   memakai browser lama tanpa IntersectionObserver — tombol "Muat lagi"
   tetap jalan sebagai fallback, tapi belum dites di browser seperti itu.
