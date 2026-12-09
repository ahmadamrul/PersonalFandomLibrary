# Sinkronisasi Chapter Arsip → PFL — Laporan (v1.5.0, 9 Des 2026)

Chapter baca Arsip Buku Gua sekarang bisa sinkron ke PFL — tanpa PFL
bergantung ke Supabase sama sekali.

## Aturan yang dipegang

- **PFL nol Supabase**: tidak ada kode, env, atau SDK Supabase di
  repo ini. Sync diinisiasi dari sisi Arsip (Flutter) saat HP di
  Tailscale; PFL hanya melayani dua endpoint kecil.
- **Chapter saja**: tidak ada sync judul, status, cover, label, atau
  sumber baca. Itu urusan import (`docs/IMPORT.md`) / edit manual.
- **Tidak ada UI web** untuk sync ini, dan tidak ada impor dari web ke
  route ini.

## Yang dibangun

### Migrasi `0012_arsip_chapter_sync.sql` + `schema.ts`

Tabel baru `arsip_sync_links`: `id` TEXT PK, `arsip_comic_id` TEXT
NOT NULL UNIQUE, `work_id` TEXT NOT NULL UNIQUE REFERENCES works(id)
ON DELETE CASCADE, `created_at`/`updated_at` INTEGER NOT NULL. Satu
work = satu komik Arsip, dua arah UNIQUE, jadi push dari Arsip selalu
mendarat di karya yang sama walau judul kirimannya berubah.

### Route baru `apps/api/src/routes/arsip-sync.ts` (daftar di `routes/index.ts`)

- `POST /api/sync/arsip/chapter` — body `{ arsipComicId?, title?,
  workId?, slug?, currentChapter: int >= 0, updatedAt? }` (ms epoch).
  Resolusi karya berurutan: `workId`/`slug` langsung → link
  `arsipComicId` yang tersimpan → judul ternormalisasi pakai
  `normalizeImportTitle` dari `routes/imports.ts` (tidak ada normalizer
  baru). Judul tak dikenal → 404 `NO_MATCH`, **karya tidak pernah
  dibuat**. Kalau `arsipComicId` dikasih dan karya ketemu tapi belum
  ter-link, link dibuat. Link yang bentrok (komik sudah ter-link ke
  karya lain, atau sebaliknya) → 409 `CONFLICT`.
  Last-write-wins: kalau `updatedAt` dikirim dan ≤
  `reading_progress.updatedAt` yang tersimpan → jawab
  `{ applied: false, reason: "stale" }` dan **tidak mengubah apa-apa**,
  termasuk link. `updatedAt` tersimpan adalah waktu kiriman (bukan jam
  server) supaya perbandingan lintas device bermakna. Saat diterapkan:
  upsert `reading_progress` (baru: status `reading`, kecuali karya
  `completed` → `completed`; sudah ada: status dipertahankan), set
  `currentChapter` + `updatedAt`, tulis satu baris `progress_history`
  kalau chapter berubah (pola yang sama seperti `progress.ts`).
  `works.latestChapter` **tidak disentuh** — itu chapter terbaru dari
  sumber, bukan progres pribadi. Sukses:
  `{ applied: true, workId, slug, title, currentChapter, arsipComicId }`.
- `GET /api/sync/arsip/chapters` — arah tarik PFL → Arsip: array semua
  work yang punya `reading_progress`, urut judul:
  `[{ workId, slug, title, arsipComicId (atau null), currentChapter,
  currentEpisode, updatedAt }]`.

### Auth/mode — tanpa guard baru

`/api/sync/*` sengaja **tidak** masuk `PUBLIC_GET_PREFIXES`
(`lib/mode-guard.ts`), jadi mode public 404 untuk GET dan POST, dan
mode privat ber-password butuh sesi (401 tanpa sesi). Diverifikasi
lewat test mode public di `arsip-sync.test.ts`, bukan asumsi.

### Dokumen

- `docs/ARSIP_SYNC.md` — kontrak lengkap buat sisi Arsip: base URL
  `http://100.74.101.44:5173`, login dulu `POST /api/auth/login`
  untuk cookie sesi, contoh payload push/pull, aturan match +
  last-write-wins, dan yang tidak dilakukan endpoint ini.
- `docs/API.md` — hitungan route 116 → **118**, + seksi "Sync chapter
  Arsip (baru)".
- Skema Arsip yang **terkonfirmasi** (laporan Langkah 1 Gemini Arsip,
  `cloud_sync_service.dart` + `app_database.dart`) sudah masuk ke
  kontrak — endpoint PFL tidak berubah karenanya: chapter di Arsip
  tersimpan sebagai `chapter_label` **STRING** di `reading_progresses`,
  waktu pembandingnya `client_updated_at`. Jadi sisi Arsip wajib parse
  `chapter_label` ke int sebelum kirim (`"Chapter 21"` → `21`,
  desimal di-floor; label tak bisa diparse dilewati, **jangan kirim
  sebagai 0**), dan `updatedAt` yang dikirim adalah `clientUpdatedAt`
  dalam ms epoch. Baris `deleted_at` terisi jangan dikirim.
  `chapter_sort_key`, `page_index`, `revision`, `server_updated_at`
  tidak dipakai sync ini.

### Versi 1.4.0 → 1.5.0

`package.json`, `README.md`, `CHANGELOG.md`,
`apps/web/src/lib/changelog.ts` (entri diparafrase tanpa literal path
endpoint, supaya grep bundle publik tetap 0 — pola yang sama seperti
v1.4.0).

## Verifikasi

- Typecheck API + web: bersih.
- Test API: **20 file / 241 test lolos** (v1.4.0: 19 file / 233 —
  tambah 1 file, 8 test baru di `arsip-sync.test.ts`: push by title
  bikin progress baru; push kedua via link walau judul kiriman salah;
  push stale tidak mengubah + tidak bikin link; 409 link bentrok;
  judul tak dikenal 404 + tidak bikin work; `latestChapter` tidak
  tersentuh; GET pull urut judul + link; mode public 404).
- Test web: **20 file / 152 test lolos** (tidak berubah).
- **Total: 393 test, 0 gagal.**
- Build privat + publik: bersih. String `1.5.0` terkonfirmasi di
  bundle publik; grep bundle publik `/api/sync` = **0**,
  `arsip-sync` = **0**, `Pembaruan|pending-count` = **0**.
- Smoke test live (DB segar di /tmp, server API lokal, lalu
  dibersihkan): migrasi 0012 ter-apply + seed 11 works; push
  `Damn Reincarnation` ch. 32 → `applied: true` + link tersimpan;
  replay basi → `{ applied: false, reason: "stale" }`; judul tak
  dikenal → 404 `NO_MATCH`; GET pull 11 baris (chapter 32 +
  `arsipComicId` + `updatedAt` kiriman); progres karya tetap `reading`
  dengan chapter 32.
- Catatan format: `prettier --check` menemukan gaya lama yang sudah
  ada di repo (tabel Markdown yang diratakan manual, `package.json`
  unicode-escape, changelog web double-quote) — tidak diubah, supaya
  diff tetap kecil. Dua file baru (route + test) sudah diformat
  prettier dan lolos `--check`.

## Langkah user di homelab

Backup `~/apps/pfl-data` **sudah dibuat** Gemini PFL ke
`~/apps/pfl-data-backup-20261209` sebelum v1.5.0 ter-push — jangan
backup ulang. Lalu:

```
git pull --ff-only origin main
docker compose up --build -d
```

Migrasi 0012 jalan otomatis saat API start (tidak perlu
`pnpm db:migrate` manual di Docker; perintah itu hanya untuk dev
lokal). Data di bind mount aman, seed tidak perlu diulang. Setelah
itu endpoint sync hidup di `http://100.74.101.44:5173/api/sync/arsip/*`
(via proxy web). Lanjut deploy dari langkah 2 hanya setelah v1.5.0
ter-push — sebelum push ini, `origin/main` masih HEAD `80702e1`
v1.4.0.

## Yang belum terverifikasi

- **Sisi Flutter Arsip belum dibangun** (Langkah 2 terpisah:
  `pfl_sync_service.dart` + `flutter_secure_storage` + tombol Sync
  ke PFL; sudah disetujui user). Kontrak di `docs/ARSIP_SYNC.md`
  adalah yang dipakai sisi itu.
- **Verifikasi live dari homelab/HP user** belum dilakukan: push
  chapter dari HP di Tailscale + tarik balik, termasuk parse
  `chapter_label` Arsip yang sebenarnya.
- Skema Arsip di atas berasal dari laporan Langkah 1 Gemini Arsip
  (bukan dari membaca repo Flutter langsung di sini); kalau ada kolom
  yang ternyata beda di kode Arsip, kontrak endpoint PFL tetap sama —
  yang berubah hanya pemetaan di sisi Arsip.
