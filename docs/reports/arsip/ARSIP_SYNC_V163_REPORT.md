# PFL v1.6.3 — Sync Arsip: jendela konfirmasi + loading progress + allowlist cover + error persisten

Tanggal: 10 Des 2026. Head sebelum: `cda3134` (v1.6.2). Versi: **1.6.2 → 1.6.3**.

Latar: user menekan Terapkan Semua sendiri (10 Des 2026 ~00:50 WIB) — 126
proposal Baru + 2 Update (cover Overgeared + Legendary Hero) BERHASIL masuk
library. Sisa 3 proposal Update cover-only GAGAL (0 dari 3), semuanya karena
cover host tidak ada di allowlist: God of Martial Arts
(`thumbnail.komiku.org`), Komik Please Don't Die! (`komikindo.ch` — cover
barunya juga broken di halaman), Teacher's Efforts (`cdn.toonverse.net`).
Dua keluhan UX ikut dilaporkan: konfirmasi Terapkan Semua masih
`window.confirm` (popup JavaScript), dan saat Apply All dipencet tidak ada
loading yang menunjukkan sync berjalan. Masalah ketiga ketemu saat
pengecekan: pesan error apply hanya tampil di banner hasil yang HILANG saat
reload — kartu proposal tidak menyimpan error.

## Yang dibangun

### 1. Jendela konfirmasi kustom (ganti `window.confirm`)

- Komponen `ApplyAllDialog` di `apps/web/src/pages/SyncArsip.tsx`: kartu di
  tengah layar (overlay gelap), ikon tanda tanya dalam lingkaran biru, judul
  "Terapkan semua proposal?", teks yang menyebut jumlah proposal pending +
  peringatan konflik dilewati, tombol **Batal** / **Terapkan**.
- Terapkan Semua TIDAK jalan sebelum user menekan **Terapkan** di jendela.
  Batal (tombol atau Escape atau klik backdrop) = tidak ada request apply
  yang jalan. Jendela tidak bisa ditutup saat sedang berjalan.
- Single-apply per baris tetap langsung tanpa jendela, seperti sebelumnya.
- `window.confirm` tidak lagi dipakai di halaman ini (grep: 0).

### 2. Loading progress saat Terapkan Semua berjalan

- Setelah konfirmasi, jendela berubah ke status berjalan: spinner + teks
  "Menerapkan X dari N proposal…" + judul yang sedang diproses + bilah
  progress (`role="progressbar"`); tombol ditutup selama berjalan.
- Loop jalan **per proposal dari client** (bukan satu request apply-all ke
  server) supaya progress-nya live dan jujur — semantiknya sama dengan
  endpoint apply-all: konflik dilewati, yang gagal tetap pending, tidak
  ada rollback. Endpoint server `POST /api/sync/arsip/proposals/apply-all`
  tetap ada untuk pemakaian API.
- Selesai → ringkasan di jendela (diterapkan X, gagal Y + judul gagal +
  alasan singkat, cover yang gagal di-download) + kartu hasil yang sama di
  bawah toolbar sebagai catatan persisten setelah jendela ditutup.
- Single-apply: tombol baris menampilkan spinner + "Menerapkan…" dan
  disabled selama proses (termasuk sisi yang dipilih pada konflik:
  Pakai Arsip / Pakai PFL). Bulk apply (yang dicentang) juga menandai
  kartu yang sedang diproses.

### 3. Allowlist cover: tepat tiga host baru

Di `apps/api/src/lib/storage.ts` (`COVER_DOWNLOAD_ALLOWED_HOSTS`):

| Host                   | Alasan                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `thumbnail.komiku.org` | CDN thumbnail Komiku — Komiku sudah jadi sumber PFL (situs bacanya `komiku.org` tetap ditolak) |
| `komikindo.ch`         | Host cover Komikindo                                                                           |
| `cdn.toonverse.net`    | CDN ToonVerse — sumber metadata Arsip, peran yang sama seperti Shinigami                       |

Validasi MIME + batas 10 MB + timeout tidak berubah. Tidak ada host lain
yang ditambahkan. Alasan tiap host ditulis di komentar kode.

### 4. Error apply persisten (`last_error`)

- Migrasi `0015_arsip_sync_proposals_last_error.sql`: kolom `last_error`
  (TEXT NULL) di `arsip_sync_proposals`.
- Saat apply gagal (single maupun terapkan sekaligus), pesan error
  disimpan ke `last_error` proposal itu; saat berhasil diterapkan /
  ditolak, dihapus (NULL). Penyimpanan error bersifat best-effort: gagal
  menulisnya tidak pernah menutupi hasil apply.
- `GET /api/sync/arsip/proposals` mengembalikan `lastError` per item;
  kartu proposal menampilkannya ("Gagal diterapkan: …") sampai
  diterapkan/ditolak/dibangun ulang.
- Refresh membangun ulang proposal pending (baris baru) sehingga
  `last_error` lama terhapus; proposal yang tidak dibangun ulang
  menyimpan error lamanya.

### 5. Versi + dokumen

- Versi 1.6.2 → 1.6.3: `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts`. Butir changelog diparafrase
  (tanpa literal "Terapkan Semua", "Sync Arsip", "apply-all", "modal")
  supaya grep bundle publik tetap 0.
- `docs/ARSIP_REFRESH.md`: jendela konfirmasi + progress, allowlist
  baru, sub-bagian "Error apply persisten (v1.6.3)", `lastError` di
  endpoint list.

## Verifikasi

| Cek                                                      | Hasil                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck API (`tsc --noEmit`)                           | bersih                                                                                                                                                                                                                                                                                                                                                   |
| Typecheck web                                            | bersih                                                                                                                                                                                                                                                                                                                                                   |
| Test API (`vitest run`)                                  | **269 lolos** (260 lama + 9 baru: 6 allowlist di `storage.test.ts`, 3 `last_error` di `arsip-refresh.test.ts`)                                                                                                                                                                                                                                           |
| Test web                                                 | **177 lolos** (174 lama + 3 baru: error di kartu, loading tombol baris, progress berjalan) + 2 test Terapkan Semua ditulis ulang ke alur jendela                                                                                                                                                                                                         |
| Build API (`tsc`)                                        | bersih                                                                                                                                                                                                                                                                                                                                                   |
| Build web privat                                         | bersih (637 kB JS)                                                                                                                                                                                                                                                                                                                                       |
| Build web publik                                         | bersih (454 kB JS)                                                                                                                                                                                                                                                                                                                                       |
| Grep bundle publik                                       | **0** untuk "Terapkan Semua", "Sync Arsip", "apply-all", "modal", "lastError", "Gagal diterapkan", "Terapkan semua proposal". Catatan: "Menerapkan" muncul 1x dan 3 host baru muncul 1x tiap host — semuanya di dalam teks changelog v1.6.3 yang memang tampil di halaman Log Update publik (bukan string fitur privat).                                 |
| Prettier                                                 | semua file yang diubah lolos                                                                                                                                                                                                                                                                                                                             |
| Smoke test live (`~/workspace/smoke-pfl-v163/smoke.mts`) | **27/27 lolos** — DB segar + seed 11 karya, server API HTTP asli di 127.0.0.1:3102, stub Supabase di 127.0.0.1:3457, TANPA key asli. Termasuk 3 cek baru: `last_error` tersimpan setelah apply gagal, 3 gagal apply-all punya alasan + konflik dilewati null, `last_error` terhapus setelah refresh membangun ulang. Migrasi 0015 ter-apply di DB segar. |

Keterbatasan smoke test (sama seperti v1.6.0–v1.6.2): host stub
(127.0.0.1) TIDAK ada di allowlist cover dan `/etc/hosts` read-only di VM
ini, jadi cover dari stub SELALU gagal download — smoke test menegaskan
perilaku yang dirancang untuk itu. Download cover yang BERHASIL dibuktikan
test vitest: arsip-refresh (mock host `*.supabase.co`) dan storage.test.ts
(3 host baru v1.6.3, mock download JPEG berhasil).

## File yang diubah

- `apps/api/src/lib/storage.ts` — 3 host allowlist + komentar alasan.
- `apps/api/drizzle/0015_arsip_sync_proposals_last_error.sql` — migrasi baru.
- `apps/api/src/db/schema.ts` — kolom `lastError`.
- `apps/api/src/routes/arsip-sync.ts` — `lastError` di `toProposalItem`,
  wrapper `applyProposalRow` (simpan/hapus error), reject menghapus error,
  komentar endpoint apply-all.
- `apps/api/src/__tests__/storage.test.ts` — baru (allowlist).
- `apps/api/src/__tests__/arsip-refresh.test.ts` — `lastError` di interface
  - describe baru "apply errors persist on the proposal (v1.6.3)".
- `apps/web/src/lib/arsip-sync.ts` — `lastError` di `ArsipSyncProposal`.
- `apps/web/src/pages/SyncArsip.tsx` — `ApplyAllDialog` (konfirmasi /
  berjalan / selesai), loop terapkan-sekaligus dari client, loading tombol
  baris, kotak `lastError` di kartu.
- `apps/web/src/__tests__/sync-arsip.test.tsx` — fixture `lastError` +
  test baru + 2 test Terapkan Semua ditulis ulang.
- `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts` — versi 1.6.3.
- `docs/ARSIP_REFRESH.md` — jendela + progress + allowlist + error persisten.

## Push

- Base remote sebelum push: `cda3134` (v1.6.2, terverifikasi lewat GitHub API).
- Push pertama (helper `github_push_contents.py`) terpotong oleh restart
  runtime di tengah jalan — 10 dari 15 file sudah naik, 5 file
  (`apps/web/src/lib/arsip-sync.ts`, `apps/web/src/lib/changelog.ts`,
  `apps/web/src/pages/SyncArsip.tsx`, `docs/ARSIP_REFRESH.md`,
  `package.json`) belum. Kelima file itu diunggah satu per satu lewat
  `github_upload.py put` dan diverifikasi byte-per-byte.
- Head akhir: `5191155` — semua 15 file yang diubah terverifikasi identik
  dengan lokal (perbandingan konten via API). Tidak ada force-push.

## Yang BELUM terverifikasi (butuh langkah lanjut)

1. **Deploy ke homelab** — v1.6.3 belum di-deploy (backup baru, pull,
   `docker compose up --build -d`, verifikasi migrasi 0015 + footer 1.6.3).
2. **Tes live dengan Supabase asli** — refresh + retry 3 proposal cover
   yang gagal (God of Martial Arts, Komik Please Don't Die!, Teacher's
   Efforts) setelah deploy; Komik Please Don't Die! cover barunya broken
   di halaman, jadi kemungkinan tetap gagal walau host sudah diizinkan.
3. **Cek visual di browser** — tampilan jendela konfirmasi + progress
   "sync berjalan" di halaman Sync Arsip (hanya bisa lewat browser user,
   LYNX tidak bisa membuka IP Tailscale).
4. **Cover Damn Reincarnation** — masih tanpa cover (tidak ada di Arsip);
   tetap butuh unduh dari browser/PC user (URL MangaDex di laporan
   sebelumnya).
