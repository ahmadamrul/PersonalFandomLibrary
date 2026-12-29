# PFL v1.8.6 — Laporan

Rilis gabungan 8 pekerjaan (13 Des 2026), dibangun 7 pekerja paralel + integrasi koordinator.
Belum live — deploy manual user via SSH, lihat perintah di bawah.

## 1. Dasbor dirapikan (batas 2 + seksi lanjutan)

- "Lanjut Baca/Tonton" hanya 2 karya teratas (update terbaru dulu), tombol +1 tetap jalan.
- Seksi baru "Sedang Dibaca/Ditonton" tepat setelahnya: sisa progress aktif (maks 4,
  total maks 6 seperti sebelumnya), masing-masing +1, tanpa duplikat dengan seksi 1.
- Fallback: kalau tidak ada sisa, seksi ke-2 jadi "Rencana Berikutnya" (maks 3) dengan
  tombol "Mulai Baca" (komik/novel) / "Mulai Tonton" (drama/anime/series/film) — sekali
  klik, `updateProgress(id, {status})`, tanpa mode Edit. Seksi Rencana lama disembunyikan
  saat fallback, jadi Rencana tidak pernah muncul dua kali. Bila seksi 2 menampilkan sisa
  continuing, seksi Rencana lama tetap tampil di bawah — dan juga pakai tombol mulai yang
  sama (komponen `PlannedRow` dipakai bersama).
- Ringkasan status tetap ada. Judul "Sedang Berjalan" sengaja TIDAK dipakai (test lama
  menegaskan string itu tidak ada).

## 2. Favorit pemeran/aktor (+ tab Aktris Favorit)

- Migrasi 0025 (`persons.is_favorite`, total migrasi 26 dengan 0026). Pola persis favorit
  karakter v1.8.4.
- API: GET /api/persons baru (cari nama `q`, `favorite=true`, `occupation`, paginasi,
  urut nama A–Z); GET /api/persons/:id dan PATCH menerima `isFavorite`. Private-only:
  filter favorit 404 di publik, `isFavorite` di-strip di publik, PATCH private lewat
  guard global.
- Web: tombol hati besar 44px di pojok foto PersonDetail (sekali klik, tanpa mode Edit,
  private-only); halaman daftar Pemeran baru `/persons` (privat) — kartu foto + nama,
  cari (debounce 300ms), tab Semua/Favorit, tombol hati per kartu, paginasi 12/halaman.
- Tab Favorit: pemisah Semua | Aktris | Aktor berdasarkan kolom `occupation` persis.
  TIDAK ADA data gender untuk pemeran (kolom gender hanya ada di `characters`); jalur
  TMDB mengisi Pekerjaan 'Aktris'/'Aktor', jalur MDL (sumber utama) tidak mengisi
  Pekerjaan sama sekali. Jadi pemeran dari MDL hanya tampil di "Semua" — dijelaskan
  lewat hint di UI, bukan ditebak dari nama. Langkah lanjut yang benar (belum dibangun):
  tambah kolom gender + isi dari TMDB/MDL saat confirm/backfill.
- Dasbor: seksi "Pemeran Favorit" (chip nama + Pekerjaan) setelah "Karakter Favorit",
  hanya bila ada favorit.

## 3. Gambar 5 karakter Pursuit of Jade (5/5 terisi)

Fan Changyu, Xie Zheng, Yu Qianqian, Qi Min, Fan Changning — stills resmi drama dari
artikel berita MyDramaList (bukan foto pemeran, bukan fan art), diverifikasi visual satu
per satu. `character-portraits.json` 23 → 28 entri. TMDB/MDL halaman foto tidak bisa
dipakai (Cloudflare memblokir curl). Setelah deploy jalankan
`apply-character-portraits.js` sekali di container API (idempoten).

## 4. Tombol Edit redundan di bawah Sinopsis — dihapus

Tombol itu ternyata bukan di WorkDetail tab Ringkasan, melainkan di tab Wiki
(`WorkWikiTab.tsx`) — hanya toggle `editMode` lokal, tidak mengedit sinopsis sama
sekali. Sinopsis = field `description` di WorkForm, dijangkau lewat "Edit data" di
header setelah klik Edit utama (terverifikasi). "Buat draf wiki dari data" dan
"Edit halaman wiki" kini tampil langsung (satu-satunya jalan membuat draf wiki).
Dicek: WorkDetail, CharacterDetail, PersonDetail, WikiDetail, UniverseDetail,
TheoryDetail, NoteDetail, DiscussionDetail masing-masing hanya punya satu Edit di
header — tidak ada duplikat lain.

## 5. Kunci Progress saat Selesai (tidak permanen)

- Selesai + total diketahui: posisi otomatis terisi ke total (Episode/Chapter/Halaman +
  Season/Volume), input + tombol +1 di-disable. Selesai tanpa total: input tetap
  disabled dan kosong — tidak ada angka karangan ("Posisi tidak tercatat" + penjelasan).
- Kunci mengikuti state dropdown lokal: langsung lepas begitu status diganti ke Lagi
  Ditonton/Lagi Dibaca, Ditahan, atau Di-drop (tanpa perlu Simpan dulu); nilai total
  tetap tampil sebagai titik awal dan bisa diubah. Balik ke Selesai → kunci lagi.
- Rencana: posisi TIDAK bisa diisi (belum mulai — pakai tombol Mulai dulu, konsisten
  dengan Dasbor). Tombol +1/−1 ListSaya di-disable untuk Selesai dan Rencana; Dasbor
  sudah aman (seksi +1 hanya status reading/watching).
- Label kontradiktif diperbaiki di sumbernya (`positionLabel`): Selesai tanpa posisi →
  "Posisi tidak tercatat", bukan "Belum mulai".
- Ditegakkan di UI saja; API tidak diubah.

## 6. BUG filmografi — diperbaiki sampai tuntas

- Akar masalah: filmografi (`GET /api/persons/:id`) hanya membaca tabel
  `personCredits`, yang tidak pernah diisi oleh script work-additions (v1.8.4) — jadi
  cast yang ada tidak muncul. Sekarang filmografi menggabungkan `work_cast` (semua
  karya PFL tempat pemeran tercantum sebagai cast) + `personCredits` (kredit eksternal).
- FL Tian Xiwei dan ML Zhang Linghe dicek eksplisit: keduanya menampilkan Pursuit of
  Jade. Pemeran utama tidak pernah terfilter keluar.
- Filmografi lengkap dari TMDB/MDL (`person-credits.json`, 126 kredit, terverifikasi
  13 Des 2026): Tian Xiwei 19, Zhang Linghe 17, Kong Xue'er 19, Deng Kai 35,
  Cao Yanning 10, Zhang Ruonan 26 judul — judul + peran + tahun + badge sumber
  (Manual/TMDB/MDL, label `manual` yang tadinya salah tampil "TMDB" sudah diperbaiki).
  Karya di library PFL bisa diklik; sisanya entri eksternal.
- Kartu filmografi: poster (thumbnail, diunduh ke `covers/`, bukan hotlink — 120 file,
  dedupe URL bersama), judul, peran, tahun, rating multi-sumber (mis. PoJ MDL 9.1 ·
  TMDB 8.2; MDL ada di semua 126 judul, TMDB di sebagian). Badge "Total Episode" TIDAK
  ditambahkan (dibatalkan user — ada test yang menegaskan tidak ada teks `Total XX EP`).
- Migrasi 0026 (`person_credits.poster_local_path` + `ratings_json`). Kredit lama
  diperkaya (bukan diduplikat) bila poster/ratingnya kosong. Backfill idempoten.
  Caveat: `TMDB_API_KEY` masih belum diatur — rating TMDB dari halaman FlickLedger
  (cerminan data TMDB), bukan API TMDB langsung; fetch MDL dari server masih 403, jadi
  kredit eksternal ke depan tetap pola manual/riset. Poster MDL `_4t` adalah thumbnail
  kecil halaman orang — kualitas terbatas.

## 7. Media sosial pemeran — audit

- Instagram Zhang Miao Yi @kiimoucom DIHAPUS (link mati — "Sorry, this page isn't
  available"; pengganti terverifikasi tidak ketemu, tidak ditebak). Weibo-nya tetap.
- Baru untuk Pursuit of Jade (8 tautan, `person-socials.json` 94/141 → 98/148):
  Zhang Linghe IG `@zhanglinghe__1230` ✓ + Weibo `张凌赫z` ✓; Tian Xiwei IG `@vv.tian`
  ✓ + Weibo `田曦薇` ✓; Kong Xue'er IG `@sherrykong7777` + Weibo `THE9-孔雪儿`
  (verified:false); Deng Kai IG `@kai9950208` + Weibo `邓凯-Kai` (verified:false);
  Cao Yanning 0, sengaja (tidak ada yang bisa diverifikasi). Douyin/XHS sebagian tidak
  ketemu URL-nya — dilaporkan, bukan ditebak.
- Sampel 8 handle IG pemeran lain: 5 hidup, 3 tidak terbukti mati tapi satu sumber
  (tidak diubah), 1 mati (@kiimoucom saja). 90+ tautan Weibo/Douyin/XHS lain tidak
  dicek satu per satu (login wall) — jujur di `docs/reports/audit/V186_SOCIALS_AUDIT_REPORT.md`.
- Tidak ada mekanisme penanda link mati di kode — diterapkan di level data/laporan
  (hapus + catat alasan + tes regresi).
- PENTING saat deploy: hapus dulu tautan IG @kiimoucom dari DB live (bulk apply hanya
  menambah), lalu jalankan bulk apply person-socials.

## 8. Total episode di infobox detail karya

Baris Total Episode / Total Season / Total Chapter / Total Volume / Total Halaman
ditambahkan ke infobox WorkDetail (setelah Tahun rilis), masing-masing hanya bila
datanya ada — konsisten dengan WikiDetail. Pursuit of Jade: Total Episode 40,
Total Season 1. Tidak perlu ubah API (GET /api/works/:id sudah mengembalikan
kolom total). Total HANYA di sini — tidak ada badge total episode di kartu mana pun.

## Migrasi

- 0025 `persons_is_favorite.sql`, 0026 `person_credits_poster_ratings.sql` — total 26.
- Tanpa migrasi lain. Migrasi jalan otomatis saat container API start.

## Test & verifikasi

- API full: 493 lolos (44 file) — termasuk v186 person-favorites (16), filmography,
  character-portraits (3), person-socials-bulk (12).
- Web full: 319 lolos (40 file) — termasuk v186 dashboard (3 baru + 2 lama),
  person-favorites (5), progress-completed-lock (9), detail-v178 (14).
- Typecheck API + web bersih. Build private + public bersih (cek koordinator).
- Pre-existing / lingkungan (bukan dari rilis ini): `cast.test.ts` 3 gagal (ekspektasi
  judul seed salah kapitalisasi + download foto) — terbukti gagal di tree bersih;
  timeout hook sesekali saat VM berbeban — ulangi dengan `--hookTimeout` lebih besar.
- Tanpa verifikasi visual live/HP/dark mode (seperti rilis sebelumnya).
