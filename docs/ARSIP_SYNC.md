# Sinkronisasi Chapter Arsip ↔ PFL

Kontrak buat sisi Arsip Buku Gua (Flutter). PFL hanya menyediakan dua
endpoint kecil di bawah ini; **PFL tidak bicara ke Supabase** — tidak
ada kode, env, atau SDK Supabase di PFL. Sync diinisiasi dari sisi
Arsip, dan hanya jalan saat HP ada di Tailscale. Di luar Tailscale,
Arsip tetap jalan seperti biasa (DB lokal + Supabase), dan sync
menyusul saat HP kembali ke Tailnet.

## Alamat + login

- Base URL (homelab, via web yang mem-proxy `/api` ke API):
  `http://100.74.101.44:5173`
- Login dulu sekali per device (sesi 30 hari):
  `POST /api/auth/login` dengan body `{ "password": "<password PFL>" }`.
  Respons menyetel cookie sesi (`pfl_session`, HttpOnly); kirim cookie
  itu di semua panggilan sync di bawah ini.
- Tanpa sesi, kedua endpoint sync menjawab 401. Di mode public PFL,
  keduanya 404 (tidak ada sama sekali).

## Dorong chapter: `POST /api/sync/arsip/chapter`

Dipanggil Arsip setiap kali progres baca berubah (saat HP di
Tailscale). Satu karya = satu komik Arsip.

Body (JSON):

```json
{
  "arsipComicId": "uuid-komik-di-arsip",
  "title": "Damn Reincarnation",
  "currentChapter": 31,
  "updatedAt": 1796000000000
}
```

| Field             | Wajib  | Keterangan                                                                                                                                                               |
| ----------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `arsipComicId`    | tidak* | ID komik di Arsip (`comics.id`). Sekali ter-link ke satu karya, push berikutnya dengan ID yang sama selalu ketemu karya itu walau judul kiriman berubah.                 |
| `title`           | tidak* | Judul komik di Arsip; dipakai kalau belum ada link. Cocok ke karya PFL pakai normalisasi yang sama dengan import Arsip (lowercase + NFKC + buang semua non-huruf/angka). |
| `workId` / `slug` | tidak* | ID/slug karya PFL, kalau Arsip sudah menyimpannya. Paling diprioritaskan.                                                                                                |
| `currentChapter`  | ya     | Chapter saat ini, integer ≥ 0.                                                                                                                                           |
| `updatedAt`       | tidak  | Waktu chapter berubah di Arsip, epoch milidetik. Dipakai untuk last-write-wins (di bawah). Kalau tidak dikirim, PFL pakai waktu server.                                  |

\* Minimal satu dari `workId`, `slug`, `arsipComicId`, `title` harus
ada; kalau tidak ada sama sekali → 400 `VALIDATION_ERROR`.

Respons sukses (200):

```json
{
  "applied": true,
  "workId": "damn-reincarnation",
  "slug": "damn-reincarnation",
  "title": "Damn Reincarnation",
  "currentChapter": 31,
  "arsipComicId": "uuid-komik-di-arsip"
}
```

Respons lain:

| Status                                          | Arti                                                                                                                                                                    |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ "applied": false, "reason": "stale" }` (200) | `updatedAt` kiriman tidak lebih baru dari yang tersimpan di PFL — tidak ada yang diubah, termasuk link. Kirim ulang hanya kalau ada perubahan yang lebih baru.          |
| 404 `NO_MATCH`                                  | Tidak ada karya PFL yang cocok (ID/link/judul). **Tidak ada karya yang dibuat** — tambah karyanya dulu di PFL (manual atau via import), baru sync.                      |
| 409 `CONFLICT`                                  | `arsipComicId` ini sudah ter-link ke karya lain, atau karya ini sudah ter-link ke komik Arsip lain. Jangan kirim ulang dengan ID lain; perbaiki pemetaan di sisi Arsip. |
| 400 `VALIDATION_ERROR`                          | Body tidak valid (mis. `currentChapter` negatif/desimal, atau tidak ada pengenal sama sekali).                                                                          |

Yang dilakukan PFL saat push diterapkan: upsert baris
`reading_progress` karya itu (dibuat baru kalau belum ada — status
`reading`, kecuali karyanya `completed` maka `completed`; kalau sudah
ada, status dipertahankan), set `currentChapter` + `updatedAt`, dan
tulis satu baris `progress_history` kalau chapter berubah. Yang
**tidak** dilakukan: mengubah `works.latestChapter` (itu chapter
terbaru dari sumber, bukan progres pribadi) dan membuat karya baru.

## Tarik chapter: `GET /api/sync/arsip/chapters`

Dipanggil Arsip saat sinkronisasi (mis. saat aplikasi dibuka / saat
tombol sync ditekan, selama HP di Tailscale) untuk mengambil progres
yang berubah di PFL. Respons: array semua karya yang punya
`reading_progress`, urut judul:

```json
[
  {
    "workId": "damn-reincarnation",
    "slug": "damn-reincarnation",
    "title": "Damn Reincarnation",
    "arsipComicId": "uuid-komik-di-arsip",
    "currentChapter": 31,
    "currentEpisode": null,
    "updatedAt": 1796000000000
  }
]
```

`arsipComicId` berisi `null` kalau karya itu belum pernah ter-link —
cocokkan sisanya pakai `title` (normalisasi yang sama seperti di
atas). Terapkan ke Arsip pakai aturan yang sama: hanya terapkan kalau
`updatedAt` dari PFL lebih baru dari `updatedAt` progres Arsip untuk
komik itu; kalau tidak, lewati (stale).

## Aturan main

- **Last-write-wins pakai `updatedAt`.** Kedua sisi membandingkan
  `updatedAt` (epoch ms) dan hanya menerapkan yang lebih baru. Jam HP
  dan jam server harus kurang-lebih sama; kalau jam HP jauh mundur,
  push-nya bisa ditolak sebagai stale.
- **Satu komik = satu karya.** Jangan pakai satu `arsipComicId` untuk
  dua karya, dan jangan ganti `arsipComicId` komik yang sudah ter-link
  (ID baru = komik baru di mata PFL; pakai 409 sebagai tanda ada yang
  salah di pemetaan).
- **Pemetaan kolom Arsip (terkonfirmasi 9 Des 2026, dari
  `cloud_sync_service.dart` + `app_database.dart`).** Di Arsip,
  chapter tersimpan sebagai `chapter_label` **STRING** di tabel
  `reading_progresses` (bukan int), dan waktu pembandingnya adalah
  `client_updated_at` (dipakai `_isRemoteNewer` di sync Supabase
  Arsip). Jadi sisi Arsip yang wajib memetakan:
  - `arsipComicId` ← `comics.id`
  - `title` ← `comics.title` (`comics` juga punya `normalized_title`,
    tapi PFL menormalisasi judul sendiri — kirim judul apa adanya)
  - `currentChapter` ← parse `reading_progresses.chapter_label` ke
    int (lihat bawah)
  - `updatedAt` ← `reading_progresses.client_updated_at` dalam ms
    epoch
  - Baris dengan `deleted_at` terisi (soft-delete) jangan dikirim.
    `chapter_sort_key`, `page_index`, `revision`, dan
    `server_updated_at` tidak dipakai sync ini.
- **Parse `chapter_label` → int (wajib di sisi Arsip, sebelum
  kirim).** PFL hanya menerima `currentChapter` int ≥ 0. Aturannya:
  ambil angka di depan label (`"Chapter 21"` → `21`, `"21"` → `21`),
  desimal di-floor (`"Chapter 21.5"` → `21`); label yang tidak
  mengandung angka (`"Prolog"`, string kosong, dsb.) **dilewati saja
  untuk komik itu dan jangan pernah dikirim sebagai `0`** — `0` di
  PFL berarti "belum baca apa-apa" dan akan menimpa progres yang
  benar.
- **Gagal = lewati, jangan blokir.** Kalau PFL tidak terjangkau (di
  luar Tailscale, homelab mati), panggilan sync gagal — Arsip tetap
  jalan, progres tetap tersimpan lokal + Supabase, dan sync dicoba lagi
  nanti. Jangan pernah menahan penyimpanan lokal demi sync.
- **Hanya chapter.** Endpoint ini tidak menyinkronkan judul, status,
  cover, label, atau sumber baca. Itu urusan import (`docs/IMPORT.md`)
  atau edit manual di PFL.
