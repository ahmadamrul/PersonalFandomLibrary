# PFL v1.7.1 — Tambah Pemeran Manual — Laporan

**Versi:** 1.7.1 (dari 1.7.0) · **Head remote sebelum push:** `c94fb69` (v1.7.0)
**Tanggal:** 10 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)

## Ringkasan

Fetch pemeran server-side dari MyDramaList terbukti diblokir
Cloudflare dari homelab (HTTP 403, cek live 10 Des 2026 ~17:08 WIB)
dan kunci TMDB belum ada — jadi "Ambil Pemeran" gagal. User
memutuskan cast diisi **manual** oleh LYNX, satu-satu per drama:
data dibaca dari halaman MDL lewat browser, lalu diketik ke PFL.
v1.7.1 membangun UI + endpoint untuk itu. Tidak ada fetch sumber
di jalur manual; tidak ada perubahan pada alur fetch
preview→konfirmasi v1.7.0 maupun rating/refresh.

## Yang dibangun

### Endpoint manual (privat; tanpa sesi 401, mode public 404)

- `POST /api/works/:id/cast/manual` — body `{ name*, characterName*, role? ("main"|"support"|"guest", default "support"), photoUrl?, mdlUrl?, credits?: [{ title*, character?, year? }] }` (Zod ketat, maks 20 kredit).
  - Upsert orang by mdlId (di-parse dari `mdlUrl`, harus halaman
    `/people/{id}-...` — link lain ditolak 400) ATAU nama
    ternormalisasi (case-insensitive, helper yang sama seperti
    confirm); kalau orang sudah ada, dipakai yang itu (tidak
    duplikat) dan nama yang dikembalikan adalah nama tersimpan.
  - Foto (opsional) diunduh ke `storage/portraits/` dengan aturan
    yang sama seperti confirm (allowlist host sudah mencakup
    `i.mydramalist.com` sejak v1.7.0 — tidak ada host baru).
    Gagal unduh = simpan tanpa foto + `photoFailed: true` beserta
    alasan, bukan gagal total.
  - Duplikat (karya, orang, karakter) ditolak **409** `CONFLICT`.
  - Urutan: tempel di akhir (`orderIndex` = max + 1).
  - Filmografi disimpan sebagai kredit sumber `manual`
    (`external_show_id` = hash FNV-1a 31-bit judul ternormalisasi —
    kredit manual tidak punya id sumber; judul yang sama = acara
    yang sama), `media_type` `drama`, maks 20 kredit per orang,
    **digabung** (bukan diganti): kredit manual yang sudah ada
    dipertahankan, yang baru ditambah; kelebihan dilewati dengan
    catatan di `notes`.
  - Audit log `cast_manual_add`.
- `DELETE /api/works/:id/cast/:castId` — hapus satu baris pemeran
  (koreksi salah ketik). Hanya baris `work_cast` yang dihapus;
  orang + filmografinya tetap. Work tidak dikenal / baris tidak
  ada / baris milik karya lain → 404. Audit log `cast_delete`.
- `GET /api/works/:id/cast` kini juga mengembalikan id baris +
  peran (aditif; publik tetap read-only).

### Migrasi 0017 (`0017_manual_cast.sql`)

- `work_cast.role` baru (`TEXT NOT NULL DEFAULT 'support'`).
- **CHECK `persons` dihapus**: 0016 memaksa minimal satu id sumber
  (`tmdb_id`/`mdl_id`); entri manual tanpa link MDL tidak punya id
  sama sekali, jadi CHECK itu akan menolak barisnya. Recreate tabel
  via temp table **di dalam transaksi migrator** — data
  dipertahankan: baris disalin dulu, anak dikosongkan supaya DROP
  tidak memicu cascade, lalu disisipkan kembali. Cara ini
  terverifikasi (node:sqlite, FK ON): baris utuh, CHECK hilang, FK
  - UNIQUE tetap ditegakkan. JANGAN ganti urutannya dengan RENAME
    — RENAME menulis ulang referensi FK anak ke nama lama dan DROP
    sesudahnya menghapus baris anak (terbukti di eksperimen).
- `schema.ts` diperbarui sejalan (kolom `role`; komentar persons
  soal CHECK). Tidak ada drizzle-kit snapshot di repo (migrasi
  ditulis tangan), jadi tidak ada snapshot yang perlu di-generate.

### UI (privat saja)

- `CastManualPanel` (baru): tombol "Tambah pemeran manual" →
  form inline (Nama aktor*, Nama karakter*, Peran dropdown,
  URL foto, Link MDL orang, Filmografi textarea). Format
  filmografi: satu drama per baris, "Judul — Karakter (Tahun)";
  pemisah boleh em dash (—), en dash (–), atau strip (-) dengan
  spasi; tahun dan karakter boleh kosong. Parser client-side
  (`parseManualCredits` di `lib/cast-admin.ts`): baris yang tidak
  bisa dibaca dilewati dengan peringatan, bukan gagal total;
  tahun di luar 1900–2100 diabaikan (baris tetap disimpan).
- `CastDeleteButton` (baru, di file yang sama): tombol Hapus kecil
  per baris cast, konfirmasi inline dua langkah (klik Hapus →
  "Ya, hapus" / "Batal"), bukan `window.confirm`.
- `WorkDetail`: kartu Pemeran kini menampilkan peran
  (Utama/Pendukung/Tamu) + aksi baris via prop baru
  `renderCastRowActions(workId, member)` (privat). Panel manual +
  tombol hapus dirender router privat lewat prop (seperti
  `CastFetchPanel`); mode publik tetap read-only, tanpa tombol
  tambah/hapus.
- `lib/cast.ts`: `WorkCastItem` kini membawa `id` + `role`;
  tipe `ManualCreditInput` / `ManualCastResult` ditambahkan.

## Verifikasi

- Typecheck API + web bersih; Prettier bersih.
- Test API **316 lolos** (baseline v1.7.0: 307; +9 baru: manual
  lengkap, upsert orang yang sama, duplikat 409, tanpa mdlUrl,
  foto gagal, mdlUrl salah 400, DELETE, migrasi 0017, 401).
  Test web **196 lolos** (baseline 193; +3 parser filmografi).
- Build privat bersih (660 kB JS) + publik bersih (465 kB JS);
  **grep bundle publik = 0** untuk `Tambah pemeran`,
  `cast/manual`, `/cast/`, `cast/fetch`, `cast/confirm`,
  `Ambil Pemeran`, `cast-admin`, `sync/arsip`. (`persons/`
  muncul 4× dan itu sah: route + pemanggilan baca publik.)
  String `1.7.1` terkonfirmasi di bundle publik.
- Smoke test live `~/workspace/smoke-pfl-v171/smoke.mts` (DB segar
  - seed + stub foto, tanpa kunci asli): **16/16 lolos** — manual
    lengkap, GET cast/person/portrait, upsert orang yang sama,
    duplikat 409, tanpa mdlUrl, foto 403 → photoFailed, DELETE +
    DELETE ulang 404, validasi 400/404. Migrasi 0017 ter-apply di DB
    segar (17 migrasi).
- Satu perbaikan parser ketemu saat tes: garis yang diawali dash
  ("— Tanpa Judul") kini dikenali sebagai judul kosong (dilewati),
  bukan disimpan sebagai judul "— Tanpa Judul".

## Keputusan yang diambil (dan dicatat)

- Duplikat manual → **409** (bukan kembalikan baris yang sudah
  ada): pengetik langsung tahu baris itu sudah tercatat.
- Kredit manual **digabung, bukan diganti** (berbeda dengan
  confirm yang mengganti kredit sumber itu): entri parsial tidak
  boleh menghapus filmografi yang sudah diketik sebelumnya;
  idempotensi dijaga oleh unique (orang, `manual`, hash judul).
- `orderIndex` manual = max + 1 (tempel di akhir); peran tampil
  sebagai label, bukan dipakai mengurutkan ulang — supaya tidak
  bertabrakan dengan urutan billing fetch/confirm.
- Tanpa migrasi tambahan untuk kredit manual: `external_show_id`
  diisi hash judul (terdokumentasi di kode + `docs/CAST.md`).

## Yang BELUM terverifikasi (langkah berikut, bukan bagian tugas ini)

1. **Deploy homelab** — perlu prompt Gemini: backup `pfl-data`,
   `git pull --ff-only origin main`, rebuild, verifikasi footer
   1.7.1 + migrasi 0017.
2. **Pengisian pemeran manual live untuk 8 drama** — LYNX baca
   halaman MDL lewat browser, ketik ke PFL satu-satu (Sunshine
   Through the Rain dulu sebagai pilot yang user sebut).
3. **Cek visual form manual + tombol hapus** di browser.
4. **Unduhan foto dari `i.mydramalist.com` dari homelab** — baru
   diuji dengan stub; halaman MDL-nya sendiri diblokir Cloudflare
   dari server, tapi host gambar bisa saja lolos (perlu dibuktikan
   saat isi manual pertama).

Catatan: file `docs/reports/cast/NANO_MACHINE_PFL_UPDATE.md` (spec dari tugas lain)
sengaja **tidak** ikut di-push — di luar kebutuhan v1.7.1.
