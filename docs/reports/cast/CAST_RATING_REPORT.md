# PFL v1.7.0 — Rating dari Arsip + Data Pemeran (Cast) Drama — Laporan

**Versi:** 1.7.0 (dari 1.6.6) · **Head remote sebelum push:** `8b60634` (v1.6.6)
**Tanggal:** 10 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

1. **Rating dari Arsip** ikut Refresh (review-gated, seperti field lain):
   rating Arsip 0–5 → PFL 0–100 (×20); rating 0 = belum dinilai, tidak
   pernah menimpa rating PFL. Proposal membawa diff rating lama → baru
   (format "—" atau "X/100"); apply mengatur `works.rating`. Aturan
   merge chapter AND tidak berubah.
2. **Data pemeran (cast)** untuk drama, dua langkah (preview →
   konfirmasi): sumber **utama MyDramaList** (HTML publik, tanpa kunci,
   tanpa login), **TMDB hanya cadangan** (dipakai hanya kalau
   `TMDB_API_KEY` terpasang). Foto profil diunduh ke
   `storage/portraits/` dan DB hanya menyimpan path relatif — tidak
   pernah hotlink. Satu foto gagal tidak menggagalkan confirm.
3. Tempel link MyDramaList dikenali di `/updates` (link drama + link
   orang; link orang ditolak dengan pesan jelas karena bukan link judul).

## Yang dibangun

### Rating dari Arsip

- `apps/api/src/lib/arsip-supabase.ts` — select `comics.rating`;
  `parseArsipRating` baru (0–5 → 0–100, clamp, 0/kosong/bukan angka → null).
- `apps/api/src/routes/arsip-sync.ts` — `PflState` + `ProposalDraft` +
  `toProposalItem` + insert proposal membawa `oldRating`/`newRating`;
  `decideArsipProposal`: rating Arsip > 0 DAN berbeda → dibawa di
  proposal `add`, `update` penuh, menumpang cover-only, atau sebagai
  proposal update khusus rating (chapter/status/cover sepakat); apply
  `add`/`update` mengatur `works.rating`; activity log mencatat
  rating lama/baru.
- `apps/web/src/lib/arsip-sync.ts` — `oldRating`/`newRating` di
  `ArsipSyncProposal`; `apps/web/src/pages/SyncArsip.tsx` — baris diff
  rating lama → baru di kartu proposal.
- Kartu Library sudah menampilkan rating sebagai "★ 80/100" (mode
  privat) sejak sebelum v1.7.0 — v1.7.0 yang mengisinya lewat Refresh.

### Cast / pemeran (MyDramaList utama, TMDB cadangan)

- Migrasi `apps/api/drizzle/0016_cast_persons_rating.sql` — tabel
  `persons` (`tmdb_id`/`mdl_id` UNIQUE nullable, `name`,
  `profile_path`, `biography`), `work_cast` (unik
  karya+orang+karakter, cascade), `person_credits` (unik
  orang+sumber+acara, maks 20/orang); kolom `old_rating`/`new_rating`
  di `arsip_sync_proposals`; backfill `external_references` TMDB +
  MDL untuk 8 drama seed.
- `apps/api/src/lib/mydramalist.ts` (baru) — fetch HTML + parser
  defensif: `searchMdlTitles`/`pickMdlTitleMatch` (ambang 85),
  `fetchMdlCast` (halaman `/cast`; peran Main/Support/Guest; karakter
  dari baris pertama setelah nama, penanda `(Ep. …)` dibuang; wilayah
  cast berakhir di heading kru pertama; nol pemeran → `PARSE_ERROR`),
  `fetchMdlPerson` (nama/foto/biografi + filmografi; baris TV Show
  dilewati; label peran `(Main Role)` di ujung karakter dibuang).
  Blokir Cloudflare (status non-OK / penanda challenge di body) →
  `MdlError` BLOCKED dengan pesan jelas. Timeout 15 detik, UA browser.
- `apps/api/src/lib/tmdb.ts` (baru, cadangan) — `searchTmdbTitle`,
  `pickTmdbTitleMatch` (ambang 85), `fetchTmdbCredits`,
  `fetchTmdbPerson`, `fetchTmdbPersonCredits` (tv+movie, urut
  popularitas, maks 20), `tmdbProfileImageUrl`/`tmdbPosterImageUrl`.
  Tanpa kunci → `TmdbError` NOT_CONFIGURED (endpoint menjawab 503).
- `apps/api/src/lib/storage.ts` — `saveImageBuffer` digeneralisasi
  (`covers`|`portraits`); `downloadPortraitToStorage` baru (allowlist,
  MIME gambar, 10 MB, 15 detik; gagal = `{error}`, tidak throw).
  Allowlist ditambah `i.mydramalist.com` (host foto MDL terverifikasi).
- `apps/api/src/lib/sources.ts` + `apps/api/src/lib/resolve.ts`
  (server) + `apps/web/src/lib/updates.ts` (client) — `parseSourceUrl`
  mengenali MDL: drama `mydramalist.com/{id}-{slug}` (externalId =
  segmen lengkap; subpath `/cast`, `/episodes` diabaikan) dan orang
  `mydramalist.com/people/{id}-{slug}`. `routes/updates.ts` menolak
  link orang MDL dengan 400 + pesan jelas; `fetchMediaType` = `drama`
  untuk MDL.
- `apps/api/src/routes/cast.ts` (baru) —
  `POST /api/works/:id/cast/fetch` (preview, tanpa tulis DB),
  `POST /api/works/:id/cast/confirm` (simpan pilihan user),
  `GET /api/works/:id/cast` dan `GET /api/persons/:id` (read-only,
  publik). Urutan fetch: (a) ref MDL tersimpan → `/cast`; (b) search
  MDL by judul (≥85), preview menampilkan judul drama MDL yang cocok;
  (c) kalau MDL gagal DAN `TMDB_API_KEY` ada → fallback TMDB;
  (d) keduanya gagal → 502 dengan alasan tiap sumber. Confirm: fetch
  detail orang + filmografi per anggota terpilih; unduh foto (foto
  halaman orang dulu, fallback thumbnail preview); foto gagal →
  `portraitPath` null + `photoFailures: [{name, reason}]` (confirm
  tetap berhasil); upsert person by `mdlId`/`tmdbId` (fallback nama
  sama persis satu kandidat); ganti `work_cast` karya; ganti
  `person_credits` sumber itu; simpan ref drama sumber bila belum ada.
  Poster filmografi tidak diunduh.
- `apps/api/src/routes/imports.ts` — `GET /api/portraits/:file`
  (publik, pola `GET /api/covers/:file`, tolak traversal).
  `apps/api/src/lib/mode-guard.ts` — `PUBLIC_GET_PREFIXES` ditambah
  `/api/persons` dan `/api/portraits` (fetch/confirm POST tetap
  privat → 404 di mode public).
- UI web — `apps/web/src/lib/cast.ts` (public-safe: tipe +
  `listWorkCast` + `getPerson`, tanpa literal path privat),
  `apps/web/src/lib/cast-admin.ts` (privat: fetch/confirm),
  `apps/web/src/lib/covers.ts` (`resolvePortraitSrc`),
  `WorkDetail.tsx` (bagian **Pemeran**: grid foto + nama asli + nama
  karakter; panel pengambilan disuntik lewat prop `renderCastAdmin`
  dari router privat — modul privat tidak masuk bundle publik),
  `components/CastFetchPanel.tsx` (privat: tombol Ambil Pemeran →
  preview checkbox per baris → Simpan yang dipilih; menampilkan judul
  drama cocok + hasil confirm termasuk foto gagal),
  `pages/PersonDetail.tsx` (baru, `/persons/:id`: foto, nama,
  biografi, filmografi dengan tautan ke karya library bila judul match
  via `matchWork`), router privat + publik + `PUBLIC_ROUTE_PATHS`
  ditambah `/persons/:id`.

### Versi & docs

- Versi 1.6.6 → 1.7.0 di `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts` (parafrase tanpa literal path
  endpoint privat).
- `docs/ARSIP_REFRESH.md` (rating ikut refresh) + `docs/CAST.md`
  (baru: cara pakai, MDL utama tanpa kunci, TMDB cadangan + syarat
  kunci, foto disimpan lokal, host gambar MDL).

## ID drama terverifikasi (dipakai backfill migrasi 0016)

| Drama                     | TMDB ID | MDL externalId                          |
| ------------------------- | ------- | --------------------------------------- |
| Sunshine Through the Rain | 307853  | 760711-solar-rain-today                 |
| The First Frost           | 250060  | 722171-first-frost                      |
| Never Ending Summer       | 288603  | 767383-zhui-luo                         |
| Love For You              | 291392  | 760407-ye-gou-gu-tou                    |
| Twelve Letters            | 263292  | 754413-hou-hui-you-qi                   |
| Lighter and Princess      | 134331  | 68429-the-lighter-and-the-princess-gown |
| Falling Into Your Smile   | 95486   | 49241-falling-into-your-smile           |
| Eat Run Love              | 255095  | 767813-chi-fan-pao-bu-he-lian-ai        |

Host gambar MDL yang dipakai: `i.mydramalist.com` (foto orang
`…_5c.jpg`, thumbnail cast `…_5s.jpg`, poster `…_4s.jpg`/`…_4t.jpg`).

## Hasil verifikasi

- **Typecheck:** API bersih, web bersih.
- **Test API:** 307 lolos (baseline v1.6.6: 286; +21: rating
  `arsip-refresh` 35 incl. parse rating + proposal rating 80/90/100 +
  apply rating; `mydramalist.test.ts` 11 parser + fetch-gagal;
  `cast.test.ts` 8 fetch/confirm + public mode; `backup.test.ts`
  diperbarui: externalReferences 12 → 28 karena backfill 0016).
- **Test web:** 193 lolos (baseline 185; +8: `cast.test.tsx` 4,
  kasus MDL `updates.test.tsx` 4, `/persons/:id` di
  `buildModes.test.tsx` — rute publik).
- **Prettier:** bersih untuk semua file yang disentuh.
- **Build:** privat bersih (652 kB JS), publik bersih (464 kB JS).
- **Grep bundle publik = 0** untuk string privat baru: `cast/fetch`,
  `cast/confirm`, `Ambil Pemeran`, `cast-admin`, `sync/arsip`.
  (`persons/` muncul 2× dan itu sah: route publik `/persons/:id` +
  pemanggilan baca `/persons/${id}`; `cast` muncul hanya di endpoint
  baca publik `/works/${id}/cast` + teks changelog.)
- **Smoke test live** (`~/workspace/smoke-pfl-v170/smoke.mts`, DB
  segar + seed + stub MDL/Supabase/foto, tanpa kunci asli):
  **17/17 lolos** — health, login, refresh membawa rating
  (Damn null → 80, First Frost 54 → 100), apply mengatur
  `works.rating`, fetch preview MDL (Yang Chaoyue/Zheng Yu) tanpa
  tulis DB, confirm menyimpan persons + cast + credits + foto lokal
  `portraits/`, GET cast/person/portrait 200, MDL 403 → 502 yang
  menyebut MyDramaList + `TMDB_API_KEY`, resolve link MDL → match
  Sunshine.
- **Perbaikan parser saat tes:** `parseMdlPersonCredits` kini juga
  membuang label peran berkurung di ujung karakter filmografi
  (`"Zheng Yu (Main Role)"` → `"Zheng Yu"`) — format MDL yang
  sebenarnya; sebelumnya hanya label tanpa kurung yang dibuang.
- **Push:** per file via `github_upload.py` (Contents API, tanpa
  force-push), lalu verifikasi tiap file byte-identik lewat GitHub
  API (bandingkan SHA blob). Tidak ada secret/kunci di repo/log/chat.

## Yang BELUM terverifikasi (butuh langkah berikut)

1. **Deploy homelab** — urusan parent (prompt Gemini homelab):
   backup `pfl-data`, `git pull --ff-only origin main`, rebuild,
   verifikasi footer 1.7.0 + migrasi 0016, `.env`/
   `docker-compose.yml` tidak diubah.
2. **Live fetch cast MyDramaList dari homelab** — dari VM diblokir
   Cloudflare (HTTP 403, 10 Des 2026 ~15:41 WIB); dari IP residensial
   IndiHome kemungkinan lolos seperti Komiku dulu, **tapi belum
   terbukti**. Parser ditulis dari struktur halaman hasil crawl —
   belum terverifikasi terhadap HTML mentah asli. Bila ternyata
   diblokir juga dari homelab, fetch menjawab 502 yang jelas dan
   fallback TMDB (bila kunci ada) yang dipakai.
3. **Live fetch cast TMDB** — butuh `TMDB_API_KEY` di `.env` server
   (belum ada; urusan user + Gemini homelab saat deploy, jangan
   diminta lewat chat). Tanpa kunci, jalur TMDB tetap 503 seperti
   sebelumnya — bukan syarat.
4. **Refresh live yang membawa rating** — butuh Supabase Arsip
   asli (service_role key di `.env` homelab) + karya Arsip yang
   punya rating; diuji hanya dengan stub.
5. **Unduhan gambar dari host gambar MDL dari homelab** — di smoke
   test memakai stub; buktikan live setelah deploy.
6. Tes live sync chapter dua arah dari HP tetap DITUNDA user (aplikasi
   Arsip berfitur sync belum terinstal di HP; layar HP Android rusak).

## Catatan

- File `docs/reports/cast/NANO_MACHINE_PFL_UPDATE.md` di workspace lokal (spec update
  PFL Nano Machine dari tugas lain) **tidak** ikut di-push di rilis
  ini — di luar kebutuhan v1.7.0.
- Tidak ada fitur lain yang diubah di luar kebutuhan v1.7.0.
