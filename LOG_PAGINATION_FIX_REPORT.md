# PFL v1.7.7 — Perbaikan Pagination Menu Log + Judul Entri Lama

Patch kecil di atas v1.7.6 (head sebelumnya
`31d94ef56e20fd2e41b92e57a58321d36a4834c2`, sudah ter-deploy di
homelab). Head kode v1.7.7:
`58ef53620845e24801739d22e428282582c98dca` (9 commit per-file;
laporan ini satu commit di atasnya). Tanpa migrasi, tanpa perubahan
data, tanpa menyentuh `.env`/docker-compose. Belum di-deploy —
deploy dilakukan user lewat Gemini (prompt di bawah).

## Bug yang diperbaiki

Saat verifikasi live v1.7.6, label pagination halaman Log
(`/log`, privat) tidak mengikuti filter: filter Jenis = Edit atau
Penghapusan yang hasilnya kosong tetap menampilkan
"Halaman 1 dari 17".

### Akar masalah

Filter jenis diterapkan **di client saja**: `Log.tsx` mengambil
satu halaman activity (20 item, hanya terfilter `entityType` oleh
API) lalu menyaringnya dengan `entryKind()` di browser. Sementara
`totalPages` berasal dari API yang tidak tahu filter jenis sama
sekali. Akibatnya:

1. Hasil filter kosong di halaman 1 tetap menampilkan total
   halaman tanpa filter ("Halaman 1 dari 17").
2. Lebih dalam: entri jenis terpilih yang berada di halaman lain
   tidak pernah kelihatan — filter hanya mencari di 20 item
   halaman saat ini, dan halaman bisa tampak kosong padahal
   entri jenis itu ada di halaman berikutnya.

### Perbaikan

Filter jenis dipindah ke server:

- `GET /api/activity` menerima parameter baru
  `?kind=penambahan|edit|penghapusan` (nilai lain → 400).
  Klasifikasinya diterjemahkan ke kondisi SQL yang **sama persis**
  dengan `entryKind()` di web (badge jenis di UI dihitung dari
  action yang sama):
  - penambahan: `create`, `*_add`, `*.create`, `import`,
    `cast_confirm`, `arsip_refresh_apply` dengan
    `detail.kind = 'add'`;
  - penghapusan: `delete`, `*_delete`, `*.delete`;
  - edit: semua action lain (`update`, `update_apply`,
    `arsip_refresh_apply` kind selain `add`, action tak dikenal).
  Akhiran action dicek dengan `substr(action, -N)` (setara
  `endsWith`, tanpa jebakan wildcard/case `LIKE`);
  `json_extract(detail, '$.kind')` dibungkus `coalesce` supaya
  detail NULL tidak membuat baris hilang dari filter edit.
  `total`/`totalPages` kini dihitung dari hasil terfilter
  (termasuk gabungan dengan `entityType`/`action` yang sudah ada).
- Web (`Log.tsx` + `lib/settings.ts`): `kind` dikirim ke API dan
  masuk query key; filter client dihapus. Perilaku lain tidak
  berubah: ganti filter tetap reset ke halaman 1 (sudah begitu),
  milestone rilis tetap disisipkan hanya tanpa filter, hasil
  kosong → `totalPages` 0 → pagination tidak ditampilkan
  (bukan label lama).

## Item kedua: judul entri Log lama

Entri sebelum v1.7.6 (mis. `cast_manual_add` penambahan cast
manual) tidak menyimpan judul di `detail`, jadi tampil hanya
label generik "Karya" + link "buka" + "Detail perubahan tidak
tercatat untuk entri lama ini."

Dikerjakan (mudah dan aman, read-only): API kini me-resolve judul
entitas saat baca untuk entri yang `detail.title`-nya kosong,
dari `entity_type` + `entity_id` ke tabel entitasnya
(karya/karakter/universe/lokasi/organisasi/event/catatan/teori/
diskusi/koleksi/wiki/orang — satu query batch per tipe per
halaman), dikirim sebagai `entityTitle`. Web memakainya sebagai
fallback judul. Entitas yang sudah terhapus → `entityTitle`
null, tampil seperti sebelumnya. Detail diff lama memang tidak
pernah disimpan dan tidak bisa dipulihkan — tidak dikarang;
tulisan "Detail perubahan tidak tercatat untuk entri lama ini."
tetap tampil untuk entri tanpa detail perubahan.

## File diubah (9 + laporan ini)

- `apps/api/src/routes/activity.ts` — parameter `kind` +
  kondisi SQL klasifikasi + resolve `entityTitle`.
- `apps/api/src/__tests__/activity.test.ts` — **baru**, 10 test:
  total/totalPages terfilter per jenis, hasil kosong
  total 0/totalPages 0, gabungan kind+entityType, kind invalid
  400, `arsip_refresh_apply` detail kosong tetap masuk edit,
  entityTitle ter-resolve / null bila judul sudah ada / null
  bila entitas hilang.
- `apps/web/src/lib/settings.ts` — `listActivity` parameter
  `kind`, `ActivityEntry.entityTitle`.
- `apps/web/src/pages/Log.tsx` — kirim `kind` ke server, hapus
  filter client, judul fallback `entityTitle`.
- `apps/web/src/__tests__/log.test.tsx` — mock meniru filter
  server; test baru: label pagination mengikuti filter (hasil
  kosong tidak menampilkan "Halaman 1 dari 17"), ganti filter
  reset ke halaman 1 (request `kind=penambahan&page=1`, label
  hilang saat hasil 1 halaman), judul entri lama tampil.
- `apps/web/src/lib/changelog.ts` + `CHANGELOG.md` — entri
  v1.7.7 (12 Des 2026), sinkron.
- `package.json` — versi 1.7.6 → 1.7.7.
- `README.md` — baris versi saat ini.

## Verifikasi

- Typecheck API + web: bersih.
- Test API: **382 lolos** (30 file; 372 lama + 10 baru).
- Test web: **222 lolos** (28 file; 220 lama + 2 baru).
- Build private: bersih, JS 701 kB (memuat UI Log, wajar).
- Build public: bersih, JS 479 kB. Grep bundle publik:
  `Filter jenis log` 0, `Belum ada entri log` 0,
  `Detail perubahan tidak tercatat` 0, `entityTitle` 0,
  `/api/activity` 0, `log-activity` 0, `cast_manual_add` 0.
  `Halaman 1 dari 17` 1× dan `menu Log` 1× hanya dari teks
  changelog v1.7.7 di halaman changelog publik (bukan UI privat);
  `1.7.7` 1× string versi. Menu Log tetap private-only.
- Smoke live (`~/workspace/smoke-pfl-v177/smoke.mts`, server HTTP
  asli 127.0.0.1:3109, DB segar + seed): **13/13 lolos** —
  buat karya muncul di `kind=penambahan`, edit muncul di
  `kind=edit` dengan detail lama→baru, entri lama
  `cast_manual_add` entityTitle ter-resolve, `kind=penghapusan`
  kosong total 0/totalPages 0, `limit=1` totalPages = total
  terfilter, hapus karya → penghapusan total 1, kind invalid 400.
- Push terverifikasi via GitHub API: head kode
  `58ef53620845e24801739d22e428282582c98dca`, isi remote
  `activity.ts` memuat `kindCondition`/`entityTitle`,
  `package.json` versi 1.7.7.

Catatan jujur: cek visual halaman Log setelah deploy (filter
Edit/Penghapusan + label pagination + judul entri cast lama)
menunggu deploy homelab oleh user/Gemini.

## Prompt deploy Gemini

```text
Deploy PFL v1.7.7 ke homelab. Ikuti langkah ini persis, berhenti dan lapor kalau ada yang tidak sesuai:

1. Backup data dulu:
   cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261212-v177
   (jangan timpa backup lama; kalau folder itu sudah ada, berhenti dan lapor)

2. Masuk repo dan tarik kode terbaru:
   cd ~/apps/PersonalFandomLibrary
   git checkout -- docker/web.Dockerfile
   git pull --ff-only origin main
   git rev-parse HEAD
   HEAD harus commit laporan LOG_PAGINATION_FIX_REPORT.md, tepat satu commit di atas head kode 58ef53620845e24801739d22e428282582c98dca (cek dengan git log --oneline -2). Kalau beda, berhenti dan lapor (jangan force, jangan reset).

3. Build + jalankan ulang (sesi SSH mungkin butuh grup docker):
   sg docker -c "docker compose up --build -d"
   (kalau sg docker gagal, coba newgrp docker lalu docker compose up --build -d; jangan sudo tanpa konfirmasi)

4. Verifikasi:
   - sg docker -c "docker compose ps" → pfl-api healthy, pfl-web Up
   - health endpoint API menjawab ok
   - footer sidebar web menampilkan "PFL v1.7.7"
   - tidak ada migrasi baru (log API: 0 newly applied, 19 already applied)
   - .env dan docker-compose.yml tidak berubah (git status bersih selain file lokal yang memang tidak ter-track)
   - buka menu Log: filter Jenis = Penghapusan (dan Edit) — label pagination harus mengikuti hasil filter; kalau hasilnya kosong tampil "Belum ada entri log" TANPA label "Halaman 1 dari 17"; ganti filter kembali ke halaman 1
   - entri lama penambahan cast manual kini menampilkan judul karyanya (bukan hanya "Karya")
   - rating personal lama tetap (mis. One Piece tetap 100/100)

5. Lapor hasil tiap langkah. Jangan ubah .env, docker-compose.yml, atau data. Jangan seed data demo.
```
