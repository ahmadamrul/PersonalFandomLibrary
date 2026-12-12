# Refresh Arsip dari Supabase — Laporan (v1.6.0, 9 Des 2026)

Katalog Arsip Buku Gua sekarang bisa ditarik dari Supabase ke PFL
sebagai **proposal yang bisa di-review** — satu per judul, dengan
bedanya apa — dan tidak ada data karya yang berubah sebelum Apply
eksplisit. Aturan merge-nya **AND** (chapter lebih tinggi DAN waktu
lebih baru), lebih ketat dari last-write-wins v1.5.0.

## Aturan yang dipegang

- **PFL tetap jalan penuh tanpa Supabase.** Refresh adalah
  satu-satunya fitur yang bergantung ke Supabase; tanpa
  `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` di `.env` server,
  refresh menjawab 503 dan semua fitur lain tidak terpengaruh.
- **Read-only terhadap Supabase.** PFL tidak pernah menulis ke
  Supabase (tidak ada POST/PUT/DELETE ke sana). Key hanya di `.env`
  server (chmod 600), tidak pernah di repo, log, atau chat; header
  Authorization tidak pernah di-log.
- **Wajib service_role, bukan anon.** Query PostgREST anon ke tabel
  `comics` terbukti balik `[]` kosong karena RLS — anon tidak cukup.
- **Tidak ada yang berubah diam-diam.** Semua lewat proposal +
  Apply eksplisit; kalau ragu, pilih yang tidak mengubah data.
- **Tidak ada SDK Supabase** — fetch biasa + timeout 15 detik,
  seperti `lib/sources.ts`.

## Yang dibangun

### Modul baru `apps/api/src/lib/arsip-supabase.ts`

Satu-satunya modul yang tahu soal Supabase. `fetchArsipCatalog()`
baca env; kalau salah satu kosong, throw error jelas "Arsip
Supabase belum dikonfigurasi" (endpoint menjawab 503). Query
PostgREST: `comics?select=id,title,cover_url,reading_status,updated_at&deleted_at=is.null`
lalu
`reading_progresses?select=comic_id,chapter_label,client_updated_at&deleted_at=is.null`
(limit 1000), header apikey + Authorization Bearer service_role.
Progres terbaru per komik menang menurut `client_updated_at`;
`updatedAt` = waktu progres, fallback ke `updated_at` komik.
`parseArsipChapterLabel`: `"Chapter 21"` → 21, `"489.5"` → 489
(floor), `"Special"`/kosong → null — **tidak pernah 0**.
`mapArsipSupabaseStatus`: wantToRead → planned, reading → reading,
completed → completed, dropped → dropped (label Indonesia defensif;
tak dikenal → null).

### Migrasi `0013_arsip_refresh_proposals.sql` + `schema.ts`

Tabel baru `arsip_sync_proposals`: `id` PK, `arsip_comic_id`,
`work_id` NULL REFERENCES works, `title`, `kind`
('add'|'update'|'conflict'), `old_chapter`/`new_chapter` NULL,
`old_cover_path` NULL, `new_cover_url` NULL, `old_status`/`new_status`
NULL, `arsip_updated_at`/`pfl_updated_at` NULL, `status`
('pending'|'applied'|'rejected', default pending), `created_at`,
`decided_at` NULL, `updated_at`; index di comic id, status, work id.
Satu proposal pending per `arsip_comic_id` — refresh ulang menimpa
proposal pending lama untuk komik yang sama, bukan dobel; yang sudah
applied/rejected tetap sebagai riwayat.

### Aturan merge AND (disetujui user, 9 Des 2026)

Untuk tiap komik Arsip yang sudah ter-link ke PFL (via
`arsip_sync_links` atau match judul ternormalisasi seperti
`normalizeImportTitle`):

| Kondisi                                                     | Hasil                                        |
| ----------------------------------------------------------- | -------------------------------------------- |
| chapter Arsip lebih tinggi **DAN** waktu Arsip lebih baru   | proposal `update`                            |
| chapter lebih tinggi tapi waktu lebih lama, atau sebaliknya | proposal `conflict` — user pilih sisi manual |
| PFL lebih tinggi **dan** lebih baru                         | tidak ada proposal (PFL sudah menang)        |
| Komik Arsip tidak ada di PFL                                | proposal `add`                               |
| PFL belum menyimpan chapter sama sekali                     | cek waktu dilewati                           |

Aturan yang sama dipakai endpoint dorong chapter v1.5.0 (`POST
/api/sync/arsip/chapter`): apply hanya jika chapter kiriman lebih
tinggi **dan** waktunya lebih baru; selain itu `{ applied: false,
reason: "stale" }`. Ini menutup lubang v1.5.0: push chapter lebih
rendah dengan waktu lebih baru tidak lagi bisa menurunkan chapter
PFL. Contoh yang disetujui user: PFL ch 40 hari ini vs Arsip ch 37
kemarin → keduanya berakhir di 40 (push 37 ditolak, pull 40 ke
Arsip).

### Route baru di `apps/api/src/routes/arsip-sync.ts`

- `POST /api/sync/arsip/refresh` — tanpa body; fetch katalog
  Supabase, bangun proposal, jawab `{ checked, added, updated,
conflicts, failures[] }`. `checked` menghitung semua baris katalog
  yang diperiksa (termasuk baris yang di-skip, yang dilaporkan di
  `failures`). 503 `ARSIP_NOT_CONFIGURED` kalau belum dikonfigurasi;
  502 `UPSTREAM_ERROR` kalau Supabase gagal; judul duplikat di
  katalog dilaporkan di `failures`, bukan digabung.
- `GET /api/sync/arsip/proposals` — pending saja, urut judul.
- `POST /api/sync/arsip/proposals/:id/apply` — body
  `{ side?: "arsip" | "pfl" }` (hanya berarti untuk `conflict`).
  `add`: buat karya baru (mediaType `manga`) + link Arsip + progres +
  cover best-effort (gagal download → `coverError`, karya tetap
  dibuat). `update`: update progres/cover/status + `progress_history`
  kalau chapter berubah + activity log. `conflict` sisi `pfl`:
  ditandai applied tanpa mengubah data. Apply ulang = no-op
  (`{ applied: false, error: "not pending" }`). Cover gagal
  di-download pada update/konflik membiarkan proposal tetap pending
  (bisa retry) — konvensi yang sama seperti proposal update di
  `routes/updates.ts`.
- `POST /api/sync/arsip/proposals/:id/reject` — tolak; re-reject =
  no-op.
- Semua di bawah guard yang sudah ada: mode public 404, tanpa sesi
  401; tidak ada di `PUBLIC_GET_PREFIXES`. Endpoint push/pull v1.5.0
  tidak diubah selain aturan AND di atas.

### Cover

`cover_url` Arsip hanya masuk proposal kalau `cover_path` PFL masih
null/berbeda — cover lokal yang sudah ada tidak pernah diusulkan
diganti. Download cover **hanya saat Apply**, via helper yang sudah
ada (allowlist sudah termasuk `*.supabase.co`).

### UI privat — halaman baru `/sync-arsip`

`apps/web/src/pages/SyncArsip.tsx` + `apps/web/src/lib/arsip-sync.ts`
(client tipis lewat `request` dari `lib/works`): tombol "Refresh
dari Arsip", daftar proposal per judul dengan badge Baru/Update/
Konflik, diff lama-vs-baru (chapter, cover thumbnail lama vs baru,
status), checkbox + Apply/Reject terpilih dan per baris, konflik
punya tombol "Pakai Arsip" / "Pakai PFL", pesan 503 yang menjelaskan
env yang harus diisi. Nav sidebar "Sync Arsip" di bagian System
(`Layout.tsx`, daftar privat saja); route di `router.tsx` (privat
saja, **tidak** di `router-public.tsx`).

### Dokumen

- `docs/ARSIP_REFRESH.md` — kontrak lengkap: env, yang dibaca dari
  Supabase, aturan merge AND, arti kind, alur tombol refresh, cover,
  endpoint, batasan.
- `docs/API.md` — hitungan route 118 → **122** (+4 route refresh).
- `.env.example` — placeholder `SUPABASE_URL` /
  `SUPABASE_SERVICE_ROLE_KEY` (tanpa nilai asli).

### Versi 1.5.0 → 1.6.0

`package.json`, `README.md`, `CHANGELOG.md`,
`apps/web/src/lib/changelog.ts` (entri diparafrase tanpa literal path
endpoint, supaya grep bundle publik tetap 0 — pola yang sama seperti
v1.5.0).

## Verifikasi

- Typecheck API + web: bersih.
- Test API: **21 file / 257 test lolos** (v1.5.0: 21 file / 241 —
  tambah 1 file, 16 test baru: 1 kasus AND di `arsip-sync.test.ts`
  - 15 di `arsip-refresh.test.ts`: refresh membangun add/update/
    conflict dari katalog kalengan; dedupe refresh kedua; apply update
    (chapter pindah + cover + riwayat); apply konflik sisi pfl (tidak
    berubah) dan sisi arsip; apply add (work + link + progres + cover);
    apply add saat cover gagal; apply ulang no-op; 404 id tak dikenal;
    reject + re-reject no-op; parse chapter label; map status; fetch
    katalog kalengan + UPSTREAM_ERROR; 503 tanpa config; mode public
    404).
- Test web: **21 file / 157 test lolos** (v1.5.0: 21 file / 152 —
  tambah 1 file, 5 test baru di `sync-arsip.test.tsx`: daftar
  proposal + badge + diff; tombol pilih sisi di konflik; tombol
  refresh memanggil endpoint + ringkasan; centang → apply mengirim
  ID; "Pakai PFL" mengirim side `pfl`).
- **Total: 414 test, 0 gagal.**
- Build privat + publik: bersih. String `1.6.0` terkonfirmasi di
  bundle publik; grep bundle publik `/api/sync` = **0**,
  `arsip-sync` = **0**, `Sync Arsip` = **0**, `Pembaruan` = **0**,
  `pending-count` = **0**. Bundle privat mengandung "Sync Arsip"
  (halaman + nav) seperti yang diharapkan.
- Smoke test live (DB segar + migrasi 0013 + seed 11 karya, server
  API HTTP asli di 127.0.0.1:3101, stub Supabase HTTP di
  127.0.0.1:3456 — **tanpa key asli**, script
  `/tmp/smoke160/smoke.mts`): **20/20 cek lolos** — 401 tanpa sesi,
  login 200 + cookie sesi, refresh `{checked: 5, added: 1, updated:
1, conflicts: 1, failures: 1}`, 3 proposal pending (Damn
  Reincarnation update 21→32, Overgeared konflik, Solo Leveling
  add), Legendary Hero tanpa proposal (chapter sama 1302), apply add
  membuat work + progres ch 179 reading, apply update terblokir
  cover gagal (applied=false, chapter tetap 21 — perilaku yang
  dirancang), apply konflik sisi pfl (chapter tetap 2059), apply
  ulang no-op, reject, 0 pending tersisa, refresh kedua mengusulkan
  lagi komik yang kondisinya belum berubah (damn + overgeared) tapi
  tidak Solo Leveling (sudah sinkron).

## Batasan (9 Des 2026)

- **Live Supabase dengan service_role key asli belum dites** — itu
  langkah homelab: user menaruh key di `.env` server, restart API,
  buka halaman Sync Arsip, tekan Refresh, cek proposal muncul.
- Halaman `/sync-arsip` belum dicek visual di browser.
- Katalog dibatasi 1000 baris per query PostgREST (cukup untuk 132
  komik Arsip saat ini).
- Cover Arsip yang gagal di-download saat apply update/konflik
  membiarkan proposal pending — sengaja, supaya bisa retry setelah
  masalah jaringan/host teratasi (terbukti di smoke test: host cover
  contoh tidak terjangkau → applied=false, data tidak berubah).
- Judul yang diawali "The" tidak dianggap sama dengan tanpa "The"
  oleh pencocokan judul ternormalisasi (terbukti di smoke test:
  stub awal memakai judul tanpa "The" → proposal `add`; setelah
  diperbaiki ke judul seed persis, tidak ada proposal) — ini perilaku
  pencocokan yang sudah ada, bukan bug baru.
