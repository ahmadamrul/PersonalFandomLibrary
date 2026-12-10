# Pemeran / Cast Drama — Kontrak (v1.7.0, 10 Des 2026)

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

## Model data (migrasi 0016)

- `persons` — `id`, `tmdb_id` UNIQUE nullable, `mdl_id` UNIQUE
  nullable, `name`, `profile_path` (relatif, nullable), `biography`
  nullable. Satu orang bisa punya kedua id (ditemukan lewat sumber
  yang berbeda — didedupe by id sumber, fallback nama sama persis
  satu kandidat).
- `work_cast` — `work_id`, `person_id`, `character_name`,
  `order_index`; unik per (karya, orang, karakter); cascade delete.
- `person_credits` — `person_id`, `source` (`mydramalist` |
  `tmdb`), `external_show_id`, `media_type` (`drama` | `movie`),
  `title`, `character`, `year`, `poster_path` nullable; unik per
  (orang, sumber, acara). Confirm mengganti kredit **sumber itu
  saja** untuk orang itu (sumber lain dipertahankan).

## Endpoint

| Endpoint                           | Mode   | Keterangan                                                                        |
| ---------------------------------- | ------ | --------------------------------------------------------------------------------- |
| `POST /api/works/:id/cast/fetch`   | privat | Preview, tanpa tulis DB                                                           |
| `POST /api/works/:id/cast/confirm` | privat | Simpan pilihan user; respons `{ saved, photoFailures, notes }`                    |
| `GET /api/works/:id/cast`          | publik | Daftar pemeran karya                                                              |
| `GET /api/persons/:id`             | publik | Detail orang + filmografi (tiap kredit ikut `workId` library bila judulnya match) |
| `GET /api/portraits/:file`         | publik | Sajikan foto portrait lokal                                                       |

Tanpa `TMDB_API_KEY`, lookup TMDB menjawab 503 dengan pesan jelas
(perilaku lookup yang sudah ada, tidak diubah).

## UI

- **WorkDetail** — bagian **Pemeran**: grid foto + nama asli
  (link ke halaman orang) + nama karakter. Di mode privat, panel
  pengambilan (tombol Ambil Pemeran → preview dengan checkbox per
  baris → Simpan yang dipilih) dirender lewat prop
  `renderCastAdmin` dari router privat — modul panel privat tidak
  masuk bundle publik. Mode publik: Pemeran tampil read-only.
- **PersonDetail** (`/persons/:id`) — foto, nama, biografi,
  filmografi (judul + karakter + tahun, menaut ke karya library
  bila judulnya match). Read-only di kedua mode; nav tidak
  ditambah (orang hanya dijangkau dari halaman karya).
- **Library** — rating karya tampil di kartu sebagai
  "★ 80/100" (mode privat; sudah ada sebelum v1.7.0 — v1.7.0 yang
  mengisinya lewat Refresh Arsip).

## Batasan (10 Des 2026)

- Live fetch MyDramaList dari homelab belum terverifikasi
  (403 dari VM; kemungkinan lolos dari IP residensial, belum
  terbukti). Parser ditulis dari struktur halaman hasil crawl —
  belum terverifikasi terhadap HTML mentah asli.
- Live fetch cast TMDB butuh `TMDB_API_KEY` di `.env` server
  (belum ada — urusan user + Gemini homelab saat deploy).
- Unduhan gambar dari host gambar MDL dari homelab belum
  dibuktikan live (foto di smoke test memakai stub).
