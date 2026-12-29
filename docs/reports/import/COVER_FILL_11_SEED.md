# Cover untuk 11 Karya Seed PFL — Hasil Riset (9 Des 2026)

Riset saja — **tidak ada yang diubah** di database homelab, repo, atau PFL live.
Semua 11 cover ketemu dan terverifikasi. File JSON siap pakai:
[`cover-fill-11-seed.json`](../../archive/cover-fill-11-seed.json).

## Ringkasan

|                          | Jumlah      |
| ------------------------ | ----------- |
| OK (cover terverifikasi) | **11 / 11** |
| BELUM KETEMU             | **0**       |

## Aturan yang dipakai

- Host cover **hanya** dari allowlist PFL (`apps/api/src/lib/storage.ts`):
  `cdn.myanimelist.net`, `image.tmdb.org`, `*.supabase.co`,
  `uploads.mangadex.org`, `s4.anilist.co`, `cdn.shinigami.gg`.
- Ukuran `w500` untuk TMDB mengikuti konvensi PFL sendiri
  (`apps/api/src/routes/imports.ts:599` memakai
  `https://image.tmdb.org/t/p/w500${poster}`).
- Setiap URL dicek dengan GET langsung: harus HTTP 200 + `image/jpeg`
  - ukuran di bawah batas 10 MB PFL. Tidak ada URL tebakan.

## Tabel hasil

| #   | Slug                                    | Sumber   | External ID                            | Cover URL                                                                                                         | Verifikasi                                                                                                                                                                                                   | Status |
| --- | --------------------------------------- | -------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1   | `legendary-hero-academy-honors-student` | mangadex | `6cf34aaa-0799-48b6-a392-dcc5b1c9b8fc` | https://uploads.mangadex.org/covers/6cf34aaa-0799-48b6-a392-dcc5b1c9b8fc/21f20ccc-2cdf-4289-93ab-3f8834a0a6c6.jpg | MangaDex API `GET /manga?title=...` judul EN cocok + status ongoing; GET cover 200 image/jpeg 353.817 byte                                                                                                   | OK     |
| 2   | `overgeared`                            | mangadex | `3fc308c9-4b00-4dc3-943e-1f39242bc708` | https://uploads.mangadex.org/covers/3fc308c9-4b00-4dc3-943e-1f39242bc708/2af0c6f7-cd3d-4c59-afee-a8ff471e0561.jpg | MangaDex API `GET /manga/<id>?includes[]=cover_art`, altTitle EN "Overgeared"; GET cover 200 image/jpeg 174.109 byte                                                                                         | OK     |
| 3   | `damn-reincarnation`                    | mangadex | `6e769716-df1e-4d66-89cc-32f3b46e17dc` | https://uploads.mangadex.org/covers/6e769716-df1e-4d66-89cc-32f3b46e17dc/d6613629-9df7-4cc0-89b2-e7b251b7a7e9.jpg | MangaDex API `GET /manga?title=Damn Reincarnation`, hasil pertama judul EN cocok + ongoing; GET cover 200 image/jpeg 389.141 byte                                                                            | OK     |
| 4   | `sunshine-through-the-rain`             | tmdb     | `307853`                               | https://image.tmdb.org/t/p/w500/pG00jI2UCm0Q6U9SDonIlvy3M3i.jpg                                                   | TMDB ID 307853 dikonfirmasi 6 mirror (nabby/kinemaki/seasontracker/reely/wtmtv/flickpicker); poster hash dari halaman kinemaki (w780 = poster, lihat catatan kalibrasi); GET w500 200 image/jpeg 82.162 byte | OK     |
| 5   | `the-first-frost`                       | tmdb     | `250060`                               | https://image.tmdb.org/t/p/w500/ywkwBd65CMvC33DDVFOQqr4mrVQ.jpg                                                   | TMDB ID 250060 dari URL halaman TMDB `/tv/250060/season/1/cast` + episode; poster hash dari halaman kinemaki (w780 = poster); GET w500 200 image/jpeg 56.274 byte                                            | OK     |
| 6   | `never-ending-summer`                   | tmdb     | `288603`                               | https://image.tmdb.org/t/p/w500/9bB4tJbjViEsQCMJ0qth7wuzpNA.jpg                                                   | Halaman utama TMDB `/tv/288603-xi-feng-xiang-wan` (Image 0, poster) → hash `9bB4tJbjViEsQCMJ0qth7wuzpNA.jpg`; GET w500 200 image/jpeg 114.999 byte                                                           | OK     |
| 7   | `love-for-you`                          | tmdb     | `291392`                               | https://image.tmdb.org/t/p/w500/6mVIY9Y1g4nmhCIeU6mWaa5Kk1w.jpg                                                   | Halaman utama TMDB `/tv/291392` (Image 0, poster) → hash `6mVIY9Y1g4nmhCIeU6mWaa5Kk1w.jpg`; GET w500 200 image/jpeg 91.430 byte                                                                              | OK     |
| 8   | `twelve-letters`                        | tmdb     | `263292`                               | https://image.tmdb.org/t/p/w500/uNpoDw5rap6dpZBSKGDgv0NAtXn.jpg                                                   | TMDB ID 263292 dikonfirmasi 2 mirror (play.terbitfilm `n-a-263292`, monleytv `/tv/263292`); poster hash dari halaman kinemaki (w780 = poster); GET w500 200 image/jpeg 97.247 byte                           | OK     |
| 9   | `lighter-and-princess`                  | tmdb     | `134331`                               | https://image.tmdb.org/t/p/w500/oFFlFjiMQrOns39k9VbWcrfvbLX.jpg                                                   | Halaman utama TMDB `/tv/134331` (Image 0, poster) → hash `oFFlFjiMQrOns39k9VbWcrfvbLX.jpg`; GET w500 200 image/jpeg 115.582 byte                                                                             | OK     |
| 10  | `falling-into-your-smile`               | tmdb     | `95486`                                | https://image.tmdb.org/t/p/w500/tUZIA55rA44TazA11urdbHRtYJK.jpg                                                   | TMDB ID 95486 dari URL halaman TMDB `/tv/95486/season/1` + episode; poster hash dari halaman kinemaki (w780 = poster); GET w500 200 image/jpeg 49.369 byte                                                   | OK     |
| 11  | `eat-run-love`                          | tmdb     | `255095`                               | https://image.tmdb.org/t/p/w500/cIkDWsUtnDYp71CcMMwdsaygApY.jpg                                                   | TMDB ID 255095 dikonfirmasi 5 mirror (good.film, play.terbitfilm, balasaur, moviexfilm, xfilmhd); poster hash dari halaman kinemaki (w780 = poster); GET w500 200 image/jpeg 88.235 byte                     | OK     |

## Catatan penting

### Cara poster TMDB diverifikasi (tanpa API key)

TMDB API butuh key (belum ada) dan halaman TMDB di-curl dari VM kena
Cloudflare challenge. Jalur yang dipakai:

1. **TMDB ID** dicari lewat search + mirror TMDB (kinemaki, nabby,
   seasontracker, dll. — URL mereka menyematkan ID TMDB yang sama);
   ID diterima hanya kalau ≥2 sumber independen cocok, atau URL TMDB
   langsung yang menampilkannya.
2. **Poster hash** diambil dari halaman utama TMDB kalau hasil crawl-nya
   segar dan ada footnote `Images:` (3 judul: Never-Ending Summer,
   Love For You, Lighter and Princess).
3. Untuk 5 judul lain, hash diambil dari HTML mentah halaman kinemaki
   (`kinemaki.com/tv/<TMDB ID>`), yang memuat tepat 2 gambar TMDB:
   `w1280` = backdrop (juga `og:image`) dan `w780` = poster.
   **Kalibrasi:** pola ini dites dulu ke 3 judul yang hash posternya
   sudah diketahui dari halaman TMDB — ketiganya cocok persis
   (288603 → `9bB4tJ…`, 291392 → `6mVI…`, 134331 → `oFFl…`).
   Jadi `w780` di kinemaki = `poster_path` TMDB.
4. Terakhir, tiap URL `image.tmdb.org/t/p/w500/<hash>.jpg` dicek GET
   langsung: semua 200 + `image/jpeg`.

### Overgeared — kenapa dipakai MangaDex, bukan Supabase Arsip

Cover Overgeared memang sudah ada di Supabase Arsip, tapi URL lengkapnya
**tidak ketemu** di repo/workspace — yang tercatat di memori hanya pola
nama file `overgeared-cover-1795492099003.webp` tanpa path bucket lengkap,
dan grep ke workspace tidak menemukan URL utuhnya. Jadi yang dipakai di
sini adalah cover MangaDex yang terverifikasi (ID `3fc308c9-…`, sama
dengan ID yang dipakai Arsip di link MangaDex-nya). Kalau nanti URL
Supabase lengkapnya ketemu, tinggal ganti satu baris di JSON — keduanya
sama-sama di allowlist.

### Jikan / AniList tidak dipakai

Jikan dari VM sering kosong/timeout dan AniList GraphQL dari VM diblokir
("Your request was blocked"), sesuai catatan tugas. Keduanya tidak
dibutuhkan: MangaDex menutup 3 manhwa, TMDB menutup 8 drama.

## Cara pakai (untuk nanti, di homelab — belum dijalankan)

JSON ini tinggal dibaca script pengisi cover: untuk tiap entri, download
`coverUrl` (host sudah di allowlist `downloadCoverToStorage`) lalu isi
`works.coverPath` untuk work dengan slug tersebut. Jangan seed ulang —
seed akan menimpa / duplikat; update `coverPath` saja per slug.
