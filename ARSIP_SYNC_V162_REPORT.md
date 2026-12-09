# Laporan — Sync Arsip v1.6.2: Apply All + data lengkap + proposal cover-only

Tanggal: 10 Des 2026. Versi: 1.6.1 → **1.6.2**. Head awal: `8392018` (v1.6.1).
Head akhir: `fe6af89a2c0475630e71c594d83960f3ef535edc` (v1.6.2).

Fitur ini menutup tiga celah yang ditemukan tes live 9 Des 2026
(refresh menghasilkan "Dicek 132 judul: 126 baru, 0 update, 0 konflik"):

1. **0 update karena cover saja tidak memicu proposal** — 3 cover
   manhwa (Legendary Hero, Overgeared, Damn Reincarnation) tidak
   keusulkan. → proposal cover-only.
2. **126 proposal harus diklik satu-satu.** → tombol Terapkan Semua.
3. **Proposal add hanya membawa judul/chapter/status/cover.**
   → proposal membawa deskripsi, genre, dan link baca.

## Di mana genre/tag ditemukan (verifikasi repo Arsip)

Dibaca ulang dari repo publik Arsip
(`raw.githubusercontent.com/ahmadamrul/ArsipBukuGua/main`,
`lib/core/database/app_database.dart` +
`lib/core/network/cloud_sync_service.dart`):

- **Genre = label dengan `kind = 'genre'`** — via `library_labels`
  (id, name, normalized_name, kind) + `comic_labels`
  (comic_id, label_id). Kind di Arsip hanya ada dua: `genre` dan
  `collection` (terverifikasi di `drift_comic_repository.dart`).
  Label `collection` **TIDAK** dipetakan ke PFL (PFL collections
  adalah entitas terpisah).
- **Arsip tidak punya tags sama sekali** — PFL tags tetap kosong
  pada import Arsip. Tidak ada yang dikarang.
- **Link baca = `comic_sources`** (comic_id, name, url, deleted_at)
  - link utama dari `comics.source_url` / `comics.source_name`.
- **Deskripsi = `comics.note`** (catatan bebas).

## Pemetaan field Arsip → PFL

| Arsip (Supabase)                        | PFL                                        |
| --------------------------------------- | ------------------------------------------ |
| `comics.note`                           | `works.description`                        |
| label `kind='genre'` via `comic_labels` | `work_genres` (replace saat apply)         |
| `comics.source_url` + `comic_sources`   | `external_references` (entityType `works`) |
| `comics.cover_url`                      | `works.cover_path` (download saat Apply)   |
| `reading_progresses.chapter_label`      | `reading_progress.currentChapter` (tetap)  |
| `reading_status`                        | `works.status` / progres (tetap)           |

Konvensi: `new_* = null` di proposal berarti "tidak berubah"
(bukan "kosongkan"). Baris diff di UI sembunyi kalau nilai baru
null.

## Yang dibangun

### 1. Proposal cover-only (`apps/api/src/routes/arsip-sync.ts`, `decideArsipProposal`)

Komik Arsip yang sudah ter-link/match ke PFL **dan** `cover_path`
PFL masih null/berbeda **dan** `cover_url` Arsip ada → proposal kind
`update` walau chapter/waktu tidak memicu update. Proposal hanya
membawa perubahan cover (`old_cover_path` vs `new_cover_url`;
chapter/status/deskripsi/genre/link null). Apply-nya download cover
via helper yang sudah ada, update `cover_path` saja, tanpa mengubah
progres/status; gagal download → proposal tetap pending (bisa retry).
**Aturan AND untuk chapter tidak berubah** — cover-only adalah jalur
terpisah, bukan pelonggaran.

### 2. Apply All

- Endpoint baru `POST /api/sync/arsip/proposals/apply-all` — loop di
  sisi server (bukan 126 request dari client). Jawaban
  `{ applied, failed: [{ id, title, error }], skipped, total }`.
  Konflik dilewati (`skipped`) — tidak pernah di-auto-resolve karena
  butuh pilihan sisi manual. Cover gagal → proposal itu tetap pending
  - tercatat di `failed`, loop lanjut. Tidak ada rollback: yang sudah
    diterapkan sebelum gagal tetap diterapkan.
- Logika apply satu proposal diekstrak dari handler tunggal menjadi
  helper `applyProposalRow()` — single-apply dan apply-all memakai
  kode yang sama persis (refactor ini diverifikasi dulu: typecheck
  bersih + 24 test Arsip lama lolos sebelum logika baru ditambah).
- UI `/sync-arsip`: tombol "Terapkan Semua (N)" — hanya aktif kalau
  ada proposal pending — minta konfirmasi `window.confirm` dulu yang
  menyebut jumlah proposal + jumlah konflik yang dilewati; halaman
  menampilkan ringkasan hasil (diterapkan / konflik dilewati / gagal
  - daftar judul yang gagal).
- Guard sama: mode public 404, tanpa sesi 401.

### 3. Data lengkap di proposal + apply

- Refresh juga mengambil `comics.note`, `comic_sources`,
  `library_labels` + `comic_labels` (tiga query enrichment
  best-effort — gagal satu query tidak menggagalkan refresh, datanya
  kosong saja; pola yang sama seperti toleransi gagal di v1.6.0).
- Migrasi **`0014_arsip_sync_proposals_v162.sql`**: 6 kolom baru di
  `arsip_sync_proposals` — `new_description`, `old_description`,
  `new_genres`, `old_genres`, `new_links`, `old_links` (genres/links
  disimpan sebagai JSON).
- Apply `add`: buat work dengan description + genre
  (`replaceWorkGenres`, pola yang sama seperti import Arsip) +
  `external_references` (link baca).
- Apply `update`/`conflict` (sisi Arsip): deskripsi diganti kalau
  berbeda; genre di-replace hanya kalau daftar genre Arsip tidak
  kosong **dan** berbeda dari sisi lama (genre kosong tidak pernah
  menghapus genre PFL); link ditambah yang belum ada saja (link
  buatan user tidak pernah dihapus).
- UI kartu proposal menampilkan deskripsi (dipotong 200 karakter),
  genre, dan link baca baru; baris diff Chapter/Status diperbaiki
  supaya sembunyi saat nilai baru null (penting untuk proposal
  cover-only).

### 4. Pengerasan kecil yang ketemu saat testing

- Baris `deleted_at` tidak null kini dilewati **client-side juga**
  (field `deleted_at` ditambahkan ke semua select PostgREST) — kode
  tidak lagi bergantung pada filter server saja. Sebelumnya mock
  test membuktikan satu baris source yang terhapus bisa lolos kalau
  filter server diabaikan.

## File yang berubah (15)

- `apps/api/src/lib/arsip-supabase.ts` — enrichment (note, sources,
  genre labels) + filter `deleted_at` client-side.
- `apps/api/src/db/schema.ts` — 6 kolom baru di
  `arsipSyncProposals`.
- `apps/api/src/db/migrations/0014_arsip_sync_proposals_v162.sql`
  (baru).
- `apps/api/src/routes/arsip-sync.ts` — `decideArsipProposal`
  ditulis ulang (cover-only + data lengkap), `toProposalItem` +
  handler refresh (old-value genre/link PFL), `applyProposalRow`
  (ekstrak dari handler apply tunggal) + endpoint apply-all,
  apply add/update bawa deskripsi/genre/link.
- `apps/api/src/__tests__/arsip-refresh.test.ts` — fixture
  diperluas (2 komik cover-only, note, sources, labels) + test baru.
- `apps/web/src/lib/arsip-sync.ts` — field baru di tipe proposal +
  client `applyAllArsipProposals()`.
- `apps/web/src/pages/SyncArsip.tsx` — tombol Terapkan Semua +
  konfirmasi + ringkasan, tampilkan deskripsi/genre/link, perbaikan
  baris diff.
- `apps/web/src/__tests__/sync-arsip.test.tsx` — fixture + 4 test baru.
- `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts` — versi 1.6.1 → 1.6.2.
- `docs/ARSIP_REFRESH.md`, `docs/API.md` — kontrak + route 122 → 123.

Tidak ada perubahan pada density slider v1.6.1 atau file lain di
luar kebutuhan fitur ini.

## Verifikasi

- Typecheck API + web bersih (`tsc --noEmit`, keduanya exit 0).
- **Test: API 21 file / 260 test, web 22 file / 174 test — total
  434 test, 0 gagal.** Termasuk test baru:
  - refresh membuat proposal cover-only (2 varian: chapter setuju +
    waktu kalah, dan tanpa progres PFL);
  - apply cover-only hanya ubah cover (deskripsi/genre/progres
    tidak berubah);
  - apply-all menerapkan semua + konflik dilewati + cover gagal
    tetap pending + ringkasan benar (termasuk apply-all kedua yang
    hanya me-retry sisanya);
  - apply add menyimpan description/genres/external_references
    (dicek via `GET /api/works/:id` + `GET /api/export`);
  - apply update mengganti deskripsi/genre + menambah link;
  - public mode 404 untuk apply-all (dan semua route refresh);
  - tanpa config 503 untuk refresh (tetap).
- Build privat + publik bersih (Vite).
- Grep bundle publik = **0** untuk `Terapkan Semua`, `arsip-sync`,
  `Sync Arsip`, `apply-all`, `applyAllArsip`,
  `Terapkan yang dicentang`. String versi `1.6.2` terkonfirmasi di
  bundle publik (info publik, seperti versi sebelumnya). Catatan:
  butir changelog v1.6.2 di `changelog.ts` sempat menyebut
  "Terapkan Semua di halaman Sync Arsip" sehingga grep menemukan —
  sudah diparafrase jadi "Terapkan sekaligus di halaman sinkronisasi
  Arsip" (pola yang sama seperti parafrase "Ctrl + scroll" di
  v1.6.1); `CHANGELOG.md` diparafrase sama supaya keduanya sinkron.
- Route count: **123** registrasi `app.get/post/put/patch/delete`
  di `routes/*.ts` (dihitung langsung via grep) — naik dari 122.
- Smoke test live (DB segar + migrasi 0014 + seed 11 karya, server
  API HTTP asli di 127.0.0.1:3102, stub Supabase HTTP di
  127.0.0.1:3457 — **tanpa key asli**, script
  `~/workspace/smoke-pfl-v162/smoke.mts`): **24/24 cek lolos** —
  401 tanpa sesi, login 200 + cookie sesi, refresh
  `{checked: 6, added: 2, updated: 3, conflicts: 1, failures: 0}`,
  6 proposal pending, proposal Damn membawa deskripsi/genre/link,
  proposal Sunshine cover-only, apply add Solo menyimpan
  deskripsi/genre/2 link, apply update Damn terblokir cover gagal
  (data tidak berubah — perilaku yang dirancang), apply cover-only
  Sunshine terblokir cover gagal, apply-all
  `{applied: 1, failed: 3, skipped: 1, total: 5}`, Komik Aneh tetap
  dibuat tanpa cover, apply ulang no-op, reject konflik, refresh
  kedua `{added: 0, updated: 5, conflicts: 1}` + 6 pending, kolom
  migrasi 0014 ada di skema.
- Prettier: semua file yang diubah lolos `--check` (file `.sql`
  bukan tipe yang dicek prettier repo ini).

## Batasan (10 Des 2026)

- **Live Supabase dengan service_role key asli belum dites** — itu
  langkah homelab (lihat "Deploy" di bawah).
- **Halaman `/sync-arsip` belum dicek visual di browser.**
- **Smoke test tidak membuktikan download cover yang berhasil:**
  host stub (127.0.0.1) tidak ada di allowlist cover PFL dan
  `/etc/hosts` read-only di VM ini, jadi cover dari stub selalu
  gagal download — smoke test menegaskan perilaku gagalnya (yang
  dirancang). Download cover yang berhasil dibuktikan test vitest
  (mock host `*.supabase.co`, yang memang allowlisted).
- Proposal `update`/`conflict` hanya membawa perubahan
  deskripsi/genre/link kalau berbeda dari data PFL **saat refresh**;
  kalau data PFL berubah setelah refresh (mis. user edit manual),
  apply tetap memakai nilai proposal — refresh ulang dulu kalau ragu.
- Test file `arsip-refresh.test.ts` sengaja order-dependent
  (describe berbagi satu DB seed, seperti v1.6.0) — menjalankan satu
  test apply-all saja (`-t`) gagal karena premis state-nya tidak
  terpenuhi; jalankan file utuh.

## Deploy ke homelab (untuk Gemini homelab / user)

1. Backup dulu: `cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261210-v162`
   (jangan timpa backup v1.6.0).
2. `cd ~/apps/PersonalFandomLibrary && git pull --ff-only origin main`
   (head harus sudah v1.6.2).
3. `docker compose up --build -d` (tidak ada perubahan
   `docker-compose.yml`; `.env` sudah berisi `SUPABASE_URL` +
   `SUPABASE_SERVICE_ROLE_KEY` dari deploy v1.6.0 — jangan karang
   key, jangan commit `.env`).
4. Verifikasi: health ok, migrasi 0014 ter-apply, footer sidebar
   **1.6.2**, api+web Up healthy.
5. **Penting: tekan Refresh lagi di halaman Sync Arsip.** 126
   proposal pending di homelab dibuat v1.6.0 tanpa field baru —
   refresh menimpa proposal pending lama dan membangun ulang dengan
   deskripsi/genre/link + proposal cover-only (3 cover manhwa yang
   kemarin tidak keusulkan kini muncul sebagai Update cover-only).
6. Setelah refresh, tombol **Terapkan Semua** bisa dipakai — tapi
   ingatkan user: dialog konfirmasi menyebut jumlah (126) dan
   konflik dilewati; yang gagal tetap pending.
