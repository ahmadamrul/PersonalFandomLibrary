# PFL v1.8.5 — Foto 5 Pemeran + Sampul Pursuit of Jade + Ikon Love Diperjelas — Laporan

**Versi:** 1.8.5 (dari 1.8.4) · **Tanggal:** 13 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)
**Head remote sebelum push:** `da2c34e4210c66571d07c717b430f2c76004b8ae` (v1.8.4)
**Head remote sesudah push:** `d9fa4b5ac04955dc2c7bf4b75f988ac37a00f5fe` (terverifikasi via `git ls-remote` + isi file remote: `package.json` versi 1.8.5, `person-photos.json` ada; 400 file di-push, 0 dihapus, 0 gagal)
**Status:** BELUM LIVE — deploy manual oleh user via SSH (perintah di bawah). Jangan klaim live sebelum user konfirmasi.

## Ringkasan

Tiga hal dibangun dalam satu rilis: (1) foto 5 pemeran Pursuit of Jade yang selama ini kosong,
(2) sampul Pursuit of Jade yang selama ini kosong, (3) ikon love di halaman detail karakter
diperjelas (tombol hati besar menempel di foto utama). Tanpa migrasi database baru (total tetap 24).

## 1. Foto 5 pemeran Pursuit of Jade

Semua foto adalah **foto profil utama MyDramaList** (host `i.mydramalist.com`, sudah di allowlist
portrait), diunduh ke `storage/portraits/` lewat `downloadPortraitToStorage` — bukan hotlink.
Nama file di storage mengikuti pola `saveImageBuffer`: `<uuid>-<nama-disantitasi>.jpg`.

| Pemeran (karakter)                    | Foto                                    | mdlId                                      | Sumber                                             |
| ------------------------------------- | --------------------------------------- | ------------------------------------------ | -------------------------------------------------- |
| Zhang Linghe (Xie Zheng)              | https://i.mydramalist.com/L22Vk3_5c.jpg | 34991 (sudah ada sejak v1.8.4)             | https://mydramalist.com/people/34991-zhang-ling-he |
| Tian Xiwei (Fan Changyu)              | https://i.mydramalist.com/eYv4Vd_5c.jpg | **28627 (baru diisi — selama ini kosong)** | https://mydramalist.com/people/28627-tian-xi-wei   |
| Kong Xue'er / Snow Kong (Yu Qianqian) | https://i.mydramalist.com/3ojD3j_5c.jpg | **40759 (baru diisi)**                     | https://mydramalist.com/people/40759-kong-xue-er   |
| Deng Kai (Qi Min)                     | https://i.mydramalist.com/KnnrzR_5c.jpg | **20380 (baru diisi)**                     | https://mydramalist.com/people/20380-deng-kai      |
| Cao Yanning (Fan Changning)           | https://i.mydramalist.com/KpykED_5c.jpg | **161188 (baru diisi)**                    | https://mydramalist.com/people/161188-cao-yan-ning |

**Awas nama kembar:** ada aktor lain bernama Deng Kai (lahir 1988) — yang benar pemeran Qi Min
lahir 1995, mdlId 20380. Script mencocokkan by mdlId dulu, jadi tidak bisa salah orang; bila
varian nama cocok ke lebih dari satu orang, dilaporkan not-found (ambigu), tidak ditebak.

**Alternatif yang tidak dipakai:** foto Tian Xiwei dari Wikimedia Commons (CC BY, 395x515,
https://upload.wikimedia.org/wikipedia/commons/d/de/20260625_Tian_Xiwei_田曦薇_09.jpg) —
MDL dipakai sebagai utama supaya konsisten dengan keempat pemeran lain.

**Yang dibuat/ditambah:**

- `apps/api/src/db/person-photos.json` (baru) — 5 entri `{person, aliases, mdlId, imageUrl, sourceUrl}`.
- `apps/api/src/lib/person-photos.ts` (baru) — `bulkApplyPersonPhotos(entries, download, {dryRun})`,
  pola `character-portraits.ts` (v1.7.3): cocok by mdlId lalu varian nama (`personNameVariants`,
  pola work-additions v1.8.4); SKIP bila `profilePath` sudah terisi (tidak ditimpa); isi mdlId
  yang masih kosong saja (yang terisi tidak ditimpa); gagal unduh dilaporkan, foto lama tidak berubah.
- `apps/api/src/scripts/apply-person-photos.ts` (baru) — CLI, `--dry-run`, activity log
  `person_photos_apply`, exit 1 bila ada not-found/gagal.
- `docker/api.Dockerfile` — salin `person-photos.json` ke `dist/db/` (tsc tidak menyalin JSON;
  pelajaran ENOENT v1.8.4 — kali ini dicek sebelum push: script ter-compile ke
  `dist/scripts/apply-person-photos.js` dan JSON disalin Dockerfile).

## 2. Sampul Pursuit of Jade

Poster resmi **TMDB w500**: https://image.tmdb.org/t/p/w500/g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg —
hash `g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg` **terverifikasi** dari halaman serial TMDB
https://www.themoviedb.org/tv/279388 (poster Image 0 `w300_and_h450_face` + Image 4
`w220_and_h330_face` memakai hash yang sama; konvensi PFL pakai `image.tmdb.org/t/p/w500/<hash>.jpg`,
sama seperti `cover-fill-11-seed.json`). Diunduh ke `storage/covers/` lewat
`downloadCoverToStorage` — bukan hotlink. Cadangan bila unduhan TMDB gagal: poster MDL
https://i.mydramalist.com/g03XPW_1t.jpg (host sudah di allowlist cover; script mencoba cadangan
otomatis sebelum menyerah). Poster Wikipedia tidak dipakai (non-free). Poster iQIYI resmi
(`pic9.iqiyipic.com`) tidak dipakai: host tidak ada di allowlist cover dan tidak ditambahkan
hanya untuk satu poster.

**Yang dibuat/ditambah:**

- `apps/api/src/db/cover-fill.json` (baru) — 1 entri `{work, coverUrl, fallbackCoverUrl, sourceUrl}`.
- `apps/api/src/lib/cover-fill.ts` (baru) — `bulkApplyCoverFill(entries, download, {dryRun})`:
  cocok karya by judul ternormalisasi; SKIP bila `coverPath` sudah terisi; coba URL utama, bila
  gagal coba cadangan; idempoten.
- `apps/api/src/scripts/apply-cover-fill.ts` (baru) — CLI, `--dry-run`, activity log
  `cover_fill_apply`, exit 1 bila ada not-found/gagal.
- `docker/api.Dockerfile` — salin `cover-fill.json` ke `dist/db/` (alasan yang sama seperti di atas).

## 3. Ikon love di detail karakter diperjelas

Tombol hati v1.8.4 sudah ada tapi kurang kelihatan: tombol ghost kecil di header, sejajar tombol
Edit/Hapus/Lihat Grafik. Di v1.8.5 tombol itu **dipindah** menjadi tombol hati BESAR menempel di
pojok kanan bawah foto utama karakter (lingkaran putih 44px, bayangan, ikon hati 24px) — kelihatan
langsung begitu halaman dibuka, tanpa mode Edit, tanpa buka menu. Sekali klik untuk
favorit/batalkan; hati merah terisi = favorit (plus label kecil "Favorit" di bawah foto), hati
abu-abu kosong = bukan. Tetap private-only (`IS_PUBLIC_BUILD`), tetap memakai mutation +
state favorit yang sama seperti v1.8.4 (`setCharacterFavorite`, satu sumber state — tidak ada
state kedua). Tombol di daftar Karakter dan filter Favorit tidak diubah (sudah jelas). File:
`apps/web/src/pages/CharacterDetail.tsx`.

## 4. Yang tetap kosong + kenapa

- **Backdrop:** TIDAK DIDUKUNG PFL — tidak ada field/endpoint backdrop di DB maupun API.
  Tidak dibangun di rilis ini; cukup dicatat.
- **Stills karakter resmi:** tidak ditemukan dari sumber terverifikasi — tidak diisi, tidak dikarang.
- **Ren Hao (Li Huaian, second lead):** tetap belum dimasukkan (di luar cakupan tugas, sama seperti
  v1.8.4) — bisa ditambah lewat pola work-additions yang sama.
- **Tanggal lahir/tempat lahir Kong Xue'er, Deng Kai, Cao Yanning:** sudah terverifikasi dari
  riset tugas ini (Kong Xue'er 1996-04-30, Deng Kai 1995-02-08, Cao Yanning 2019-01-14) —
  **sengaja tidak dimasukkan** ke `person-photos.json` karena file itu hanya mengisi foto +
  mdlId; mengisi tanggal lahir adalah ranah work-additions/detail-backfill dan bukan bagian
  tugas ini. Bila mau, bisa ditambah lewat pola itu di rilis berikut.

## 5. Verifikasi (lokal, 13 Des 2026)

- Typecheck API + web: bersih (dijalankan langsung dengan binary lokal `tsc`, karena `pnpm`
  tidak ada di VM ini).
- Test API full: **459 lolos (40 file)** — v1.8.4 punya 449, +10 (`v185.test.ts`: person-photos
  5 — data JSON 5 mdlId, dry-run, real run 4 ok + 1 skip + 4 mdlId terisi, rerun idempoten,
  not-found + gagal unduh; cover-fill 5 — data JSON TMDB w500 + cadangan MDL, dry-run, real
  run TMDB, rerun skipped, fallback MDL + not-found).
- Test web full: **297 lolos (37 file)** — v1.8.4 punya 295, +2 (`v185.test.tsx`: tombol hati
  besar di foto mengirim PATCH tanpa mode Edit, karakter favorit menampilkan hati terisi +
  label Favorit). Test favorit v1.8.4 tetap lolos (aria-label tombol tidak berubah).
- Build private (8,25 dtk) + public (6,21 dtk): bersih. Grep bundle publik: `isFavorite` 1 file,
  `favorite=true` 1 file, `Karakter Favorit`/`Pursuit of Jade`/`Tian Xiwei`/`Zhang Linghe`/
  `apply-person-photos`/`person-photos`/`apply-cover-fill`/`cover-fill` masing-masing 1 file —
  **semuanya prosa changelog yang inert** (preseden v1.8.3/v1.8.4); `Favoritkan`/`Menyimpan…`/
  `setCharacterFavorite`/`bulkApplyPersonPhotos`/`bulkApplyCoverFill`/`person_photos_apply`/
  `cover_fill_apply` 0 file — kode foto/sampul/favorit tereliminasi total dari bundle publik.
  Satu catatan: `isFavorite` juga muncul di dalam helper PATCH generik `/api/characters/:id`
  yang sudah ada sejak v1.8.4 (dipakai juga tombol "Tandai penting") — dead code yang sama
  seperti di v1.8.4, bukan kebocoran baru.
- Prettier: semua file yang diubah bersih.
- Smoke test script di DB temp (`/tmp/smoke-v185/pfl.db`, migrasi 24 + seed + work-additions
  real 24 applied): person-photos dry-run 5 applied / 0 gagal (DB tidak berubah), real
  5 applied / 0 gagal / 4 mdlId diisi (foto asli MDL terunduh: 5 file JPEG 300x360 di
  `storage/portraits/`), rerun 0 applied / 5 skipped; cover-fill dry-run 1 applied, real
  1 applied (poster TMDB asli terunduh: JPEG 500x750, 93.485 byte di `storage/covers/`),
  rerun 0 applied / 1 skipped. DB terkonfirmasi: 5 persons (mdlId 34991/28627/40759/20380/
  161188 + profilePath `portraits/...`), karya Pursuit of Jade `coverPath: covers/...`;
  activity log mencatat `person_photos_apply` + `cover_fill_apply`.
- Belum verifikasi visual live/HP/dark mode (seperti rilis sebelumnya).

## 6. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.4)

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261213-v185

# 2. Catat hash .env + override SEBELUM pull (harus identik sesudahnya)
sha256sum .env docker-compose.override.yml

# 3. Pull ke head persis
cd ~/apps/PersonalFandomLibrary
git status
git pull
git rev-parse HEAD   # harus <HEAD v1.8.5 — lihat §7>

# 4. Build + up (image API + web di-build ulang; Dockerfile kini menyalin
#    person-photos.json + cover-fill.json)
sg docker -c "docker compose up --build -d"
docker compose ps

# 5. Health check
curl -s http://127.0.0.1:3001/api/health | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
docker compose logs api --tail 50

# 6. Pastikan .env + override tidak berubah
sha256sum .env docker-compose.override.yml
# (bandingkan dengan hash sebelum deploy — harus identik)

# 7. Jalankan script baru — dry-run dulu, lalu real (URUTAN: foto dulu, sampul sesudahnya;
#    keduanya idempoten, boleh diulang)
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js
# Harapan: 5 applied, 0 not-found, 0 failed, 4 mdlId diisi
# (di DB live: Zhang Linghe kemungkinan sudah berfoto? TIDAK — semua foto
#  masih kosong di live, jadi harapan 5 applied. Bila ada yang skipped,
#  berarti foto itu sudah terisi — tidak masalah, jangan ditimpa.)
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js
# Harapan: 1 applied, 0 not-found, 0 failed (sampul dari TMDB;
# bila unduhan TMDB gagal, script otomatis memakai cadangan MDL).
# (Tidak ada migrasi baru di rilis ini; migrasi total tetap 24.)
```

## 7. Verifikasi push

- Head commit: `d9fa4b5ac04955dc2c7bf4b75f988ac37a00f5fe` — "PFL v1.8.5: Foto 5 pemeran + sampul Pursuit of Jade + ikon love diperjelas", 13 Des 2026. Push via GitHub Contents API: 400 file di-push, 0 dihapus, 0 gagal. Diverifikasi via `git ls-remote` (HEAD = sha di atas) dan baca file remote: `package.json` versi 1.8.5, `person-photos.json`, `cover-fill.json`, `V185_REPORT.md` ada di remote dengan isi yang benar. (Catatan: laporan ini sendiri diperbarui dengan sha di atas lalu di-push susulan sebagai commit terpisah — head FINAL untuk deploy adalah sha commit susulan itu, lihat laporan ke parent.)
- File baru (9): `V185_REPORT.md`, `apps/api/src/db/person-photos.json`,
  `apps/api/src/db/cover-fill.json`, `apps/api/src/lib/person-photos.ts`,
  `apps/api/src/lib/cover-fill.ts`, `apps/api/src/scripts/apply-person-photos.ts`,
  `apps/api/src/scripts/apply-cover-fill.ts`, `apps/api/src/__tests__/v185.test.ts`,
  `apps/web/src/__tests__/v185.test.tsx`.
- File diubah (7): `CHANGELOG.md`, `package.json`, `apps/api/package.json`,
  `apps/web/package.json`, `docker/api.Dockerfile`, `apps/web/src/lib/changelog.ts`,
  `apps/web/src/pages/CharacterDetail.tsx`.
