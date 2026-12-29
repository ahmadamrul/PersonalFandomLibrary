# PFL v1.8.9 — Perbaikan Bug Favorit Karakter (Hati Kosong Setelah BACK) — Laporan

## Ringkasan

Rilis v1.8.9 (14 Des 2026) berbasis head v1.8.8 `e7d70b84b53408b2e95950ecee53f9d4cd4121b6`.
Satu bug, diperbaiki sampai tuntas di semua tempat yang menampilkan status favorit.

**Status: BELUM LIVE.** Deploy manual oleh user via SSH (§7). Jangan klaim live sebelum user konfirmasi.

## 1. Bug — laporan user 14 Des 2026

> Di halaman Karakter, user klik Favorit (hati) di 1 karakter, lalu BACK — tiba-tiba
> favoritnya TIDAK ke-cek (hati kembali kosong), jadi harus diklik ulang.

## 2. Akar masalah (sudah direproduksi dengan test, bukan tebakan)

**Server TIDAK bersalah.** PATCH `isFavorite` + GET detail/list sudah teruji menyimpan
di API sejak v1.8.4 (`apps/api/src/__tests__/v184.test.ts`: PATCH lalu GET detail
mengembalikan `isFavorite: 1`; `?favorite=true` hanya mengembalikan yang favorit).
Skema, migrasi 0024, dan endpoint tidak diubah di rilis ini.

**Akar masalah ada di web — mutasi favorit hanya `invalidateQueries`:**

- `CharacterDetail` (dan `PersonDetail`) memakai `useMutation` yang `onSuccess`-nya
  hanya memanggil `invalidateQueries({ queryKey: ['character', id] })` dan
  `invalidateQueries({ queryKey: ['characters'] })`.
- Saat user men-toggle favorit di halaman **detail**, query **daftar sedang tidak
  aktif** (halaman daftar tidak ter-mount). `invalidateQueries` pada query yang
  tidak aktif hanya menandainya usang — tidak me-refetch.
- Saat user tekan BACK, daftar me-mount ulang dan menampilkan **cache lama**
  (`isFavorite=0`) selama refetch berjalan — hati tampil kosong. Dengan
  `staleTime` produksi 30 detik, jendela ini cukup lebar untuk dilihat user,
  dan user menyimpulkan favoritnya tidak tersimpan lalu mengklik ulang.
- Toggle **dari daftar** tidak menunjukkan gejala ini (query daftar aktif saat
  invalidasi, langsung di-refetch) — itu sebabnya bug hanya konsisten muncul
  lewat alur detail → BACK.

**Hipotesis lain yang diperiksa dan GUGUR:**

- Tombol hati di kartu daftar berada di dalam `<Link>` kartu dan hanya memakai
  `preventDefault()` — diduga klik hati ikut menavigasi ke detail. **Gugur:**
  `Link.handleClick` di React Router 6.30.6 memeriksa `!event.defaultPrevented`
  sebelum navigasi programatik, dan test repro membuktikan klik hati di daftar
  tetap di `/characters`. Meski begitu, tombol aksi di dalam `<Link>` tetap
  diberi `stopPropagation()` sebagai pengaman (lihat §3).
- `logEntityChange` gagal setelah update DB sehingga PATCH 500 padahal tersimpan
  — **gugur:** `logActivity` bersifat best-effort (kegagalan ditelan + warning),
  PATCH mengembalikan baris terbaru apa pun yang terjadi di log.

**Bukti repro (sebelum perbaikan):** test baru `v189-favorite-back.test.tsx`
dengan mock server stateful (PATCH benar-benar mengubah state) + `QueryClient`
dengan `staleTime` produksi 30 dtk — 1 dari 5 test gagal: "detail: toggle hati
lalu BACK — hati di daftar tetap terisi" (tepat setelah BACK, tombol hati terisi
tidak ditemukan; daftar menampilkan cache lama). Test favorit lama
(`favorites.test.tsx`) memakai `staleTime` 0 + mock list statis, sehingga bug
ini lolos — itulah kenapa test baru memakai `staleTime` produksi.

## 3. Perbaikan

### 3.1 Helper baru `apps/web/src/lib/favorites.ts`

- `applyCharacterFavoriteOptimistic(queryClient, id, isFavorite)` /
  `applyPersonFavoriteOptimistic(...)`: meng-update **sinkron (optimistis)**
  semua cache yang menampilkan status itu — query detail (`['character', id]` /
  `['person', id]`) + **semua** query list di bawah prefix yang sama
  (`['characters', ...]` / `['persons', ...]`), yang mencakup daftar utama,
  filter/tab Favorit, hitungan media, daftar "recent", dan seksi Dasbor
  "Karakter Favorit" / "Pemeran Favorit". Mengembalikan fungsi rollback yang
  mengembalikan snapshot semula.
- `invalidateCharacterFavorite` / `invalidatePersonFavorite`: invalidasi
  pasca-toggle (detail + semua list) untuk mengonfirmasi kebenaran server.

### 3.2 Keempat tempat toggle

| Tempat | Sebelum | Sesudah |
|---|---|---|
| `CharacterDetail.tsx` (mutasi) | `onSuccess` invalidate saja | `onMutate` optimistis + `onError` rollback + `onSettled` invalidate |
| `Characters.tsx` (daftar) | PATCH lalu invalidate | optimistis dulu, PATCH, gagal → rollback, `finally` invalidate detail + list |
| `PersonDetail.tsx` (mutasi) | `onSuccess` invalidate saja | sama seperti `CharacterDetail` (pola bug yang sama) |
| `Persons.tsx` (daftar) | PATCH lalu invalidate | sama seperti `Characters` (pola bug yang sama) |

Tidak ada perubahan API, skema, atau migrasi. Tidak ada script apply.

### 3.3 Pengaman tombol di dalam `<Link>` kartu

`Characters.tsx` (tombol favorit + tombol penting/tidak) dan `Persons.tsx`
(tombol favorit): `onClick` kini memanggil `event.stopPropagation()` selain
`event.preventDefault()` — klik aksi tidak pernah ikut menavigasi ke detail.
Nol perubahan visual.

## 4. Test regresi — `apps/web/src/__tests__/v189-favorite-back.test.tsx` (8 test)

Mock server stateful + `staleTime` 30 dtk (produksi), rute daftar + detail
dengan tombol BACK sungguhan (`navigate(-1)`):

1. Daftar: klik hati TIDAK menavigasi ke detail dan hati langsung terisi.
2. Daftar: toggle hati lalu ke detail lalu BACK — hati di daftar tetap terisi.
3. Detail: toggle hati lalu BACK — hati di daftar **langsung** terisi (tanpa
   menunggu refetch) — inilah test yang gagal sebelum perbaikan.
4. Daftar: batalkan favorit lalu BACK dari detail — hati kembali kosong.
5. Daftar: karakter yang baru difavoritkan muncul di filter Favorit.
6. Pemeran, daftar: klik hati TIDAK menavigasi dan hati langsung terisi.
7. Pemeran, detail: toggle hati lalu BACK — hati di daftar langsung terisi.
8. Detail: PATCH 500 (PATCH ditahan deferred supaya state optimistis sempat
   diamati) — hati optimistis batal dan kembali kosong (rollback, bukan
   nyangkut terisi).

## 5. Verifikasi (lokal, 14 Des 2026, di atas head v1.8.8)

- Typecheck API + web: PASS.
- **API FULL: 519 passed / 46 files** (sama seperti v1.8.8 — tidak ada
  perubahan API).
- **Web FULL: 331 passed / 42 files** (baseline v1.8.8: 323; +8 test baru
  `v189-favorite-back.test.tsx`).
- Prettier: semua file yang diubah lolos.
- Build: private 8,21 dtk, publik 6,12 dtk.
- Bundle publik bersih (favorit tetap private-only): `setFavorite*` = 0,
  `bulkApply*` = 0, `/api/persons` = 0. `isFavorite` = 7 hit: 2 helper PATCH
  generik (sudah ada sejak v1.8.5/v1.8.6, tidak pernah dipanggil di build
  publik — preseden v1.8.8), 2 fungsi helper baru `favorites.ts`
  (`mapPageFavorite` + update detail — ikut ter-bundle karena keempat halaman
  yang sama dipakai router publik, tapi TIDAK PERNAH dipanggil di build
  publik: tombol favorit tidak dirender di publik sehingga mutasi/handler
  tidak jalan), 3 teks changelog (v1.8.4 + v1.8.9, inert). API publik tetap
  men-strip `isFavorite` dan `?favorite=true` 404 (tidak berubah, teruji
  `v184-public.test.ts`).

## 6. Versi

- `1.8.9` di root + api + web (`package.json`), `CHANGELOG.md` +
  `apps/web/src/lib/changelog.ts` sinkron (entri v1.8.9 paling atas).
- Tanpa migrasi database baru (total tetap 27) dan tanpa script apply.

## 7. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.8)

Tidak ada script apply di rilis ini — cukup pull, build, health check.

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261214-v189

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
#    - Buka Karakter, klik hati di 1 karakter -> hati langsung merah terisi.
#    - Masuk ke detail karakter itu, klik hati (batalkan/aktifkan), BACK ->
#      hati di daftar langsung sesuai, tanpa klik ulang.
#    - Filter Favorit + Dasbor "Karakter Favorit" ikut berubah.
#    - Hal yang sama untuk 1 pemeran (daftar + detail Pemeran, tab Favorit).
```

## 8. Verifikasi push

- Head commit kode: `4d20cb903c20eece77f2015569d9ecea503862f9` — "PFL v1.8.9: perbaikan bug favorit karakter (hati kosong setelah BACK)", 14 Des 2026 02:14 UTC (commit terakhir dari 11 file kode; file laporan ini di-push sesudahnya sebagai commit berikutnya). Push via GitHub Contents API per-file (hanya file v1.8.9 — TIDAK memakai push seluruh direktori supaya tidak menyentuh file lain dan tidak mengunggah file lokal seperti `cover-8-tmdb.zip` / `cover-files/` / `dist/` / `data/` / `.env`).
- File baru (3): `V189_REPORT.md`, `apps/web/src/lib/favorites.ts`, `apps/web/src/__tests__/v189-favorite-back.test.tsx`.
- File diubah (9): `CHANGELOG.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/web/src/lib/changelog.ts`, `apps/web/src/pages/CharacterDetail.tsx`, `apps/web/src/pages/Characters.tsx`, `apps/web/src/pages/PersonDetail.tsx`, `apps/web/src/pages/Persons.tsx`.
