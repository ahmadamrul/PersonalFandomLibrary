# PFL v1.6.4 — Sync Arsip: cover dari Supabase Storage + grid Library seragam

Tanggal: 10 Des 2026. Head sebelum: `a3f36bb` (v1.6.3). Versi: **1.6.3 → 1.6.4**.

Latar: user menekan Terapkan Semua sendiri di v1.6.2 — 126 karya Baru +
2 Update cover (Overgeared + Legendary Hero) masuk library, tapi
BANYAK cover kosong di Library (screenshot user: kartu hanya menampilkan
judul + placeholder inisial). Penyebab terverifikasi dari kode: refresh
hanya membaca kolom `comics.cover_url`; kalau kosong, proposal
`newCoverUrl` null dan apply ADD tetap membuat karya TANPA cover
(best-effort). Padahal cover ADA di Supabase Storage Arsip: bucket
"covers" (PUBLIC), jalur `<id-user>/<id-komik>/<slug>-cover-<ts>.webp`
— contoh dari screenshot dashboard user:
`reincarnation-of-the-strongest-sword-god-cover-1786....webp`, 108.8 KB,
image/webp, 8 Nov 2026. Dua keluhan tampilan ikut dilaporkan: judul
kartu grid tidak di-clamp (judul panjang huruf kecil bikin tinggi kartu
beda-beda + kelihatan ada gap) dan satu kartu broken image
("Yondome wa Iya na Shizokusei Majutsushi" tampil ikon gambar rusak +
alt text).

## Yang dibangun

### 1. Resolusi cover dari Supabase Storage (`arsip-supabase.ts`)

Satu-satunya modul yang tahu Supabase; tetap READ-ONLY, kunci
service_role dari env server, kunci tidak pernah di-log. Urutan
resolusi per komik:

1. `cover_url` URL http(s) penuh → dipakai apa adanya.
2. `cover_url` path relatif storage (diawali `covers/` atau bentuk
   `<uuid>/<uuid>/<file>`) → dibangun jadi URL publik
   `{SUPABASE_URL}/storage/v1/object/public/covers/<path>`.
   Path traversal (`..`, backslash, kosong) ditolak supaya URL hasil
   tidak bisa keluar dari bucket covers publik proyek ini.
3. `cover_url` null/kosong → bucket di-LIST
   (`POST /storage/v1/object/list/covers`, body
   `{prefix, limit: 100, offset: 0, sortBy: {column: 'name',
order: 'asc'}}`, header apikey + Authorization Bearer
   service_role — bentuk endpoint + respons diverifikasi dari docs
   resmi Supabase: folder punya `id: null` + `metadata: null`,
   file punya `id` + `metadata {size, mimetype, ...}`).
   Satu list root menemukan folder id-user (di-cache selama satu
   run refresh), lalu tiap komik tanpa cover di-list folder
   `<id-user>/<id-komik>/` (5 komik sekaligus, worker pool).
   File pemenang: diutamakan nama mengandung "cover", lalu ekstensi
   gambar (.webp/.jpg/.jpeg/.png/.gif/.avif), lalu MIME image/*.
   Listing best-effort penuh: list yang gagal (per komik maupun
   root) tidak pernah menggagalkan refresh; komik itu tetap tanpa
   cover. URL hanya DIBANGUN di sini, tidak pernah di-fetch —
   download sebenarnya tetap hanya saat Apply
   (`downloadCoverToStorage`, allowlist-checked).

Statistik refresh baru: `coverStats`
(`{ fromCoverUrl, fromRelativePath, fromStorageListing, missing }`)
dikembalikan endpoint refresh dan tampil di ringkasan refresh di
halaman ("Cover: X dari tautan, Y dari path, Z dari Storage,
W tanpa cover.").

Backfill otomatis lewat mekanisme proposal yang sudah ada: setelah
deploy, Refresh lagi → karya yang sudah match tapi cover-nya kini
bisa di-resolve muncul sebagai proposal Update cover-only →
Terapkan → cover keisi. TIDAK ada migrasi data/backfill khusus;
tidak ada karya yang diubah di luar alur proposal.

### 2. Grid Library seragam

- Judul kartu grid di-clamp 2 baris (`line-clamp-2`) + area judul
  tinggi tetap (`min-h-[2.75rem]` = 2 baris `leading-snug`),
  jadi semua kartu dalam satu baris tingginya sama walau judul
  Arsip-nya panjang; judul lengkap tampil di tooltip
  (`title={work.title}`). Teks judul TIDAK diubah (data Arsip
  verbatim — yang dirapikan hanya tampilannya).
- Perbaikan yang sama diterapkan di kartu grid beranda publik
  (`PublicHome.tsx`, pola kartu yang sama). Tampilan list sudah
  `truncate` sejak dulu (dicek, tidak diubah).
- Kontrol density/slider tetap privat-only seperti sekarang.

### 3. Fallback cover rusak — komponen `CoverImage`

Komponen baru `apps/web/src/components/CoverImage.tsx`, dipakai di
semua tempat cover dirender: Library grid + list, WorkDetail,
WorkWikiTab, PublicHome, thumbnail proposal SyncArsip + Updates.
Perilaku: `src` null/kosong → placeholder inisial (seperti
sebelumnya); `src` ada tapi gagal load (`onError`) → placeholder
inisial, BUKAN ikon gambar rusak + alt text.
`placeholderClassName`/`placeholderStyle` membawa ukuran + aspect
yang sama dengan gambar, supaya kartu tidak berubah ukuran saat
gambar gagal load. `fallback` opsional mengganti isi placeholder
(huruf pertama / "—" di thumbnail proposal, sesuai tampilan lama).
Fungsi `initials` lokal yang kini tak terpakai dihapus dari
`Library.tsx` dan `WorkDetail.tsx` (tetap ada di `PublicHome.tsx`
untuk placeholder karakter dan di `WorkWikiTab.tsx` untuk
`characterInitials` karakter).

### 4. Versi + dokumen

- Versi 1.6.3 → 1.6.4: `package.json`, `README.md`,
  `CHANGELOG.md`, `apps/web/src/lib/changelog.ts`. Butir changelog
  diparafrase tanpa literal path endpoint privat supaya grep bundle
  publik tetap 0.
- `docs/ARSIP_REFRESH.md`: sub-bagian baru "Resolusi cover dari
  Storage (v1.6.4)" + "Grid Library seragam + fallback cover rusak
  (v1.6.4)", `coverStats` di jawaban refresh, Batasan diperbarui.

## Verifikasi

| Cek                                                      | Hasil                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck API (`tsc --noEmit`)                           | bersih                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Typecheck web                                            | bersih                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Test API (`vitest run`)                                  | **276 lolos** (269 lama + 7 baru: 6 resolusi cover + 1 statistik di `arsip-refresh.test.ts`)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Test web                                                 | **184 lolos** (177 lama + 7 baru: 5 `CoverImage` di `cover-image.test.tsx`, 2 grid/clamp + onError di `library.test.tsx`) + 1 test banner refresh diperluas (`sync-arsip.test.tsx`)                                                                                                                                                                                                                                                                                                                      |
| Build API (`tsc`)                                        | bersih                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Build web privat                                         | bersih (641 kB JS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Build web publik                                         | bersih (456 kB JS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Grep bundle publik                                       | **0** untuk "Sync Arsip", "arsip-sync", "apply-all", "Terapkan Semua", "lastError", "Gagal diterapkan", "Refresh dari Arsip", "coverStats", "fromStorageListing", "object/list". Catatan: "service_role" muncul 4x — semuanya di dalam teks changelog (v1.6.0–v1.6.4, "kunci service_role") yang memang tampil di halaman Log Update publik, bukan nilai kunci; sama seperti catatan changelog di laporan v1.6.3.                                                                                        |
| Prettier                                                 | semua file yang diubah lolos                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Smoke test live (`~/workspace/smoke-pfl-v164/smoke.mts`) | **32/32 lolos** — DB segar + seed 11 karya, server API HTTP asli di 127.0.0.1:3102, stub Supabase di 127.0.0.1:3457, TANPA key asli. Termasuk cek baru: `coverStats {url 6, path 1, listing 1, missing 0}`, proposal Eat (cover dari listing Storage), proposal Relatif (cover dari path relatif + add chapter 12), apply update Eat gagal karena host stub (perilaku yang dirancang), apply-all {applied 2, failed 4, skipped 1, total 7}, refresh kedua {added 0, updated 7, conflicts 1} + 8 pending. |

Keterbatasan smoke test (sama seperti v1.6.0–v1.6.3): host stub
(127.0.0.1) TIDAK ada di allowlist cover dan `/etc/hosts` read-only
di VM ini, jadi cover dari stub SELALU gagal download — smoke test
menegaskan perilaku yang dirancang untuk itu. Download cover yang
BERHASIL dibuktikan test vitest (mock host `*.supabase.co`, yang
memang allowlisted). Resolusi dari listing Storage dibuktikan
sampai URL-nya terbentuk + masuk proposal, bukan sampai file
ter-download.

Satu pelajaran saat menulis test: `SUPABASE_BASE` di
`arsip-refresh.test.ts` diganti dari `https://supabase.test` ke host
proyek Arsip asli (`https://somjcdkiycgcoyuizwzb.supabase.co`) —
URL cover hasil resolusi dibangun dari `SUPABASE_URL`, dan allowlist
cover hanya mengizinkan `*.supabase.co`, jadi host fake membuat
setiap cover hasil resolusi gagal download di test apply (2 test
apply-all sempat gagal sebelum perbaikan ini; di produksi
`SUPABASE_URL` memang host proyek asli, jadi ini hanya soal
fixture, bukan bug kode).

## File yang diubah

- `apps/api/src/lib/arsip-supabase.ts` — resolusi cover (URL penuh /
  path relatif / listing Storage) + `ArsipCoverStats` + komentar
  modul diperbarui.
- `apps/api/src/routes/arsip-sync.ts` — `coverStats` di jawaban
  refresh.
- `apps/api/src/__tests__/arsip-refresh.test.ts` — fixture listing
  Storage di kedua mock fetch, `SUPABASE_BASE` = host proyek asli,
  asersi `coverStats` + cover Eat Run Love, describe baru "cover
  resolution (v1.6.4)" (7 test).
- `apps/web/src/components/CoverImage.tsx` — baru.
- `apps/web/src/lib/arsip-sync.ts` — `ArsipCoverStats` +
  `coverStats?` di `ArsipRefreshResult`.
- `apps/web/src/pages/Library.tsx` — `CoverImage` (grid + list),
  judul grid `line-clamp-2 min-h-[2.75rem]` + tooltip, hapus
  `initials` lokal.
- `apps/web/src/pages/WorkDetail.tsx` — `CoverImage`, hapus
  `initials` lokal.
- `apps/web/src/components/WorkWikiTab.tsx` — `CoverImage` untuk
  cover karya (`characterInitials` tetap untuk karakter).
- `apps/web/src/pages/PublicHome.tsx` — `CoverImage` + clamp judul
  grid (pola kartu yang sama).
- `apps/web/src/pages/SyncArsip.tsx` — `CoverImage` untuk thumbnail
  cover lama/baru, baris statistik cover di banner hasil refresh.
- `apps/web/src/pages/Updates.tsx` — `CoverImage` untuk thumbnail
  cover lama/baru.
- `apps/web/src/__tests__/cover-image.test.tsx` — baru (5 test).
- `apps/web/src/__tests__/library.test.tsx` — 2 test baru
  (clamp judul grid, onError → placeholder).
- `apps/web/src/__tests__/sync-arsip.test.tsx` — fixture
  `coverStats` + asersi baris statistik di banner.
- `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts` — versi 1.6.4.
- `docs/ARSIP_REFRESH.md` — resolusi cover Storage + `coverStats` +
  grid seragam + fallback cover rusak.

## Push

- Base remote sebelum push: `a3f36bb` (v1.6.3, terverifikasi lewat GitHub API).
- Semua 20 file yang diubah diunggah satu per satu lewat
  `github_upload.py put` (tanpa force-push) dan diverifikasi
  byte-per-byte lewat GitHub API (blob SHA lokal = remote untuk
  semua file).
- Head akhir: `4d28c4a` — "PFL v1.6.4: cover dari Storage Arsip +
  grid Library seragam".

## Yang BELUM terverifikasi (butuh langkah lanjut)

1. **Deploy ke homelab** — v1.6.4 belum di-deploy (backup baru, pull,
   `docker compose up --build -d`, verifikasi footer 1.6.4; tidak ada
   migrasi baru di rilis ini).
2. **Refresh live setelah deploy** — tekan Refresh di halaman Sync
   Arsip, cek `coverStats` di ringkasan (harusnya `fromStorageListing`
   > 0 kalau banyak cover tadinya kosong) dan proposal Update
   > cover-only untuk karya yang cover-nya kini ketemu; Terapkan
   > seperti biasa. Listing bucket Storage asli belum terverifikasi
   > live (hanya mock di test + smoke test).
3. **Cek visual di browser** — grid Library seragam (judul 2 baris,
   kartu sama tinggi) + placeholder inisial saat cover gagal load
   (hanya bisa lewat browser user; LYNX tidak bisa membuka IP
   Tailscale).
4. **Cover Damn Reincarnation** — masih tanpa cover (tidak ada di
   Arsip); tetap butuh unduh dari browser/PC user (URL MangaDex di
   laporan sebelumnya).
