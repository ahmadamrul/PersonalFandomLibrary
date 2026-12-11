# Refresh Arsip dari Supabase — Kontrak (v1.7.0, 10 Des 2026)

> v1.6.3 menambah jendela konfirmasi + progress terapkan sekaligus,
> tiga host cover di allowlist, dan error apply persisten di atas
> kontrak v1.6.2 — aturan merge AND dan sifat read-only tidak berubah.

Tombol **Refresh dari Arsip** di halaman Sync Arsip (privat saja)
menarik katalog Arsip Buku Gua dari Supabase dan membangun **satu
proposal per judul** — tidak ada data karya yang berubah sebelum
Apply eksplisit. Dokumen ini kontrak fiturnya; implementasi:
`apps/api/src/lib/arsip-supabase.ts` (satu-satunya modul yang tahu
soal Supabase), `apps/api/src/routes/arsip-sync.ts`,
`apps/web/src/pages/SyncArsip.tsx`.

## Env yang dibutuhkan (server saja)

| Variabel                    | Isi                                                          |
| --------------------------- | ------------------------------------------------------------ |
| `SUPABASE_URL`              | URL project Supabase Arsip, mis. `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key project yang sama                           |

- **Wajib service_role, bukan anon/publishable key.** Query PostgREST
  anon ke tabel `comics` terbukti balik `[]` kosong karena RLS — anon
  tidak cukup untuk fitur ini.
- Salah satu kosong → refresh menjawab **503 `ARSIP_NOT_CONFIGURED`**
  ("Arsip Supabase belum dikonfigurasi"); semua fitur lain tidak
  terpengaruh — PFL tetap jalan penuh tanpa Supabase.
- **Read-only.** PFL tidak pernah menulis ke Supabase (tidak ada
  POST/PUT/DELETE ke sana). Key hanya di `.env` server (chmod 600),
  **tidak pernah di repo, log, atau chat**; key tidak pernah di-log
  (header Authorization tidak pernah dicetak).
- Tanpa SDK Supabase — fetch biasa + timeout 15 detik, seperti
  `lib/sources.ts`.

## Yang dibaca dari Supabase

- `comics` — `id, title, cover_url, reading_status, updated_at,
note, source_url, source_name, rating` (baris `deleted_at` tidak null
  dilewati, server-side dan client-side).
- `rating` Arsip (0–5, v1.7.0) dikonversi ke skala PFL 0–100
  (`rating × 20`, dibulatkan: 4 → 80, 4.5 → 90). Rating **0**
  berarti "belum dinilai" — dikonversi ke null ("tidak ada sinyal"),
  **tidak pernah** menimpa rating PFL dengan 0. Nilai di luar 0–5
  di-clamp; bukan angka → null.
- `reading_progresses` — `comic_id, chapter_label, client_updated_at`
  (baris `deleted_at` tidak null dilewati; progres terbaru per komik
  menang menurut `client_updated_at`).
- `chapter_label` (STRING) di-parse ke int: angka pertama, desimal
  di-floor (`"Chapter 21"` → 21, `"489.5"` → 489); label yang tidak
  bisa di-parse dilewati — **tidak pernah dikirim 0**.
- `reading_status` Arsip → PFL: `wantToRead` → planned, `reading` →
  reading, `completed` → completed, `dropped` → dropped (label
  Indonesia defensif; nilai tak dikenal → null).
- **Data lengkap (v1.6.2)** — tiga query enrichment best-effort
  (gagal satu query tidak menggagalkan refresh, datanya kosong saja):
  - `comic_sources` (`comic_id, name, url`) → link baca; link utama
    dari `comics.source_url`/`source_name` dulu, lalu sumber komik;
    dedupe per URL; nama kosong → hostname URL.
  - `library_labels` + `comic_labels` → **genre = label dengan
    `kind = 'genre'`** (terverifikasi di repo Arsip:
    `drift_comic_repository.dart` — kind hanya `genre` dan
    `collection`). Label `collection` TIDAK dipetakan ke PFL.
    Arsip tidak punya tags — PFL tags tetap kosong pada import Arsip.
  - `comics.note` → deskripsi karya PFL.
  - Pemetaan: deskripsi ← `note`, genre ← label `genre`,
    link ← `source_url` + `comic_sources`.

## Aturan merge AND (disetujui user, 9 Des 2026)

Lebih ketat dari last-write-wins v1.5.0. Untuk tiap komik Arsip yang
sudah ter-link ke PFL (via `arsip_sync_links` atau match judul
ternormalisasi seperti `normalizeImportTitle`):

| Kondisi                                                                                                                            | Hasil                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| chapter Arsip **lebih tinggi DAN** waktu Arsip **lebih baru**                                                                      | proposal `update`                                                                                                                                                                               |
| chapter Arsip lebih tinggi tapi waktu lebih lama, **atau** sebaliknya (satu sisi chapter lebih tinggi, sisi lain waktu lebih baru) | proposal `conflict` — tidak auto-apply, user pilih sisi manual                                                                                                                                  |
| PFL lebih tinggi **dan** lebih baru                                                                                                | **tidak ada proposal** (PFL sudah menang)                                                                                                                                                       |
| Komik Arsip tidak ada di PFL                                                                                                       | proposal `add`                                                                                                                                                                                  |
| PFL belum menyimpan chapter sama sekali                                                                                            | cek waktu dilewati (tidak ada yang dilindungi)                                                                                                                                                  |
| **Cover-only (v1.6.2)** — chapter/waktu tidak memicu update, tapi `cover_url` Arsip ada dan `cover_path` PFL masih null/berbeda    | proposal `update` yang **hanya membawa cover** (chapter/status/deskripsi/genre/link null = tidak berubah)                                                                                       |
| **Rating (v1.7.0)** — tidak ada perbedaan chapter, tapi rating Arsip > 0 dan berbeda dengan rating PFL (atau PFL masih null)       | proposal `update` yang membawa rating (lama → baru, format "—" atau "X/100"); rating ikut menumpang proposal `update` penuh dan proposal cover-only selama sisi Arsip tidak lebih lama dari PFL |

Rating adalah jalur seperti status/deskripsi/genre — **bukan
pelonggaran aturan chapter**: aturan AND di atas tetap berlaku apa
adanya; rating tidak pernah membuat chapter yang kalah jadi menang.
Rating Arsip 0/kosong tidak pernah memicu proposal sendirian.

Cover-only adalah jalur terpisah, **bukan pelonggaran aturan
chapter**: aturan AND di atas tetap berlaku apa adanya; cover tidak
pernah membuat chapter yang kalah jadi menang.

Aturan yang sama dipakai endpoint dorong chapter v1.5.0 (`POST
/api/sync/arsip/chapter`): apply hanya jika chapter kiriman lebih
tinggi **dan** waktunya lebih baru; selain itu `{ applied: false,
reason: "stale" }`. Ini menutup lubang v1.5.0: push chapter lebih
rendah dengan waktu lebih baru tidak lagi bisa menurunkan chapter PFL.

## Arti kind proposal

- **`add`** — komik Arsip belum ada di PFL. Apply: buat karya baru
  (mediaType `manga`) + link Arsip + progres + cover (best-effort;
  gagal download cover tidak menggagalkan, dilaporkan `coverError`)
  **+ deskripsi + genre + link baca** dari proposal (v1.6.2).
- **`update`** — Arsip menang menurut aturan AND, atau cover-only
  (v1.6.2), atau rating-only (v1.7.0). Apply: update progres/cover/status/rating sesuai proposal +
  tulis `progress_history` kalau chapter berubah + activity log.
  Kalau proposal membawa deskripsi/genre/link yang berbeda:
  deskripsi diganti, genre di-replace (hanya kalau daftar genre
  Arsip tidak kosong — genre kosong **tidak pernah** menghapus genre
  PFL), link ditambah yang belum ada saja (link buatan user **tidak
  pernah** dihapus). Kalau proposal membawa rating baru (`newRating`
  tidak null): `works.rating` diatur ke nilai itu; rating tidak
  pernah dihapus/di-nol-kan oleh proposal.
- **`conflict`** — chapter dan waktu berlawanan arah. Apply memakai
  sisi yang dipilih user (`{ side: "arsip" | "pfl" }`); sisi `pfl`
  menandai proposal applied **tanpa mengubah data**. Konflik
  **tidak pernah** ikut Terapkan Semua (dilewati, masuk `skipped`).

Konvensi field proposal: `new_* = null` berarti "tidak berubah"
(bukan "kosongkan"). Baris diff di UI sembunyi kalau nilai baru
null — penting untuk proposal cover-only yang `newChapter` dan
`newStatus`-nya null.

## Alur tombol refresh

1. Tekan **Refresh dari Arsip** (halaman Sync Arsip, privat saja).
2. API baca katalog Supabase → bangun proposal → jawab
   `{ checked, added, updated, conflicts, coverStats, failures[] }`.
   `checked` menghitung semua baris katalog yang diperiksa (termasuk
   baris yang di-skip, yang dilaporkan di `failures`). `coverStats`
   (v1.6.4) melaporkan asal cover tiap judul yang dicek:
   `{ fromCoverUrl, fromRelativePath, fromStorageListing, missing }`.
3. Proposal tampil per judul dengan badge Baru/Update/Konflik +
   diff lama-vs-baru (chapter, cover thumbnail lama vs baru, status,
   deskripsi, genre, link baca baru).
4. Centang → **Terapkan yang dicentang** (sisi Arsip) / **Tolak yang
   dicentang**, atau per baris Terapkan/Tolak; konflik punya tombol
   **Pakai Arsip** / **Pakai PFL**. **Terapkan Semua** (v1.6.2,
   jendela konfirmasi + progress v1.6.3) menerapkan semua proposal
   pending sekaligus — tombol membuka jendela konfirmasi dulu (kartu
   di tengah, menyebut jumlah proposal pending; konflik dilewati),
   lalu loop jalan per proposal dari client supaya jendela bisa
   menunjukkan progress live (spinner + "Menerapkan X dari N
   proposal…" + bilah progress + judul yang sedang diproses; tombol
   ditutup selama berjalan), dan selesai → ringkasan
   `{ applied, failed: [{ id, title, error }], skipped, total }`:
   yang gagal (mis. cover gagal di-download) tetap pending dan bisa
   dicoba lagi; yang sudah diterapkan sebelum gagal **tetap**
   diterapkan (tidak ada rollback). Endpoint server
   `POST /api/sync/arsip/proposals/apply-all` tetap ada dengan
   semantik yang sama untuk pemakaian API. Terapkan Semua TIDAK
   pernah jalan otomatis — selalu butuh Terapkan ditekan di jendela.
5. Satu proposal pending per `arsip_comic_id`: refresh ulang menimpa
   proposal pending lama untuk komik yang sama — tidak dobel.
   Proposal yang sudah applied/rejected tetap tersimpan sebagai
   riwayat. Apply ulang = no-op (`{ applied: false, error:
"not pending" }`).
6. **Setelah update ke v1.6.2, tekan Refresh lagi.** Proposal
   pending yang dibuat v1.6.0 tidak punya kolom deskripsi/genre/link
   (migrasi `0014` menambah kolomnya, tapi baris lama tetap null) —
   refresh ulang membangun ulang semuanya dengan data lengkap.

## Cover

- `cover_url` Arsip hanya masuk proposal kalau `cover_path` PFL
  masih null/berbeda. Cover lokal yang sudah ada **tidak pernah**
  diusulkan diganti.
- Download cover **hanya saat Apply**, via helper yang sudah ada
  (allowlist sudah termasuk `*.supabase.co`). Gagal download pada
  update/konflik membiarkan proposal tetap pending (bisa retry);
  pada add, karya tetap dibuat tanpa cover.
- Allowlist cover (v1.6.3): `thumbnail.komiku.org` (CDN thumbnail
  Komiku — Komiku sudah jadi sumber PFL; situs bacanya,
  `komiku.org`, tetap ditolak), `komikindo.ch` (host cover
  Komikindo), `cdn.toonverse.net` (CDN ToonVerse, sumber metadata
  Arsip seperti Shinigami). Ketiganya ditambahkan karena refresh
  live 10 Des 2026 membuktikan tiga cover ditolak HANYA karena
  host-nya belum ada di daftar (God of Martial Arts, Komik Please
  Don't Die!, Teacher's Efforts). Validasi MIME + batas 10 MB +
  timeout tidak berubah.

### Resolusi cover dari Storage (v1.6.4)

`comics.cover_url` sering KOSONG padahal file cover-nya ada di
bucket Storage Arsip **"covers"** (PUBLIC) dengan jalur
`<id-user>/<id-komik>/<slug>-cover-<timestamp>.webp` — diverifikasi
10 Des 2026 dari screenshot dashboard Supabase user (contoh:
`reincarnation-of-the-strongest-sword-god-cover-1786....webp`,
108.8 KB, image/webp). Web Arsip yang mengunggah ke sana; repo
Flutter Arsip hanya menyimpan cover di storage lokal perangkat,
jadi tidak ada `local_cover_path` yang bisa dibaca. Resolusi per
komik, berurutan:

1. `cover_url` URL http(s) penuh → dipakai apa adanya.
2. `cover_url` path relatif storage (mis. diawali `covers/` atau
   bentuk `<uuid>/<uuid>/<file>`) → dibangun jadi URL publik
   `{SUPABASE_URL}/storage/v1/object/public/covers/<path>`.
   Path traversal (`..`, backslash, kosong) ditolak.
3. `cover_url` null/kosong → bucket di-LIST
   (`POST /storage/v1/object/list/covers`, kunci service_role,
   hanya baca seperti PostgREST): satu list root menemukan
   folder id-user, lalu tiap komik tanpa cover di-list folder
   `<id-user>/<id-komik>/` (5 komik sekaligus) dan file gambar
   pertama menang — diutamakan nama mengandung "cover", lalu
   ekstensi gambar (.webp/.jpg/.jpeg/.png/.gif/.avif) dan MIME
   image/*. Listing best-effort penuh: list yang gagal (per komik
   maupun root) tidak pernah menggagalkan refresh; komik itu
   tetap tanpa cover.

Refresh mengembalikan `coverStats` (`{ fromCoverUrl,
fromRelativePath, fromStorageListing, missing }`) yang tampil di
ringkasan refresh di halaman. Backfill otomatis lewat mekanisme
proposal yang sudah ada: setelah deploy, Refresh lagi → karya
yang sudah match tapi cover-nya kini bisa di-resolve muncul
sebagai proposal Update cover-only → Terapkan → cover keisi.
Tidak ada migrasi data/backfill khusus; tidak ada karya yang
diubah di luar alur proposal.

### Fallback cover dari Storage saat apply (v1.6.5)

Celah v1.6.4: listing Storage di refresh HANYA jalan kalau
`cover_url` kosong. Dua cover live 10 Des 2026 membuktikan
celahnya — Komik Please Don't Die! (`cover download failed with
status 404` dari komikindo.ch, file sudah tidak ada di host itu)
dan Teacher's Efforts (`could not download cover ...: fetch
failed` dari cdn.toonverse.net, padahal URL yang sama tampil
normal di browser user) — padahal cover keduanya ADA di bucket
"covers" Arsip (user menegaskan). Karena `cover_url`-nya terisi,
PFL tidak pernah mencari di Storage; begitu download URL gagal,
tidak ada fallback sama sekali.

Sejak v1.6.5, apply proposal (Baru DAN Update) mencoba sekali
lagi sebelum menyerah: kalau download `newCoverUrl` gagal,
`resolveCoverFromStorageForComic(arsipComicId)` me-list bucket
yang sama seperti refresh (list root → folder id-user →
`<id-user>/<id-komik>/`, pakai ulang logika listing yang sama,
tanpa duplikasi) dan download URL publik hasil resolve itu.
Kalau fallback berhasil, apply lanjut seperti biasa dengan cover
itu dan pemakaiannya dicatat di log aktivitas
(`coverFromStorageFallback: true`) serta di jawaban apply;
kalau fallback juga gagal (tidak ada file, atau download-nya
gagal), apply mengembalikan error GABUNGAN yang menyebut kedua
percobaan (mis. `cover URL 404; tidak ada file cover di
Storage` / `...; fallback Storage juga gagal: ...`). Tanpa
konfigurasi Supabase di server, fallback dilewati diam-diam dan
error aslinya yang dikembalikan. Kalau URL hasil resolve sama
dengan URL yang baru gagal (mis. `cover_url` memang sudah URL
publik Storage), tidak dicoba ulang. Kegagalan satu proposal
tidak pernah menggagalkan proposal lain (perilaku Terapkan Semua
tidak berubah). Refresh TIDAK berubah: listing tetap hanya untuk
`cover_url` kosong, tanpa HEAD-check URL — refresh harus tetap
cepat dan read-only.

### Grid Library seragam + fallback cover rusak (v1.6.4)

- Judul kartu grid di-clamp 2 baris (`line-clamp-2`) dengan area
  judul tinggi tetap (`min-h-[2.75rem]`), jadi semua kartu dalam
  satu baris tingginya sama walau judul Arsip-nya panjang dan
  huruf kecil; judul lengkap tampil di tooltip. Teks judul tidak
  diubah. Perbaikan yang sama diterapkan di kartu grid beranda
  publik; tampilan list sudah `truncate` sejak dulu.
- Komponen `CoverImage` dipakai di semua tempat cover dirender
  (Library grid + list, WorkDetail, WorkWikiTab, PublicHome,
  thumbnail proposal SyncArsip/Updates): gambar yang gagal load
  (file hilang/rusak, host mati) jatuh ke placeholder inisial
  seperti saat cover memang kosong — bukan ikon gambar rusak +
  alt text.

## Error apply persisten (v1.6.3)

- Kolom `last_error` (TEXT NULL, migrasi `0015`) di
  `arsip_sync_proposals`: saat apply gagal (per baris maupun
  Terapkan Semua), pesan error disimpan ke proposal itu dan tampil
  di kartu proposal sampai diterapkan/ditolak/dibangun ulang oleh
  refresh. Sebelumnya error hanya ada di banner hasil yang hilang
  saat reload — user tidak bisa lagi melihat kenapa 3 proposal
  cover-only gagal.
- Refresh membangun ulang proposal pending (baris baru) sehingga
  `last_error` lama terhapus; proposal yang tidak dibangun ulang
  (mis. tidak ada di katalog saat refresh) menyimpan error lamanya.

## Endpoint (privat saja — mode public 404, tanpa sesi 401)

- `POST /api/sync/arsip/refresh` — tanpa body; jawaban seperti di
  atas. 503 kalau Supabase belum dikonfigurasi; 502 `UPSTREAM_ERROR`
  kalau Supabase gagal.
- `GET /api/sync/arsip/proposals` — pending saja, urut judul. Tiap
  item membawa `lastError` (v1.6.3): pesan error apply terakhir,
  null kalau belum pernah gagal.
- `POST /api/sync/arsip/proposals/:id/apply` — body
  `{ side?: "arsip" | "pfl" }` (hanya berarti untuk `conflict`).
  Sejak v1.6.5 jawaban apply yang memakai fallback Storage
  membawa `coverFromStorageFallback: true`.
- `POST /api/sync/arsip/proposals/apply-all` (v1.6.2) — tanpa body;
  jawaban `{ applied, failed: [{ id, title, error }], skipped,
total }`. Konflik dilewati (`skipped`); gagal cover tetap pending
  dan tercatat di `failed`.
- `POST /api/sync/arsip/proposals/:id/reject`.

## Batasan (10 Des 2026)

- Verifikasi live dengan service_role key asli **belum dilakukan** —
  langkah homelab: user menaruh key di `.env` server, restart API,
  buka halaman Sync Arsip, tekan Refresh, cek proposal muncul.
  Listing bucket Storage asli juga belum terverifikasi live
  (hanya mock di test + smoke test) — setelah deploy, cek
  `coverStats` di ringkasan refresh: `fromStorageListing` harus
  > 0 kalau memang banyak cover yang tadinya kosong.
- Fallback Storage saat apply (v1.6.5) juga belum terverifikasi
  live: setelah deploy v1.6.5, tekan Terapkan pada 2 proposal sisa
  (Komik Please Don't Die! dan Teacher's Efforts) — keduanya
  harus berhasil terapkan dengan cover dari Storage.
- Halaman Sync Arsip dan grid Library belum dicek visual di browser.
- Katalog dibatasi 1000 baris per query PostgREST (cukup untuk 132
  komik Arsip saat ini); judul duplikat di katalog dilaporkan di
  `failures`, bukan digabung.
- Proposal `update`/`conflict` hanya membawa perubahan
  deskripsi/genre/link kalau berbeda dari data PFL saat refresh;
  kalau data PFL berubah setelah refresh (mis. user edit manual),
  apply tetap memakai nilai proposal — refresh ulang dulu kalau
  ragu.
