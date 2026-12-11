# Sinkronisasi Tema via Server — Laporan (v1.4.0, 9 Des 2026)

Tema PFL sekarang tersimpan di server, bukan hanya di `localStorage` browser.
Ganti tema sekali → berlaku sama di semua device dan browser.

## Masalah awal

Tema hanya tersimpan di `localStorage` (`pfl-theme`, per-origin per-browser).
Ganti tema di `localhost:5173` tidak kebawa ke alamat homelab
(`100.74.101.44:5173`) dan tidak kebawa ke HP/browser lain.

## Yang dibangun

### API — `GET/PUT /api/settings` (privat saja)

- File baru `apps/api/src/routes/settings.ts`, didaftarkan di
  `apps/api/src/routes/index.ts`.
- `GET /api/settings` → `{theme: "dark"|"light"}`, default `"dark"` kalau
  belum pernah diset (juga fallback aman kalau nilai tersimpan di luar
  kosakata).
- `PUT /api/settings` terima body `{theme}` saja — Zod `.strict()` +
  `z.enum(['dark','light'])`: nilai tidak valid, `theme` hilang, atau
  field tambahan → 400 `VALIDATION_ERROR`.
- Penyimpanan: key `theme` di tabel generik `application_settings`
  (migrasi 0005, dipakai bersama key `pely_provider` PELY) — **tidak ada
  tabel/migrasi baru**. Upsert select-then-insert-or-update, pola yang
  sama seperti `PUT /api/pely/provider`. (Draf awal sempat membuat tabel
  `settings` terpisah + migrasi 0012; sudah dihapus sebelum push.)
- Privat lewat guard yang sudah ada (`registerApiGuards`): `/api/settings`
  sengaja **tidak** masuk `PUBLIC_GET_PREFIXES`, jadi mode public 404
  untuk GET dan PUT; mode privat dengan password butuh sesi (401 tanpa
  sesi). Tidak ada guard baru.

### Web — fetch saat load, save saat toggle, fallback local

- `apps/web/src/lib/settings.ts`: fungsi baru `fetchServerTheme()`
  (GET, return `null` kalau 404/401/gagal jaringan/tema tidak valid —
  tidak pernah throw) dan `saveServerTheme(theme)` (PUT, return `false`
  kalau gagal). Keduanya guard `IS_PUBLIC_BUILD` di dalam fungsi; literal
  `/api/settings` tidak ada di source non-test.
- `apps/web/src/components/Layout.tsx`: efek mount sekali (guard
  `IS_PUBLIC_BUILD`, pola yang sama seperti badge Pembaruan) —
  `fetchServerTheme()` lalu terapkan kalau berhasil; tema server menang
  atas localStorage; gagal = fallback diam-diam. Tema awal tetap dibaca
  sinkron dari localStorage, jadi tidak ada flash kasar. `toggleTheme`
  menghitung tema berikut, `setTheme`, lalu `void saveServerTheme(next)`
  fire-and-forget (gagal = diam, toggle tetap jalan). Tidak ada loop
  fetch (efek mount deps `[]`).
- `apps/web/src/pages/Settings.tsx`: `handleThemeChange` dan tombol
  "Kembalikan ke Default" masing-masing tambah `saveServerTheme(...)`
  satu kali. `savePreferences` tidak diutak-atik (dipakai juga untuk
  pageSize/spoiler). Tidak ada dobel-save dari event.
- Halaman login **tidak diubah** (tanpa sesi tidak bisa ambil tema server
  — tetap localStorage/default).
- Mode public: helper langsung null/false tanpa fetch; Layout mount tidak
  memanggil `fetch` sama sekali (tema tetap local-only di public).

### Dokumen + versi

- Versi naik **1.3.0 → 1.4.0** (`package.json`, `changelog.ts`,
  `CHANGELOG.md`, `README.md`).
- `docs/API.md`: bagian "Settings (baru)" + hitungan route 112 → 116.
- Entri changelog diparafrase tanpa kata "Pembaruan" dan tanpa literal
  `/api/settings` supaya grep bundle publik tetap 0.

## Verifikasi (independen, oleh koordinator)

- Typecheck API + web: bersih.
- Test API: **19 file / 233 test lolos** (termasuk 5 test settings baru).
- Test web: **20 file / 152 test lolos** (termasuk 11 test server-theme
  baru: 9 `serverTheme` + 2 `serverThemePublic`).
- **Total: 385 test, 0 gagal.**
- Build privat + publik: bersih. String `1.4.0` terkonfirmasi di bundle
  publik; grep bundle publik `/api/settings` = **0**,
  `fetchServerTheme|saveServerTheme` = **0**, `Pembaruan|pending-count`
  = **0**. (Sempat 1 hit `/api/settings` dari teks entri changelog —
  sudah diparafrase di kedua sumber changelog, lalu build ulang + grep
  ulang = 0.)
- Smoke test live end-to-end (DB segar di /tmp, server API lokal, lalu
  dibersihkan): GET default `{"theme":"dark"}` → PUT `light` →
  GET `{"theme":"light"}` → PUT `blue` → 400, tema tetap `light` →
  restart server → GET tetap `{"theme":"light"}` (tema bertahan
  restart).
- Catatan: satu run suite API pekerja refactor sempat melihat 1 gagal
  flaky timeout `auth.test.ts` (scrypt, beban CPU paralel); run
  verifikasi akhir koordinator hijau penuh (233/233), dan `auth.test.ts`
  lolos sendiri 5/5 — bukan dari perubahan ini.

## Yang belum terverifikasi

- **Cek live dari PC/homelab user** (langkah user): `git pull`,
  `pnpm install`, `pnpm db:migrate` (tidak ada migrasi baru, no-op),
  `pnpm dev` atau rebuild Docker, lalu buka PFL di dua device/browser
  dan ganti tema di satu device — tema harus ikut berubah di device
  lain setelah refresh.
- Halaman `/updates` / visual tema di browser belum dilihat untuk
  perubahan ini (hanya test + build).
- Sinkronisasi antar-tab/browser yang sedang terbuka bersamaan tidak
  diuji (tema diambil sekali saat load; tab lama baru ikut setelah
  refresh).

## Langkah user di PC

```
git pull
pnpm install
pnpm db:migrate   # tidak ada migrasi baru, no-op
pnpm dev          # atau: docker compose up --build -d (di homelab)
```

Lalu ganti tema di satu device dan cek di device lain.
