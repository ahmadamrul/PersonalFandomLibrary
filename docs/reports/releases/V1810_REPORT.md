# PFL v1.8.10 — Filter List Tersimpan di URL (BACK Mengembalikan Filter) — Laporan

## Ringkasan

Rilis v1.8.10 (14 Des 2026) berbasis head v1.8.9 `a22a70e91480fc52b8715cd4570051517382a71a`.
Satu bug, diperbaiki sampai tuntas di semua halaman list yang punya filter/tab.

**Status: BELUM LIVE.** Deploy manual oleh user via SSH (§7). Jangan klaim live sebelum user konfirmasi.

## 1. Bug — laporan user 14 Des 2026 (terverifikasi manual di web live)

> Halaman Karakter: klik toggle "Favorit" → list jadi 3 karakter, tapi URL tetap
> `/characters` (tidak berubah). Buka 1 karakter (detail) lalu BACK → filter reset
> ke "Semua (63)", Favorit tidak ke-cek. BACK tanpa buka detail lalu Forward pun sama
> — filter hilang.
>
> Halaman Perpustakaan TIDAK bug: klik tab "Drama & Film" → URL jadi
> `/library?tab=drama`, BACK setelah buka karya tetap terpilih.

## 2. Akar masalah

**Filter Karakter hanya hidup di state halaman (`useState`), tidak ditulis ke URL.**
Saat BACK, React Router me-mount ulang halaman dari state awal — `favoriteOnly`
kembali `false`, `mediaType` kembali `''`. Tidak ada yang bisa mengembalikan
filter lama karena filter lama tidak pernah tercatat di mana pun (bukan di URL,
bukan di cache — query list lama pun key-nya `['characters', …, false, …]`).

**Perpustakaan tidak kena karena tab-nya sudah sinkron ke URL:** `Library.tsx`
punya `syncTabParam` + effect yang membaca `?tab=` dari URL — BACK mengembalikan
entri history berisi `?tab=drama`, halaman me-render dari URL itu. Pola inilah
yang kini dipakai semua halaman list.

**Yang diperiksa dan BUKAN penyebab:** server/API tidak bersalah (filter
`?favorite=true` API sudah teruji sejak v1.8.4); cache favorit v1.8.9 tidak
bersalah (bug ini soal filter yang reset, bukan hati yang kosong — hati di
dalam filter Favorit tampil benar selama filter-nya masih aktif).

## 3. Perbaikan

### 3.1 Hook bersama `apps/web/src/lib/urlFilters.ts` (baru)

`useUrlFilters(defaults)` — URL adalah sumber kebenaran:

- Nilai filter dibaca dari query param (`searchParams.get(key) ?? default`).
- Setiap perubahan menulis kembali ke URL dengan `replace: true` (seperti
  `syncTabParam` Library) — satu klik filter tidak menumpuk satu entri history.
- Nilai yang sama dengan default tidak ditulis ke URL (URL tetap bersih:
  `/characters`, bukan `/characters?favorite=&page=1`).
- `parsePageParam` — nomor halaman tidak valid / < 1 jatuh ke 1.
- Nilai yang tidak valid di URL (mis. `?sort=bogus`) divalidasi di halaman
  pemakai — hook hanya mengembalikan string mentah.

### 3.2 Halaman yang dikonversi (14 file)

| Halaman | Param URL |
|---|---|
| Karakter | `?favorite=true`, `?media=`, `?work=`, `?page=` |
| Pemeran | `?tab=favorit`, `?occupation=Aktris\|Aktor`, `?page=` |
| List Saya | `?media=`, `?country=` (`?status=` sudah dibaca dari URL sejak awal, tidak diubah) |
| Ranking | `?media=`, `?sort=personal\|external` |
| Wiki | `?media=`, `?work=`, `?country=`, `?sort=`, `?page=` |
| Catatan | `?type=`, `?work=`, `?page=` |
| Teori | `?work=`, `?status=`, `?page=` |
| Diskusi, Lokasi, Organisasi, Semesta | `?work=`, `?page=` |
| Linimasa | `?universe=`, `?work=`, `?page=` |
| Log Aktivitas (tab Pengaturan) | `?activityType=`, `?activityPage=` |
| Log (tab Pengaturan) | `?logKind=`, `?logType=`, `?logPage=` |

**Perilaku filter itu sendiri tidak diubah** — hanya cara state-nya
disimpan/dibaca. Yang sengaja tidak ikut:

- **Pencarian teks** tetap lokal (debounce 300 ms) di semua halaman — sama
  seperti Perpustakaan yang juga tidak menulis kata kunci pencarian ke URL.
  Pengaman: reset halaman saat mengetik hanya jalan bila kata kunci
  benar-benar berubah, bukan saat mount — supaya `?page=` dari link/BACK
  tidak kehapus 300 ms setelah halaman dibuka.
- **Perpustakaan** tidak diubah — tab `?tab=`-nya sudah benar dan menjadi
  pola acuan. Filter lain Library (status/tag/genre/negara/rating/tahun/
  urutan/tampilan/halaman) masih state lokal; menyinkronkannya adalah
  pekerjaan lanjutan, bukan bagian bug yang dilaporkan.
- **Search, Graph, Settings, Pely** sudah URL-synced sebelum rilis ini
  (`?q=`/`?type=`, `?character=`/`?work=`/`?universe=`, `?tab=`, `?c=`).
- **`?favorite=` diabaikan di build publik** (Karakter): `favoriteOnly`
  dihitung `!IS_PUBLIC_BUILD && param === 'true'` — favorit itu data
  pribadi; API publik tetap 404 untuk filter itu (teruji `v184-public`).

## 4. Test regresi — `apps/web/src/__tests__/v1810-url-filters.test.tsx` (5 test)

Memakai MemoryRouter beneran (bukan mock `useSearchParams`): klik filter →
URL berubah, klik kartu → detail, `navigate(-1)` → filter di URL + di UI
tetap terpilih dan fetch list membawa param filter yang sama.

1. Karakter: klik Favorit menulis `?favorite=true`, list hanya Grid; buka
   detail Grid lalu BACK → URL tetap `?favorite=true`, tombol
   `aria-pressed=true`, Leo tidak muncul.
2. Karakter: deep link `?favorite=true` langsung membuka daftar terfilter.
3. Pemeran: klik tab Favorit menulis `?tab=favorit`; buka detail lalu BACK →
   tab tetap `aria-selected=true`.
4. Pemeran: pemisah Aktris menulis `?tab=favorit&occupation=Aktris`, hanya
   Tian Xiwei tampil; buka detail lalu BACK → param + `aria-pressed` tetap.
5. Wiki: klik chip Manhwa menulis `?media=manhwa`, hanya Grid tampil; buka
   halaman lalu BACK → chip tetap `aria-pressed=true`.

## 5. Verifikasi (lokal, 14 Des 2026, di atas head v1.8.9)

- Typecheck API + web: PASS.
- **API FULL: 519 passed / 46 files** (sama seperti v1.8.9 — tidak ada
  perubahan API). Catatan jujur: satu run API sempat 1 gagal dari 519,
  lalu run ulang langsung 519/519 tanpa perubahan kode — flaky, bukan
  dari rilis ini (API tidak disentuh sama sekali).
- **Web FULL: 336 passed / 43 files** (baseline v1.8.9: 331/42; +5 test
  baru `v1810-url-filters.test.tsx`).
- Prettier: semua file yang diubah/di-push lolos (`--check`). (14 file
  lain yang TIDAK disentuh rilis ini sudah warning sejak sebelumnya —
  mis. `Updates.tsx`, `WikiDetail.tsx` — dibiarkan.)
- Build: private 12,95 dtk, publik 9,22 dtk.
- Bundle publik bersih (favorit tetap private-only): `setFavorite*` = 0,
  `setCharacterFavorite` = 0, `setPersonFavorite` = 0, `bulkApply*` = 0,
  `/api/persons` = 0. `isFavorite` = 7 hit — SAMA seperti v1.8.9:
  2 helper PATCH generik (sejak v1.8.5/v1.8.6, tidak pernah dipanggil di
  build publik), 2 helper `favorites.ts` v1.8.9 (inert di publik: tombol
  favorit tidak dirender), 3 teks changelog (inert). `favorite=true` = 4
  hit, semuanya teks changelog (v1.8.4 + v1.8.10) — bukan jalur kode
  hidup. `?tab=favorit` = 1 hit, juga hanya teks changelog.

## 6. Versi

- `1.8.10` di root + api + web (`package.json`), `CHANGELOG.md` +
  `apps/web/src/lib/changelog.ts` sinkron (entri v1.8.10 paling atas).
- Tanpa migrasi database baru (total tetap 27) dan tanpa script apply.

## 7. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.9)

Tidak ada script apply di rilis ini — cukup pull, build, health check.

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261214-v1810

# 2. Catat hash .env + override SEBELUM pull (harus identik sesudahnya)
sha256sum .env docker-compose.override.yml

# 3. Pull ke head persis
cd ~/apps/PersonalFandomLibrary
git status
git pull
git rev-parse HEAD   # bandingkan dengan head final di §8 / laporan rilis

# 4. Build + up (image API + web di-build ulang; tidak ada migrasi baru)
sg docker -c "docker compose up --build -d"
docker compose ps

# 5. Health check
curl -s http://127.0.0.1:3001/api/health | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
docker compose logs api --tail 50

# 6. Pastikan .env + override tidak berubah
sha256sum .env docker-compose.override.yml
# (bandingkan dengan hash sebelum deploy — harus identik)

# 7. Uji manual alur yang dilaporkan (privat):
#    - Buka Karakter, klik toggle Favorit -> URL jadi /characters?favorite=true,
#      list hanya favorit. Buka 1 karakter, BACK -> URL tetap ?favorite=true
#      dan Favorit tetap ke-cek. Forward -> tetap sama.
#    - Pemeran: klik tab Favorit -> URL /persons?tab=favorit; klik Aktris ->
#      +&occupation=Aktris; buka detail, BACK -> tab + pemisah tetap terpilih.
#    - Wiki: klik chip Manhwa -> URL /wiki?media=manhwa; buka halaman, BACK
#      -> chip tetap terpilih.
#    - List Saya: pilih chip media -> URL ?media=...; buka karya, BACK -> sama.
#    - Ranking: ganti urutan ke Rating Eksternal -> URL ?sort=external.
```

## 8. Verifikasi push

- Head commit kode: `3bce452eac5bdae10095fe9d16176b60c0d9889c` — "PFL v1.8.10: filter list tersimpan di URL (BACK mengembalikan filter)", 14 Des 2026 02:53 UTC (commit terakhir dari 21 file kode; file laporan ini di-push sesudahnya sebagai commit berikutnya). Push via GitHub Contents API per-file (hanya file v1.8.10 — TIDAK memakai push seluruh direktori supaya tidak menyentuh file lain dan tidak mengunggah file lokal seperti `cover-8-tmdb.zip` / `cover-files/` / `dist/` / `data/` / `.env`).
- File baru (3): `V1810_REPORT.md`, `apps/web/src/lib/urlFilters.ts`, `apps/web/src/__tests__/v1810-url-filters.test.tsx`.
- File diubah (19): `CHANGELOG.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/web/src/lib/changelog.ts`, `apps/web/src/pages/Characters.tsx`, `apps/web/src/pages/Persons.tsx`, `apps/web/src/pages/Wiki.tsx`, `apps/web/src/pages/ListSaya.tsx`, `apps/web/src/pages/Ranking.tsx`, `apps/web/src/pages/Notes.tsx`, `apps/web/src/pages/Theories.tsx`, `apps/web/src/pages/Discussions.tsx`, `apps/web/src/pages/Locations.tsx`, `apps/web/src/pages/Organizations.tsx`, `apps/web/src/pages/Universes.tsx`, `apps/web/src/pages/Timeline.tsx`, `apps/web/src/pages/Activity.tsx`, `apps/web/src/pages/Log.tsx`.
