# Import + Auto-Metadata

Import karya dari arsip pribadi (JSON) dan isi metadata otomatis dari
MyAnimeList (Jikan) atau TMDB. Semua endpoint di bawah ini **private-only**:
di mode publik mereka menjawab 404, dan di mode privat dengan password
mereka butuh sesi login — kecuali `GET /api/covers/:file` yang memang
publik (lihat bawah).

Endpoint import native PFL (`POST /api/import`, format backup
`{version, exportedAt, data}`) tidak berubah dan didokumentasikan di
[docs/backup.md](backup.md).

## 1. Preview import Arsip — `POST /api/import/arsip/preview`

Dry-run: validasi + deteksi duplikat, **tidak menulis database**.

Body JSON:

```json
{ "source": "arsip", "items": [ ... ] }
```

atau multipart dengan field `file` berisi JSON yang sama.

Response:

```json
{
  "items": [
    {
      "index": 0,
      "title": "Solo Leveling",
      "mediaType": "manhwa",
      "status": "reading",
      "currentChapter": 100,
      "genres": ["Action", "Fantasy"],
      "coverUrl": "https://....jpg",
      "hasCover": true,
      "duplicate": false,
      "existingWorkId": "overgeared",
      "errors": []
    }
  ],
  "duplicates": 1,
  "errors": 1
}
```

`duplicates` = jumlah item yang judulnya sudah ada di `works`.
`errors` = jumlah item yang punya ≥1 error (mis. tanpa judul).
Duplikat dihitung dari judul yang dinormalisasi (lowercase, NFKC,
buang semua karakter non-huruf/angka — huruf Korea/Jepang/Cina ikut
dihitung, tidak seperti dedup ASCII di insights).

## 2. Import Arsip — `POST /api/import/arsip`

Body:

```json
{
  "items": [ ... ],
  "downloadCovers": true,
  "skipDuplicates": true
}
```

Per-item, **bukan** all-or-nothing: satu item gagal tidak membatalkan
yang lain. Response:

```json
{
  "imported": 2,
  "skipped": [{ "title": "Overgeared", "reason": "duplicate of existing work (overgeared)" }],
  "failed": [{ "title": "", "error": "title is required (title/name)" }],
  "coverDownloaded": 1,
  "coverFailed": [{ "title": "X", "error": "cover host not allowed: example.com ..." }]
}
```

Idempotent: import yang sama dua kali tidak menggandakan — judul
duplikat dilewati (`skipDuplicates`, default `true`). Satu baris
`logActivity('import', 'library', …)` berisi ringkasan ditulis setiap
kali endpoint ini dipanggil.

Per item yang berhasil dibuat: satu `works` (id = slug judul, bentrok
→ `-2`, `-3`, …), genre/tag lewat vocabulary yang sama dengan
`POST /api/works`, `reading_progress` bila ada chapter/episode atau
status `reading`/`watching`, dan `external_references` dari link baca.
Cover yang gagal di-download tidak membatalkan karya — `coverPath`
tetap `null` dan kegagalannya tercatat di `coverFailed`.

### Format JSON Arsip

Satu item (contoh):

```json
{
  "title": "Solo Leveling",
  "type": "manhwa",
  "status": "Sedang dibaca",
  "currentChapter": 179,
  "author": "Chugong",
  "artist": "DUBU (REDICE STUDIO)",
  "genres": ["Action", "Fantasy"],
  "tags": ["Hunter"],
  "rating": 9,
  "ratingScale": 10,
  "description": "Sung Jinwoo, hunter terlemah...",
  "coverUrl": "https://xyz.supabase.co/storage/v1/object/public/covers/solo-leveling.jpg",
  "readingLinks": [{ "label": "Komiku", "url": "https://komiku.id/solo-leveling" }]
}
```

Nama field toleran (yang pertama ditemukan dipakai):

| Makna            | Field yang diterima                                                       |
| ---------------- | ------------------------------------------------------------------------- |
| Judul            | `title`, `name`                                                           |
| Tipe media       | `type`, `mediaType`                                                       |
| Status           | `status`                                                                  |
| Chapter saat ini | `currentChapter`, `chapter`                                               |
| Episode saat ini | `currentEpisode`, `episode`                                               |
| Penulis / artis  | `author`, `artist`                                                        |
| Genre / tag      | `genres`, `tags` (array string, atau string dipisah koma)                 |
| Rating           | `rating` + `ratingScale` (lihat bawah)                                    |
| Deskripsi        | `description`, `notes`                                                    |
| Cover            | `coverUrl`, `cover`                                                       |
| Link baca        | `readingLinks`, `sources`, `links` (array `{label, url}` atau string URL) |

`totalChapters` / `totalEpisodes` diterima tapi **tidak disimpan**:
skema tidak punya kolom total chapter/episode.

### Mapping status Arsip → PFL

| Arsip           | PFL (`works.status` / progress) |
| --------------- | ------------------------------- |
| Ingin dibaca    | `planned`                       |
| Sedang dibaca   | `reading`                       |
| Sedang ditonton | `watching`                      |
| Selesai / Tamat | `completed`                     |
| Dihentikan      | `dropped`                       |
| Dijeda          | `paused`                        |
| Ditunda         | `on_hold`                       |

**Jujur soal verifikasi:** dari data Arsip nyata, hanya `"Ingin
dibaca"` yang terverifikasi pemetaannya. Status Arsip lain di atas
adalah perkiraan dari ejaan Indonesianya — kalau Arsipmu memakai
ejaan lain, sesuaikan di `ARSIP_STATUS_MAP` di
`apps/api/src/routes/imports.ts`. Nilai status PFL yang sudah benar
(`planned`, `reading`, …) diteruskan apa adanya; nilai yang tidak
dikenal jatuh ke `planned`.

### Rating

`rating` dinormalisasi ke skala PFL 0–100 (integer). `ratingScale`
boleh `5`, `10`, atau `100`. Tanpa `ratingScale`, skala ditebak dari
nilai (`<= 5` → /5, `<= 10` → /10, sisanya /100). `0` atau `null` =
tanpa rating.

## 3. Lookup metadata — `POST /api/import/lookup`

Tidak menulis database.

```json
{ "provider": "jikan", "query": "Overgeared", "type": "manhwa", "limit": 5 }
```

- `provider`: `"jikan"` | `"tmdb"`.
- `query`: string, wajib.
- `type`: opsional. Jikan: `"anime"` memakai endpoint `/anime`,
  nilai lain memakai `/manga` dan dikirim sebagai `&type=` **hanya
  bila itu tipe manga Jikan yang valid** (Manga, Novel, One-shot,
  Doujinshi, Manhwa, Manhua, OEL — tanpa peduli huruf besar/kecil);
  nilai lain (mis. `"drama"`, `"film"`) dihilangkan saja, karena
  Jikan menjawab tipe tak dikenal dengan 400. Filter `type=Manhwa`
  **belum terverifikasi live** — jangan andalkan; hasil diterima apa
  pun tipenya. TMDB: `"movie"` (atau alias `"film"`) memakai
  `/search/movie`, sisanya `/search/tv`.
- `limit`: default 5, maks 10.

Response:

```json
{
  "provider": "jikan",
  "results": [
    {
      "externalId": "1",
      "title": "Test Manga EN",
      "originalTitle": "テスト",
      "mediaType": "manga",
      "mediaTypeHint": "manga",
      "status": "completed",
      "year": 2020,
      "author": "Author A",
      "synopsis": "...",
      "genres": ["Action", "School", "Shounen"],
      "coverUrl": "https://cdn.myanimelist.net/...jpg",
      "sourceUrl": "https://myanimelist.net/manga/1/Test_Manga",
      "score": 85
    }
  ]
}
```

Mapping Jikan: status `Publishing` → `reading`, `Finished` /
`Finished Airing` → `completed`, sisanya `planned`; skor 0–10
(desimal) → 0–100 (`score * 10`, dibulatkan). `mediaTypeHint`
(`manga`/`anime` untuk Jikan, `tv`/`movie` untuk TMDB) harus
diteruskan ke `/confirm` supaya endpoint detail yang benar yang
dipanggil. Hasil TMDB dari `/search` tidak membawa status/author/
nama genre — itu baru terisi dari endpoint detail di `/confirm`.

### Jikan rate limit

Jikan gratis tanpa key: resmi **3 request/detik, 60/menit**. Bila
Jikan menjawab 429, endpoint ini meneruskan **429** dengan pesan
`Jikan rate limit, coba lagi sebentar`. Jangan panggil lookup
berulang-ulang dalam loop rapat.

### TMDB

Butuh key: isi `TMDB_API_KEY` di `.env` (lihat `.env.example`).
Tanpa key, provider `tmdb` menjawab **503** `TMDB_API_KEY belum
diatur` — bukan error mentah. Key salah → 502 dengan pesan yang
menyebut key ditolak.

## 4. Confirm lookup — `POST /api/import/confirm`

```json
{
  "provider": "jikan",
  "externalId": "1",
  "mediaTypeHint": "manga",
  "overrides": { "title": "Judul lain", "mediaType": "manhwa", "status": "reading" }
}
```

Mengambil detail (`/manga/{id}/full` atau `/anime/{id}/full` untuk
Jikan; `/tv/{id}` atau `/movie/{id}` untuk TMDB), lalu membuat work +
genre + `external_references` (link MyAnimeList / TMDB) + download
cover. `mediaTypeHint`, bila dikirim, yang menentukan endpoint detail
— lebih diutamakan dari `overrides.mediaType`, supaya mengganti tipe
di UI (mis. kandidat anime diubah jadi "manhwa") tidak membuat
confirm memanggil endpoint detail yang salah. Gagal download cover → karya tetap dibuat tanpa cover
(`coverDownloaded: false`, `coverError` berisi alasannya).

Response (201):

```json
{
  "work": {
    "id": "test-manga-en",
    "title": "Test Manga EN",
    "mediaType": "manga",
    "status": "completed",
    "coverPath": "covers/....jpg"
  },
  "coverDownloaded": true
}
```

Duplikat: bila judul (ternormalisasi) sudah ada, jawabannya **409**
dengan `existingWorkId` — tidak pernah dibuat ganda.

## 5. Menyajikan cover — `GET /api/covers/:file`

Menyajikan file di dalam `STORAGE_ROOT/covers/` (`works.coverPath`
berbentuk `covers/<file>`). Content-type dari ekstensi (jpg/png/webp).
Traversal (`../`, `/`, `\`) ditolak 400; file tidak ada → 404.
Batas panjang parameter route dinaikkan ke 255 karakter (v1.6.6):
nama file cover Arsip bisa 101–122 karakter dan batas default
server (100) sempat menolaknya dengan 414 sebelum sempat dibaca.

Route ini **sengaja publik** (terdaftar di `PUBLIC_GET_PREFIXES`,
`apps/api/src/lib/mode-guard.ts`): halaman wiki publik menampilkan
cover karya. Web memakai URL ini untuk `coverPath` lokal; URL cover
eksternal (mis. `cdn.myanimelist.net`) tetap dipakai langsung sebagai
`img src`.

## Cover download — aturan & allowlist

`downloadCoverToStorage` (`apps/api/src/lib/storage.ts`) dipakai
import Arsip maupun `/confirm`:

- Host yang diizinkan: `cdn.myanimelist.net`, `image.tmdb.org`,
  `*.supabase.co` (host cover Arsip umumnya Supabase). Host lain
  ditolak dengan alasan yang jelas. **komiku / kurostream / readku
  tidak perlu** — mereka situs baca, bukan host cover langsung.
- Hanya `http(s)`; redirect diikuti manual (maks 5), dan setiap
  target redirect dicek ulang ke allowlist.
- Timeout 15 detik; `content-type` harus `image/*` dan cocok dengan
  `image/jpeg` / `image/png` / `image/webp`; body dibaca sebagai
  stream dengan batas keras `MAX_UPLOAD_BYTES` (default 10 MB).
- Gagal download **tidak pernah melempar** ke pemanggil: hasilnya
  `{ coverPath }` atau `{ error }`, dan import tetap jalan tanpa cover.
