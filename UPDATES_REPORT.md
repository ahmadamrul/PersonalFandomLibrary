# Laporan — Fitur Pembaruan v1 (Personal Fandom Library)

Tanggal: 9 Des 2026. Repo: `ahmadamrul/PersonalFandomLibrary` (public). Semua push ke `main` via GitHub API (Contents API, tanpa force-push, tanpa rewrite history).

## Ringkasnya

Fitur **Pembaruan** v1 selesai, terverifikasi, dan sudah ter-push ke `main`.
Fondasi endpoint auto-update dengan diff-review — **tidak ada yang ke-apply
otomatis**, semua perubahan harus dicentang user dulu. Siap pindah ke homelab
(Debian + Docker) sebagai backend: storage lewat abstraksi yang sudah ada,
tanpa hardcode path VM, tanpa cron di build ini.

Yang bisa dilakukan sekarang (halaman **Pembaruan**, privat saja):

- Daftarkan karya yang dipantau (watchlist) + sumbernya: MangaDex, Jikan,
  atau AniList — semua gratis, tanpa key.
- Tekan "Cek update" → tiap perubahan jadi satu proposal: chapter terbaru,
  episode terbaru, status (ongoing/completed/hiatus — completed = ending
  ketahuan, di-flag khusus), total chapter/episode, cover baru.
- Tiap proposal tampil kiri data lama, kanan data baru; cover dua thumbnail
  berdampingan. Centang → terapkan; atau tolak. Nilai lama tercatat di
  activity log (bisa revert manual dari log).
- Badge jumlah proposal pending di sidebar (section System).

## Commit hasil push

- 15 file fitur + docs, head `main`:
  `d8971924f0c19d561d5bca1965030135584ac666` — "fitur Pembaruan v1:
  watchlist + cek update + proposal diff-review (MangaDex/Jikan/AniList)".
- Laporan ini (`UPDATES_REPORT.md`) di-push sebagai commit terpisah
  sesudahnya.

## Yang dibangun

### API (`apps/api/src/`, 8 endpoint baru di `/api/updates`)

- Migrasi `0011_updates_watchlist.sql`: tabel `watchlist` (work + source +
  externalId, unik per work+source) dan `update_proposals` (field, old_value,
  new_value, source + source_url, status pending/applied/rejected,
  is_ending, detected_at); kolom baru `works.latest_chapter` /
  `latest_episode`.
- `lib/sources.ts` (baru): `fetchSourceSnapshot()` — MangaDex
  (`api.mangadex.org/manga/{id}` + cover `uploads.mangadex.org`), Jikan
  (`api.jikan.moe/v4/manga|anime/{id}`, jeda ≥350ms antar panggilan,
  hormat limit 3 req/detik), AniList GraphQL (tanpa key). Timeout 15 detik;
  sumber mati = failure per karya, bukan crash. Status dipetakan ke nilai
  PFL yang sudah ada (`hiatus` → `reading`, karena `WORK_STATUSES` tidak
  punya `hiatus`; AniList CANCELLED/NOT_YET_RELEASED → `planned`).
- `routes/updates.ts` (baru): watchlist CRUD, `POST /api/updates/check`
  (hanya membuat proposal + dedupe work+field+newValue pending/applied),
  `GET /api/updates/proposals`, `POST /api/updates/apply` (idempotent,
  hanya pending; cover di-download dulu via `lib/storage.ts`, gagal
  download = tetap pending, proposal lain tetap diproses; yang berhasil
  tercatat di activity log dengan nilai lama), `POST /api/updates/reject`,
  `GET /api/updates/pending-count`. Mode publik: 404 otomatis via mode-guard
  (tidak ada di `PUBLIC_GET_PREFIXES`).
- `lib/storage.ts`: allowlist cover tambah `uploads.mangadex.org` dan
  `s4.anilist.co` (aditif saja).
- **Sengaja TIDAK dibangun:** deteksi hubungan baru / istri / detail ending
  (itu jalur chat, bukan fitur ini), cron/scheduler (didokumentasikan
  sebagai langkah homelab nanti).

### UI (privat saja, tidak masuk bundle publik)

- `apps/web/src/lib/updates.ts`: tipe + client API 8 endpoint.
- `apps/web/src/pages/Updates.tsx`: tombol "Cek update" + hasil/failures,
  kartu diff per proposal (label Bahasa Indonesia, badge "Ending
  terdeteksi"), cover dua thumbnail, checkbox + terapkan/tolak yang
  dicentang, form watchlist (pilih karya, sumber, external ID + teks
  bantuan cara menemukan ID), riwayat applied/rejected.
- `router.tsx`: route `updates`; `Layout.tsx`: nav "Pembaruan" di section
  System + badge pending-count (hilang kalau endpoint gagal, halaman
  tidak crash). Tiga mismatch kecil API↔UI ditemukan saat verifikasi
  (`createdAt`/`detectedAt` number vs string, `RejectResultItem` tanpa
  `error`, komentar kontrak usang) — sudah diperbaiki, test tetap hijau.

### Dokumen

- `docs/UPDATES.md` (baru): cara pakai, sumber + limit, aturan tanpa
  auto-apply, yang tidak dideteksi v1, cara jalanin cek berkala nanti di
  homelab (`curl POST /api/updates/check` + cookie sesi + cron/systemd
  timer), penyimpanan cover (`STORAGE_ROOT/covers`, jadikan volume saat
  pindah homelab/Docker).
- `README.md` + `docs/API.md`: angka diperbarui (route 104 → 112,
  test 291 → 316).

## Verifikasi akhir (dijalankan koordinator, independen dari pekerja)

- Typecheck bersih (API + web).
- Test: **API 18 file / 197 test lolos; web 17 file / 119 test lolos —
  total 316 test, 35 file, 0 gagal.**
- Build privat bersih; build publik bersih (JS 442,40 kB).
- Grep build publik: `/updates` = 0, `Pembaruan` = 0, `pending-count` = 0.
- Smoke test live (DB fresh di /tmp, fetch kalengan — Jikan live tidak
  terjangkau dari VM): watchlist 2 karya → check → 5 proposal (termasuk
  status completed + `isEnding: true`); apply 1 proposal chapter →
  `latestChapter` jadi 250 + activity log tercatat; reject 1 proposal
  cover → pending-count turun; **cover tidak ter-download sebelum apply**
  (storage/covers kosong sampai apply, 1 file muncul setelah apply);
  cek ulang dedupe → hanya 1 proposal baru (yang tadi ditolak).

## Yang belum terverifikasi / keterbatasan

- **Sumber live (MangaDex/Jikan/AniList asli) belum dites** — Jikan tidak
  terjangkau dari VM; smoke test pakai respons kalengan. Format respons
  asli + rate limit nyata perlu dicek dari homelab/PC user.
- **404 `/api/updates/*` di mode publik** diverifikasi dari pembacaan
  mode-guard + grep bundle, bukan dari server mode publik yang
  benar-benar dijalankan.
- **Cek berkala / cron tidak ada di build ini** — hanya didokumentasikan.
- **Docker** belum pernah di-build/di-run (keterbatasan lama);
  `docker-compose.yml` sudah memetakan `pfl-storage:/data/storage`.
- **Dropdown karya di form watchlist limit 100** (urut judul) — karya di
  luar 100 pertama belum bisa ditambahkan dari UI; perlu paginasi/pencarian
  kalau library sudah >100 karya.
- Test `auth.test.ts` sempat flaky sekali (timeout di bawah beban paralel);
  bukan regresi — rerun hijau penuh.

## Langkah user di PC

```
git pull
pnpm install
pnpm db:migrate
pnpm dev
```

Migrasi kali ini perlu dijalanin (ada migrasi baru 0011). Lalu buka
**Pembaruan** di sidebar (section System). Untuk coba: tambah pantauan
(mis. Overgeared → MangaDex, isi UUID dari URL MangaDex) → "Cek update".
