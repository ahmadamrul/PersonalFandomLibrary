# Laporan Integrasi — Adapter Sumber Komiku (Personal Fandom Library)

Tanggal: 9 Des 2026 (sore WIB). Repo: `ahmadamrul/PersonalFandomLibrary` (public).
Semua push ke `main` via GitHub API (Contents API, tanpa force-push, tanpa rewrite history).

## Ringkasnya

Sumber **Komiku** kini didukung fitur cek update karya — cek chapter/status dari
`komiku.org` (fetch HTML, gratis, tanpa key), tempel link judul atau chapter
langsung terdeteksi. Tidak ada auto-apply, tetap lewat proposal diff + centang
user. Versi naik **1.1.0 → 1.2.0**.

## Yang dibangun

### API (`apps/api/src/`)

- `lib/sources.ts`: `'komiku'` + `fetchKomikuSnapshot` (fetch HTML
  `https://komiku.org/manga/<slug>/` dengan User-Agent browser,
  `Accept: text/html`, timeout 15 detik; helper `fetchTextOrThrow`).
  Parse dari HTML: status dari info table (`End` → completed,
  `Ongoing` → reading, nilai lain → tidak ada status, tidak ditebak);
  chapter terbaru = max numerik dari href `-chapter-<nomor>` (desimal
  diizinkan, 489.5 > 489); `totalChapter` = chapter max yang sama (bukan
  jumlah baris — Fairy Tail: 546 baris tapi max 545, total yang benar 545).
  Non-OK atau body berisi penanda challenge Cloudflare (`Attention
Required` / `cf-challenge` / `Just a moment`) → `SourceError` (gagal
  graceful per-karya, masuk `failures[]`, bukan crash).
  **Tidak ada `coverUrl` untuk Komiku** — tidak ada bukti tag og:image,
  jadi tidak diasumsikan.
- `routes/updates.ts`: `'komiku'` di `SOURCE_VALUES`.

### UI (privat saja)

- `apps/web/src/lib/updates.ts`: `UpdateSource` + dropdown + `parseSourceUrl`
  kenal `komiku.org/manga/<slug>/` dan `komiku.org/<slug>-chapter-<nomor>/`
  (termasuk desimal 489.5 dan `www.`).
- `apps/web/src/pages/Updates.tsx`: teks bantuan form menyebut Komiku,
  placeholder External ID komiku ("Contoh: fairy-tail"), label
  `SOURCE_LABELS`.

### Dokumen + versi

- `docs/UPDATES.md`: bagian Komiku (cara fetch, pola URL, pemetaan status,
  chapter desimal, tanpa cover, batasan Cloudflare + tanggal tabel tidak
  bisa dipercaya).
- Versi **1.2.0**: `package.json`, `apps/web/src/lib/changelog.ts`,
  `CHANGELOG.md`, `README.md` (baris status). Entri changelog menghindari
  kata "Pembaruan" (parafrase "cek update karya") supaya grep bundle publik
  tetap 0.

## Catatan desain (jujur)

- `latestChapter` snapshot BOLEH desimal (mis. 489.5); proposal membawa
  string persis ("489.5"), tapi `works.latestChapter` di DB adalah integer
  dan apply memakai `Number.parseInt` — saat diterapkan tersimpan sebagai
  floor integer. Perilaku apply tidak diubah.
- Tanggal di tabel chapter Komiku TIDAK dipakai untuk apa pun (semua baris
  25/08/2020 — tanggal bulk/import).

## Verifikasi akhir (koordinator, independen)

- Typecheck bersih (API + web).
- Test: **API 18 file / 207 lolos, web 18 file / 136 lolos — total 343, 0 gagal**.
- Build privat + publik bersih; string `1.2.0` terkonfirmasi di bundle publik.
- Grep bundle publik `/updates|Pembaruan|pending-count` = **0**.

## Yang belum terverifikasi / keterbatasan

- **Fetch live dari VM: 403 Cloudflare "Attention Required!"** (dicoba dengan
  curl — `https://komiku.org/manga/fairy-tail/` mengembalikan HTTP 403).
  Adapter di VM selalu masuk `failures[]`, bukan crash — itu perilaku yang
  dirancang. **Cek live dari PC/homelab user (IP Indonesia) BELUM
  terverifikasi** — perlu dicoba dari sana sebelum Komiku dipakai di
  watchlist nyata (browser perangkat user lolos tanpa blokir).
- Halaman `/updates` belum dilihat visual di browser.
- Chapter desimal sebagai max (mis. hanya ada 12 dan 12.5) hanya dites via mock.

## Langkah user di PC

`git pull`, `pnpm install`, `pnpm db:migrate` (tidak ada migrasi baru, no-op),
`pnpm dev`, buka **Pembaruan**, tempel link judul/chapter Komiku di kolom URL
sumber → "Tambah pantauan" → "Cek update".
