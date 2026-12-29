# PFL v1.8.8 — UI 2 Kolom, Perbaikan Bug Filmografi, Galeri Karakter, Koreksi Sweet Games — Laporan

## Ringkasan

Rilis v1.8.8 (13 Des 2026) berbasis head v1.8.7 `7ebb6bf1`. Lima poin + Sweet Games:

1. **UI**: Dasbor dua kolom; halaman karya Rating sejajar Terkait + hapus "Rating progress"; filmografi pemeran jadi daftar baris compact.
2. **Bug filmografi**: akar masalah ditemukan dan diperbaiki — `docker/api.Dockerfile` tidak menyalin `person-credits.json` (tsc tidak meng-emit JSON), jadi `apply-person-credits` crash ENOENT di container dan tabel `person_credits` live kosong. Dockerfile kini wildcard `src/db/*.json`; script + lib di-hardening (pesan jelas, rekonsiliasi per orang, mdlId ambigu); test regresi Dockerfile.
3. **Galeri karakter** (baru): skema `character_gallery_images` (migrasi 0027) + `character-galleries.json` + script `apply-character-galleries` + tampil di halaman karakter. Terisi **48 foto / 15 karakter**, semua diunduh ke storage (bukan hotlink).
4. **Sweet Games**: sampul v1.8.7 SALAH (foto pantai) → poster resmi TMDB; penerbit dilengkapi; sutradara terverifikasi tapi belum bisa disimpan (gap skema). Script sekali-pakai `fix-sweet-games-cover` memperbaiki entri live yang sudah terlanjur salah (bulk-apply tidak menimpa).
5. **Versi 1.8.8** di root + api + web, CHANGELOG + changelog.ts sinkron. DoD §9 mencatat gap #19–#21.

**Status: BELUM LIVE.** Deploy manual oleh user via SSH (§8). Jangan klaim live sebelum user konfirmasi.

## 1. UI

- `Dashboard.tsx`: seksi Lanjut + Sedang/Rencana Berikutnya dibungkus `<div className="grid gap-6 lg:grid-cols-2">`, `mt-8` seksi 2 dihapus, `min-w-0` di kedua kartu. Urutan DOM dan logika slice (seksi 1 maks 2, seksi 2 sisanya maks 4) TIDAK diubah.
- `WorkDetail.tsx`: blok `<p>` "Rating progress" dihapus dari kartu Pribadi; Rating (privat) dan Terkait kini dalam `<div className="mt-6 grid items-start gap-6 lg:grid-cols-2">` (Rating kiri, Terkait kanan); di build publik (`renderRatingsSection` undefined) Terkait full-width. Grid dalam Terkait dikecilkan `lg:grid-cols-4` → `sm:grid-cols-2`.
- `PersonDetail.tsx`: filmografi grid kartu besar → satu Card berisi `<ul divide-y>`; tiap baris thumbnail `w-11 aspect-[2/3]`, judul (Link bila workId ada), subtitle "sebagai {character} · {year}", `formatCreditRatings` bila ada, Badge media + Badge sumber. Jumlah kredit TIDAK dipotong. Alt/src poster dipertahankan (tes `personDetail.test.tsx:260-290` tetap hijau).
- `RatingsPanel.tsx`: root `mt-6` → `min-w-0` (wrapper WorkDetail yang memberi margin).

## 2. Bug filmografi — akar masalah + perbaikan

- **Akar masalah**: `docker/api.Dockerfile` menyalin per-file JSON bulk-apply (seed, character-portraits, person-socials, detail-backfill, comic-classification, work-additions, person-photos, cover-fill) TAPI TIDAK `person-credits.json`. `tsc` tidak meng-emit JSON, jadi file itu tidak ada di `apps/api/dist/db/` container → `apply-person-credits` crash ENOENT → tabel `person_credits` live kosong. Yang tampil 1 judul (Pursuit of Jade) murni dari `work_cast`.
- **Perbaikan**: Dockerfile kini satu pola wildcard `COPY --from=build /app/apps/api/src/db/*.json apps/api/dist/db/` + komentar larangan kembali ke daftar per-file. Script `apply-person-credits.ts` memakai `loadJsonData` baru (`lib/json-data.ts`): cek `existsSync` dulu, pesan jelas (nama file + petunjuk Dockerfile), bukan ENOENT mentah.
- **Rekonsiliasi**: `lib/person-credits.ts` melaporkan PER ORANG `diharapkan X, cocok Y, dilewati Z (via mdlId|name)` + total; `findPerson` mdlId cocok >1 baris → `'ambiguous'` (samakan dengan `person-photos.ts`); kredit yang sudah ada dihitung `matched`, bukan `skipped`; `expected = matched + skipped`.
- **Test regresi** (`v188.test.ts`): tiap `*.json` di `src/db` yang dirujuk script manapun wajib punya baris COPY di Dockerfile (wildcard terhitung mencakup); `loadData` gagal ramah saat JSON hilang; mdlId ambigu diuji langsung via `findPerson` (cabang ini TIDAK bisa dicapai lewat DB karena `persons.mdl_id` UNIQUE — pertahanan berlapis).
- **Catatan**: script `apply-person-socials` menghitung orang yang tidak ketemu sebagai "failed" di ringkasannya (perilaku lama sejak v1.8.6, bukan bug baru) — lihat §7.

## 3. Galeri karakter (baru)

- **Skema**: migrasi `0027_character_gallery_images.sql` — tabel `character_gallery_images` (id, character_id FK cascade, image_path, source_url, source_image_url, caption, sort_order, created_at; index character_id). Ter-apply otomatis saat container API start (`index.ts` menjalankan `migrate()`).
- **Data**: `character-galleries.json` — 15 karakter, **48 foto** (hanya foto galeri; portrait utama tidak dihitung): Fan Changyu 7, Xie Zheng 7, Yu Qianqian 1, Qi Min 4 (Pursuit of Jade); Grid 4, Irene 3, Mercedes 2, Marie Rose 1, Yura 3, Jishuka 3 (Overgeared); Eugene Lionhart 3, Sienna Merdein 3, Anise Slywood 3, Kristina Rogeris 3 (Damn Reincarnation); Leo Plove 1. Sumber: still resmi MDL News, TMDB (`image.tmdb.org/t/p/original/...`), Fandom, Namu. Semua diunduh ke `storage/portraits/` (bukan hotlink); key art TMDB yang sama untuk Changyu + Xie Zheng diunduh sekali per jalan.
- **Script**: `apply-character-galleries` (idempoten, `--dry-run`, activity log `character_gallery_apply`). Cocok karakter by nama + judul karya, fallback nama-bila-unik. Gagal unduh satu foto tidak menggagalkan yang lain; rerun melengkapi.
- **BUG yang ketemu saat test (sudah diperbaiki)**: dedup awal memakai `sourceUrl` (URL halaman artikel) — beberapa foto berbeda dari satu artikel yang sama ikut ter-skip, hasil real run cuma 20 dari 48. Dedup diganti ke `source_image_url` (URL gambar langsung): migrasi + skema + lib diubah, test hijau 48/48 di smoke (§7).
- **API + Web**: `GET /api/characters/:id` kini menyertakan `gallery`; `CharacterDetail` menampilkan foto utama dulu lalu foto galeri (lightbox, judul "Galeri (N)").
- **Selisih dengan laporan riset**: laporan riset menyebut Xie Zheng 6 dan total tabelnya 7 baris — implementasi memakai semua 7 baris terverifikasi (total dengan portrait utama: 8). Qi Min 4 (riset: 5 termasuk portrait utama → 4 galeri). Angka di atas adalah foto galeri baru, bukan termasuk portrait utama.

## 4. Koreksi Sweet Games

Verifikasi ulang 13 Des 2026 (MDL `mydramalist.com/731369-25-hours-of-love` rating 7.6/10; TMDB `themoviedb.org/tv/229259-25-hours-of-love` rating 6.8/10; CPOP HOME `cpophome.com/sweet-games-winwin-he-hongshan/`):

- **Yang salah di v1.8.7**: `cover-fill.json` memakai `https://i.mydramalist.com/7r3nEj_1f.jpg` — dicek visual ternyata foto wanita di pantai saat matahari terbenam, BUKAN poster drama (thumbnail MDL `_1t` yang sama juga salah).
- **Perbaikan di repo**: `coverUrl` → poster resmi TMDB w500 `https://image.tmdb.org/t/p/w500/ZvlfjoGWYyKECjA0G3q9sN0L96.jpg` (He Hongshan + Winwin di bawah payung, judul 25小时恋爱); `fallbackCoverUrl` → poster resmi MDL `https://i.mydramalist.com/QJnp66_4f.jpg` (900x1600). Publisher `Tencent Video & WeTV` → `Tencent Video, WeTV & iQIYI`. Test `v187.test.ts` diperbarui ke URL yang benar.
- **Yang sudah benar dan TIDAK diubah**: MDL 731369, TMDB 229259, 24 episode 1 season 2023, genre Romance/Drama, studio Tencent Penguin Pictures, sinopsis MDL/TMDB, FL He Hongshan (An Ran, mdlId 7761), ML Winwin/Dong Sicheng (Yan Yue, mdlId 16163 — sudah ada, tidak diduplikat), 5 pendukung, rating eksternal MDL 7.6 + TMDB 6.8, progress Rencana ep 0, relasi Kekasih.
- **Sutradara**: Ma Shanshan terverifikasi (CPOP HOME; situs lain yang menyebut Zhang Xiaomeng/Zhang Lei adalah spam farm AI — tidak dipakai). TIDAK bisa disimpan: skema `works` tidak punya kolom sutradara (gap #20).
- **Perbaikan live** (penting): bulk-apply tidak menimpa data yang sudah ada, jadi entri SG live yang sudah terlanjur salah TIDAK ikut terperbaiki oleh `apply-cover-fill` (script itu melewati karya yang sampulnya sudah terisi). Script sekali-pakai baru `fix-sweet-games-cover` (lib `sweet-games-fix.ts` + test): hapus file sampul lama, kosongkan `cover_path`, set publisher yang benar. Idempoten + `--dry-run`; hanya menghapus sampul bila nama filenya BUKAN sampul yang benar (dicek terhadap `cover-fill.json`) — rerun sesudah `cover-fill` tidak menghapus poster yang benar (regresi ini ketemu saat smoke test dan sudah diperbaiki + ditest). Jalankan SEBELUM `apply-cover-fill` (§8 langkah 7).

## 5. Yang tetap kosong ("belum lengkap") + alasannya

- Galeri belum lengkap (gap #19): Yu Qianqian 1/3 (kurang 1), Fan Changning 0 galeri (1 foto, kurang 2 — tidak ketemu still tambahan), Marie Rose 1 (galeri Fandom habis), Leo Plove 1 (kurang 1), 8 karakter The Legendary Hero 0 galeri (halaman Namu hanya me-rotate URL yang sama), Wen Yifan / Sang Yan / Zheng Yu / Chen Yanzhou 0 galeri (tidak ketemu still tambahan). Foto fan edit / fan art / suggestive / identitas tak pasti sengaja tidak dipakai.
- Sutradara Sweet Games (gap #20): terverifikasi Ma Shanshan, tapi skema `works` tidak punya kolom sutradara.
- Filmografi eksternal live (gap #21): tabel `person_credits` live masih kosong sampai `apply-person-credits` dijalankan sesudah deploy v1.8.8 (script terlewat di deploy v1.8.6/v1.8.7).
- `person_credits` untuk Zhang Ruonan (26 kredit) butuh orangnya sudah ada di DB live — dia ada di live (8 kredit manual v1.7.1), jadi di live harapannya 126 applied; di DB smoke yang segar dia tidak ada (100 applied, 26 not-found).

## 6. Verifikasi (lokal, 13 Des 2026, di atas head v1.8.7)

- Typecheck API + web: PASS. Prettier: semua file yang diubah lolos (`docs/definition-of-done.md` sudah gagal prettier sejak v1.8.6 — pre-existing, tidak diformat ulang).
- **API FULL: 519 passed / 46 files** (baseline v1.8.7: 508; +11 test baru `v188.test.ts`, termasuk galeri 48 foto, dedup `source_image_url`, endpoint galeri, Dockerfile, loadJsonData, mdlId ambigu, rekonsiliasi, fix Sweet Games).
- **Web FULL: 323 passed / 41 files** (baseline v1.8.7: 319; +4 test baru `v188.test.tsx`: dasbor 2 kolom, WorkDetail rating-sebelum-terkait + tanpa "Rating progress" di private dan publik, galeri CharacterDetail).
- Build: private 6.62 dtk, publik 4.83 dtk. Bundle publik bersih: `bulkApply*` / `setFavorite*` / `/api/persons` = 0. Sisa hit (`apply-person-credits` 4, `apply-character-galleries` 2, `fix-sweet-games-cover` 1) semuanya teks changelog — inert, sama seperti preseden v1.8.7. `isFavorite` 3 = 2 helper PATCH generik (sudah ada sejak v1.8.5/v1.8.6, tidak pernah dipanggil di build publik; API publik tetap 404) + 1 teks changelog.
- **Smoke test** (DB seed segar + script terkompilasi `dist/`, unduhan nyata): `apply-work-additions` 136 applied; `apply-person-photos` 33 applied + 4 mdlId diisi; `apply-cover-fill` 5 applied; `apply-person-socials` 30 applied + 133 not-found (orang tidak ada di DB seed — script lama menghitungnya "failed"); `apply-person-credits` 100/126 (Zhang Ruonan tidak ada di DB seed; rekonsiliasi per orang "diharapkan 126, cocok 100, dilewati 0 (via mdlId)"); `apply-character-galleries` **48 applied, 0 not-found, 0 failed**; rerun galeri + credits = 0 applied (idempoten). Total works 16, `person_credits` 100, `character_gallery_images` 48. Sampul Sweet Games hasil unduhan dicek visual = poster resmi TMDB yang benar (sha256 `d001fd1a…`, sama dengan file verifikasi).
- **Smoke fix-sweet-games-cover**: DB disiapkan dengan sampul salah + penerbit lama → fix (dry-run tidak menulis) → fix real (file lama terhapus, `cover_path` kosong, penerbit benar) → `apply-cover-fill` mengunduh poster TMDB yang benar → fix lagi = "sudah benar, tidak ada yang diubah", poster benar utuh.

## 7. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.7)

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261213-v188

# 2. Catat hash .env + override SEBELUM pull (harus identik sesudahnya)
sha256sum .env docker-compose.override.yml

# 3. Pull ke head persis
cd ~/apps/PersonalFandomLibrary
git status
git pull
git rev-parse HEAD   # harus e7d70b84b53408b2e95950ecee53f9d4cd4121b6 (v1.8.8)

# 4. Build + up (image API + web di-build ulang; migrasi 0027
#    ter-apply otomatis saat container API start)
sg docker -c "docker compose up --build -d"
docker compose ps

# 5. Health check
curl -s http://127.0.0.1:3001/api/health | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
docker compose logs api --tail 50

# 6. Pastikan .env + override tidak berubah
sha256sum .env docker-compose.override.yml
# (bandingkan dengan hash sebelum deploy — harus identik)

# 7. Jalankan script — dry-run dulu, lalu real, URUTAN PENTING:
#    work-additions dulu (orang + karya harus ada sebelum script
#    lain), lalu person-photos, lalu fix-sweet-games-cover SEBELUM
#    cover-fill, lalu person-socials, lalu person-credits (WAJIB),
#    lalu character-galleries. Semua idempoten, boleh diulang.
#    Bila v1.8.7 SUDAH di-deploy, lewati work-additions /
#    person-photos / cover-fill / person-socials yang sudah
#    ter-apply (akan skipped semua) — tapi person-credits dan
#    character-galleries TETAP wajib karena baru di rilis ini.
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js
# Harapan di DB live bila v1.8.7 BELUM di-deploy: 112 applied, 24 skipped
# (PoJ sudah ada sejak v1.8.4), 0 not-found, 0 failed. Bila v1.8.7 SUDAH
# di-deploy: 0 applied, 136 skipped.
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js
# Harapan bila v1.8.7 BELUM di-deploy: 28 applied + 5 skipped (PoJ),
# 0 not-found, 0 failed. Bila SUDAH: 0 applied, 33 skipped.
docker compose exec api node apps/api/dist/scripts/fix-sweet-games-cover.js --dry-run
docker compose exec api node apps/api/dist/scripts/fix-sweet-games-cover.js
# Harapan: 1 diperbaiki (sampul lama dihapus, cover_path dikosongkan,
# penerbit -> 'Tencent Video, WeTV & iQIYI'). Rerun: 'sudah benar'.
# WAJIB sebelum cover-fill — cover-fill hanya mengisi sampul kosong.
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js
# Harapan bila v1.8.7 BELUM di-deploy: 5 applied (PoJ sudah punya
# sampul -> skipped; Sweet Games ikut terisi karena fix di atas
# mengosongkan cover_path-nya). Bila v1.8.7 SUDAH di-deploy dan fix
# sudah jalan: 1 applied (Sweet Games), 4 skipped.
docker compose exec api node apps/api/dist/scripts/apply-person-socials.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-socials.js
# Harapan: tautan baru ter-apply; orang yang tidak ada di DB live
# dilaporkan NOT-FOUND (script lama menghitungnya 'failed' di
# ringkasan — itu bukan kegagalan unduhan). PENTING (dari v1.8.6):
# hapus dulu link IG @kiimoucom dari DB live SEBELUM bulk-apply
# bila v1.8.6 belum di-deploy (bulk-apply hanya menambah) — bila
# v1.8.6 SUDAH di-deploy, lewati ini.
docker compose exec api node apps/api/dist/scripts/apply-person-credits.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-credits.js
# WAJIB — script ini terlewat di deploy v1.8.6/v1.8.7. Harapan di DB
# live: 126 applied, 0 skipped, 0 not-found, 0 failed — rekonsiliasi
# 'diharapkan 126, cocok 126, dilewati 0'. Bila ada NOT-FOUND,
# laporkan (jangan dipaksa).
docker compose exec api node apps/api/dist/scripts/apply-character-galleries.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-character-galleries.js
# Harapan di DB live: 48 applied, 0 skipped, 0 not-found, 0 failed.
# (11 karakter seed + 4 PoJ — semuanya sudah ada di live sesudah
# work-additions.)
```

## 8. Verifikasi push

- Head commit kode: `e7d70b84b53408b2e95950ecee53f9d4cd4121b6` — "PFL v1.8.8: UI 2 kolom, perbaikan bug filmografi, galeri karakter, koreksi Sweet Games", 13 Des 2026 14:46 WIB. Push via GitHub Contents API per-file (hanya file v1.8.8 — TIDAK memakai push seluruh direktori supaya tidak menyentuh file v1.8.6/v1.8.7 dan tidak mengunggah file lokal seperti `cover-8-tmdb.zip` / `cover-files/` / `dist/` / `data/` / `.env`).
- File baru (9): `V188_REPORT.md`, `apps/api/drizzle/0027_character_gallery_images.sql`, `apps/api/src/__tests__/v188.test.ts`, `apps/api/src/db/character-galleries.json`, `apps/api/src/lib/character-galleries.ts`, `apps/api/src/lib/json-data.ts`, `apps/api/src/lib/sweet-games-fix.ts`, `apps/api/src/scripts/apply-character-galleries.ts`, `apps/api/src/scripts/fix-sweet-games-cover.ts`, `apps/web/src/__tests__/v188.test.tsx`.
- File diubah (21): `CHANGELOG.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/api/src/__tests__/v187.test.ts`, `apps/api/src/db/cover-fill.json`, `apps/api/src/db/schema.ts`, `apps/api/src/db/work-additions.json`, `apps/api/src/lib/person-credits.ts`, `apps/api/src/routes/characters.ts`, `apps/api/src/scripts/apply-person-credits.ts`, `apps/web/src/components/Gallery.tsx`, `apps/web/src/components/RatingsPanel.tsx`, `apps/web/src/lib/changelog.ts`, `apps/web/src/lib/knowledge.ts`, `apps/web/src/pages/CharacterDetail.tsx`, `apps/web/src/pages/Dashboard.tsx`, `apps/web/src/pages/PersonDetail.tsx`, `apps/web/src/pages/WorkDetail.tsx`, `docker/api.Dockerfile`, `docs/definition-of-done.md`.
- Diff vs head v1.8.7 `7ebb6bf1` diverifikasi dengan perbandingan blob-sha per file sebelum push: persis file di atas, tidak ada file v1.8.7 yang hilang/berubah.
