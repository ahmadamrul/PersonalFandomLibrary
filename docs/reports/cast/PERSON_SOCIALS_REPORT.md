# PFL v1.7.4 — Media Sosial Orang — Laporan

**Versi:** 1.7.4 (dari 1.7.3) · **Head remote sebelum push:** `7c7c8e6fc4c4b82b548d817c39c4b92e57a1c6ab` (v1.7.3)
**Head setelah push:** `6bd5bb29978933f12cfdd5d39e2fbe52a05cee2c` (16 file, terverifikasi byte-identik)
**Tanggal:** 11 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

Permintaan user (11 Des 2026): sosial media para pemeran diisi —
yang lengkap dan asli (akun resmi/terverifikasi saja, bukan akun
fans), mulai dari 16 pemeran utama. Tabel `persons` sebelumnya
tidak punya tempat untuk tautan sosmed (dua Instagram terverifikasi
yang sudah ada — Yang Chaoyue, Zhang Ruonan — adalah
`externalLinks` level karya di seed, dan sengaja TIDAK dipindah).
v1.7.4 membangun tempatnya: tabel + endpoint + seksi Media Sosial
di halaman orang. Data tautan diisi **manual lewat UI setelah
deploy** — tidak ada fetch otomatis ke platform mana pun di build
ini.

## Yang dibangun

### 1. Migrasi 0018 (`apps/api/drizzle/0018_person_social_links.sql`)

- Tabel baru `person_social_links`: `id` (UUID), `person_id` (FK
  ke `persons`, ON DELETE CASCADE), `platform` TEXT, `handle`
  nullable, `url` NOT NULL, `verified` INTEGER 0/1 (default 0),
  `created_at`/`updated_at` (epoch ms).
- Unique index (person_id, platform, url) + index person_id.
- Platform divalidasi di app layer (Zod), bukan CHECK — mengikuti
  konvensi repo. Murni tambah tabel; tidak ada perubahan pada tabel
  yang sudah ada, data lama tidak tersentuh.

### 2. Endpoint (`apps/api/src/routes/cast.ts`, di file yang sama dengan persons)

- `GET /api/persons/:id/socials` — daftar tautan orang (urut
  platform lalu waktu tambah; `verified` sebagai boolean).
  Read-only, publik: prefix `/api/persons` sudah ada di
  `PUBLIC_GET_PREFIXES`, jadi tidak ada perubahan mode-guard.
  Orang tidak ada → 404.
- `POST /api/persons/:id/socials` — body `{ platform*,
handle?, url*, verified? }` (Zod ketat: platform dari daftar
  `instagram | weibo | douyin | xiaohongshu | x | tiktok | youtube
| other`; URL harus http(s)). Private-only: mode publik → 404
  (guard global), mode privat tanpa sesi → 401. Duplikat (orang,
  platform, url) → 409 `CONFLICT`. Audit log `person_social_add`.
- `DELETE /api/persons/:id/socials/:socialId` — hapus satu tautan.
  Private-only. Tautan milik orang lain → 404 (pesan sama, tidak
  membocorkan keberadaan). Audit log `person_social_delete`.
- Skema Drizzle (`apps/api/src/db/schema.ts`): tabel
  `personSocialLinks` + tipe `PersonSocialLink` /
  `NewPersonSocialLink`, mengikuti pola `personCredits`.

### 3. UI — seksi "Media Sosial" di PersonDetail

- `apps/web/src/lib/cast.ts` (aman untuk bundle publik):
  `SocialPlatform`, `SOCIAL_PLATFORMS` (label tampil),
  `socialPlatformLabel`, `PersonSocialLink`,
  `listPersonSocials` (GET — path publik, sama seperti
  `getPerson`).
- `apps/web/src/lib/person-socials-admin.ts` (PRIVAT saja):
  `addPersonSocial` (POST) + `deletePersonSocial` (DELETE) —
  mengikuti pola `lib/cast-admin.ts`, hanya diimpor panel privat.
- `apps/web/src/components/PersonSocialsPanel.tsx` (PRIVAT saja):
  tombol "Tambah media sosial" → form (dropdown platform, handle
  opsional, URL wajib, checkbox "Akun terverifikasi / resmi
  (bukan akun fans)") + pesan sukses; `PersonSocialDeleteButton`:
  hapus per tautan, konfirmasi inline dua langkah (bukan
  `window.confirm`), mengikuti pola `CastDeleteButton`.
- `apps/web/src/pages/PersonDetail.tsx`: seksi "Media Sosial (N)"
  di antara biografi dan Filmografi — daftar kartu (label
  platform, handle bila ada, badge "Terverifikasi" bila
  verified=1, tautan buka tab baru) + teks "Belum ada media
  sosial." bila kosong. Panel tambah + tombol hapus dirender
  lewat prop `renderSocialsAdmin` / `renderSocialRowActions`
  (pola yang sama seperti `renderCastAdmin` /
  `renderCastRowActions` di WorkDetail); mode publik tampil
  read-only, tanpa form/tombol.
- `apps/web/src/router.tsx` (privat saja): rute `persons/:id`
  kini mengisi kedua prop itu. `router-public.tsx` TIDAK diubah
  (PersonDetail tanpa prop → tanpa admin).

### 4. Dokumen

- `docs/CAST.md`: seksi "Media sosial orang (v1.7.4)", baris
  `person_social_links` di Model data, tiga endpoint baru di
  tabel Endpoint, dan paragraf PersonDetail di UI.

### Versi

- `package.json` + `README.md` + `apps/web/src/lib/changelog.ts` +
  `CHANGELOG.md`: 1.7.3 → 1.7.4. Entri changelog diparafrase
  tanpa label UI privat harfiah dan tanpa path endpoint literal
  (pola v1.7.3: label privat di teks changelog sempat bocor ke
  bundle publik).
- Catatan Prettier: `README.md` punya satu perbedaan spasi di
  baris tabel (baris 177, sudah ada sebelum build ini, bukan dari
  edit versi) — diperbaiki sekalian (1 spasi).

## Verifikasi

- Typecheck API + web bersih; Prettier bersih (file `.sql` tidak
  punya parser Prettier — normal, sama seperti Dockerfile di
  v1.7.3).
- Test API **349 lolos** (baseline v1.7.3: 330; +13 baru dari
  file ini; +6 dari `person-socials-bulk.test.ts` milik worker
  paralel yang kebetulan ikut ke-run — file itu TIDAK di-push di
  sini, lihat "File yang TIDAK ikut di-push"), 27 file:
  - `person-socials.test.ts` (13 baru): migrasi 0018 + tabel ada;
    GET kosong → `[]`; GET orang tidak ada → 404; POST instagram
    terverifikasi → 200 + tampil di GET; POST platform di luar
    daftar → 400; POST url ftp → 400; POST tanpa url → 400; POST
    orang tidak ada → 404; POST duplikat → 409; POST url sama di
    platform lain boleh (verified default false); DELETE → 200 +
    GET kosong lagi + DELETE ulang → 404; DELETE tautan milik
    orang lain → 404 dan tautan pemilik tetap ada; mode publik:
    GET 200 (data nyata) + POST/DELETE 404.
- Test web **207 lolos** (baseline 203 + 4 baru), 26 file:
  - `personDetail.test.tsx` (4 baru): daftar tampil (label,
    handle, badge Terverifikasi, tautan target `_blank`) dan
    tanpa prop admin tidak ada tombol tambah/hapus; daftar kosong
    → "Belum ada media sosial."; panel privat POST + pesan sukses
    (body JSON persis); hapus dua langkah → DELETE ke
    `/socials/social-1`.
- Build API (`pnpm --filter @pfl/api build`) bersih; route
  socials terkonfirmasi di `dist/routes/cast.js`.
- Build privat bersih (673 kB JS) + publik bersih (474 kB JS).
- **Grep bundle publik = 0** untuk `Tambah media sosial`,
  `Simpan tautan`, `Tutup form media sosial`,
  `person-socials-admin`, `PersonSocialsPanel`,
  `PersonSocialDeleteButton`, `Akun terverifikasi`,
  `addPersonSocial`, `deletePersonSocial`, `Ganti Foto`,
  `setCharacterPortrait`, `uploadCharacterPortrait`,
  `removeCharacterPortrait`, `cast/fetch`, `cast/confirm`,
  `Ambil Pemeran`, `cast-admin`, `sync/arsip`, `arsip-sync`,
  `Pembaruan`, `pending-count`, `Tambah pemeran`, `cast/manual`,
  `/api/sync`, `Terapkan Semua`, `apply-all`,
  `PORTRAIT_HOST_NOT_ALLOWED`, `PORTRAIT_DOWNLOAD_FAILED`,
  `character-portraits`, `storage/portraits`. String `1.7.4`
  ada 2× (versi, wajar).
- Catatan grep: `renderSocialsAdmin` dan `renderSocialRowActions`
  masing-masing 1× di bundle publik — itu NAMA PROP di
  destructuring komponen bersama PersonDetail, bukan kode privat:
  pola yang sama sudah ada sejak v1.7.0/v1.7.1
  (`renderCastAdmin` / `renderCastRowActions` juga 1× di bundle
  publik), sementara modul privatnya (`CastFetchPanel`,
  `CastManualPanel`, `CastDeleteButton`,
  `PersonSocialsPanel`, `PersonSocialDeleteButton`) semuanya 0.
- Smoke test live `~/workspace/smoke-pfl-v174/smoke.mts` (DB segar
  - seed, server API HTTP asli): **12/12 lolos** — 18 migrasi
    ter-apply, tabel ada, GET kosong, POST instagram terverifikasi,
    GET 1 item, duplikat 409, platform salah 400, url ftp 400,
    DELETE + GET kosong + DELETE ulang 404, dan subproses
    `smoke-auth.mts` 4/4 (POST tanpa sesi → 401, login → 200 +
    cookie, POST dengan sesi → 200). Pelajaran dari subproses itu:
    hash password HARUS sudah di env sebelum `config` diimpor
    (config dibaca sekali saat import) — hash dihitung inline
    dengan node:crypto, bukan lewat import `hashPassword` dulu.

## File yang TIDAK ikut di-push (milik worker paralel)

Saat build ini berjalan, worker riset akun resmi 14 pemeran utama
(paralel) menulis file lain ke workdir yang sama — file-file itu
BUKAN bagian v1.7.4 dan TIDAK di-push di sini:

- `apps/api/src/lib/person-socials.ts` (bulk apply sosmed),
  `apps/api/src/scripts/apply-person-socials.ts`,
  `apps/api/src/__tests__/person-socials-bulk.test.ts`,
  `docs/archive/socials/*-socials.json` (data riset 6 drama),
  dan perubahan `docker/api.Dockerfile` (COPY untuk script +
  data bulk apply).

Keputusan soal file-file itu (push terpisah / gabung ke v1.7.5 /
tidak jadi) diserahkan ke parent agent. Build v1.7.4 ini TIDAK
bergantung pada file-file itu: tidak ada impor dari/ke sana
(terverifikasi grep), dan pengisian tautan tetap manual lewat UI
setelah deploy. Perubahan `docker/api.Dockerfile` di workdir
juga TIDAK di-push — deploy homelab di bawah memakai pull dari
main seperti biasa.

## Perintah deploy (untuk prompt Gemini)

> Perintah exact ada di laporan ke parent agent (bagian "Perintah
> EXACT untuk prompt deploy Gemini"). Intinya: backup `pfl-data`,
> pull main head target, rebuild, verifikasi footer 1.7.4 +
> migrasi 18 total. Tidak ada script bulk apply di v1.7.4 —
> tautan sosmed diisi manual lewat UI halaman orang setelah deploy.

Perintah exact (jalankan di homelab, di `~/apps/PersonalFandomLibrary`):

```bash
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261211-v174
git checkout -- docker/web.Dockerfile
git pull --ff-only origin main   # head target: 6bd5bb29978933f12cfdd5d39e2fbe52a05cee2c
docker compose up --build -d
docker compose ps
```

Verifikasi setelah deploy:

- `docker compose ps`: `pfl-api` + `pfl-web` Up healthy.
- Footer/sidebar web menampilkan **1.7.4**; migrasi **18 total**
  (17 lama + 0018 baru); `.env` + `docker-compose.yml` tidak
  diubah.
- Buka satu halaman orang (mis. Yang Chaoyue dari Sunshine
  Through the Rain → Pemeran): seksi **"Media Sosial (0)"**
  tampil dengan teks "Belum ada media sosial." (data belum diisi
  — normal; pengisian manual menyusul).
- Tambah satu tautan uji dari UI (mode privat): mis. Instagram
  Yang Chaoyue `https://www.instagram.com/yang_cyyyyyy_`
  (centang terverifikasi) → tampil dengan badge "Terverifikasi";
  hapus lagi lewat tombol Hapus (konfirmasi dua langkah) kalau
  hanya uji coba.

## Yang BELUM terverifikasi (langkah berikut, bukan bagian tugas ini)

1. **Deploy homelab** — perlu prompt Gemini (lihat atas).
2. **Pengisian tautan sosmed untuk 16 pemeran utama** — manual
   lewat UI setelah deploy (riset akun resmi 14 orang unik
   sedang jalan di worker paralel; hasilnya berupa data +
   script bulk apply yang belum diputuskan nasibnya — lihat
   "File yang TIDAK ikut di-push" di atas).
3. **Cek visual live** seksi Media Sosial di halaman orang
   (tampil publik + form privat).
4. Perbaikan Library pagination adaptif adalah v1.7.5
   (TERPISAH — tidak dicampur ke build ini, sesuai instruksi).
