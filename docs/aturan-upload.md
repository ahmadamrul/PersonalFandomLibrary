# Aturan Upload — Tambah Karya Baru (API)

Dokumen ini adalah penegakan `docs/definition-of-done.md` di API: aturan
apa saja yang harus dipenuhi sebuah karya baru sebelum boleh dinyatakan
selesai, dan bagaimana API menolak karya yang belum lengkap. Dibuat
19 Des 2026 setelah entri Legend of Female General (锦月如歌) lolos masuk
dengan galeri 0 foto, 1 foto karakter kosong (Cheng Lisu), filmografi 0
untuk semua pemeran, dan sosmed terverifikasi 0 — semuanya lolos karena
tidak ada satu pun jalur tambah yang memeriksa kelengkapan.

## 1. Prinsip: draf dulu, selesai itu eksplisit

Menambah karya itu **bertahap** menurut arsitektur yang sudah ada:

1. `POST /api/works` — membuat baris karya (draf).
2. `POST /api/works/:id/cover` — mengunggah sampul.
3. `POST /api/characters` + `POST /api/characters/:id/appearances` +
   `POST /api/characters/:id/portrait` — karakter + foto.
4. `POST /api/works/:id/cast/fetch|confirm|manual` — cast/pemeran.
5. Galeri karakter — saat ini **hanya lewat script**
   `apply-character-galleries` (belum ada endpoint API, lihat §8).
6. Filmografi eksternal — `apply-person-credits` / kredit manual di
   `POST /api/works/:id/cast/manual` (`credits[]`).
7. Sosmed — `POST /api/persons/:id/socials`.

Tidak satu pun langkah di atas menolak karya yang belum lengkap — dan
memang tidak boleh: UI dan script mengisi karya selangkah demi selangkah.
Yang digate adalah **tindakan menyatakan selesai**:

- `GET /api/works/:id/completeness` — laporan kelengkapan kapan pun
  (GET publik, isinya data wiki biasa).
- `POST /api/works/:id/complete` — menandai karya selesai. Karya yang
  masih punya butir WAJIB yang belum terpenuhi **DITOLAK 422
  `INCOMPLETE_WORK`** dengan daftar kekurangan yang persis. Karya yang
  lolos dicatat di activity log (`work.complete`).
- Jalan lolos eksplisit untuk butir yang sudah dicari tapi tidak
  ketemu: `POST /api/works/:id/completeness/marks` (satu tanda per
  butir), `GET .../marks` (daftar tanda + flag aktif), `DELETE
  .../marks/:markId` (cabut tanda). Aturannya di §2.5 — butir yang
  ditandai tetap tampil di laporan sebagai `accepted`, tidak hilang.

Karya lama yang belum lengkap **tidak disembunyikan** — tetap tampil
seperti biasa. Yang berubah: tidak ada lagi karya yang diam-diam
dianggap selesai. Kekurangannya selalu bisa dibaca lewat endpoint
completeness.

## 2. Aturan per tipe media

`[W]` = wajib (blocking — menahan penanda selesai). `[P]` = peringatan
(warning — tercatat eksplisit di laporan, tidak memblokir).

### 2.1 Inti karya — semua tipe media

| Butir | Aturan |
|---|---|
| Sampul `[W]` | `coverPath` terisi DAN file-nya ada di `storage/covers/`. Path tanpa file = kekurangan (`cover-file-missing`). |
| Sinopsis `[W]` | `description` tidak kosong. Sinopsis drama tanpa spoiler ending (dicek manual — tidak bisa dicek otomatis, lihat §8). |
| Genre `[W]` | Minimal 1 genre. |
| Karakter `[W]` | Minimal 1 karakter terdaftar di karya. |
| Foto karakter `[W]` | Setiap karakter **penting** (`detailImportant = 1`) atau pemeran utama (appearance `role = main`) wajib punya `portraitPath` DAN file-nya ada di storage. Pendukung tidak penting boleh nama saja (DoD §3: kriteria kepentingan). |
| Galeri karakter `[W]` | Setiap karakter penting wajib punya **minimal 3 foto** di `character_gallery_images` yang file-nya ada di storage. Portrait utama **tidak** dihitung dalam angka 3 (sesuai cara audit 14 Des 2026 menghitung: Yu Qianqian dengan portrait + 2 galeri tetap "kurang 1"). |

### 2.2 Drama / Series / Movie (paling ketat)

| Butir | Aturan |
|---|---|
| Negara asal `[W]` | `originCountry` wajib (sudah ditolak saat create sejak v1.8.1; checker mengulanginya untuk baris lama). |
| Total episode `[W]` | `totalEpisode` wajib terisi (> 0). |
| Total season `[W]` | `totalSeason` wajib terisi (> 0) — drama/series. |
| Cast `[W]` | Minimal 1 baris cast, dan minimal 1 dengan `role = main` (FL/ML wajib ada). |
| Foto pemeran `[W]` | Setiap pemeran wajib punya `profilePath` DAN file-nya ada di `storage/portraits/`. |
| Filmografi `[W]` | Setiap pemeran wajib punya minimal 1 baris `person_credits` (filmografi eksternal TMDB/MDL — bukan cuma cast library, karena cast library sudah otomatis masuk filmografi lewat merge read-time). |
| Sosmed pemeran utama `[W]` | Setiap pemeran `role = main` wajib punya minimal 1 sosmed dengan `verified = 1`. |
| Sosmed pendukung `[P]` | Pemeran `support`/`guest` tanpa sosmed terverifikasi tercatat sebagai peringatan, tidak memblokir. |
| Link referensi `[P]` | Tanpa satu pun `external_references` (MDL/TMDB/Wikipedia/dll) tercatat sebagai peringatan. |

### 2.3 Komik (Manga / Manhwa / Manhua / Webtoon)

| Butir | Aturan |
|---|---|
| Negara asal `[W]` | Manga harus `japan`, Manhwa `south_korea`, Manhua `china` — kosong atau tidak cocok = kekurangan. Webtoon sengaja boleh kosong (asal global/Inggris tanpa JP/KR/CN terverifikasi). |
| Inti karya (§2.1) `[W]` | Berlaku penuh (sampul, sinopsis, genre, karakter + foto + galeri). |
| Cast | Tidak berlaku — komik tidak punya pemeran. |

### 2.5 Tanda "sudah dicari, tidak ketemu" (jalan lolos eksplisit)

Field wajib tetap wajib — TAPI ada jalan lolos eksplisit untuk butir
yang memang hasil **pencarian eksternal**: sosmed dan foto apa pun.
Kalau sudah dicari dari sumber terverifikasi tapi tidak ketemu,
penambah karya boleh menandai butir itu sebagai sudah-dicari-tidak-
ketemu. Butir yang ditandai **tidak memblokir** penanda selesai, tapi
**tetap tercatat** di data (`work_completeness_marks`) dan **tetap
tampil** di laporan kelengkapan sebagai daftar `accepted` (lengkap
dengan catatan apa yang dicari) — jadi kekurangannya tetap kelihatan
dan bisa dilengkapi nanti kalau ketemu. Prinsip "tidak ada yang
diam-diam dianggap lengkap" tetap berlaku; yang berubah: ketidak-
lengkapan yang sudah dicari tidak memblokir penyimpanan.

Kode yang **boleh** ditandai (`MARKABLE_CODES` di `lib/completeness.ts`):

| Kode | Artinya |
|---|---|
| `cover-missing` | Sampul tidak ketemu (poster resmi tidak ada). |
| `character-no-portrait` | Foto portrait karakter tidak ketemu. |
| `character-gallery-short` | Foto galeri karakter tidak cukup 3 (sudah dicari, cuma ketemu segitu). |
| `cast-no-photo` | Foto profil pemeran tidak ketemu. |
| `cast-no-filmography` | Filmografi eksternal pemeran tidak ketemu (TMDB/MDL kosong). |
| `main-cast-no-verified-social` | Sosmed terverifikasi pemeran utama tidak ketemu. |

Yang **tidak** bisa ditandai (ditolak 400):

- Butir yang datanya dipegang penambah karya sendiri — `description-
  missing`, `genre-missing`, `total-episode-missing`, `total-season-
  missing`, `origin-country-missing`/`-mismatch`, `no-characters`,
  `no-cast`, `no-main-cast`. Itu bukan "tidak ketemu", itu belum diisi.
- File yang hilang dari storage (`cover-file-missing`, `character-
  portrait-file-missing`, `cast-photo-file-missing`): itu kerusakan
  data, bukan hasil pencarian.

Anti-penyalahgunaan (ditegakkan server-side):

1. **Per butir, bukan per karya.** Satu `POST .../marks` = satu butir
   (`code` + `subjectId`). Tidak ada tombol "lewati semua".
2. **Butirnya harus benar-benar ada.** Tanda hanya bisa dibuat untuk
   butir yang saat ini ada di daftar `missing` karya itu — menandai
   butir yang tidak ada (mis. sampul sudah terisi) ditolak 400.
3. **Tercatat, bukan diam-diam.** Tanda disimpan di DB (`work_
   completeness_marks`: `code`, `subject_id`, `subject_name`, `note`)
   dan laporan tetap menyebut butir mana saja yang lolos lewat kondisi
   ini (`accepted`, lengkap dengan `markId` + `note`).
4. **Bisa dicabut.** `DELETE .../marks/:markId` — mis. datanya
   akhirnya ketemu dan terisi, atau tanda dibuat keliru. Selama
   butirnya masih kosong, butir itu kembali memblokir. Tanda yang
   butirnya sudah terisi menjadi basi dan tidak berpengaruh apa-apa.
5. **Catatan dianjurkan.** `note` mencatat apa yang sudah dicari
   (mis. "dicari di MDL + TMDB, tidak ketemu") — maks 500 karakter.

Payload `POST /api/works/:id/completeness/marks` (JSON, private-only):
`{ "code": "main-cast-no-verified-social", "subjectId": "<id orang>",
"note": "dicari di IG/Weibo/MDL, tidak ketemu" }` — `subjectId` kosong
(null) untuk butir level karya (`cover-missing`). Jawaban 201 (tanda
baru) atau 200 (butir itu sudah ditandai sebelumnya — idempotent).
400 untuk kode yang tidak bisa ditandai / butir yang sedang tidak
kurang; 404 untuk karya yang tidak ada.

### 2.4 Novel / Light Novel / Anime / Game / Other

- Inti karya (§2.1) berlaku penuh.
- Anime: `totalEpisode` wajib terisi (> 0) seperti drama; `totalSeason`
  tidak wajib (musim anime sering tidak beraturan).
- Novel/Light Novel/Game/Other: tidak ada aturan tambahan selain inti.

## 3. Payload upload

### 3.1 Membuat draf — `POST /api/works` (JSON)

Sama seperti sebelumnya; hanya `title`, `mediaType` (enum valid),
`status`, dan `originCountry` (untuk drama/series) yang wajib di level
ini. `coverPath` selalu `null` saat create — sampul masuk lewat
endpoint cover.

### 3.2 Sampul — `POST /api/works/:id/cover` (multipart)

- Field file: `cover` (satu file). MIME: `image/jpeg`, `image/png`,
  `image/webp`. Maksimal `MAX_UPLOAD_BYTES` (default 10 MB).
- File disimpan ke `storage/covers/<uuid>-<nama-aman>.<ext>`; DB hanya
  menyimpan path relatif. Tidak pernah hotlink.

### 3.3 Portrait karakter — `POST /api/characters/:id/portrait` (multipart)

- Field file: satu file gambar (MIME dan batas ukuran sama seperti
  sampul). Disimpan ke `storage/portraits/`.

### 3.4 Foto pemeran

- Tidak ada endpoint upload langsung. Foto masuk lewat unduhan saat
  `POST /api/works/:id/cast/fetch|confirm` (dari TMDB/MDL, host
  allowlist di `lib/storage.ts`) atau script `apply-person-photos`.
  Aturan yang sama: file lokal di `storage/portraits/`, bukan hotlink.

### 3.5 Galeri karakter

- Saat ini **hanya lewat script** `apply-character-galleries` (data
  `character-galleries.json` + file lokal). Belum ada endpoint API —
  lihat §8.

### 3.6 Filmografi + sosmed pemeran

- Filmografi eksternal: `credits[]` di `POST /api/works/:id/cast/manual`
  (`{ title, character?, year? }`, maks 20) atau script
  `apply-person-credits`.
- Sosmed: `POST /api/persons/:id/socials` — `{ platform, handle?,
  url, verified? }`. `verified` hanya `true` untuk akun resmi yang
  sudah dicek bukaannya (bukan akun fans). Link mati/fake dilarang.

## 4. Cek server-side

Checker (`apps/api/src/lib/completeness.ts`, dipakai kedua endpoint di
§1 + script di §6) memeriksa dari DB live + filesystem, bukan dari
klaim client:

- Path gambar di DB **harus menunjuk file yang benar-benar ada** di
  `STORAGE_ROOT` (sampul, portrait karakter, foto pemeran, tiap foto
  galeri). File yang terhapus tapi path-nya masih di DB = kekurangan.
- MIME + ukuran file sudah divalidasi saat upload (`lib/storage.ts`).
- Tidak ada nilai yang ditebak: total yang tidak diketahui = `null` =
  kekurangan untuk drama (bukan 0, bukan angka karangan).
- Duplikat tetap ditolak jalur lamanya (judul ternormalisasi → 409 di
  script; cast unik per (karya, orang, karakter)).

## 5. Error: karya belum lengkap

`POST /api/works/:id/complete` pada karya yang belum lengkap menjawab
**422** dengan daftar kekurangan yang persis:

```json
{
  "error": {
    "code": "INCOMPLETE_WORK",
    "message": "karya belum lengkap (3 kekurangan): Sampul karya belum diunggah; Galeri Cheng Lisu baru 0/3 foto; Filmografi Zhou Ye masih kosong (kredit eksternal TMDB/MDL belum ada)"
  },
  "missing": [
    { "code": "cover-missing", "message": "Sampul karya belum diunggah", "subjectId": null },
    { "code": "character-gallery-short", "message": "Galeri Cheng Lisu baru 0/3 foto", "subjectId": "<id karakter>", "subjectName": "Cheng Lisu" },
    { "code": "cast-no-filmography", "message": "Filmografi Zhou Ye masih kosong (kredit eksternal TMDB/MDL belum ada)", "subjectId": "<id orang>", "subjectName": "Zhou Ye" }
  ],
  "accepted": [
    { "code": "main-cast-no-verified-social", "message": "Pemeran utama Zhang Miao Yi belum punya sosmed terverifikasi", "subjectId": "<id orang>", "subjectName": "Zhang Miao Yi", "markId": "<id tanda>", "note": "dicari di IG/Weibo/MDL, tidak ketemu" }
  ],
  "warnings": [
    { "code": "support-cast-no-verified-social", "message": "Pemeran pendukung Li Qing belum punya sosmed terverifikasi" }
  ]
}
```

Butir `missing`/`accepted`/`warnings` membawa `subjectId` +
`subjectName` (id + nama karakter/pemeran yang bersangkutan; null
untuk butir level karya) supaya client tahu butir mana yang harus
ditandai lewat `POST .../marks`. Butir `accepted` membawa juga
`markId` + `note` tanda yang meloloskan.

`GET /api/works/:id/completeness` mengembalikan bentuk yang sama tanpa
`error` (200 + `{ workId, title, mediaType, complete, missing,
accepted, warnings }`). Karya yang tidak ada = 404 di kedua endpoint.
Butir `accepted` = butir kosong yang ditandai sudah-dicari-tidak-
ketemu (lihat §2.5) — tidak memblokir, tapi tetap tampil.

Daftar kode `missing`/`warnings` (lengkapnya di `lib/completeness.ts`):
`cover-missing`, `cover-file-missing`, `description-missing`,
`genre-missing`, `origin-country-missing`, `origin-country-mismatch`,
`total-episode-missing`, `total-season-missing`, `no-characters`,
`character-no-portrait`, `character-portrait-file-missing`,
`character-gallery-short`, `no-cast`, `no-main-cast`, `cast-no-photo`,
`cast-photo-file-missing`, `cast-no-filmography`,
`main-cast-no-verified-social`, `support-cast-no-verified-social`
(warning), `no-external-references` (warning).

## 6. Jalur script (work-additions)

`apply-work-additions` (dan semua script `apply-*`) **tidak** memblokir
karya yang belum lengkap — bulk-add sering bertahap (foto/galeri/sosmed
menyusul lewat script lain). Sebagai gantinya, sejak aturan ini berlaku
script mencetak laporan kelengkapan per karya yang ditambahkan:

```text
lengkap     Pursuit of Jade
belum lengkap Legend of Female General — 3 kekurangan: Galeri Cheng Lisu baru 0/3 foto; ...; sudah-dicari-tidak-ketemu: Pemeran utama Zhang Miao Yi belum punya sosmed terverifikasi
```

Karya baru dari script tetap draf sampai `POST /api/works/:id/complete`
lolos. Aturan DoD §0 tetap berlaku: tidak ada jalur yang boleh melewati
checklist — script yang menambah karya wajib menjalankan checker ini
dan mencatat kekurangannya, bukan diam-diam menganggap selesai.

## 7. "Belum lengkap" yang eksplisit

- Field yang tidak ketemu dari sumber terverifikasi **dikosongkan dan
  tercatat sebagai kekurangan/peringatan** — bukan diisi tebakan, bukan
  dianggap beres (DoD §1). Kalau sudah dicari tapi memang tidak ketemu,
  butir itu **ditandai eksplisit** lewat §2.5 (satu tanda per butir,
  hanya kode hasil pencarian, tercatat di DB + tampil di laporan
  sebagai `accepted`) — bukan dilewati diam-diam.
- Tidak ada flag bypass global di API. Kalau satu aturan terbukti
  terlalu ketat untuk kasus nyata (mis. pemeran yang benar-benar tidak
  punya sosmed resmi apa pun), aturannya yang direvisi di dokumen ini
  + kode — bukan dilewati diam-diam per karya. Jalan lolos yang ada
  hanya tanda per-butir §2.5, dengan semua batasannya.
- Peringatan (`warnings`) adalah bentuk "belum lengkap"-nya yang
  eksplisit untuk hal yang tidak memblokir: terlihat di laporan,
  tercatat di activity log saat karya ditandai selesai
  (`work.complete`, berisi jumlah warnings).

## 8. Yang belum dibangun

- **Endpoint API upload galeri karakter.** Galeri saat ini hanya bisa
  lewat script. Sampai endpoint ini ada, alur "tambah drama sampai
  kelar" lewat UI masih butuh script untuk galeri.
- **Cek spoiler otomatis.** Sinopsis tanpa spoiler ending tidak bisa
  dicek mesin — tetap manual (penulis + review).
- **Verifikasi sosmed otomatis.** Tidak ada fetch otomatis ke
  Instagram/Weibo/dll — `verified` tetap centang manual setelah dicek
  bukaannya.
- **Daftar episode drama.** DoD §2 [S] — bukan syarat kelengkapan saat
  ini.
