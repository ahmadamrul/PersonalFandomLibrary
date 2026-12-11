# Audit + Perbaikan — Personal Fandom Library

**Tanggal:** 8–9 Des 2026 (kerja malam, laporan untuk 07:00 WIB 9 Des 2026)
**Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, `main`)
**Ruang lingkup:** audit commit/kode/test/docs/CI + perbaikan fitur yang kurang.
File-file import (Arsip + Jikan + cover lokal) dikerjakan agen lain secara
paralel dan TIDAK termasuk audit ini, kecuali dicatat di bawah.

## Ringkasan

- Audit menemukan repo dalam keadaan sehat secara umum: remote ↔ lokal
  sinkron 100% (178/178 blob identik), tidak ada secret bocor, tidak ada
  file aneh. Masalah terbesar adalah **CI merah terus** — sudah diperbaiki
  (penyebab: `version: 10` di `ci.yml` bentrok dengan `packageManager`
  di `package.json`) dan CI hijau di run-run terakhir.
- Semua kekurangan yang sudah diketahui sebelumnya TERKONFIRMASI dari kode,
  dan semuanya diperbaiki malam ini kecuali yang dicatat di
  "Tidak diperbaiki".
- Verifikasi akhir: typecheck bersih, **291 test lolos (API 180/180 dalam
  17 file, web 111/111 dalam 16 file)**, build privat + publik bersih
  (JS publik 439,83 kB). Smoke test DB fresh + mode publik lolos.

## Temuan audit (dengan bukti)

### Commit & remote (audit 8 Des 22:52 WIB)

1. **722 commit dalam 1 hari, 19 pesan unik** — pola upload per-file lewat
   Contents API (puncak 38 commit dalam 1 menit). `git log` tidak informatif
   per-fitur dan tidak bisa dipakai `git bisect`. Tidak bisa diperbaiki
   retroaktif tanpa rewrite history (dilarang) — diterima sebagai
   konsekuensi cara push yang dipakai.
2. **Remote ↔ lokal sinkron 100%** — 178/178 blob identik; 0 file hanya di
   remote; 110 file hanya di lokal semuanya build output/`.env`/DB yang
   memang di-ignore.
3. **Secret: bersih** — tidak ada `.env`/`.db`/`.pem`/`.key`/token di remote;
   `.env.example` kosong di field secret; satu-satunya `password =` adalah
   fixture test (`'whatever'`, `'wrong-password'`, `'nope'`).
4. **Tidak ada file aneh** di remote; struktur monorepo sesuai harapan.

### CI (audit + perbaikan koordinator)

5. **CI merah 10/10 run terakhir** saat audit dimulai — gagal di step
   `pnpm/action-setup@v4`, typecheck/test/build tidak pernah jalan.
   Penyebab dari log run `48095043440`: `Error: Multiple versions of pnpm
   specified: version 10 in the GitHub Action config` vs
   `version pnpm@10.34.9 in the package.json with the key "packageManager"`.
   **Diperbaiki:** hapus input `version: 10` dari `.github/workflows/ci.yml`
   (commit `3f0372b`) — run berikutnya langsung hijau. Satu run sempat
   merah lagi di `pnpm typecheck` (commit `79032e3`, ~23:17 WIB); itu
   artefak CI yang terpicu di tengah batch push per-file (pohon belum
   lengkap saat run dimulai) — tiga run berikutnya di atas kode yang sama
   sudah hijau berturut-turut.
6. **Pages deployment hidup** — run terakhir sukses; `cancelled` hanya
   karena push baru menyalip run sebelumnya.

### Kode (audit 8 Des 22:52 WIB)

7. **Dead code:** `Placeholder.tsx` (teks "Fase 1" kedaluwarsa),
   `getEvent()` di `lib/knowledge.ts` (tidak terpakai),
   `getProvider()` web di `lib/pely.ts`, `IS_PRIVATE_BUILD` di
   `lib/appMode.ts`. Komentar kedaluwarsa di `Dashboard.tsx:54,117` dan
   `lib/insights.ts:5-6` ("endpoint belum tersedia" padahal sudah ter-wire).
8. **Tidak ada halaman detail event** (`/events/:id`) dan tidak ada UI
   create/edit lokasi/organisasi/event — API-nya lengkap
   (`GET /api/events/:id` ada di `routes/story.ts`), UI-nya tidak.
   Router privat juga **tidak punya catch-all `*`** (hanya publik yang
   punya).
9. **Search FTS5 hanya 5 tipe** (`work, character, wiki, note, theory`);
   locations/organizations/discussions/universes/events tidak terindeks
   dan `type` lain ditolak 400. Bonus temuan: di mode publik,
   `GET /api/search?type=note|theory` tetap mengembalikan data privat —
   yang memfilter hanya UI, bukan API (celah privasi).
10. **Tidak ada field total di `works`/`readingProgress`** → % progres
    per karya tidak mungkin dihitung; satu-satunya % adalah % goal di
    Tracker.
11. **Tab grup Library difilter client-side dari max 100 karya**
    (`TAB_FETCH_LIMIT = 100`); hitungan tab juga dari fetch 100 yang sama
    — salah kalau total karya > 100. `GET /api/works?type=` hanya satu
    nilai `eq`.
12. **Graph:** anti-tabrakan label best-effort (jarak minimum tidak keras,
    `computeLabelSides` max 4 pass lalu menyerah, label edge tanpa
    proteksi, tanpa test).
13. **Bundle publik** mengandung string path endpoint privat yang inert
    (`/notes`, `/theories`, `/discussions`, `/tracker`, `/pely` di file
    jalur publik) — tidak ada literal `/api/notes` dst. (path API dibangun
    runtime dari `API_BASE`).
14. **Auth stateless terkonfirmasi** — token HMAC tanpa revoke; logout
    hanya hapus cookie; satu-satunya invalidasi massal adalah ganti secret
    (atau rotasi password bila `PFL_AUTH_SECRET` tidak diset eksplisit).
15. **PELY hanya LocalProvider** — service meng-hardcode
    `new LocalProvider()`; `PUT /api/pely/provider` menolak non-lokal
    dengan 400.
16. **Docker (cek statis, tidak dijalankan):** struktur benar (api+web,
    volume `pfl-db`/`pfl-storage`, healthcheck API, nginx 12 MB). Anomali:
    `WEB_ORIGIN` di-hardcode `http://localhost:5173` (akses API langsung
    dari LAN ditolak CORS); tidak ada healthcheck service `web`;
    `api.Dockerfile` tahap run tidak menginstal `@pfl/shared` (rapuh bila
    nanti ada impor runtime ke sana).

### Dokumen vs implementasi (audit 8 Des 22:53 WIB)

17. Mismatch yang ditemukan: API.md "95 route" (nyata 99 saat itu, kini
    104 dengan endpoint import); `GET /api/works/:id/characters` tidak
    tercantum di tabel README/API.md; tabel migrasi DATABASE.md dan
    architecture.md kehilangan `0007`; intent PELY "19" (nyata 21);
    PELY.md "switch atas 19 intent" (nyata 20 case); rute publik "15"
    (nyata 16, kini 17 dengan `/events/:id`); test "233 (API 148, web 85)"
    (nyata 241 saat itu, kini 291); BUILD_MODES.md "13 file" web test
    (nyata 14, kini 16); 2 anchor rusak di PELY.md (`#api-pely`,
    `#rencana-integrasi-ai`); architecture.md bagian Security kedaluwarsa
    ("No authentication" padahal auth sudah ada sejak round 3).

### Data karakter (scope tambahan user)

18. **3 karakter tanpa deskripsi** — Sienna Merdein, Anise Slywood,
    Kristina Rogeris (ketiganya istri Eugene di Damn Reincarnation);
    **30/30 tanpa portrait** (seed tidak punya field portrait sama sekali).
    Works/universe/lokasi/organisasi: semua sudah berdeskripsi.

## Yang diperbaiki (file + commit)

### CI — koordinator, commit `3f0372b`
- `.github/workflows/ci.yml`: hapus input `version: 10` di
  `pnpm/action-setup` (baca `packageManager` pnpm@10.34.9).
  Verifikasi: run CI berikutnya `success`.

### Backend — commit terakhir `79032e3` (migrasi 0008–0010)
- **Search 10 tipe** (`apps/api/drizzle/0008_fts5_search_broad.sql`,
  `apps/api/src/routes/search.ts`): trigger FTS5 + backfill untuk
  universes, locations, organizations, discussions, events.
  `search_fts` tetap index-only.
- **Celah privasi mode publik ditutup** (`routes/search.ts`): saat
  `PFL_MODE=public`, tipe yang diizinkan hanya work/character/wiki/
  universe/location/organization/event; note/theory/discussion → 400,
  dan tanpa `type` pun default hanya tipe publik.
- **Field total di works** (`0009_work_totals.sql`, `schema.ts`,
  `routes/works.ts`): `total_chapter/total_episode/total_volume/
  total_season` (INTEGER NULL; NULL = belum diketahui, tanpa angka
  karangan). `GET /api/progress/work/:workId` tambah turunan
  `progressPercent` (1 desimal, null bila tak ada total/0).
- **Filter multi-type** (`routes/works.ts`): `?type=manga,manhwa,manhua`
  (koma, divalidasi, `inArray`); satu nilai tetap jalan; nilai tidak
  valid → 400; `total` dihitung dari filter yang sama.
- **Deskripsi 3 karakter** (`seed-data.json`,
  `0010_character_descriptions_backfill.sql`): Sienna, Anise, Kristina
  diisi dari riset novel terverifikasi 23 Nov 2026 (dikroscek ulang ke
  NovelPantheon 8 Des); migrasi backfill idempotent, hanya isi field
  yang masih kosong — editan user tidak tertimpa (diuji di smoke test
  DB lama). Catatan "Tidak ada info di situs lama…" dihapus.
  30/30 karakter kini berdeskripsi.
- **Docker compose** (`docker-compose.yml`): `WEB_ORIGIN` menjadi
  `${WEB_ORIGIN:-http://localhost:5173}`.

### Frontend — commit terakhir `042ee91` (+ delete Placeholder `4084373`)
- **Halaman Detail Event** (`apps/web/src/pages/EventDetail.tsx`,
  baru): judul, badge importance/spoiler/verifikasi, `dateText`,
  deskripsi, peserta (link karakter), badge karya + universe, tombol
  balik ke Timeline. Memakai `getEvent()` yang tadinya dead code.
  `Timeline.tsx`: judul event jadi `<Link>` ke `/events/:id`.
  `lib/graph.ts` `graphNodePath()` + `lib/tracking.ts`
  `searchResultLink()` + `WorkDetail.tsx`: event kini → `/events/:id`
  (bukan `/timeline`).
- **Progress %** (`lib/works.ts`, `lib/tracking.ts` helper
  `workProgressPercent`, `WorkDetail.tsx`, `Tracker.tsx`): "N% selesai"
  + progress bar tipis; prioritas chapter → episode → volume → season;
  null bila tak ada total/total 0 (anti bagi-nol).
- **Library server-side** (`Library.tsx`): tab grup kini kirim `type`
  koma + paginasi server-side (`limit=12`); hitungan tab dari `total`
  response (`limit=1` per tab). `TAB_FETCH_LIMIT`/filter client dihapus.
- **Graph** (`lib/graph.ts`): `computeLabelSides` 4 → 10 pass, estimasi
  lebar kotak 6,5 → 7 px/karakter; tambah export `countLabelOverlaps()`
  + test. Estimasi test (45 node, posisi `layoutGraph`): 8 tabrakan awal
  → 0 sesudah compute (estimator lama mendeteksi 6 → 0 juga; nilai
  perbaikan ini adalah estimator lebih konservatif + pass ekstra).
- **Bersih-bersih:** `Placeholder.tsx` dihapus; komentar kedaluwarsa di
  `Dashboard.tsx` dan `lib/insights.ts` diperbaiki; `IS_PRIVATE_BUILD`
  dan `getProvider()` web dihapus (typecheck + test tetap bersih).

### Dokumen — commit terakhir `c551625`
- `docs/API.md`: route 95 → **104 privat / 25 dilayani di publik**;
  tambah `GET /api/works/:id/characters`; search 10 tipe + batasan
  publik; `?type=` koma + field total; `progressPercent`.
- `docs/DATABASE.md` + `docs/architecture.md`: tabel migrasi tambah
  0007–0010; baris `works` tambah kolom `total_*`; FTS5 5 → 10 tipe;
  seed 30/30 karakter berdeskripsi.
- `docs/architecture.md`: intent 19 → 21 (+`GET_RELATIONSHIPS`,
  `SEARCH_FALLBACK`); bagian Security ditulis ulang (auth round 3).
- `docs/PELY.md`: 2 anchor diperbaiki; "switch atas 19 intent" → 20 case;
  klaim "diskusi tidak ada di FTS5" dan "single-user tanpa autentikasi"
  diperbaiki.
- `docs/BUILD_MODES.md` + `docs/deployment.md`: rute publik 15 → **17**
  (keadaan yang dituju, lihat "Perlu integrasi pagi"); test 111/111 web
  (16 file); bundle publik 439.567 byte, privat 586.080 byte.
- `docs/PRIVATE_AUTH.md`: daftar endpoint publik dilengkapi
  `GET /api/covers/:file` (kini pas 25).

### Koordinator (tambahan, commit `466d1d2`)
- **Bug duplikasi fallback PELY** (`apps/api/src/lib/pely/service.ts`):
  setelah migrasi 0008, `fallbackSearch` masih menjalankan loop substring
  diskusi di samping FTS5 — satu diskusi bisa muncul 2x di jawaban PELY.
  Loop dihapus (diskusi sudah di FTS5 title+content; pengecualian: kata
  kunci yang hanya ada di `topic` diskusi tidak lagi muncul di fallback —
  `SEARCH_DISCUSSION` tetap mencarinya). Test baru: "inzoi" → diskusi
  muncul tepat 1x.
- **PELY fallback kini kenal 10 tipe** (`FALLBACK_LINKS`/`FALLBACK_LABELS`):
  universe/location/organization/event sebelumnya dibuang diam-diam
  karena tidak ada pemetaan link. Ini juga memperbaiki test lama "Grid"
  yang sempat gagal (hasil FTS top-8 kini berisi event "Grid menikahi…").
- **Search UI** (`apps/web/src/lib/tracking.ts` `SEARCH_TYPES`,
  `apps/web/src/pages/Search.tsx`): dropdown filter tambah discussion/
  universe/location/organization/event; `PUBLIC_SEARCH_TYPE_VALUES`
  tambah 4 tipe wiki (note/theory/discussion tetap dilarang di publik);
  deskripsi halaman diperbarui; komentar kedaluwarsa soal FTS diperbaiki.
- **`docs/deployment.md`**: klaim "CI merah di typecheck (79032e3)"
  dikoreksi — run itu artefak mid-batch push; run-run berikutnya hijau.

## Yang TIDAK diperbaiki + kenapa

1. **Portrait 3 karakter (Sienna/Anise/Kristina) tetap kosong.** Tidak
   ketemu URL art official yang terverifikasi (NovelPantheon yang dibuka
   adalah fan wiki tanpa URL gambar di teks; tidak ada sumber official
   yang bisa diverifikasi/di-download dari sini). Tidak ada rute penyajian
   portrait lokal (hanya `/api/covers/:file` untuk cover karya).
   Perlu tindak lanjut terpisah (endpoint upload portrait + sumber art
   official). Jangan pasang gambar asal.
2. **Histori 722 commit per-file** tidak bisa dirapikan tanpa rewrite
   history (dilarang). Diterima apa adanya.
3. **Token auth stateless** (curian valid sampai expiry) tidak diubah —
   butuh desain revoke/session store; di luar scope malam ini dan
   menyentuh autentikasi (dilarang). Mitigasi yang ada: rotasi
   `PFL_AUTH_SECRET`/password menginvalidasi semua sesi.
4. **PELY provider selain Local** belum di-wiring — butuh API key/penyedia
   eksternal (berbayar) dan keputusan user; sengaja tidak dikerjakan.
5. **Docker tidak pernah dijalankan** (tidak ada Docker di VM).
   Perubahan compose (`WEB_ORIGIN`) hanya dicek statis. Validasi nyata
   tetap di homelab.
6. **UI create/edit lokasi/organisasi/event** masih tidak ada (API
   lengkap). Butuh form + route baru — di luar scope malam ini.
7. **Bundle publik** masih mengandung string path endpoint privat yang
   inert (`/notes` dst. di file jalur publik). Bukan kebocoran fungsional
   (API publik menjawab 404 untuk itu); menghilangkan total butuh
   pemisahan file layout/lib yang lebih dalam.
8. **Graph:** pada klaster buatan yang jauh lebih padat dari layout nyata
   (jarak 30 px), tabrakan hanya turun 93 → 91 — wajar, sisi label cuma
   atas/bawah (2 slot). Bukan nol tanpa mengubah layout.
9. **Test auth flaky di VM** — 2–3 kegagalan timeout sesekali di
   `auth.test.ts` (scrypt lambat di VM 1,5 CPU saat paralel). Bukan
   regresi: file tidak disentuh malam ini, lolos saat dijalankan sendiri,
   dan pola gagal berpindah antar run. Full suite terakhir: hijau penuh.
10. **Satu run CI merah (79032e3)** dijelaskan di atas (mid-batch push);
    bukan masalah kode.

## Verifikasi akhir (koordinator, independen)

- `pnpm typecheck`: bersih (API + web).
- `pnpm test`: **API 180/180 (17 file), web 111/111 (16 file), total 291**
  — satu run penuh sempat 2 gagal timeout di `auth.test.ts`; run ulang
  penuh hijau (lihat poin 9).
- `pnpm build` + `pnpm build:public`: bersih. JS publik 439,83 kB.
- Smoke test DB fresh (migrate 0001–0010 + seed, server lokal):
  search `type=universe`/`event` ketemu; `GET /api/works?
  type=manhwa,manga` total 3; field total Overgeared null semua;
  deskripsi Sienna terisi.
- Smoke test mode publik (`PFL_MODE=public`): search `type=note` → 400;
  search tanpa type hanya mengembalikan tipe publik (character, event,
  location, universe, work); search `type=universe` → 200.
- Migrasi 0010: header SQL diverifikasi hanya mengisi field kosong
  (idempotent, tidak menimpa editan user); smoke test DB lama oleh agen
  backend: editan user Anise utuh, Sienna & Kristina ter-backfill,
  migrate kedua = 0 newly applied.
- Push: semua file terverifikasi via API (blob SHA remote = lokal).
  HEAD saat laporan ini ditulis: `466d1d2`.

## Perlu integrasi pagi

1. **Daftarkan route `/events/:id`** (Halaman EventDetail sudah ada dan
   ter-push, tapi belum bisa dibuka sampai route ditambah):
   - `apps/web/src/router.tsx` (privat):
     ```tsx
     import EventDetail from "./pages/EventDetail";
     ```
     setelah `import Discussions from "./pages/Discussions";`, sebelum
     `import Graph from "./pages/Graph";`
     ```tsx
     { path: "events/:id", element: <EventDetail /> },
     ```
     tepat di bawah `{ path: "timeline", element: <Timeline /> },`
   - `apps/web/src/router-public.tsx` (publik — Timeline ada di publik):
     ```tsx
     import EventDetail from "./pages/EventDetail";
     ```
     setelah `import Characters from "./pages/Characters";`, sebelum
     `import Graph from "./pages/Graph";`
     ```tsx
     "/events/:id",
     ```
     tambah ke `PUBLIC_ROUTE_PATHS` setelah `"/timeline"`, dan
     ```tsx
     { path: "events/:id", element: <EventDetail /> },
     ```
     di bawah route timeline di `publicRoutes`. Tes `REQUIRED_PUBLIC_PATHS`
     juga perlu `"/events/:id"` (16 → 17).
   - Opsional: tambah catch-all `{ path: "*", element: <Navigate to="/"
     replace /> }` di router privat (saat ini hanya publik yang punya).
2. **Perbaiki README.md** (tidak disentuh malam ini karena agen import
   juga memakainya): baris 110 "(15 routes)" → 17; baris 156
   "19 intents" → 21; tabel migrasi tambah 0008–0010; angka test
   233 → 291 (API 180, web 111); angka route API 99 → 104.
3. **MEMORY.md** masih menyebut "95 endpoint" dan "belum ada halaman
   detail event" — perbarui dari laporan ini.
4. **Agen import masih bekerja paralel** saat laporan ini ditulis
   (file `apps/api/src/routes/imports.ts`, `apps/web/src/pages/Import.tsx`,
   `docs/IMPORT.md` sudah ada di workdir; sebagian sudah ter-push).
   Jangan asumsikan angka di laporan ini sudah mencakup hasil akhirnya —
   hitung ulang endpoint/test setelah import selesai.
5. **Keputusan kecil untuk nanti:** apakah `SEARCH_DISCUSSION` tetap
   perlu substring `topic` (fallback kini tidak lagi menemukan kata kunci
   yang hanya ada di topic diskusi); apakah portrait karakter mau
   dikerjakan (butuh endpoint + sumber art); apakah token auth perlu
   revoke (desain session store).
