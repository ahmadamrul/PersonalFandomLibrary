# PFL v1.8.4 — Pursuit of Jade + Karakter Favorit + Audit — Laporan

**Versi:** 1.8.4 (dari 1.8.3) · **Tanggal:** 13 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)
**Head remote sebelum push:** `1afc59c7bf9c28c4c275f78411cfa1e560995b38` (v1.8.3)
**Head remote sesudah push:** `da2c34e4210c66571d07c717b430f2c76004b8ae` (terverifikasi via API: 391 file di-push, 0 dihapus, 0 gagal)
**Status:** BELUM LIVE — deploy manual oleh user via SSH (perintah di bawah). Jangan klaim live sebelum user konfirmasi.

## Ringkasan

Dua hal dibangun dalam satu rilis: (1) drama China baru **Pursuit of Jade** masuk lewat pola baru
penambahan karya (`work-additions.json` + script idempoten + `--dry-run`), dan (2) fitur
**Karakter Favorit** (toggle hati sekali klik, filter Favorit, seksi Dasbor, privat saja, migrasi 0024).
Bagian ketiga adalah **audit menyeluruh + daftar rekomendasi terprioritasi — hanya audit, tidak dibangun**.

## 1. Pursuit of Jade — fakta yang dimasukkan

| Fakta | Nilai | Sumber |
|---|---|---|
| Judul | Pursuit of Jade | Wikipedia, MyDramaList |
| Judul asli | 逐玉 (Zhu Yu); judul lain Chasing Jade | Wikipedia ("Also known as Zhu Yu, Chasing Jade") |
| Negara / tipe / status | China, drama, completed (tamat) | MDL: Country China, Type Drama; tayang 6–26 Mar 2026 |
| Tayang | 6 Mar–26 Mar 2026, 40 episode, 1 season | Wikipedia infobox + MDL (Episodes 40, Aired Mar 6–26, 2026); TMDB (Season 1, 40 episodes) |
| Platform | Tencent Video & iQIYI (juga Netflix) | Wikipedia: "released worldwide on Tencent Video, iQIYI, and Netflix" |
| Sutradara | Zeng Qingjie | Wikipedia infobox |
| Adaptasi | Novel JJWXC "Zhu Yu" karya Tuanzi Laixi (团子来袭) | Wikipedia: "Based on Zhu Yu by Tuan Zi Lai Xi" |
| Genre | Romance, Historical, Drama, Action & Adventure | Wikipedia genre Historical Romance; MDL genre Historical, Mystery, Romance, War; TMDB Drama, Romance, Action & Adventure, War & Politics |
| ML | Zhang Linghe sebagai Xie Zheng (juga Yan Zheng / Marquis of Wu'an) | Wikipedia cast; MDL |
| FL | Tian Xiwei sebagai Fan Changyu | Wikipedia cast; MDL |
| Pendukung | Kong Xue'er (Yu Qianqian), Deng Kai (Qi Min / Sui Yuanhuai), Cao Yanning (Fan Changning, adik Fan Changyu) | Wikipedia cast; TMDB urutan billing |
| Rating pribadi | 10/10 = 100/100 | User (13 Des 2026) |
| Rating eksternal | MyDramaList 9.1/10 | MDL (48.137 penilai saat riset) |
| Link | MDL https://mydramalist.com/760409-zhu-yu, TMDB https://www.themoviedb.org/tv/279388, Wikipedia https://en.wikipedia.org/wiki/Pursuit_of_Jade | — |

**Sinopsis (Bahasa Indonesia, tanpa spoiler):** "Fan Changyu, putri tukang daging yang tangguh,
menyelamatkan Xie Zheng — bangsawan jatuh yang menyembunyikan identitas aslinya dan mencari balas
dendam. Keduanya menjalani pernikahan palsu karena alasan masing-masing, lalu perasaan tumbuh di
antara mereka di tengah konflik dan perang." (Premis dari Wikipedia/MDL; tidak ada akhir cerita,
kematian, atau siapa jadi apa di akhir.)

**Catatan rating (di notes karya, sebagai catatan user, bukan fakta drama):** "Catatan user: suka
banget chemistry ML-FL dan suka sikap FL-nya."

**Relasi:** Fan Changyu → Xie Zheng, label `husband` (type `partner`) — "Menikah — awalnya
pernikahan palsu karena alasan masing-masing, lalu menjadi sungguhan." Label `husband` dipakai karena
mereka menikah di cerita (preseden: Grid → Irene label `wife` di v1.7.8). Fan Changyu → Fan
Changning, label `sister` (type `family`).

**Yang dikosongkan (tidak dikarang):** tanggal lahir, tempat lahir, dan kewarganegaraan Kong Xue'er,
Deng Kai, dan Cao Yanning — belum terverifikasi saat riset ini (hanya jabatan Aktor/Aktris yang
diisi). Ren Hao (Li Huaian, second lead) **belum** dimasukkan — di luar cakupan tugas; bisa ditambah
lewat pola work-additions yang sama.

**Tanggal lahir terverifikasi (diisi):** Zhang Linghe 1997-12-30, Wuxi, Jiangsu, Tiongkok, nama lahir
Zhang Jiawei, mdlId 34991 (Wikipedia + MDL); Tian Xiwei 1997-10-14, Tongliang, Chongqing, Tiongkok
(Wikipedia + MDL/IMDb — koreksi: bukan 7 Okt). Tian Xiwei sudah ada di DB live homelab (cast +
IG terverifikasi @vv.tian) tapi tidak ada di file repo — script mencocokkannya by varian nama dan
memakai baris itu, tidak membuat duplikat (terbukti di smoke test + test v184).

### Yang dibuat/ditambah (Pursuit of Jade)

- `apps/api/src/db/work-additions.json` (baru) — data riset terverifikasi: 1 karya, 5 orang, 5
  karakter, 5 cast, 2 relasi, 1 catatan, 1 progress, 1 rating eksternal, 3 link.
- `apps/api/src/lib/work-additions.ts` (baru) — `bulkApplyWorkAdditions(data, { dryRun })`, pola
  yang sama seperti detail-backfill (v1.7.8) + comic-classification (v1.8.1), tapi untuk karya BARU:
  karya dibuat bila judul ternormalisasi belum ada; orang di-upsert by mdlId lalu varian nama
  (`personNameVariants`, pola v1.7.9) — ambigu dilaporkan, tidak ditebak; field kosong diisi, yang
  terisi tidak ditimpa; karakter + appearance; cast unik (karya, orang, karakter); relasi dicek dua
  arah; catatan/progress/rating eksternal/link dilewati bila sudah ada; genre/tag baru dibuat dari
  nama (slug seperti seed). Dry-run memakai peta virtual supaya seksi berikutnya tetap bisa merujuk
  baris yang baru akan dibuat. Alasan pilih pola ini (bukan perluasan detail-backfill): backfill
  by design hanya mengisi baris yang sudah ada; pola file data + script apply idempoten sudah
  terbukti di person-socials/detail-backfill/comic-classification, dan file ini generik — karya
  baru berikutnya tinggal tambah entri JSON yang sama.
- `apps/api/src/scripts/apply-work-additions.ts` (baru) — CLI, `--dry-run`, activity log
  `work_additions_apply`, exit 1 bila ada not-found/gagal.
- `docker/api.Dockerfile` — salin `work-additions.json` ke `dist/db/` (tsc tidak menyalin JSON;
  pola yang sama seperti seed/detail-backfill/comic-classification). Tanpa ini script gagal ENOENT
  di container — ketemu saat smoke test, sudah diperbaiki.
- `docs/reports/import/MANHUA_CLASSIFICATION_REPORT.md` tidak diubah (tidak relevan — ini drama, bukan komik).

## 2. Karakter Favorit — yang dibangun

- **Migrasi 0024** (`0024_characters_is_favorite.sql`, total migrasi 24): `ALTER TABLE characters
  ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0` — tidak mengubah data lama (semua 0).
- **Skema** (`schema.ts`): `characters.isFavorite` + komentar privat.
- **API** (`routes/characters.ts`):
  - `PATCH /api/characters/:id` menerima `isFavorite: boolean` (pola yang sama seperti
    `detailImportant`); `POST` default 0.
  - `GET /api/characters?favorite=true` — hanya favorit.
  - **Privat saja:** di mode publik `?favorite=true` → 404 (preseden `/api/ratings/*`), dan
    `isFavorite` dicopot dari respons list + detail (`stripFavorite`). PATCH di publik tetap 404
    lewat guard global non-GET.
- **Web** (`lib/knowledge.ts`): `Character.isFavorite`, `listCharacters({ favorite })`,
  `setCharacterFavorite(id, favorite)` (PATCH).
- **Daftar Karakter** (`pages/Characters.tsx`): tombol hati per kartu ("Favoritkan"/"Favorit",
  ikon Heart terisi bila favorit) + chip filter "Favorit" (privat saja).
- **Detail karakter** (`pages/CharacterDetail.tsx`): tombol hati di header (privat saja).
- **Dasbor** (`pages/Dashboard.tsx`): seksi kecil "Karakter Favorit" (chip nama + karya, maks 8,
  link ke halaman karakter) — hanya muncul bila ada favorit. Dasbor hanya ada di router privat.
- **Keputusan — toggle favorit TIDAK digate mode Edit.** Alasan: ini aksi personal cepat harian
  (sekali klik, seperti menandai suka), bukan edit data. Preseden PFL: panel Progress bisa
  di-update cepat (+1, ganti status) tanpa mode Edit (v1.7.8). Semua aksi ubah/hapus data lain
  tetap butuh mode Edit. Di build publik tombolnya tidak ada sama sekali — dan karena
  `IS_PUBLIC_BUILD` adalah konstanta build-time, esbuild mengeliminasi total kode toggle dari
  bundle publik (cek grep di bawah: string `Favoritkan`/`Menyimpan…` 0 file).

## 3. Audit PFL — rekomendasi terprioritasi (HANYA audit, tidak dibangun)

Metode: baca rute API (24 modul), router privat/publik, halaman utama (Dasbor, Perpustakaan,
Detail Karya, Karakter, Wiki, List Saya, Ranking, Search, Pengaturan), bandingkan dengan
Fandom / MyDramaList / AniList, plus batasan yang sudah diketahui dari laporan sebelumnya
(MDL 403 dari homelab, TMDB key belum diatur, ~38 karya live tak bernama di repo, tombol
Sinkronkan dashboard rusak, PELY keyword-based, tanpa resize thumbnail server-side).

### A. Berdampak besar + gampang (kerjakan dulu)

1. **Pencarian tidak menemukan pemeran (aktor).** `GET /api/search` hanya mencari work, character,
   wiki, note, theory, universe, location, organization, discussion, event — tidak ada `person`.
   Padahal pengguna Fandom/MDL paling sering cari aktor. Masalah: cari "Tian Xiwei" di kotak search
   tidak menemukan halaman orangnya (harus lewat cast karya). Solusi: tambah tipe `person` ke
   search (FTS5 di `persons.name/alt_names/biography`, pola route yang sama; publik: person
   boleh dicari — halaman orang sudah publik). Usaha: kecil (1 route + 1 halaman hasil + test).
2. **Tidak ada "mirip dengan ini" / rekomendasi.** Halaman karya tidak menyarankan karya sejenis
   (Fandom punya Related, MDL/AniList punya Recommendations). Masalah: library 137 karya tapi
   penemuan ulang hanya lewat filter manual. Solusi: seksi "Karya Serupa" di detail karya —
   skor sederhana dari genre + tipe media + negara yang sama, top 6, tanpa ML. Usaha: kecil
   (1 query + 1 komponen + test).
3. **Drama tanpa daftar episode.** Progress drama hanya angka "episode ke-N dari 40" — tidak ada
   daftar episode, tanggal tayang per episode, atau sinopsis per episode seperti MDL. Masalah:
   untuk drama 40 episode, user tidak bisa melihat episode mana yang sudah/sedang ditonton
   secara visual. Solusi: daftar episode otomatis dari totalEpisode (1..40, centang per episode,
   simpan posisi = episode terakhir dicentang) — tanpa fetch sumber dulu. Usaha: kecil–sedang
   (komponen daftar + sinkron progress).
4. **SEO publik lemah.** Build publik punya meta description + judul tab per halaman, tapi tanpa
   Open Graph/Twitter Card, tanpa `robots.txt`/`sitemap.xml`, judul tab generik "PFL".
   Masalah: halaman wiki publik tidak menarik saat dibagikan dan sulit ditemukan mesin pencari.
   Solusi: OG tags dinamis per karya/karakter (judul + deskripsi + cover), `sitemap.xml` dari
   daftar karya/karakter/wiki, `robots.txt`. Usaha: kecil (template + 1 endpoint sitemap).
5. **Tombol "Sinkronkan" dashboard rusak (SUDAH DIKETAHUI, belum diperbaiki).** Mekanisme refresh
   on-demand tidak jalan; user menuntut klik = cek live langsung dan dashboard menampilkan apa
   yang sudah dicek. Solusi: perbaiki alur cek-on-demand (atau hapus tombolnya bila memang tidak
   bisa) — jangan biarkan tombol yang tidak berfungsi. Usaha: kecil–sedang (tergantung akar
   masalahnya).

### B. Berdampak besar + berat

6. **Bot Telegram/WhatsApp untuk PFL (RENCANA LAMA, belum dibangun).** User minta cek PFL dari HP
   saat di luar ("cek PFL harem yang belum gua tonton"). Prioritas Telegram dulu (Bot API gratis,
   jalan di homelab bareng API PFL). Solusi: bot baca dulu (query API PFL), mutasi belakangan +
   konfirmasi seperti PELY; syarat API PFL bisa dijangkau dari luar (homelab). Usaha: besar
   (service bot + auth + perintah + test).
7. **Pencarian + filter pemeran yang layak.** Selain poin A1: halaman pemeran tidak punya daftar
   sendiri (hanya lewat cast karya), tidak ada filter berdasarkan drama/negara, filmografi
   terbatas 20 dan manual. Solusi: halaman "/persons" (daftar + filter + pencarian), filmografi
   lengkap dari kredit tersimpan. Usaha: sedang–besar.
8. **Sinkronisasi + backup otomatis yang tahan banting.** Backup/export JSON + SQLite sudah ada,
   tapi restore manual dan tidak ada jadwal backup otomatis, tidak ada verifikasi integritas
   berkala. Solusi: backup terjadwal (cron di homelab) + cek restore berkala + peringatan bila
   backup gagal. Usaha: sedang (cron + skrip verifikasi).
9. **Gambar: resize thumbnail server-side + lazy-load menyeluruh.** Kartu kecil masih memuat file
   gambar asli (diketahui sejak v1.8.0); portrait/cover besar memperlambat daftar di HP.
   Solusi: buat thumbnail saat upload (mis. 2 ukuran) + pakai di daftar. Usaha: sedang (lib
   gambar + migrasi pemakaian + regenerasi sekali).
10. **PELY naik kelas dari keyword-based ke pemahaman yang lebih baik.** PELY kini 21 intent
    rule-based + kamus typo; kalimat kompleks sering UNKNOWN. Solusi: tetap lokal (tanpa API AI
    luar, sesuai keputusan user) — perbaiki dengan parser niat yang lebih toleran (mis. pencocokan
    multi-kata + konteks percakapan) sebelum mempertimbangkan model lokal. Usaha: besar bila
    ganti pendekatan; sedang bila hanya perluas intent + kamus.

### C. Nice-to-have

11. **Statistik & tren pribadi.** Dasbor punya ringkasan status + rating tertinggi, tapi tidak ada
    grafik tren (episode/bulan, genre paling sering, streak). Solusi: 1 halaman Statistik dari
    data progress_history yang sudah ada. Usaha: sedang.
12. **Ulasan/komentar per karya.** Ada Diskusi/Teori/Catatan, tapi tidak ada ulasan bintang +
    teks per karya ala MDL/AniList (rating personal kini hanya angka). Solusi: ulasan sebagai
    catatan terstruktur di halaman karya. Usaha: kecil–sedang.
13. **Kalender tayang / pengingat.** Tidak ada pengingat drama yang sedang tayang atau target
    baca mingguan (Goals ada tapi tanpa pengingat). Solusi: pengingat sederhana dari target +
    tanggal. Usaha: sedang.
14. **Riwayat tontonan ("baru dilihat").** Tidak ada daftar karya/karakter yang terakhir dibuka.
    Solusi: simpan 10 terakhir di localStorage (privat saja). Usaha: kecil.
15. **Mode offline / PWA.** Aplikasi web biasa; di HP tanpa internet tidak bisa dibuka. Solusi:
    service worker cache halaman baca saja. Usaha: sedang.
16. **Data: 38 karya live tak bernama di repo + keanggotaan One Piece belum terkonfirmasi.**
    (Diketahui sejak v1.8.2/v1.8.3.) Solusi: dump judul dari DB homelab
    (`sqlite3 ~/apps/pfl-data/database/pfl.db "SELECT title, media_type FROM works ORDER BY
    title;"`), bandingkan dengan `comic-classification.json`, riset sisanya. Usaha: kecil
    (butuh dump dari user).

### Perbaikan kecil yang sangat murah — hasil cek

- Dicari: TODO/FIXME di `apps/api/src` + `apps/web/src` (0), sisa teks Inggris di UI web
  ("Loading…", "Something went wrong", "Not found" — 0). **Tidak ada perbaikan kecil yang
  dibetulkan di rilis ini** — tidak ada label/teks yang terbukti salah saat audit.

## 4. Verifikasi (lokal, 13 Des 2026)

- Typecheck API + web: bersih.
- Test API full: **449 lolos (39 file)** — v1.8.3 punya 437, +12 (8 v184 + 4 v184-publik).
  Test baru: `v184.test.ts` (favorit: PATCH toggle, filter, 400/404, default 0; work-additions:
  dry-run, real run 24 entri, rerun idempoten, dedup Tian Xiwei) + `v184-public.test.ts`
  (publik: tanpa `isFavorite`, `?favorite=true` 404, PATCH 404).
- Test web full: **295 lolos (36 file)** — v1.8.3 punya 291, +4 (`favorites.test.tsx`: toggle
  detail + daftar, filter Favorit memanggil `?favorite=true`, tombol tanpa mode Edit).
- Build private (8,37 dtk) + public (6,33 dtk): bersih. Grep bundle publik: `isFavorite` 1 file,
  `favorite=true` 1 file, `Karakter Favorit`/`Pursuit of Jade`/`Tian Xiwei`/`Zhang Linghe`/
  `apply-work-additions`/`work-additions` masing-masing 1 file — **semuanya prosa changelog yang
  inert** (preseden v1.8.3); `Favoritkan`/`Menyimpan…`/`setCharacterFavorite`/`bulkApplyWorkAdditions`
  0 file — kode toggle favorit tereliminasi total dari bundle publik karena `IS_PUBLIC_BUILD`
  konstanta build-time. Yang tersisa dari favorit di bundle publik hanya helper PATCH generik ke
  endpoint `/api/characters/:id` yang sudah ada (dipakai juga tombol "Tandai penting" yang
  memang sudah ada di bundle publik sebagai dead code).
- Prettier: semua file yang diubah bersih (`.sql` tidak dicek prettier — pola yang sama seperti
  sebelumnya).
- Smoke test script apply di DB temp (`/tmp/smoke-v184/pfl.db`, seed + migrasi 0024 + stub
  Tian Xiwei nama-saja seperti DB live): dry-run 24 applied / 0 skipped / 0 not-found / 0 failed,
  DB tidak berubah; real 24 applied / 0 gagal; run kedua 0 applied / 24 skipped — idempoten
  terbukti. DB terkonfirmasi: karya drama/china/completed/2026/rating 100/ep 40/season 1; 5
  persons (Tian Xiwei tetap 1 baris, birth terisi 1997-10-14); 5 karakter; 5 cast; 2 relasi;
  progress completed 40; MDL 9.1; 1 catatan; kolom `is_favorite` ada; migrasi 24.
- Belum verifikasi visual live/HP/dark mode (seperti rilis sebelumnya).

## 5. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.3)

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261213-v184

# 2. Pull ke head persis
cd ~/apps/PersonalFandomLibrary
git pull
git rev-parse HEAD   # harus da2c34e4210c66571d07c717b430f2c76004b8ae

# 3. Build (image API + web di-build ulang; Dockerfile kini menyalin work-additions.json)
docker compose build api web
docker compose up -d

# 4. Health check
docker compose exec api node apps/api/dist/index.js --help 2>/dev/null || true
curl -s http://127.0.0.1:3001/api/health | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/

# 5. Pastikan .env + override tidak berubah
sha256sum .env docker-compose.override.yml
# (bandingkan dengan hash sebelum deploy — harus identik)

# 6. Jalankan script apply — dry-run dulu, lalu real
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js
# Harapan: 24 applied, 0 not-found, 0 failed; Tian Xiwei tidak duplikat.
# (Migrasi 0024 jalan otomatis saat container API start.)
```

## 6. Verifikasi push

- Head commit: `da2c34e4210c66571d07c717b430f2c76004b8ae` — "PFL v1.8.4: Pursuit of Jade +
  Karakter Favorit + audit", 13 Des 2026 06:25 UTC. Push via GitHub Contents API:
  391 file di-push, 0 dihapus, 0 gagal. Diverifikasi via API: `work-additions.json`,
  `0024_characters_is_favorite.sql`, `package.json`, `V184_REPORT.md` ada di remote dengan
  isi yang benar.
- File baru (8): `V184_REPORT.md`, `apps/api/drizzle/0024_characters_is_favorite.sql`,
  `apps/api/src/__tests__/v184.test.ts`, `apps/api/src/__tests__/v184-public.test.ts`,
  `apps/api/src/db/work-additions.json`, `apps/api/src/lib/work-additions.ts`,
  `apps/api/src/scripts/apply-work-additions.ts`, `apps/web/src/__tests__/favorites.test.tsx`.
- File diubah (12): `CHANGELOG.md`, `package.json`, `apps/api/package.json`,
  `apps/web/package.json`, `docker/api.Dockerfile`, `apps/api/src/db/schema.ts`,
  `apps/api/src/routes/characters.ts`, `apps/web/src/lib/knowledge.ts`,
  `apps/web/src/lib/changelog.ts`, `apps/web/src/pages/Characters.tsx`,
  `apps/web/src/pages/CharacterDetail.tsx`, `apps/web/src/pages/Dashboard.tsx`.
