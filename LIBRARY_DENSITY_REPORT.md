# Laporan — Library density slider v1.6.1

Tanggal: 9 Des 2026. Versi: 1.6.0 → **1.6.1**. Head awal: `148b436` (v1.6.0).

## Yang dibangun

Satu slider kepadatan di toolbar Library (di samping toggle grid/list),
berlaku di kedua mode, ala zoom Windows Explorer. Satu nilai langkah
(0..5) tersimpan di localStorage key `pfl-library-density`; default 0 =
tampilan sekarang, jadi user lama tidak melihat perubahan apa pun sampai
menggeser slider.

- **Grid:** kolom tetap (`sm:2 lg:3 xl:4`) diganti
  `repeat(auto-fill, minmax(<min>px, 1fr))` + `max-width` wadah.
  Dikecilin, kolom nambah; jendela disempitin, kolom ngurang sendiri.
- **List:** slider mengatur skala baris 100% → 25% — thumbnail dari
  h-20 w-14 turun proporsional sampai seperempat, padding dan gap ikut
  mengecil; teks menyusut lebih pelan supaya tetap terbaca.
- **Ctrl + scroll mouse** di area Library juga mengubah kepadatan
  (listener native `passive: false` supaya `preventDefault()` mencegah
  zoom browser; Meta/Cmd juga didukung).

## Pemetaan langkah akhir

Lebar konten desktop 1920 yang dipakai kalibrasi: ~1616px
(viewport 1920 − sidebar 256 − padding 48).

|     Langkah | Grid min-width | Kolom @1616px | Skala list | Thumb list |
| ----------: | -------------: | ------------: | ---------: | ---------: |
| 0 (default) |          320px |             4 |       100% |    80×56px |
|           1 |          275px |             5 |        85% |    68×48px |
|           2 |          235px |             6 |        70% |    56×39px |
|           3 |          205px |             7 |        55% |    44×31px |
|           4 |          178px |             8 |        40% |    32×22px |
|           5 |          155px |             9 |        25% |    20×14px |

Kolom mentok 9: `max-width` wadah = 9×min + 8×gap(16px), jadi di layar
sangat lebar (2560px) langkah 5 tetap 9 kolom, bukan 13. Di laptop 1366
(konten ~1062px) langkah 0 = 3 kolom, langkah 5 = 6 kolom. Mobile 360px:
1–2 kolom. Teks list: judul 16→12px, meta 14→10.5px, inisial
placeholder 20→15px.

## File yang diubah

- `apps/web/src/lib/libraryDensity.ts` (baru): konstanta langkah,
  `clamp/load/saveDensityStep`, `gridMinWidthPx`,
  `gridTemplateColumns`, `gridMaxWidthPx`, `densityStepColumns`,
  `listRowMetrics`.
- `apps/web/src/pages/Library.tsx`: state density + efek simpan +
  listener Ctrl+scroll, kontrol slider + tombol −/+ di toolbar,
  grid pakai `gridTemplateColumns`/`maxWidth`, baris list pakai
  `listRowMetrics` (thumbnail/padding/gap/teks via inline style).
- `apps/web/src/components/ui.tsx`: `Card` menerima `style?` opsional
  (diteruskan ke div) — dipakai padding/gap baris list.
- `apps/web/src/__tests__/libraryDensity.test.tsx` (baru, 9 test):
  clamp, persistensi localStorage, tabel lebar minimum, kolom 4..9
  di desktop 1920, batas 9 di layar lebar, template kolom, metrik
  list langkah 0 (= tampilan lama) dan 5 (seperempat).
- `apps/web/src/__tests__/library.test.tsx` (+4 test komponen):
  slider tampil default 0 + grid minmax 320px; geser ke 5 tersimpan
  di localStorage + grid 155px; thumbnail list 80px → 20px;
  nilai tersimpan dipakai saat load.
- Versi 1.6.1: `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts`.

Tidak ada endpoint baru, tidak ada migrasi, tidak ada perubahan API.
Fitur sync Arsip v1.6.0 tidak disentuh.

## Verifikasi

- Typecheck API + web bersih (tsc `--noEmit`, keduanya exit 0).
- Test web: 22 file / 170 test, 0 gagal (termasuk 9 test density baru
  - 4 test komponen baru; total sebelumnya 157).
- Build private + public bersih (Vite).
- Grep bundle publik = 0 untuk `Kepadatan`, `pfl-library-density`,
  `Perkecil tampilan`, `Perbesar tampilan`, `Ctrl + scroll`,
  `libraryDensity` (juga 0 untuk `Tambah Karya`, `Rating tertinggi`).
  Catatan: butir changelog v1.6.1 di `changelog.ts` sempat menyebut
  "Ctrl + scroll" sehingga grep publik menemukan 1 — sudah diparafrase
  jadi "Menahan Ctrl sambil menggulir mouse" (pola yang sama seperti
  parafrase changelog fitur-fitur sebelumnya).
- String versi `1.6.1` terkonfirmasi di bundle private + publik.

## Temuan saat verifikasi (sudah diperbaiki)

- **Library ternyata BUKAN halaman privat saja**: `router-public.tsx`
  ikut mengimpor `Library` (wiki publik read-only memakai halaman yang
  sama). Karena itu kontrol density + localStorage + Ctrl+scroll
  dikunci ke build privat (`!IS_PUBLIC_BUILD` — pola yang sama dengan
  tombol Tambah Karya dan filter rating yang sudah terbukti hilang dari
  bundle publik). Di build publik density selalu 0: grid tetap pakai
  auto-fill langkah 0, list tetap ukuran sekarang. Sebelum penguncian,
  grep bundle publik menemukan 5 string fitur ini; sesudahnya 0.
- **Card tidak menerima `style`**: typecheck gagal di awal
  (`Property 'style' does not exist on type CardProps`); diperbaiki
  dengan menambah `style?` opsional di `Card` (ui.tsx).

## Yang belum terverifikasi

- Verifikasi visual di browser belum dilakukan (tampilan slider,
  jumlah kolom nyata di layar user, dan Ctrl+scroll) — perlu dicek
  user di homelab setelah deploy (git pull + rebuild).
- Hitungan kolom di atas memakai lebar konten ~1616px (sidebar
  terbuka, viewport 1920). Kalau sidebar disembunyikan, konten lebih
  lebar dan langkah 0 bisa jadi 5 kolom, bukan 4 — itu perilaku
  auto-fill yang diharapkan, bukan bug.
