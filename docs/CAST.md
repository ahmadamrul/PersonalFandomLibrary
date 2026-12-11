# Pemeran / Cast Drama — Kontrak (v1.7.0 + manual v1.7.1 + sosmed v1.7.4, 11 Des 2026)

Data pemeran (aktor + karakter yang dimainkan + filmografi) untuk
karya drama. Sumber **utama: MyDramaList** (HTML publik, tanpa kunci,
tanpa login). **TMDB hanya cadangan**, dipakai hanya kalau
`TMDB_API_KEY` sudah terpasang di env server; tanpa kunci, jalur
TMDB dilewati (bukan error yang menggagalkan MyDramaList).

## Cara pakai (dua langkah, tidak ada yang diterapkan diam-diam)

1. Di halaman karya (mode privat), bagian **Pemeran** → tombol
   **Ambil Pemeran**. Server mengambil preview pemeran — **tanpa
   menulis database** — dan menampilkannya: foto, nama asli aktor,
   nama karakter, peran (Utama/Pendukung/Tamu), plus judul drama
   yang cocok menurut sumber supaya user bisa memverifikasi sebelum
   menyimpan.
2. Centang baris yang mau disimpan → **Simpan yang dipilih**.
   Server menyimpan orang + pemeran karya + filmografi per orang,
   mengunduh foto profil ke `storage/portraits/`, dan menyimpan
   link drama sumber sebagai external reference bila belum ada
   (supaya pengambilan berikutnya langsung pakai link, tanpa search
   ulang). Mengambil ulang lalu menyimpan lagi **mengganti** pemeran
   karya itu dengan pilihan terbaru.

## Resolusi drama sumber

Untuk satu karya, urutannya:

1. **Link tersimpan** — external reference karya yang mengarah ke
   halaman drama MyDramaList (`mydramalist.com/{id}-{slug}`) atau
   halaman TMDB (`themoviedb.org/tv/{id}` atau `/movie/{id}`).
   Migrasi 0016 membackfill link TMDB + MyDramaList untuk 8 drama
   seed (Sunshine Through the Rain, The First Frost, Never Ending
   Summer, Love For You, Twelve Letters, Lighter and Princess,
   Falling Into Your Smile, Eat Run Love).
2. **Search judul** — kalau tidak ada link tersimpan: cari di
   MyDramaList lewat halaman search (`/search?q=<judul>`, lalu
   `originalTitle` kalau ada dan berbeda), ambil kecocokan terbaik
   (skor ≥ 85, logika yang sama seperti resolve link). Preview
   **wajib** menampilkan judul drama yang cocok — user yang
   memverifikasi, bukan server yang menebak diam-diam.
3. **Fallback TMDB** — kalau MyDramaList gagal (tidak ketemu /
   diblokir) DAN `TMDB_API_KEY` ada: cari di TMDB dengan cara yang
   sama (TV dulu untuk drama, film dulu untuk film; skor ≥ 85).
4. Kalau keduanya gagal: error 502 yang menyebut alasan tiap
   sumber (mis. "MyDramaList: ditolak akses ...; TMDB: kunci belum
   diatur"). Tanpa kunci, kegagalan MyDramaList bukan 503 soal kunci.

## Tambah pemeran manual (v1.7.1)

Untuk kasus fetch server-side MyDramaList diblokir Cloudflare dari
homelab (kasus live 10 Des 2026: "Ambil Pemeran" di Sunshine gagal
403, kunci TMDB belum ada): pemeran diisi MANUAL, satu-satu per
drama, oleh LYNX — data dibaca dari halaman MyDramaList lewat
browser lalu diketik ke PFL. Tidak ada fetch sumber di jalur ini.

- Form di bagian **Pemeran** halaman karya (mode privat), tombol
  **Tambah pemeran manual**: Nama aktor*, Nama karakter*, Peran
  (dropdown Utama/Pendukung/Tamu, default Pendukung), URL foto
  (opsional), Link MyDramaList orang (opsional), Filmografi
  (opsional, textarea, satu drama per baris "Judul — Karakter
  (Tahun)"; tahun dan karakter boleh kosong; pemisah boleh em dash
  (—), en dash (–), atau strip (-) dengan spasi).
- Simpan langsung menulis satu baris pemeran (aksi eksplisit user).
  Orang di-upsert by mdlId (di-parse dari link orang, harus halaman
  `/people/{id}-...` — link lain ditolak 400) atau nama
  ternormalisasi (case-insensitive, seperti matchWork); kalau orang
  sudah ada, dipakai yang itu (tidak duplikat). Duplikat
  (karya, orang, karakter) ditolak 409.
- Foto (opsional) diunduh ke `storage/portraits/` dengan aturan yang
  sama seperti confirm; gagal = simpan tanpa foto + `photoFailed`
  beserta alasan, bukan gagal total.
- Filmografi disimpan sebagai kredit sumber `manual`
  (`external_show_id` = hash FNV-1a 31-bit judul ternormalisasi —
  kredit manual tidak punya id sumber; judul yang sama = acara yang
  sama), `media_type` `drama`, maks 20 kredit per orang. Kredit
  manual **digabung** (bukan diganti): yang sudah ada dipertahankan,
  yang baru ditambah; kelebihan di atas 20 dilewati dengan catatan.
- Hapus satu baris: tombol **Hapus** di tiap kartu pemeran (mode
  privat) dengan konfirmasi inline dua langkah (bukan
  `window.confirm`). Hanya baris `work_cast` yang dihapus; orang +
  filmografinya tetap.

## MyDramaList — batasan yang sudah diketahui

- `mydramalist.com` di balik Cloudflare. Curl dari VM (10 Des 2026
  ~15:41 WIB) ke halaman orang mengembalikan **HTTP 403**. Dari
  homelab (IP residensial IndiHome) kemungkinan lolos seperti kasus
  Komiku dulu — **tapi tidak dijamin**. Kode fetch MDL gagal
  graceful per karya (pesan jelas, bukan crash) + fallback TMDB.
  **Live fetch MDL dari homelab belum terverifikasi** — buktikan
  setelah deploy.
- URL drama: `mydramalist.com/{id-numerik}-{slug}` — slug **wajib**;
  URL numerik saja mengembalikan HTTP 500 (terverifikasi).
  Halaman cast: `/{id}-{slug}/cast`. Halaman orang:
  `/people/{id}-{slug}`.
- Parser defensif (HTML bisa berubah): kalau pola yang dicari tidak
  ketemu, kembalikan error yang jelas, bukan data karangan. Nol
  pemeran di halaman cast = `PARSE_ERROR`, bukan daftar kosong.
  Karakter diambil dari baris pertama setelah nama; penanda episode
  `(Ep. x)` dibuang; label peran `(Main Role)` di ujung nama
  karakter di filmografi dibuang.
- Filmografi halaman orang: baris `TV Show` (variety) dilewati;
  `Movie` → movie, sisanya tv; maks 20 kredit per orang, urut
  halaman (terbaru dulu).

## Foto profil — wajib lokal, jangan hotlink

- Saat confirm, tiap foto profil diunduh ke
  `storage/portraits/` (nama file disanitasi, validasi MIME gambar,
  batas 10 MB, timeout 15 detik, allowlist host gambar:
  `i.mydramalist.com` dan `image.tmdb.org`). DB hanya menyimpan
  path relatif (`profilePath`, mis. `portraits/nama-abc.jpg`).
- **Preview sebelum confirm** boleh menampilkan foto dari URL
  sumber langsung (hanya untuk preview di browser user); hasil
  akhir yang tersimpan HARUS file lokal.
- Kalau unduhan satu foto gagal (mis. 403 dari host gambar):
  **jangan gagalkan seluruh confirm** — orang itu disimpan tanpa
  foto (fallback inisial di UI, seperti cover) dan namanya masuk
  `photoFailures` beserta alasannya. Kalau **semua** foto gagal,
  confirm tetap berhasil menyimpan data pemeran (nama + karakter +
  filmografi) dan melaporkan foto-foto yang gagal diunduh.
- Poster filmografi **tidak** diunduh (TMDB: path poster
  `image.tmdb.org` dipakai langsung di UI bila ada; MDL: tanpa
  poster).
- Foto disajikan lewat `GET /api/portraits/:file` (publik, seperti
  cover — hanya file di dalam `storage/portraits/`, traversal
  ditolak 400, file tidak ada 404).

## Model data (migrasi 0016 + 0017)

- `persons` — `id`, `tmdb_id` UNIQUE nullable, `mdl_id` UNIQUE
  nullable, `name`, `profile_path` (relatif, nullable), `biography`
  nullable. Satu orang bisa punya kedua id (ditemukan lewat sumber
  yang berbeda — didedupe by id sumber, fallback nama sama persis
  satu kandidat). Migrasi 0016 sempat memaksa minimal satu id
  terisi (CHECK); **migrasi 0017 menghapus CHECK itu** supaya entri
  manual tanpa link bisa disimpan — kedua id boleh NULL untuk entri
  manual. Recreate tabel via temp table di dalam transaksi migrator;
  data dipertahankan.
- `work_cast` — `work_id`, `person_id`, `character_name`, `role`
  (`main` | `support` | `guest`, default `support`, migrasi 0017),
  `order_index`; unik per (karya, orang, karakter); cascade delete.
  Entri manual menempel di akhir (`order_index` = max + 1).
- `person_credits` — `person_id`, `source` (`mydramalist` |
  `tmdb` | `manual`), `external_show_id`, `media_type` (`drama` |
  `movie`), `title`, `character`, `year`, `poster_path` nullable;
  unik per (orang, sumber, acara). Confirm mengganti kredit
  **sumber itu saja** untuk orang itu (sumber lain dipertahankan);
  kredit `manual` digabung (bukan diganti), maks 20 per orang.
- `person_social_links` (v1.7.4, migrasi 0018) — `person_id`
  (FK cascade), `platform` (`instagram` | `weibo` | `douyin` |
  `xiaohongshu` | `x` | `tiktok` | `youtube` | `other`),
  `handle` nullable, `url`, `verified` INTEGER 0/1 (default 0);
  unik per (orang, platform, url). Platform divalidasi di app
  layer (Zod), bukan CHECK — mengikuti konvensi repo.

## Media sosial orang (v1.7.4)

- Tautan diketik manual di halaman orang (mode privat): platform
  dari daftar, handle opsional, URL wajib, centang "terverifikasi"
  hanya untuk akun resmi yang sudah dicek (bukan akun fans).
  **Tidak ada fetch ke platform mana pun** — server hanya
  menyimpan tautan yang diketik.
- Duplikat (orang, platform, url) ditolak 409. Hapus per tautan
  (konfirmasi dua langkah); orang dihapus → tautannya ikut terhapus
  (cascade).
- Dua tautan Instagram terverifikasi yang sudah ada di seed
  (Yang Chaoyue, Zhang Ruonan) adalah `externalLinks` level karya
  dan TIDAK dipindah ke tabel ini — keduanya tetap apa adanya.

## Endpoint

| Endpoint                                    | Mode   | Keterangan                                                                                                                                                    |
| ------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/works/:id/cast/fetch`            | privat | Preview, tanpa tulis DB                                                                                                                                       |
| `POST /api/works/:id/cast/confirm`          | privat | Simpan pilihan user; respons `{ saved, photoFailures, notes }`                                                                                                |
| `POST /api/works/:id/cast/manual`           | privat | Tambah satu pemeran manual (data diketik, tanpa fetch); duplikat → 409; respons `{ personId, castId, ..., photoFailed, creditsAdded, creditsSkipped, notes }` |
| `DELETE /api/works/:id/cast/:castId`        | privat | Hapus satu baris pemeran (orang + kredit tetap); respons `{ deleted: true }`                                                                                  |
| `GET /api/works/:id/cast`                   | publik | Daftar pemeran karya (kini ikut id baris + peran)                                                                                                             |
| `GET /api/persons/:id`                      | publik | Detail orang + filmografi (tiap kredit ikut `workId` library bila judulnya match)                                                                             |
| `GET /api/persons/:id/socials`              | publik | Daftar media sosial orang (v1.7.4)                                                                                                                            |
| `POST /api/persons/:id/socials`             | privat | Tambah satu tautan sosmed manual (v1.7.4); duplikat → 409                                                                                                     |
| `DELETE /api/persons/:id/socials/:socialId` | privat | Hapus satu tautan sosmed (v1.7.4); respons `{ deleted: true }`                                                                                                |
| `GET /api/portraits/:file`                  | publik | Sajikan foto portrait lokal                                                                                                                                   |

Tanpa `TMDB_API_KEY`, lookup TMDB menjawab 503 dengan pesan jelas
(perilaku lookup yang sudah ada, tidak diubah).

## UI

- **WorkDetail** — bagian **Pemeran**: grid foto + nama asli
  (link ke halaman orang) + nama karakter + peran
  (Utama/Pendukung/Tamu). Di mode privat, panel pengambilan (tombol
  Ambil Pemeran → preview dengan checkbox per baris → Simpan yang
  dipilih) dan panel tambah manual dirender lewat prop
  `renderCastAdmin` dari router privat, dan tombol hapus per baris
  lewat prop `renderCastRowActions` — modul panel privat tidak
  masuk bundle publik. Mode publik: Pemeran tampil read-only.
- **PersonDetail** (`/persons/:id`) — foto, nama, biografi,
  media sosial (v1.7.4: daftar tautan + handle + penanda
  terverifikasi; tampil di kedua mode), filmografi (judul +
  karakter + tahun, menaut ke karya library bila judulnya match).
  Di mode privat, panel tambah sosmed dirender lewat prop
  `renderSocialsAdmin` dari router privat, dan tombol hapus per
  tautan lewat prop `renderSocialRowActions` — modul panel privat
  tidak masuk bundle publik. Read-only di mode publik; nav tidak
  ditambah (orang hanya dijangkau dari halaman karya).
- **Library** — rating karya tampil di kartu sebagai
  "★ 80/100" (mode privat; sudah ada sebelum v1.7.0 — v1.7.0 yang
  mengisinya lewat Refresh Arsip).

## Batasan (10 Des 2026)

- Live fetch MyDramaList dari homelab **terbukti diblokir**
  (HTTP 403 Cloudflare — cek curl dari homelab + "Ambil Pemeran"
  di Sunshine, 10 Des 2026 ~17:08 WIB). Karena itu jalur manual
  v1.7.1 yang dipakai untuk mengisi cast (LYNX baca halaman MDL
  lewat browser, ketik ke PFL). Parser ditulis dari struktur
  halaman hasil crawl — belum terverifikasi terhadap HTML mentah
  asli.
- Live fetch cast TMDB butuh `TMDB_API_KEY` di `.env` server
  (belum ada — urusan user + Gemini homelab saat deploy).
- Unduhan gambar dari host gambar MDL dari homelab belum
  dibuktikan live (foto di smoke test memakai stub).
- Deploy homelab v1.7.1 + pengisian pemeran manual live untuk
  8 drama + cek visual form belum dilakukan.
