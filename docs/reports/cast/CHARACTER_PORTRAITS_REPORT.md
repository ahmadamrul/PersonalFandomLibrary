# PFL v1.7.3 — Character Portrait — Laporan

**Versi:** 1.7.3 (dari 1.7.2) · **Head remote sebelum push:** `41cad9350` (v1.7.2)
**Tanggal:** 10 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

Permintaan user (10 Des 2026): riset art resmi 30 karakter selesai (23 ketemu,
7 tidak ketemu), user setuju "pasang 23 yang ketemu". v1.7.3 membangun cara
memasang foto karakter (endpoint + tombol "Ganti Foto" + script bulk apply
sekali-pakai) dan memperbaiki satu bug yang ditemukan saat verifikasi:
`portraitPath` yang tersimpan sebagai path relatif (`portraits/<file>`)
sebelumnya dipakai mentah sebagai `src` gambar di CharacterDetail,
Characters, PublicHome, dan WorkWikiTab — foto yang sudah tersimpan tidak
akan tampil. Keempat tempat itu sekarang memakai `resolvePortraitSrc`
(yang sama dengan foto pemeran).

## Yang dibangun

### 1. Allowlist unduhan portrait (`apps/api/src/lib/storage.ts`)

- `PORTRAIT_DOWNLOAD_ALLOWED_HOSTS` = daftar cover + `i.namu.wiki` +
  `static.wikia.nocookie.net`. Hanya dipakai `downloadPortraitToStorage`;
  cover karya tetap memakai daftar lama yang lebih sempit (dibuktikan test).
- Alasan (dikomentari di kode): `i.namu.wiki` adalah CDN gambar Namu Wiki
  (ilustrasi resmi novel Legendary Hero); `static.wikia.nocookie.net`
  adalah CDN gambar statis Fandom Wiki (art resmi infobox Overgeared +
  Damn Reincarnation). Keduanya hanya menyajikan file gambar statis.
- `isAllowedPortraitHost()` diekspor untuk dipakai endpoint (400 yang
  bersih, bukan string-matching pesan error).

### 2. Endpoint `POST /api/characters/:id/portrait` (`apps/api/src/routes/characters.ts`)

- Dua cara, mengikuti pola Ganti Cover karya: JSON `{ url }` (unduh ke
  `storage/portraits/` lewat helper yang sama) atau multipart file field
  `"portrait"` (simpan langsung, MIME jpeg/png/webp, batas 10 MB).
- Gagal unduh / host tidak diizinkan / file tidak valid → error dan
  portrait yang sudah ada **tidak diubah**: host di luar allowlist → 400
  `PORTRAIT_HOST_NOT_ALLOWED`; unduhan gagal → 502
  `PORTRAIT_DOWNLOAD_FAILED`; karakter tidak ada → 404.
- Private-only lewat guard global yang sudah ada (mode publik → 404,
  mode privat → butuh sesi); tidak ada guard tambahan.

### 3. UI "Ganti Foto" (`apps/web/src/pages/CharacterDetail.tsx`)

- Tombol di bawah foto karakter (mode privat saja): panel tempel URL +
  tombol "Pasang Foto", tombol "Pilih file…", dan "Hapus Foto" (konfirmasi
  dua langkah, PATCH `portraitPath: null` — kembali ke inisial).
- Pesan sukses/error tampil di panel; query karakter + daftar karakter
  di-invalidasi setelah berhasil.
- Helper web baru di `apps/web/src/lib/knowledge.ts`:
  `setCharacterPortraitFromUrl`, `uploadCharacterPortrait`,
  `removeCharacterPortrait`.

### 4. Bulk apply sekali-pakai

- Data `apps/api/src/db/character-portraits.json` — 23 entri ber-`imageUrl`
  disalin dari `docs/archive/character-art-research.json` (character, work, imageUrl,
  sourceUrl). Semua 23 nama cocok persis dengan seed.
- Inti logika di `apps/api/src/lib/character-portraits.ts`
  (`bulkApplyPortraits`): cocokkan by nama persis, lewati yang sudah
  berfoto (`skipped`, idempotent), unduh lewat helper yang sama, set
  `portraitPath`, laporkan per item ok/skipped/not-found/failed.
- Script `apps/api/src/scripts/apply-character-portraits.ts`: baca JSON
  relatif terhadap file script (berfungsi dari `src` via tsx maupun
  `dist` via node), cetak ringkasan, exit 0 bila semua ok/skipped, 1
  bila ada yang gagal. Dijalankan di homelab di dalam container API
  (lihat "Perintah deploy" di bawah).
- `docker/api.Dockerfile`: tambah COPY `dist/scripts` + `dist/db/
character-portraits.json` (pola yang sama dengan `seed-data.json`),
  supaya script + datanya ada di image.

### 5. Perbaikan render portrait

- `Characters.tsx`, `PublicHome.tsx`, `WorkWikiTab.tsx`,
  `CharacterDetail.tsx`: `portraitPath` kini lewat `resolvePortraitSrc`
  (path relatif → `/api/portraits/<file>`, URL http(s) dipakai langsung).
- Komentar usang di `apps/web/src/lib/covers.ts` ("Portrait karakter
  sengaja TIDAK lewat sini") diperbarui.

### Versi

- `package.json` + `README.md` + `apps/web/src/lib/changelog.ts` +
  `CHANGELOG.md`: 1.7.2 → 1.7.3 (entri changelog diparafrase tanpa path
  endpoint literal, seperti pola sebelumnya).

## Caveat (sesuai instruksi)

- Anise Slywood dan Kristina Rogeris tetap ikut dipasang (bagian dari 23
  yang disetujui user). Gambarnya dari infobox Fandom Wiki (art resmi),
  tapi mediumnya (panel manhwa vs ilustrasi novel) tidak terdokumentasi
  eksplisit di halaman file wiki — cek visual sebelum memutuskan
  mempertahankannya.
- 7 karakter tanpa art resmi terverifikasi tetap tanpa foto: Lunia El
  Lunda, Iliana Raden, Ar Tune, Eiran Ersar, Renacion Plov, Abad Lewellin,
  Basara Ella von Saharan.

## Verifikasi

- Typecheck API + web bersih.
- Test API **330 lolos** (baseline 316 + 14 baru), 25 file:
  - `character-portraits.test.ts` (9 baru): endpoint URL sukses +
    file tersaji lewat `/api/portraits/`; host tidak diizinkan → 400
    dan portrait lama tidak berubah; unduhan gagal → 502 dan portrait
    lama tidak berubah; karakter tidak ada → 404; URL tidak valid → 400;
    upload file PNG sukses; file non-gambar → 400; bulk apply
    ok/skipped/not-found/failed + idempotensi; mode publik → 404.
  - `storage.test.ts` (+5 baru): portrait dari `i.namu.wiki` +
    `static.wikia.nocookie.net` lolos; portrait dari `example.com`
    ditolak; cover dari kedua host wiki tetap ditolak (cakupan sempit).
- Test web **203 lolos** (baseline 199 + 4 baru), 25 file:
  - `characterDetail.test.tsx` (4 baru): portrait tersimpan tampil
    lewat `/api/portraits/`, bukan path mentah; inisial bila belum ada
    portrait; Ganti Foto dari URL memanggil endpoint + pesan sukses;
    gagal pasang menampilkan pesan error.
- Prettier bersih (file Dockerfile tidak punya parser Prettier — normal).
- Build privat bersih (667 kB JS) + publik bersih (471 kB JS).
- Grep bundle publik = 0 untuk `Ganti Foto`, `setCharacterPortrait`,
  `uploadCharacterPortrait`, `removeCharacterPortrait`, `cast/fetch`,
  `cast/confirm`, `Ambil Pemeran`, `cast-admin`, `sync/arsip`,
  `arsip-sync`, `Pembaruan`, `pending-count`, `Tambah pemeran`,
  `cast/manual`, `/api/sync`, `Terapkan Semua`, `apply-all`,
  `PORTRAIT_HOST_NOT_ALLOWED`, `PORTRAIT_DOWNLOAD_FAILED`,
  `character-portraits`, `storage/portraits`. String `1.7.3` ada 2×
  (versi, wajar). Catatan: "Ganti Foto" sempat 1× di bundle publik —
  penyebabnya teks entri changelog (halaman /changelog memang publik),
  bukan tombolnya; entri changelog diparafrase ulang supaya label UI
  privat tidak muncul harfiah di bundle publik.
- Smoke test live `~/workspace/smoke-pfl-v173/smoke.mts` (DB segar +
  seed, server API HTTP asli): **11/11 lolos** — seed 30 karakter tanpa
  portrait; upload PNG jadi portrait Leo + tersaji 200; host tidak
  diizinkan → 400 dan portrait tidak berubah; script bulk apply dengan
  **unduhan LIVE 23 URL** → 22 applied + 1 skipped (Leo, sudah berfoto)
  - 0 gagal; sesudah bulk 23 karakter ber-portrait; file portrait Grid
    tersaji 200.
- Script terkompilasi (`node apps/api/dist/scripts/
apply-character-portraits.js`, seperti perintah deploy) diuji terpisah
  dengan DB segar: **23 applied, 0 skipped, 0 failed**; dijalankan
  ulang: **0 applied, 23 skipped, 0 failed** (idempotent, exit 0).
- Nama file portrait terpanjang hasil sanitasi: 213 karakter < batas
  255 `maxParamLength` (perbaikan v1.6.6 berlaku juga untuk route
  `/api/portraits/:file` karena batas itu di level router).

## Perintah deploy (untuk prompt Gemini)

> Perintah exact ada di laporan ke parent agent (bagian "Perintah EXACT
> untuk prompt deploy Gemini"). Intinya: backup `pfl-data`, pull main
> head target, rebuild, verifikasi footer 1.7.3 + migrasi tetap 17,
> lalu `docker compose exec api node
apps/api/dist/scripts/apply-character-portraits.js` dan verifikasi
> halaman Characters menampilkan foto 23 karakter.

Perintah exact (jalankan di homelab, di `~/apps/PersonalFandomLibrary`):

```bash
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261210-v173
git checkout -- docker/web.Dockerfile
git pull --ff-only origin main   # head target: 39df4d9b859f0f1d0b4a4777af4969dd2705beb5
docker compose up --build -d
docker compose ps
docker compose exec api node apps/api/dist/scripts/apply-character-portraits.js
```

Verifikasi setelah deploy:

- `docker compose ps`: `pfl-api` + `pfl-web` Up healthy.
- Footer/sidebar web menampilkan **1.7.3**; migrasi tetap **17 total**
  (tidak ada migrasi baru di v1.7.3); `.env` + `docker-compose.yml`
  tidak diubah.
- Output script bulk apply: `Done: 23 applied, 0 skipped, 0 failed`
  (kalau dijalankan ulang: `0 applied, 23 skipped, 0 failed` — normal,
  idempotent).
- Buka halaman **Characters** di `http://100.74.101.44:5173`: **23
  karakter menampilkan foto** (Grid, Irene, Mercedes, Marie Rose, Yura,
  Jishuka, Eugene Lionhart, Sienna Merdein, Anise Slywood, Kristina
  Rogeris, Lysinas, Luna Rubinance, Chelsea Lewellin, Chen Xia, Chloe
  Mueller, Elena Zeron, Melina, Celia Zerdinger, Leo Plove, Zheng Yu,
  Chen Yanzhou, Wen Yifan, Sang Yan); 7 karakter tanpa art tetap
  inisial: Lunia El Lunda, Iliana Raden, Ar Tune, Eiran Ersar, Renacion
  Plov, Abad Lewellin, Basara Ella von Saharan.
- Cek khusus Anise Slywood + Kristina Rogeris (caveat medium gambar di
  atas) dan pastikan foto tidak pecah/placeholder.

## Yang BELUM terverifikasi (langkah berikut, bukan bagian tugas ini)

1. **Deploy homelab** — perlu prompt Gemini (lihat atas).
2. **Jalankan script bulk apply di homelab** — bagian dari deploy.
3. **Cek visual live** halaman Characters: 23 foto tampil, 7 karakter
   tanpa foto tetap inisial; cek khusus Anise/Kristina (medium gambar).
4. Cek visual tombol "Ganti Foto" di halaman detail karakter (URL +
   upload file + hapus) di browser.
