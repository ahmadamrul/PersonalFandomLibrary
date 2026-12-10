# PFL v1.6.5 — Sync Arsip: fallback cover dari Supabase Storage saat download URL gagal

Tanggal: 10 Des 2026. Head sebelum: `084a4d4` (v1.6.4). Versi: **1.6.4 → 1.6.5**.
Tidak ada migrasi baru (skema tidak berubah; migrasi terakhir tetap `0015`).

## Masalah live yang diperbaiki

Tes Terapkan Semua live 10 Des 2026 ~09:19 WIB pada 3 proposal Update
cover-only v1.6.4: "Diterapkan 1 dari 3 proposal. 2 gagal dan tetap
menunggu." Yang berhasil: God of Martial Arts (cover dari
thumbnail.komiku.org masuk). Yang gagal:

- Komik Please Don't Die!: `cover download failed with status 404:
  https://komikindo.ch/wp-content/uploads/2026/02/Komik-Jukji-Mara-Jwo-220x319.jpg`
  — URL mati (file sudah tidak ada di host itu).
- Teacher's Efforts: `could not download cover from
  https://cdn.toonverse.net/covers/the-teachers-effort.jpg: fetch failed`
  — server homelab tidak bisa nyambung ke host itu, padahal URL yang
  sama tampil normal sebagai gambar di browser user (cek 08:41 WIB).

User menegaskan cover kedua komik itu ADA di Supabase Storage Arsip,
bucket "covers" (PUBLIC), path `<user-id>/<comic-id>/<slug>-cover-<ts>.webp`.

**Celah desain v1.6.4 (penyebabnya):** listing Storage di
`fetchArsipCatalog` HANYA jalan kalau `comics.cover_url` kosong.
Kedua komik ini `cover_url`-nya TERISI (URL eksternal), jadi PFL tidak
pernah mencari di Storage; saat download URL gagal, tidak ada fallback
sama sekali.

## Yang berubah (v1.6.5)

### 1. Fallback Storage saat apply — inti (`apps/api/src/routes/arsip-sync.ts`)

- Helper modul-level baru `downloadCoverWithStorageFallback(coverUrl,
  arsipComicId)` (diekspor, tipe `CoverDownloadWithFallback`):
  download utama dulu; kalau gagal, lookup Storage; env tidak ada →
  kembalikan error asli; tidak ada file → error gabungan
  "`<error asli>; tidak ada file cover di Storage`"; URL fallback
  sama dengan URL utama → tidak di-retry, kembalikan error asli;
  download fallback gagal → "`<error asli>; fallback Storage juga
  gagal: <error>`".
- `ApplyProposalResult` tambah field opsional
  `coverFromStorageFallback?: boolean`.
- Disambungkan ke DUA jalur apply: UPDATE (gagal download → applied
  false dengan error gabungan) dan ADD (cover tetap best-effort,
  `coverError` jadi error gabungan). Flag masuk hasil apply + log
  aktivitas (`coverFromStorageFallback: true`).
- Kegagalan satu proposal tidak pernah menggagalkan proposal lain
  (perilaku Terapkan Semua dipertahankan).

### 2. Helper lookup (`apps/api/src/lib/arsip-supabase.ts`)

- Fungsi baru `resolveCoverFromStorageForComic(arsipComicId,
  fetchImpl = globalThis.fetch)` (diekspor, tipe `StorageCoverLookup`
  diekspor) — pakai ulang `resolveCoversFromStorage` (list root →
  folder user-id → `<user-id>/<comic-id>/` → pilih file cover →
  bangun public URL). Tidak ada duplikasi kode listing.
- Mengembalikan `{ status: 'found'; url } | { status:
  'not-configured' } | { status: 'not-found' }`. List yang gagal
  → `not-found` (best-effort, tidak pernah melempar).
- Hanya memakai kredensial Supabase yang sudah ada
  (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` dari env server,
  pola yang sama seperti refresh; key tidak pernah di-log). Kalau
  env tidak dikonfigurasi, fallback dilewati diam-diam dan error
  asli yang dikembalikan.

### 3. Yang TIDAK berubah

- Perilaku refresh TIDAK berubah: listing tetap hanya untuk
  `cover_url` kosong; TIDAK ada HEAD-check URL di refresh (refresh
  tetap cepat dan read-only terhadap Supabase).
- Logika proposal/dedupe TIDAK berubah.
- PFL tetap tidak menulis ke Supabase (hanya baca).

## Verifikasi

- Typecheck: API bersih (`tsc --noEmit`, 0 error), web bersih
  (`tsc --noEmit`, 0 error). Prettier bersih (3 file diformat ulang
  setelah edit).
- Test API: **281 lolos** (sebelumnya 276; +5 baru).
  Test web: **184 lolos** (tidak berubah).
- Test baru di `apps/api/src/__tests__/arsip-refresh.test.ts`:
  - Fixture: cover Sunshine → URL komikindo mati (404) + file
    Storage `user-1/arsip-sunshine/sunshine-through-the-rain-cover-9.webp`;
    cover Never → URL toonverse mati + TIDAK ada file Storage; komik
    baru "Komik Rusak" (add) → URL mati + file Storage ada tapi
    download-nya juga 404.
  - Apply cover-only Sunshine → sukses via fallback
    (`coverFromStorageFallback: true` di jawaban + di log aktivitas).
  - Apply add Komik Rusak → karya jadi, `coverError` gabungan
    ("fallback Storage juga gagal" + 404), cover null.
  - Apply add Komik Aneh → `coverError` gabungan ("cover host not
    allowed" + "tidak ada file cover di Storage").
  - Apply update Damn (download utama berhasil) → TIDAK ada flag
    fallback (fallback tidak jalan kalau download utama berhasil).
  - Apply-all → applied 1, failed 3 (Aneh, Rusak, Never), skipped 1,
    total 5; Never gagal dengan error gabungan; coverPath Never
    tetap null; asersi lama "Never has a cover" dihapus.
  - Unit lib `resolveCoverFromStorageForComic`: found / not-found
    (tanpa folder, tanpa file) / list gagal → not-found /
    not-configured (env dihapus + `vi.resetModules` + fresh import).
  - Refresh pertama kini checked 12, added 3, items 9, coverStats
    fromCoverUrl 7 (Sunshine, Never, Rusak tetap dihitung dari
    tautan — URL-nya penuh walau mati).
- Build: API (`tsc`) bersih; web private bersih; web public bersih.
  Grep bundle public untuk string privat baru = **0**
  (`arsip-sync`, `apply-all`, `SyncArsip`, `arsip_refresh`,
  `SUPABASE_SERVICE_ROLE`, `/api/sync`, `coverFromStorageFallback`,
  `resolveCoverFromStorage` — semuanya 0). Satu-satunya yang kena
  adalah `service_role` (4x) — semuanya dari entri changelog LAMA
  v1.6.0–v1.6.3 (kata prose, bukan nilai key), sudah didokumentasikan
  sebagai keterbatasan sejak v1.6.4; entri v1.6.5 tidak menambah
  string privat baru.
- Smoke test live `~/workspace/smoke-pfl-v165/smoke.mts`: **33/33
  lolos** (DB segar + seed 11 karya + stub Supabase, tanpa key asli).
  Dua cek wiring fallback baru lolos:
  - Apply cover-only Sunshine (URL utama mati di komikindo.ch,
    file ADA di Storage stub) → applied false dengan error gabungan
    yang menyebut "fallback Storage juga gagal" (membuktikan listing
    fallback jalan + URL fallback dibangun + download dicoba).
  - Apply cover-only Never (URL utama mati di cdn.toonverse.net,
    TIDAK ada file di Storage) → applied false dengan error gabungan
    yang menyebut "tidak ada file cover di Storage".
  - Keterbatasan smoke (didokumentasikan di header file): host stub
    127.0.0.1 TIDAK ada di allowlist cover dan /etc/hosts read-only
    di VM, jadi download fallback dari stub SELALU gagal — smoke
    membuktikan wiring, bukan download sukses. Download fallback
    yang BERHASIL dibuktikan test vitest (mock host *.supabase.co).

## File yang berubah (9)

- `apps/api/src/lib/arsip-supabase.ts` — `resolveCoverFromStorageForComic`
  + tipe `StorageCoverLookup` + komentar header v1.6.5.
- `apps/api/src/routes/arsip-sync.ts` — `downloadCoverWithStorageFallback`,
  `CoverDownloadWithFallback`, `ApplyProposalResult.coverFromStorageFallback`,
  wiring ADD + UPDATE, log aktivitas.
- `apps/api/src/__tests__/arsip-refresh.test.ts` — fixture + asersi
  baru (lihat Verifikasi di atas).
- `package.json` — versi 1.6.4 → 1.6.5.
- `README.md` — versi 1.6.4 → 1.6.5.
- `CHANGELOG.md` — entri v1.6.5.
- `apps/web/src/lib/changelog.ts` — entri v1.6.5 (parafrase tanpa
  literal path endpoint agar grep bundle public tetap 0).
- `docs/ARSIP_REFRESH.md` — bagian "Fallback cover dari Storage saat
  apply (v1.6.5)" + catatan batasan + flag di endpoint apply.
- `ARSIP_SYNC_V165_REPORT.md` — laporan ini.

## Yang BELUM terverifikasi

- **Deploy homelab v1.6.5 belum dilakukan** (backup baru → pull head
  baru → rebuild → verifikasi footer 1.6.5; tidak ada migrasi baru).
- **Retry live 2 proposal sisa belum dilakukan:** setelah deploy,
  tekan Terapkan pada Komik Please Don't Die! dan Teacher's Efforts
  — keduanya harus berhasil terapkan dengan cover dari Storage.
  Damn Reincarnation tetap tanpa cover (bukan di Arsip; butuh unduh
  file MangaDex dari PC user).
- Download fallback sukses dari Supabase Storage ASLI belum
  dibuktikan live (hanya mock di vitest + wiring di smoke) — retry
  live di atas yang akan membuktikannya.
- Halaman Sync Arsip belum dicek visual di browser (bawaan dari
  v1.6.4).
