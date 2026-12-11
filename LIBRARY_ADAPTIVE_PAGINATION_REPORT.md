# PFL v1.7.5 — Library Pagination Adaptif — Laporan

**Versi:** 1.7.5 (dari 1.7.4) · **Head remote sebelum push:** `511cfd39b` (v1.7.4 + perbaikan nama Winwin)
**Tanggal:** 11 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

Keluhan user (10–11 Des 2026): Library masih infinite scroll (v1.7.2) —
semua karya tampil berurutan saat scroll, tidak ada nomor halaman, dan
grid tidak terisi rapi. Yang diminta user (dikonfirmasi 11 Des 2026):
pagination + nomor halaman tetap ada, ukuran halaman menyesuaikan ukuran
kartu supaya grid halaman penuh selalu penuh tanpa slot kosong, dan
halaman terakhir boleh menampilkan sisa (137 karya tidak habis dibagi).
v1.7.5 mengganti infinite scroll dengan pagination adaptif.

## Yang dibangun

### Pagination adaptif (`apps/web/src/pages/Library.tsx`)

- `useInfiniteQuery` diganti `useQuery` biasa (TanStack Query v5) dengan
  `placeholderData: keepPreviousData` — satu halaman di-fetch per query;
  halaman lama tetap tampil saat pindah halaman (tanpa spinner layar
  penuh). Dihapus: sentinel tak terlihat + `IntersectionObserver`,
  tombol "Muat lagi", teks "Semua karya sudah ditampilkan.", dan state
  `loadMore`/`loadMoreError`.
- **Cara hitung page size (grid):** kolom = jumlah track grid yang
  benar-benar ter-render, diukur dari elemen grid lewat
  `getComputedStyle(gridTemplateColumns)` (browser mengembalikan track
  hasil auto-fill, mis. `"320px 320px 320px"` → 3 kolom) + `ResizeObserver`
  untuk perubahan lebar wadah (resize jendela). Callback ref mengukur
  ulang saat grid tampil (termasuk setelah data selesai dimuat) dan saat
  density berubah (template grid berubah tanpa lebar wadah ikut berubah).
  Fallback saat lebar tidak bisa diukur (jsdom di test): hitungan
  `densityStepColumns(density, lebar)` dengan lebar konten default
  1616px (desktop 1920). **pageSize grid = kolom × 3 baris** (baris
  per halaman tetap 3, keputusan user).
- **Contoh hasil hitungan:** kartu paling besar di jendela sempit
  (3 kolom) → 3 × 3 = **9 per halaman**; desktop 1920 density 0
  (4 kolom) → **12 per halaman**; density 5 (9 kolom) → **27 per
  halaman**. Kartu dikecilkan → kolom bertambah → isi halaman ikut
  bertambah, jadi grid halaman penuh selalu penuh tanpa slot kosong.
- **Tampilan list** juga berpaginasi (tanpa infinite scroll) dengan
  ukuran halaman tetap **12 baris** (baris list ringkas; 12 baris =
  panjang scroll yang wajar; tidak ikut density).
- **Reset ke halaman 1** saat filter/sort/pencarian/tab, ukuran halaman,
  atau tampilan berubah. **Jepit halaman** ke halaman terakhir kalau
  total menyusut saat halaman ini masih tampil (effect terpisah dari
  reset supaya tidak saling berebut).
- **UI pagination:** nomor halaman (dipadatkan dengan "…" kalau > 7
  halaman: 1, 2, sekitar halaman aktif, 2 terakhir) + tombol
  Sebelumnya/Berikutnya (nonaktif di ujung, `aria-current="page"` di
  halaman aktif) + hitungan rentang "Menampilkan X–Y dari Z karya" +
  spinner kecil saat halaman sedang dimuat. Kontrol nomor hanya tampil
  kalau total halaman > 1. Error pindah halaman tidak menghapus daftar
  yang sudah tampil — pesannya tampil di footer dengan tombol coba lagi.
- **Tidak diubah:** tab kategori + hitungannya, semua filter (tipe /
  status / tag / genre / rating / tahun), sort, pencarian, density
  slider + Ctrl+scroll, toggle grid/list. **Semantik pagination API
  tidak diubah** — tidak ada endpoint baru, tidak ada migrasi, tidak
  ada perubahan data (limit maks yang dipakai grid 27 < batas API 100).

### Versi

- `package.json` + `README.md` + `apps/web/src/lib/changelog.ts` +
  `CHANGELOG.md`: 1.7.4 → 1.7.5.
- Koreksi fakta di entri changelog lama (file yang sama disentuh):
  batasan v1.7.4 diperbarui — deploy homelab + bulk apply 141 tautan
  selesai 11 Des 2026; batasan v1.7.3 diperbarui — bulk apply 23
  portrait selesai di homelab 11 Des 2026 (23 applied, 0 gagal).

## Verifikasi

- Typecheck API + web bersih.
- Test API **351 lolos** (27 file; tidak berubah — API tidak disentuh).
- Test web **210 lolos** (26 file; baseline 207 + 6 baru − 3 lama
  infinite scroll), `library.test.tsx` 25/25:
  - `pindah halaman dengan tombol nomor menampilkan karya halaman itu`
    — 25 karya: halaman 1 (1–12) → 2 (13–24) → 3 (25 saja,
    "Menampilkan 25–25 dari 25 karya"), fetch `page=2&limit=12` dan
    `page=3&limit=12` teramati.
  - `tombol Sebelumnya/Berikutnya nonaktif di ujung + aria-current di
    halaman aktif`.
  - `filter berubah me-reset ke halaman 1` — dari halaman 2 ke tab
    Manga: kembali ke "Menampilkan 1–5 dari 5 karya", kontrol nomor
    hilang (1 halaman).
  - `geser density ke 5 mengubah page size jadi 27 dan reset ke halaman
    1` — 25 karya muat di satu halaman ("Menampilkan 1–25 dari 25
    karya"), fetch `limit=27&page=1` teramati.
  - `list view berpaginasi dengan page size 12 tetap (tidak ikut
    density)` — pindah halaman di list memakai limit=12; geser density
    di list tidak memicu fetch limit=27.
  - `tidak ada request page=2 saat hanya 1 halaman` — 2 karya: tidak
    ada tombol nomor, tidak ada request `page=2`.
  - Dua assert lama yang menyebut "Menampilkan X dari Y karya"
    diperbarui ke format rentang baru ("Menampilkan 1–2 dari 2 karya").
  - Catatan test: karena `placeholderData`, hitungan rentang berubah
    begitu state page berubah sementara item lama masih tampil — test
    menunggu ITEM halaman baru (bukan hitungannya) sebagai sinyal data
    baru tiba.
- Prettier bersih.
- Build privat bersih (675 kB JS) + publik bersih (475 kB JS).
- Grep bundle publik = 0 untuk `cast/fetch`, `cast/confirm`,
  `Ambil Pemeran`, `cast-admin`, `sync/arsip`, `arsip-sync`, `Pembaruan`,
  `pending-count`, `Tambah pemeran`, `cast/manual`, `/api/sync`,
  `Terapkan Semua`, `apply-all`. String `1.7.5` ada 2× (versi, wajar);
  "Muat lagi" 1× dari teks changelog (v1.7.2 + v1.7.5, konten publik),
  bukan label UI — tidak ada lagi tombol "Muat lagi" di Library.
- Smoke test live `~/workspace/smoke-pfl-v175/smoke.mts` (DB segar +
  seed 11 karya + 14 karya baru via API, server API HTTP asli):
  **22/22 lolos** — limit=27: 25 item di 1 halaman, limit tidak
  di-clamp; limit=9: 9 + 9 + 7, halaman disjoin, 25 id unik,
  totalPages 3; limit=12: 12 + 12 + 1, disjoin; filter `type=novel` +
  limit=9 konsisten; page=99 + limit=27 → 200 + items kosong + total
  tetap 25.

## Yang BELUM terverifikasi (langkah berikut, bukan bagian tugas ini)

1. **Deploy homelab** — perlu prompt Gemini di bawah.
2. **Cek visual live** Library di berbagai density dan lebar jendela
   (butuh browser + 137 karya di homelab; di VM hanya dibuktikan lewat
   unit test + smoke API + fallback hitungan).
3. Perilaku pengukuran kolom di browser lama tanpa ResizeObserver —
   fallback hitungan density yang dipakai, tapi belum dites di browser
   seperti itu.

## Catatan / tradeoff yang disadari

- Saat pertama mount di jendela sempit, ukuran halaman awal memakai
  hitungan default (4 kolom, density 0) lalu dikoreksi sekali setelah
  grid terukur — jadi ada satu fetch tambahan di awal pada jendela
  sempit. Di desktop 1920 tidak terjadi (hitungan awal sudah benar).
- Halaman terakhir tetap bisa punya slot kosong kalau sisa item tidak
  habis dibagi page size (mis. 137 karya) — ini sudah diterima user,
  tidak diakali.

## Prompt deploy (Gemini, homelab)

```
Deploy PFL v1.7.5 ke homelab (private, Tailscale only).

1. Backup dulu: cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261211-v175 (jangan timpa backup lama)
2. Masuk ke repo ~/apps/PersonalFandomLibrary, jalankan: git checkout -- docker/web.Dockerfile
3. git pull --ff-only origin main — head target 6522150a06dd1cede75ed3e620b5884a676258ea. Kalau head beda, berhenti dan laporkan.
4. sg docker -c "docker compose up --build -d" (pakai sg docker karena sesi shell butuh grup docker; kalau masih permission denied, jalankan "newgrp docker" lalu ulangi perintah di shell itu — JANGAN sudo tanpa konfirmasi user)
5. docker compose ps (pfl-api + pfl-web Up healthy)
6. Verifikasi dan laporkan:
   - curl http://localhost:3001/api/health
   - footer web menampilkan 1.7.5
   - migrasi tetap 18 total (v1.7.5 TIDAK membawa migrasi baru)
   - .env dan docker-compose.yml tidak diubah
   - halaman Library: nomor halaman tampil (bukan infinite scroll), tidak ada tombol "Muat lagi", hitungan "Menampilkan 1–9 dari 137 karya" di halaman 1 (atau 1–12, tergantung lebar jendela — yang penting grid halaman penuh, tanpa slot kosong), klik halaman 2 menampilkan karya berikutnya, geser density mengubah jumlah karya per halaman dan kembali ke halaman 1
7. Kalau ada error, jangan ubah apa pun lagi — laporkan errornya.
```
