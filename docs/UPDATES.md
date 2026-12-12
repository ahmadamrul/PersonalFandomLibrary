# Pembaruan (auto-update dengan diff-review) — v1

Fitur **Pembaruan** mengecek karya yang kamu pantau ke sumber eksternal
(MangaDex / Jikan / AniList / Shinigami / Komiku), lalu mengubah setiap perbedaan menjadi
**proposal** yang harus kamu setujui satu-satu. Halaman: **Pembaruan**
(menu Sistem, privat saja).

## Aturan mutlak: tidak ada auto-apply

Tidak ada satu pun perubahan yang diterapkan otomatis. `POST
/api/updates/check` hanya **membaca** sumber dan **membuat proposal
pending** — data karya tidak berubah, cover tidak di-download.
Perubahan baru terjadi saat kamu menekan **Terapkan** untuk proposal
yang dicentang. Proposal yang tidak kamu setujui bisa **ditolak**.

## Cara pakai

1. **Tambah pantauan (watchlist).** Di halaman Pembaruan, pilih karya,
   pilih sumber, isi External ID, lalu "Tambah pantauan".
   - MangaDex: UUID manga di URL, mis. `f9c33607-…` dari
     `mangadex.org/title/f9c33607-…`.
   - Jikan: angka ID MyAnimeList di URL, mis. `123`.
   - AniList: angka ID di URL AniList, mis. `123`.
   - Shinigami: UUID series di URL, mis. `6db525c6-ef1e-4292-b169-dc4b6ade7484`
     dari `s1.shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484`.
     Tempel link series di kolom URL sumber → sumber + External ID
     terisi otomatis (sama seperti sumber lain).
   - Komiku: slug judul di URL, mis. `fairy-tail` dari
     `komiku.org/manga/fairy-tail/`. Tempel link judul
     (`komiku.org/manga/<slug>/`) atau link chapter
     (`komiku.org/<slug>-chapter-<nomor>/`) di kolom URL sumber →
     sumber + External ID terisi otomatis.
   - URL sumber boleh diisi (opsional) supaya proposal menampilkan
     tautan "Lihat di sumber".
   - Satu karya hanya boleh dipantau sekali per sumber (duplikat → 409).
2. **Cek update.** Tekan "Cek update" — semua karya di watchlist dicek
   ke sumbernya. Hasilnya: jumlah karya dicek, jumlah proposal baru,
   dan daftar karya yang gagal dicek beserta alasannya.
3. **Diff-review.** Setiap proposal menampilkan nilai lama vs nilai
   baru berdampingan. Proposal cover menampilkan gambar lama vs baru.
   Proposal yang menandai karya tamat (status baru `completed`)
   diberi badge **"Ending terdeteksi"**.
4. **Terapkan / tolak.** Centang proposal, lalu "Terapkan yang
   dicentang" atau "Tolak yang dicentang". Menerapkan proposal
   mengubah baris karya dan mencatatnya di Activity Log
   (`update_apply`, lengkap dengan nilai lama dan baru). Menolak hanya
   mengubah status proposal menjadi `rejected`.
5. **Riwayat.** Proposal yang sudah diterapkan / ditolak tampil di
   bagian Riwayat halaman yang sama.

Badge angka di menu sidebar "Pembaruan" menunjukkan jumlah proposal
pending saat ini dan ikut ter-refresh setelah cek / terapkan / tolak.

## Flow link — tambah karya dari link sumber saja

Sejak v1.3.0, halaman Pembaruan menerima **link judul sumber saja** —
tanpa karya yang sudah ada di library dan tanpa mengisi External ID
manual. Sumber yang dikenali sama dengan watchlist biasa: MangaDex,
Jikan, AniList, Shinigami, Komiku (semuanya sudah ada di
`parseSourceUrl`).

### Cara pakai

1. **Tempel link judul sumber** di kolom link. Link dikenali dari
   polanya — sumber + External ID terisi dari link, lalu halaman
   memanggil `POST /api/updates/resolve` (lihat di bawah).
2. **Metadata terdeteksi**: judul, status, chapter/episode terbaru,
   total chapter/episode, dan cover (kalau sumber melaporkannya).
3. **Karya dicocokkan otomatis** (lihat "Pencocokan judul" di bawah).
   Kalau cocok, karya itu terpilih otomatis dan bisa langsung
   ditambah ke watchlist seperti cara biasa (langkah 1 di "Cara
   pakai" di atas).
4. **Kalau tidak cocok**, muncul tombol **"Buat karya baru dari link
   ini"**. Satu klik → karya dibuat dari metadata yang terdeteksi
   **dan** watchlist ditambah, dalam satu langkah.

### Pencocokan judul

Judul dari sumber dinormalisasi dulu sebelum dibandingkan dengan
judul karya di library: diubah ke lowercase, tanda baca dibuang,
spasi berlebih dirapikan.

| Kondisi                                   | Skor                     |
| ----------------------------------------- | ------------------------ |
| Judul sama persis setelah normalisasi     | 100                      |
| Salah satu judul mengandung judul lainnya | 85                       |
| Selain itu                                | Persentase token-overlap |

Skor di bawah **60 dianggap tidak cocok** — tidak ada karya yang
terpilih otomatis. `match` di respons resolve berisi karya dengan
skor tertinggi, atau `null` kalau tidak ada yang mencapai threshold.

### Buat karya baru dari link

`POST /api/updates/create-from-link` (lihat di bawah) membuat karya
dari metadata hasil resolve dan langsung menambah watchlist untuk
karya itu. Yang perlu diketahui:

- Cover gagal di-download **tidak menggagalkan** pembuatan karya —
  karya tetap dibuat (tanpa cover), watchlist tetap ditambah.
- Judul yang sudah ada di library → **409** (duplikat); karya tidak
  dibuat dua kali. Kalau judulmu sudah ada tapi tidak terdeteksi
  sebagai cocok (skor < 60), pilih karyanya manual lewat form
  watchlist biasa.
- Karya baru dibuat dengan `mediaType` dari body request (atau dari
  metadata sumber bila tidak diisi); status dan chapter awal mengikuti
  yang dilaporkan sumber.

### Endpoint flow link (privat saja)

| Method | Path                            | Keterangan                                                      |
| ------ | ------------------------------- | --------------------------------------------------------------- |
| POST   | `/api/updates/resolve`          | Resolve link → metadata + match, **tanpa tulis DB**             |
| POST   | `/api/updates/create-from-link` | Buat karya + watchlist dari link (201; 409 bila duplikat judul) |

`POST /api/updates/resolve` — body `{ sourceUrl }`, respons:

```json
{
  "source": "mangadex",
  "externalId": "f9c33607-…",
  "title": "Judul Karya",
  "status": "reading",
  "latestChapter": 42,
  "latestEpisode": null,
  "totalChapter": 42,
  "totalEpisode": null,
  "coverUrl": "https://…",
  "mediaType": "manga",
  "match": { "workId": "<id>", "title": "Judul Karya", "score": 100 }
}
```

Field `status`, `latestChapter`, `latestEpisode`, `totalChapter`,
`totalEpisode`, dan `coverUrl` hanya ada kalau sumber
melaporkannya. `match` berisi karya dengan skor tertinggi, atau
`null` kalau tidak ada yang mencapai threshold 60. Error: **400**
link tidak dikenali (pola URL tidak cocok dengan sumber mana pun),
**502** sumber gagal dihubungi / gagal dibaca.

**Resolve parsial (v1.6.6):** kalau sumber tidak bisa dihubungi tapi
link-nya sendiri sudah mengidentifikasi sebuah karya — lewat tautan
tersimpan yang mengarah ke sumber + id yang sama, atau slug judul di
link (MangaDex) yang cocok dengan judul karya — resolve tetap
menjawab 200 dengan `match` terisi dan `snapshotError` berisi pesan
gagal fetch-nya; judul/metadata dari sumber kosong. UI memilih karya
itu otomatis dan menampilkan `snapshotError` sebagai peringatan,
bukan kegagalan resolve. Kalau tidak ada karya yang cocok, tetap
502 seperti dulu. `create-from-link` dengan link yang sama menjawab
409 (karya sudah ada), bukan 502.

`POST /api/updates/create-from-link` — body `{ sourceUrl,
mediaType? }`, respons 201 `{ work, watchlist }`. Error: **400**
link tidak dikenali, **409** judul sudah ada di library, **502**
sumber gagal.

### Batasan flow link

- **Tidak ada auto-apply proposal.** Flow link hanya membuat karya +
  watchlist; perubahan data karya tetap lewat proposal diff + centang
  seperti biasa (lihat "Aturan mutlak" di atas).
- **Komiku**: resolve dari VM/server non-Indonesia ditolak Cloudflare
  403 — resolve gagal graceful (502 untuk link itu), resolve link
  sumber lain tetap jalan. **Verifikasi live dari PC/homelab user
  masih tertunda.**
- **Kolom External ID tetap ada** sebagai fallback manual kalau link
  tidak ke-detect (mis. pola URL sumber berubah) — tambah watchlist
  lewat cara biasa.

## Yang dicek — dan yang tidak

Yang dideteksi v1 (per karya, sesuai yang dilaporkan sumber):

| Field            | Keterangan                                         |
| ---------------- | -------------------------------------------------- |
| `latest_chapter` | Chapter terbaru (MangaDex `lastChapter`)           |
| `latest_episode` | Episode terbaru                                    |
| `status`         | Status karya (`reading` / `completed` / `planned`) |
| `total_chapter`  | Total chapter yang diketahui sumber                |
| `total_episode`  | Total episode yang diketahui sumber                |
| `cover`          | URL cover baru dari sumber                         |

Yang **TIDAK** dideteksi v1 — ini sengaja di luar cakupan:

- Hubungan baru, istri/pasangan baru, atau perubahan relasi karakter.
- Detail ending / spoiler / sinopsis.
- Genre, tag, atau deskripsi baru.

Untuk hal-hal di atas, pakai jalur chat (tanya LYNX/PELY dulu, lalu
update manual) — bukan fitur ini.

## Sumber data dan batasnya

Semua sumber **gratis, tanpa API key**:

- **MangaDex** — `GET api.mangadex.org/manga/{id}?includes[]=cover_art`.
  Status `ongoing`/`hiatus` dipetakan ke `reading`, `completed` ke
  `completed`. Cover dari `uploads.mangadex.org`.
- **Jikan** — `GET api.jikan.moe/v4/manga/{id}` atau `/anime/{id}`
  (anime bila `mediaType` karya = `anime`, selain itu manga). Jikan
  meminta maksimal **~3 request/detik**, jadi pemanggilan dijeda
  minimal 350 ms. Status `Finished`/`Finished Airing` → `completed`,
  `Publishing`/`Currently Airing` → `reading`, sisanya → `planned`.
- **AniList** — `POST graphql.anilist.co` (query `Media`). External ID
  harus angka. `FINISHED` → `completed`, `RELEASING`/`HIATUS` →
  `reading`, `CANCELLED`/`NOT_YET_RELEASED` → `planned`.
- **Shinigami** — API `https://api.shinigami.io/v1`, gratis tanpa API
  key, bisa diakses dari server (VM). **Bukan scraping HTML**: website
  Shinigami adalah React SPA dan memblokir akses dari server
  non-Indonesia (`COUNTRY NOT ALLOWED`) plus bot-wall di browser —
  adapter memakai API saja.
  - `GET /manga/detail/{uuid}` → `{ retcode: 0, data: { manga_id,
title, description, status, latest_chapter_number,
latest_chapter_time, total_chapters, cover_image_url,
cover_portrait_url } }`. Cover dari `cdn.shinigami.gg`
    (`https://cdn.shinigami.gg/thumbnail/cover/...`).
  - `GET /chapter/{uuid}/list` → `{ retcode: 0, meta: { has_next,
limit: 12 }, data: [{ chapter_number, ... }] }` — daftar chapter
    dipaginasi, limit 12 per halaman (parameter halaman: lihat
    `lib/sources.ts`).
  - Pola URL: `https://s1.shinigami.mx/series/<uuid>` — External ID =
    UUID series.
  - Pemetaan status (terverifikasi, lihat tabel di bawah):

    | Status Shinigami | PFL         | Bukti                                                                                                                                                                                                  |
    | ---------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | `1`              | `reading`   | "Surviving On The Northern Front With Gukbap" (UUID `6db525c6-ef1e-4292-b169-dc4b6ade7484`), status 1, chapter terbaru 6; website menampilkan Ongoing                                                  |
    | `2`              | `completed` | "The Greatest Estate Developer" (UUID `6193d77a-1470-4365-9663-33027409325f`), status 2, latest 222; Wikipedia / MAL / ChapterBrief mengonfirmasi tamat di 222 chapter                                 |
    | `3`              | `reading`   | Hiatus — PFL tidak punya status hiatus, jadi dipetakan ke `reading`. "Mercenary Enrollment" status 3, latest 280, hiatus sejak Apr 2026; "Reaper of the Drifting Moon" status 3, terdaftar "On hiatus" |

  - Chapter bernomor desimal (mis. `112.3`) di-skip oleh adapter —
    tidak ditebak, tidak menghasilkan proposal (sesuai aturan snapshot
    parsial di bawah).
- **Komiku** — **bukan API**: adapter fetch halaman judul
  `https://komiku.org/manga/<slug>/` sebagai HTML (User-Agent
  browser, timeout 15 detik) lalu parse status dan daftar chapter
  dari HTML-nya. TIDAK ada API Komiku.
  - Pola URL: judul `https://komiku.org/manga/<slug>/` — External ID
    = slug judul; chapter
    `https://komiku.org/<slug>-chapter-<nomor>/`.
  - Pemetaan status (terverifikasi): `End` → `completed`, `Ongoing`
    → `reading`. Nilai status lain tidak ditebak dan tidak
    menghasilkan proposal status.
  - Chapter terbaru = **nilai numerik maksimum** dari daftar chapter
    di halaman judul; **chapter desimal ikut dihitung** (mis. `489.5`
    lebih besar dari `489`). `total_chapter` = chapter terbaru
    (Komiku tidak melaporkan total terpisah).
  - **TIDAK ada proposal cover** dari Komiku — `og:image` tidak
    terbukti, jadi adapter tidak pernah mengusulkan cover.
  - Contoh terverifikasi: Fairy Tail, Status `End`, chapter terbaru
    545, ada chapter desimal 489.5.
  - **Batasan Cloudflare**: fetch dari VM ditolak dengan HTTP 403;
    browser di perangkat user (IP Indonesia) lolos. Cek yang kena
    403 dicatat sebagai gagal untuk karya itu saja (graceful,
    per-karya — lihat batas teknis di bawah), cek karya lain tetap
    jalan. **Cek live dari PC/homelab belum terverifikasi** — belum
    terbukti adapter ini lolos Cloudflare di luar VM.
  - **Tanggal di tabel chapter tidak bisa dipercaya**: semua baris
    menampilkan tanggal yang sama (contoh terverifikasi: semuanya
    `25/08/2020` di Fairy Tail). Adapter tidak memakai tanggal
    sama sekali — hanya nomor chapter dan status.

Batas teknis lain:

- **Timeout 15 detik** per request ke sumber. Timeout / HTTP error /
  respons bukan JSON → sumber itu dicatat sebagai **gagal untuk karya
  tersebut saja** (`failures` di hasil cek), cek karya lain tetap
  jalan — bukan crash.
- Snapshot bersifat parsial: field yang tidak dilaporkan sumber
  (atau nilainya bukan angka bulat, mis. chapter `"Oneshot"` /
  `"12.5"`) tidak pernah ditebak dan tidak menghasilkan proposal.
- Cover hanya di-download **saat proposal cover diterapkan**, tidak
  pernah saat cek. Download memakai allowlist host
  (`uploads.mangadex.org`, `s4.anilist.co`, `cdn.myanimelist.net`,
  `image.tmdb.org`, `*.supabase.co`), cek MIME image, batas 10 MB,
  timeout 15 detik. Download gagal → proposal tetap pending dan bisa
  dicoba lagi.

## Dedupe proposal

Cek ulang tidak membuat proposal duplikat: kombinasi karya + field +
nilai baru yang sama **tidak** dibuat lagi selama masih ada proposal
`pending` atau `applied` untuk kombinasi itu. Proposal yang
**ditolak** tidak ikut dedupe — cek berikutnya akan mengusulkannya
lagi (sengaja, supaya penolakan tidak permanen).

## Cek berkala (nanti, di homelab)

Build ini **tidak** menyertakan cron / scheduler bawaan — cek hanya
berjalan saat kamu menekan tombol "Cek update". Untuk cek berkala di
homelab nanti, jalankan dari mesin homelab:

```bash
curl -X POST http://localhost:3001/api/updates/check \
  -H 'Content-Type: application/json' -d '{}'
```

- Untuk satu karya saja: `-d '{"workId": "<id-karya>"}'`.
- Kalau password privat aktif (`PFL_PRIVATE_PASSWORD_HASH`), request
  butuh cookie sesi login — login dulu lewat `/api/auth/login`,
  lalu sertakan cookie-nya (`curl -b cookies.txt`). Tanpa cookie,
  API menjawab 401.
- Jadwalkan dengan **cron atau systemd timer di homelab** (mis.
  sekali sehari). Itu konfigurasi deployment, bukan bagian dari
  build ini.

## Di mana gambar tersimpan

Cover yang diterapkan disimpan di bawah `STORAGE_ROOT/covers/`
(`STORAGE_ROOT` default: `data/storage` di repo, bisa diubah lewat
env `STORAGE_ROOT`; di Docker: `/data/storage`, volume bernama
`pfl-storage` — lihat `docker-compose.yml`). Di database, karya hanya
menyimpan path relatif `covers/<file>` (`works.coverPath`), dan
disajikan lewat `GET /api/covers/:file`. Saat pindah ke homelab /
Docker, jadikan direktori storage ini volume — jangan hardcode path
mesin pengembangan (VM) ini.

## Keterbatasan yang diketahui (v1)

- Dropdown "Karya" di form tambah watchlist hanya menampilkan
  **100 karya pertama** (diurutkan berdasarkan judul). Kalau karyamu
  tidak muncul, cari dulu lewat Library untuk memastikan judulnya,
  atau tambah watchlist lewat API langsung.
- Cover lama vs baru dibandingkan sebagai **URL sumber vs path lokal**
  (`works.coverPath`). Setelah proposal cover diterapkan, path lokal
  tersimpan — yang mencegah proposal cover yang sama muncul lagi
  adalah dedupe (di atas), bukan perbandingan string.
- Satu karya bisa dipantau di beberapa sumber sekaligus, tapi setiap
  sumber hanya sekali (unik per pasangan karya + sumber).
- Proposal `applied`/`rejected` tidak bisa diubah kembali — kalau
  salah terapkan, perbaiki manual lewat halaman edit karya.
- Fitur ini **privat saja**: di mode publik, semua endpoint
  `/api/updates/*` menjawab 404, dan bundle web publik tidak
  mengandung halaman Pembaruan sama sekali.
- **Komiku**: fetch HTML dengan User-Agent browser, timeout 15
  detik; chapter desimal ikut dihitung, chapter terbaru = max
  numerik, total chapter = chapter max; status `End` → `completed`,
  `Ongoing` → `reading`, nilai lain tidak ditebak; TIDAK ada proposal
  cover. Cloudflare menolak fetch dari VM (HTTP 403, gagal graceful
  per-karya); cek live dari PC/homelab belum terverifikasi; tanggal
  di tabel chapter tidak bisa dipercaya dan tidak dipakai.
- **Shinigami**: website-nya (`s1.shinigami.mx`) diblokir dari server
  non-Indonesia — cek update hanya lewat API (`api.shinigami.io`),
  bukan lewat website. Chapter bernomor desimal di-skip (lihat
  bagian sumber di atas).

## Endpoint (privat saja)

| Method | Path                                                            | Keterangan                                                                                         |
| ------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| GET    | `/api/updates/watchlist`                                        | Daftar pantauan (`{ items }`)                                                                      |
| POST   | `/api/updates/watchlist`                                        | Tambah pantauan (201; 409 bila duplikat)                                                           |
| DELETE | `/api/updates/watchlist/:id`                                    | Hapus pantauan (204)                                                                               |
| POST   | `/api/updates/check`                                            | Cek ke sumber → `{ checked, proposalsCreated, failures }`                                          |
| GET    | `/api/updates/proposals?status=pending\|applied\|rejected\|all` | Daftar proposal (default `pending`)                                                                |
| GET    | `/api/updates/pending-count`                                    | `{ count }` untuk badge sidebar                                                                    |
| POST   | `/api/updates/apply`                                            | Terapkan `{ proposalIds }` → `{ results: [{ id, applied, error? }] }`                              |
| POST   | `/api/updates/reject`                                           | Tolak `{ proposalIds }` → `{ results: [{ id, rejected, error? }] }`                                |
| POST   | `/api/updates/resolve`                                          | Resolve link sumber → metadata + match, tanpa tulis DB (400 link tidak dikenali, 502 sumber gagal) |
| POST   | `/api/updates/create-from-link`                                 | Buat karya + watchlist dari link (201; 409 bila duplikat judul)                                    |

Semua waktu (`createdAt`, `detectedAt`) berupa epoch-milis (number).
Field proposal: `id`, `workId`, `workTitle`, `field`, `oldValue`
(string angka, atau `null`), `newValue` (string; cover = URL sumber),
`source`, `sourceUrl`, `status`, `isEnding`, `detectedAt`.
Implementasi: `apps/api/src/routes/updates.ts`,
`apps/api/src/lib/sources.ts`, migrasi `0011_updates_watchlist.sql`;
UI: `apps/web/src/lib/updates.ts`, `apps/web/src/pages/Updates.tsx`.
