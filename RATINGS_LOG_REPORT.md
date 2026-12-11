# PFL v1.7.6 — Multi-sumber rating + menu Log + watchlist link-only + link Arsip & kesehatan link

Tanggal: 11 Desember 2026
Versi: 1.7.5 → **1.7.6**
Head kode (45 file): `5ed57125427a2bd66a523c48e78a7bfd9d8f05ee` (laporan ini satu commit di atasnya)
Migrasi baru: `0019_ratings_log_links.sql` (total 19)

## Ringkasan

Empat hal dalam satu rilis, sesuai persetujuan + klarifikasi user 11 Des 2026:

1. **Rating multi-sumber** di halaman karya (privat): personal bintang 1–5 yang bisa diedit, rating eksternal otomatis read-only (TMDB/AniList/MyAnimeList/MangaDex), rating eksternal manual yang bisa edit/hapus (Netflix/WeTV/MyDramaList/Webtoon/lainnya), dan **Log rating** per karya di bawahnya.
2. **Menu Log** di sidebar (privat): log perubahan sistem secara keseluruhan — history edit + penambahan + penghapusan + rilis (fitur/perbaikan/bug), kronologis, detail lengkap per entri. Bukan log rating.
3. **Form Daftar pantauan (watchlist) link-only** di halaman Pembaruan.
4. **Link baca Arsip + kesehatan link**: link Arsip ikut tersinkron (Refresh yang sudah ada + hasil resolve), link mati ditandai jelas, 403/bot-check ditandai "tidak bisa dicek" bukan mati.

## 1. Rating multi-sumber

### Rating personal

- Bintang 1–5 di bagian Rating halaman karya, klik untuk menilai, tombol "Hapus rating" untuk mengosongkan. Tampil juga sebagai `x/5 (y/100)`.
- Disimpan sebagai `works.rating` 0–100 (**bintang × 20**) lewat `PATCH /api/works/:id` yang sudah ada — satu sumber kebenaran dengan rating Arsip (0–5 × 20 lewat Refresh, proposal review-gated, rating 0 tidak menimpa — mekanismenya tidak diubah, hanya ditambah pencatatan riwayat saat apply).
- Rating yang sudah terisi (mis. One Piece 100) tidak berubah.

### Rating eksternal otomatis (read-only)

| Sumber              | Cara ambil                                                                                                                    | Skala | Syarat                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| TMDB                | `vote_average` dari `/tv/{id}` atau `/movie/{id}`; judul dicari dari nama karya (kecocokan ≥85, pola cast) bila belum tertaut | 0–10  | `TMDB_API_KEY` — **tanpa key hasilnya "tidak tersedia", bukan error** (pola 503 yang sudah ada dipertahankan di endpoint lain) |
| AniList             | `averageScore` GraphQL (adapter yang sudah ada, query ditambah field ini)                                                     | 0–100 | link/watchlist AniList tertaut                                                                                                 |
| MyAnimeList (Jikan) | `score` dari adapter Jikan yang sudah ada                                                                                     | 0–10  | link/watchlist Jikan tertaut                                                                                                   |
| MangaDex            | `rating.average` dari endpoint `statistics/manga/{id}`                                                                        | 0–10  | link/watchlist MangaDex tertaut                                                                                                |

- Target per sumber dikumpulkan dari **watchlist + link baca yang sudah tertaut** (`external_references` yang URL-nya dikenali: mangadex.org/title, myanimelist.net, anilist.co, themoviedb.org). TMDB untuk film/serial/anime dicari dari judul bila belum tertaut; untuk komik/novel dilaporkan tidak berlaku.
- Tombol **"Refresh rating otomatis"** per karya (`POST /api/works/:id/ratings/refresh`) melaporkan hasil per sumber: diperbarui / tidak berubah / sumber belum punya rating / tidak tersedia (TMDB tanpa key) / belum ada link tertaut / error. Satu sumber gagal tidak menggagalkan sumber lain.
- Baris otomatis **read-only**: `PATCH`/`DELETE` endpoint manual atas baris `manual=0` dijawab **403**; hanya berubah lewat fetch ulang. Fetch yang nilainya sama hanya memperbarui `fetched_at`, **tanpa** baris riwayat.
- Tampil sebagai daftar: sumber, nilai/skala, badge Otomatis, link sumber, waktu update.

### Rating eksternal manual (boleh edit/hapus)

- Sumber: **Netflix, WeTV, MyDramaList, Webtoon, Lainnya** — tidak ada API publik / ke-block Cloudflare dari homelab.
- **Netflix khusus (keputusan user): tidak ada koneksi/integrasi ke Netflix sama sekali** — tidak ada API, tidak ada scraping. Rating drama di Netflix dicari user (search), lalu diketik manual lewat form (sumber, nilai, skala, **URL sumber wajib** sebagai bukti sumber terpercaya). Sama persis jalur manual WeTV/MyDramaList/Webtoon.
- Form manual menolak sumber otomatis (400, diarahkan ke tombol refresh), nilai > skala (400), dan duplikat sumber+URL yang sama (409). Edit inline + hapus konfirmasi dua langkah.
- Endpoint: `POST /api/works/:id/ratings/manual`, `PATCH|DELETE /api/works/:id/ratings/manual/:ratingId`, `GET /api/works/:id/ratings`, `GET /api/works/:id/ratings/history`. Semua privat: mutasi 404 di mode publik oleh guard global; GET menolak sendiri di mode publik (prefix `/api/works` lolos guard publik).

### Log rating per karya

- Tabel `rating_history`: tiap perubahan nilai (personal maupun eksternal) menulis satu baris — jenis, sumber, nilai lama → baru (dalam skalanya), aktor, waktu.
- Aktor: `pengguna` (edit bintang/form manual), `Arsip Refresh` (apply proposal rating), `fetch` (refresh otomatis).
- **Fetch yang nilainya tidak berubah tidak menulis log.** Edit personal nilai sama juga tidak.
- Tampil di bawah bagian Rating sebagai "Log rating". Log rating **hanya** di halaman karya, tidak masuk menu Log.

### Skema tabel baru (migrasi 0019)

```sql
CREATE TABLE work_external_ratings (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  source TEXT NOT NULL,          -- tmdb|anilist|jikan|mangadex|netflix|wetv|mydramalist|webtoon|lainnya
  value REAL NOT NULL,           -- nilai dalam skala `scale`
  scale REAL NOT NULL,           -- mis. 10 atau 100
  url TEXT NOT NULL,             -- tautan sumber (wajib)
  manual INTEGER NOT NULL DEFAULT 0,  -- 0 otomatis read-only, 1 manual
  fetched_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (work_id, source, url)
);

CREATE TABLE rating_history (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,            -- personal|external
  source TEXT,                   -- NULL untuk personal
  old_value REAL,                -- NULL = sebelumnya kosong
  new_value REAL,                -- NULL = dihapus
  scale REAL,
  actor TEXT NOT NULL DEFAULT 'pengguna',
  created_at INTEGER NOT NULL
);

ALTER TABLE arsip_sync_proposals ADD COLUMN link_health TEXT;  -- JSON kesehatan link saat Refresh
```

Tidak ada perubahan pada tabel/kolom lain; data lama tidak tersentuh.

## 2. Menu Log (log perubahan sistem)

- Item **"Log"** di sidebar seksi Sistem (privat saja; rute `/log` hanya di router privat, tidak ada di build publik — terverifikasi grep bundle + test buildModes).
- Isi: **history edit + penambahan + penghapusan** karya/karakter/entitas lain dari Activity Log yang sudah ada, disisipi **milestone rilis** (fitur/perbaikan/bug per versi) dari changelog yang sudah ada. Tidak ada sistem log kedua. Kronologis terbaru dulu, paginasi activity 20/halaman, milestone yang tanggalnya dalam rentang halaman disisipkan kronologis (tanggal changelog diperlakukan tengah hari).
- Filter: **jenis** (Semua / Penambahan / Edit / Penghapusan / Rilis) + **tipe entitas**. Filter Rilis menampilkan semua milestone. Klasifikasi per butir changelog (fitur vs perbaikan vs bug per baris) tidak dilakukan karena data changelog tidak menyimpan jenis per butir — milestone tampil sebagai satu entri rilis berisi daftar perubahannya.
- **Format tiap entri** (detail lengkap, bukan satu baris):
  - Badge jenis (Penambahan/Edit/Penghapusan/Rilis), tipe entitas + judul entitas, tautan "buka" ke halaman entitas (kecuali yang sudah dihapus).
  - Waktu lengkap + **siapa yang mengubah** (aktor) + nama aksi mentah.
  - Daftar **field yang diubah: nilai lama → nilai baru** per field (nilai panjang dipotong 300 karakter di server).
  - Entri rilis: versi + tanggal + daftar perubahan changelog.
  - Entri lama (sebelum detail old/new dicatat) tetap tampil dengan ringkasan yang tersedia + aktor subsistemnya (Arsip Refresh/Pembaruan/Import).

### Apa saja yang tercatat di Log

Baru di v1.7.6 — penambahan/edit/penghapusan dengan detail `{actor, title, changes:[{field, old, new}]}` di kolom `detail` JSON Activity Log yang sudah ada (tanpa migrasi untuk activity log):

- **Karya, karakter** (termasuk ganti foto), **universe, lokasi, organisasi, event, catatan, teori, diskusi, wiki, koleksi** (tambah) — lewat route CRUD masing-masing. Edit yang tidak mengubah apa pun tidak ditulis.
- Perubahan rating manual + refresh rating otomatis yang mengubah nilai (sebagai edit karya, aktor `pengguna`/`fetch`); tambah/hapus link baca.
- Yang sudah tercatat sebelumnya tetap tampil: apply Refresh Arsip, apply Pembaruan, import, lampiran, cast (konfirmasi/manual/hapus), media sosial orang, aksi PELY.

Sengaja **tidak** dilog ke Activity Log: kemajuan baca (reading_progress — terlalu bising, sudah punya `progress_history` sendiri) dan log rating (punya tabel + tampilan sendiri per karya). Aktor edit UI = `pengguna`; subsistem otomatis menyebut namanya (`Arsip Refresh`, `Pembaruan`, `fetch`, `PELY`).

## 3. Form watchlist link-only

- Form Daftar pantauan sekarang **satu input link** + tombol "Kenali link" (fallback) + "Tambah pantauan". Dropdown Karya/Sumber/External ID **disembunyikan** di balik toggle **"isi manual"** (jalur manual tetap ada untuk link tak dikenali, lengkap dengan bantuan format External ID per sumber).
- **Resolve otomatis dengan debounce ~500 ms** setelah link berhenti berubah (tanpa klik), juga saat Enter. Tombol "Kenali link" memaksa resolve ulang.
- Karya yang cocok tampil read-only **"Karya terpilih: …"**; ringkasan snapshot (judul/status/chapter) tampil seperti sebelumnya; tanpa match → tawaran "Buat karya baru dari link ini" (tidak berubah). `?work=` dari tombol Pantau tetap mengisi karya terpilih awal; match resolve menang.
- Resolve tetap jalan untuk semua sumber yang didukung (MangaDex/Jikan/AniList/Shinigami/Komiku/MyDramaList) — tidak ada perubahan API resolve selain tambahan `arsipLinks` + `linkHealth` (di bawah).

## 4. Link baca Arsip + kesehatan link

### Sinkronisasi link Arsip

- **Refresh Arsip**: mekanisme yang sudah ada (v1.6.2) sudah menyinkronkan `comic_sources` Arsip jadi `external_references` sebagai proposal review-gated — termasuk proposal yang hanya membawa link baru. Tidak diubah; link user tidak pernah ditimpa/dihapus.
- **Resolve watchlist**: kalau karya yang cocok sudah tertaut ke Arsip (`arsip_sync_links`), hasil resolve kini membawa **`arsipLinks`** (source_url utama + `comic_sources`, query terarah ke Supabase, best-effort — Supabase belum dikonfigurasi/gagal = `null`, resolve tidak gagal). UI menampilkan daftarnya + tombol **"Tambah link Arsip ke karya"** (idempoten per URL di server: yang sudah ada tidak diduplikat).
- **Bagian "Link baca" baru di halaman karya** (privat): daftar link baca karya, tambah manual (label+URL), hapus konfirmasi dua langkah. Endpoint `GET|POST /api/works/:id/references`, `DELETE /api/works/:id/references/:refId` (privat; POST idempoten per URL).

### Kesehatan link

- Lib `link-health`: HEAD dulu, server yang menolak HEAD (405/501) atau menjawab 403 diulang dengan GET; timeout 8 detik (4–5 detik di Refresh/resolve); redirect diikuti; body tidak dibaca.
- Klasifikasi (keputusan user):
  - **Hidup**: jawaban akhir 2xx/3xx.
  - **Link mati**: kegagalan jelas saja — HTTP 404/410, HTTP 5xx, DNS gagal, koneksi ditolak/reset, timeout. Ditandai "Link mati — <alasan>".
  - **Tidak bisa dicek**: HTTP 401/403/429 (kemungkinan login/**bot-check/Cloudflare** — Komiku/MangaDex dari jaringan tertentu) atau status tidak konklusif lain. **403 tidak pernah ditandai mati.**
- Dicek di tiga tempat: **Refresh Arsip** (link proposal, disimpan di kolom `link_health`, tampil sebagai badge di kartu proposal; dibatasi **60 URL per refresh**, konkurensi 6, timeout 4 detik — sisanya tampil belum dicek, Refresh tidak pernah gagal karenanya), **resolve watchlist** (link yang ditempel + link Arsip, badge di hasil resolve), dan tombol **"Cek link"** di bagian Link baca (`POST /api/links/check`, maks 20 URL, privat).

## File yang diubah (45 file kode/test + laporan ini)

API: `drizzle/0019_ratings_log_links.sql` (baru), `db/schema.ts`, `lib/ratings.ts` (baru), `lib/link-health.ts` (baru), `lib/activity.ts` (diff + `logEntityChange`), `lib/sources.ts` (rating Jikan/AniList di snapshot), `lib/tmdb.ts` (`fetchTmdbRating`), `lib/arsip-supabase.ts` (`fetchArsipComicLinks`), `routes/ratings.ts` (baru), `routes/links.ts` (baru), `routes/index.ts`, `routes/works.ts` (riwayat rating personal + log edit + endpoint references), `routes/arsip-sync.ts` (riwayat rating apply + kesehatan link Refresh), `routes/updates.ts` (resolve `arsipLinks`+`linkHealth`), `routes/characters.ts`, `routes/notes.ts`, `routes/theories.ts`, `routes/discussions.ts`, `routes/wiki.ts`, `routes/collections.ts`, `routes/story.ts` (log edit), `__tests__/ratings.test.ts` (baru), `__tests__/link-health.test.ts` (baru).

Web: `lib/ratings.ts` (baru), `lib/references.ts` (baru), `lib/updates.ts`, `lib/arsip-sync.ts`, `lib/settings.ts`, `lib/changelog.ts`, `components/RatingsPanel.tsx` (baru), `components/WorkLinksSection.tsx` (baru), `components/Layout.tsx` (nav Log), `pages/Log.tsx` (baru), `pages/WorkDetail.tsx` (prop rating/link), `pages/Updates.tsx` (form link-only), `pages/SyncArsip.tsx` (badge kesehatan link), `pages/Activity.tsx`, `router.tsx` (rute `/log` + panel privat), `__tests__/ratings.test.tsx` (baru), `__tests__/log.test.tsx` (baru), `__tests__/updates.test.tsx`, `__tests__/buildModes.test.tsx`.

Root: `package.json` (1.7.6), `README.md`, `CHANGELOG.md` (+ koreksi baris Batasan v1.7.5 yang basi — deploy + cek visual sudah selesai 11 Des).

Tidak disentuh: `.env`, file docker-compose, data. Tidak deploy ke homelab.

## Hasil verifikasi

- **Typecheck** API + web bersih.
- **Test API: 372 lolos** (29 file; +21 baru: rating personal ×20 + riwayat hanya saat berubah, manual tambah/edit/hapus/duplikat 409/sumber otomatis 400, refresh MangaDex/Jikan/AniList terisi + unchanged tanpa riwayat + berubah dengan riwayat, otomatis read-only 403, TMDB unavailable tanpa key, references idempoten, log edit karya/karakter dengan detail old→new + no-op tidak menulis, mode publik 404, klasifikasi kesehatan link termasuk 403 = tidak bisa dicek, resolve membawa link Arsip + kesehatan).
- **Test web: 220 lolos** (28 file; +10 baru: panel rating bintang/manual/log, cek link mati vs tidak bisa dicek, halaman Log detail + filter, form link-only tersembunyi/manual toggle, resolve link Arsip + badge kesehatan; test resolve lama disesuaikan ke perilaku link-only).
- **Build** private (700 kB) + public (478 kB) bersih. **Grep bundle publik**: endpoint privat baru (`ratings/refresh`, `ratings/manual`, `ratings/history`, `links/check`) = **0**; label UI privat baru = 0 di luar teks changelog (hit "Cek link"/"isi manual"/"Log rating"/"Link baca"/"Link mati" semuanya dari teks changelog v1.7.6 yang memang tampil di halaman Log Update publik).
- **Smoke test** (`~/workspace/smoke-pfl-v176/smoke.mts`, DB segar + seed, HTTP asli): **18/18 lolos** — migrasi 0019, rating personal 100 + riwayat tepat 1, manual Netflix tambah/edit/hapus, sumber otomatis ditolak 400, refresh TMDB unavailable + lain no-target, link baca idempoten, cek link lokal hidup/mati, edit karya tercatat di Activity Log.

## Batasan / catatan jujur

- Rating TMDB butuh `TMDB_API_KEY` (belum diatur) — tampil "tidak tersedia", bukan error. AniList/Jikan/MangaDex hanya terisi untuk karya yang punya link/watchlist sumber itu tertaut.
- Resolve hanya mengisi link Arsip untuk karya yang **sudah tertaut** ke Arsip (lewat Refresh/sync sebelumnya); karya yang belum tertaut mendapat linknya lewat Refresh seperti biasa.
- Cek kesehatan link saat Refresh dibatasi 60 URL; link di luar batas tampil belum dicek sampai Refresh berikutnya atau dicek manual di halaman karya.
- Deploy homelab + cek visual belum dilakukan (prompt di bawah).

## Prompt deploy Gemini

Target head: commit laporan ini (satu commit di atas head kode `5ed57125427a2bd66a523c48e78a7bfd9d8f05ee`). Salin prompt berikut; ganti `<HEAD>` dengan head final yang dilaporkan Luna.

```text
Deploy PFL v1.7.6 ke homelab. Ikuti langkah ini persis, berhenti dan lapor kalau ada yang tidak sesuai:

1. Backup data dulu:
   cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261211-v176
   (jangan timpa backup lama; kalau folder itu sudah ada, berhenti dan lapor)

2. Masuk repo dan tarik kode terbaru:
   cd ~/apps/PersonalFandomLibrary
   git checkout -- docker/web.Dockerfile
   git pull --ff-only origin main
   git rev-parse HEAD
   HEAD harus <HEAD>. Kalau beda, berhenti dan lapor (jangan force, jangan reset).

3. Build + jalankan ulang (sesi SSH mungkin butuh grup docker):
   sg docker -c "docker compose up --build -d"
   (kalau sg docker gagal, coba newgrp docker lalu docker compose up --build -d; jangan sudo tanpa konfirmasi)

4. Verifikasi:
   - sg docker -c "docker compose ps" → pfl-api healthy, pfl-web Up
   - health endpoint API menjawab ok
   - footer sidebar web menampilkan "PFL v1.7.6"
   - migrasi baru ter-apply: log API menunjukkan 0019_ratings_log_links.sql (total 19 migrasi)
   - .env dan docker-compose.yml tidak berubah (git status bersih selain file lokal yang memang tidak ter-track)
   - buka satu halaman karya: bagian Rating (bintang personal + tombol Refresh rating otomatis + Tambah rating manual + Log rating) dan bagian Link baca tampil; beri bintang lalu cek Log rating bertambah
   - menu Log di sidebar tampil: entri edit/penambahan + milestone PFL v1.7.6 terlihat, filter jenis jalan
   - halaman Pembaruan: form watchlist hanya input link (field manual di balik "isi manual"); tempel satu link judul dan pastikan karya cocok terpilih otomatis
   - rating personal lama tetap (mis. One Piece tetap 100/100)

5. Lapor hasil tiap langkah. Jangan ubah .env, docker-compose.yml, atau data. Jangan seed data demo.
```
