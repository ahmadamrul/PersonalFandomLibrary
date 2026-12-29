# Flow Link-Saja — Laporan Pembangunan (v1.3.0, 9 Des 2026)

Fitur: tambah pantauan di halaman cek update karya cukup dengan **tempel link judul sumber** — judul/status/chapter/cover terdeteksi otomatis, karya di library dicocokkan otomatis, dan kalau belum ada bisa dibuat dari link itu dalam satu klik. Tidak ada auto-apply proposal (tetap diff + centang).

## Yang dibangun

### API (`apps/api`)

- `POST /api/updates/resolve` — body `{sourceUrl}`. Tanpa tulis DB. Parse link → fetch snapshot sumber (reuse `fetchSourceSnapshot`, tidak ada logika fetch baru) → cocokkan judul ke works di DB. Respons: `{source, externalId, title, status?, latestChapter?, latestEpisode?, totalChapter?, totalEpisode?, coverUrl?, mediaType, match: {workId, title, score} | null}`. Link tidak dikenali → 400; sumber gagal → 502 dengan pesan `SourceError` yang jelas.
- `POST /api/updates/create-from-link` — body `{sourceUrl, mediaType?}`. Resolve internal yang sama; judul cocok (skor ≥ 60) → 409 + `existingWorkId`, tidak membuat diam-diam; kalau tidak, buat karya (title, mediaType dari body atau hasil resolve, status dari snapshot atau `planned`, latest/total dari snapshot, cover best-effort via `downloadCoverToStorage` — gagal download tidak menggagalkan pembuatan) + baris `externalReferences` + baris `watchlist`, satu transaksi → 201 `{work, watchlist}`.
- `apps/api/src/lib/sources.ts` — `SourceSnapshot` tambah `title?: string` + `mediaTypeHint?: string`. Judul diisi tiap sumber: MangaDex `attributes.title` (utamakan `"en"`, lalu nilai pertama); Jikan `item.title`; AniList query tambah `title { romaji english native }` (romaji → english → native); Shinigami `detail.title`; Komiku parse heading `Komik <Judul>` atau `<title>Komik <Judul> - Komiku</title>`. Komiku juga parse `Tipe:` dari info table → `mediaTypeHint` (Manga→manga, Manhwa→manhwa, Manhua→manhua). Yang tidak diberikan sumber tetap absent — tidak ditebak.
- `apps/api/src/lib/resolve.ts` (baru) — `parseSourceUrl` server-side (logika sama seperti web, plus `kind: 'manga' | 'anime'` untuk Jikan/AniList), `normalizeTitle` (lowercase, buang tanda baca, rapatkan spasi), `matchWork` (100 = normalisasi persis, 85 = salah satu mengandung yang lain, kalau tidak = token bersama / token terbanyak × 100 dibulatkan; hanya skor ≥ 60 yang dikembalikan).
- `mediaType` hasil resolve: path `/manga/` → `manga`, `/anime/` → `anime` (Jikan/AniList); MangaDex → `manga`; Shinigami → `manhwa`; Komiku → `mediaTypeHint` atau `manga`. Desimal snapshot (mis. Komiku 489.5) disimpan sebagai integer yang di-floor saat pembuatan karya, sama seperti konvensi apply yang sudah ada.

### UI (`apps/web`, privat saja)

- `apps/web/src/lib/updates.ts` — tambah `ResolveResult` + `resolveLink(sourceUrl)` + `createFromLink(sourceUrl, mediaType?)`, pakai helper `request` yang sudah ada.
- `apps/web/src/pages/Updates.tsx` — hanya kartu watchlist yang berubah. Kolom URL jadi input utama "Tempel link judul" + tombol "Kenali link"; resolve jalan saat tombol diklik dan otomatis saat link yang dikenali ditempel (dedup via URL terakhir yang di-resolve). Sukses → kotak "Terdeteksi: \<Sumber> — \<Judul>" + ringkasan snapshot; kalau `match` ada, karya otomatis terpilih di dropdown (tetap bisa diganti manual; karya di luar 100 pertama diambil via `getWork`, sama seperti pola `?work=`). Kalau `match` null → tombol "Buat karya baru dari link ini" (klik baru memanggil create-from-link). Selama resolve berhasil, dropdown Sumber + kolom External ID disembunyikan; muncul lagi sebagai fallback manual kalau link tidak ke-detect atau resolve gagal. Aliran manual lama tetap jalan. Label "Shinigami" ditambahkan ke `SOURCE_LABELS` (sebelumnya tampil mentah).

### Dokumen + versi

- `docs/UPDATES.md` — bagian baru "Flow link — tambah karya dari link sumber saja" + 2 baris di tabel endpoint.
- Versi **1.2.0 → 1.3.0** (`package.json`, `apps/web/src/lib/changelog.ts`, `CHANGELOG.md`, `README.md`). Entri changelog diparafrase tanpa kata "Pembaruan" dan tanpa path literal `/api/updates/...` (lihat "Koreksi saat verifikasi").

## Verifikasi akhir (koordinator, independen)

- Typecheck bersih (API + web).
- Test: **API 18 file / 228 lolos, web 18 file / 141 lolos — total 369, 0 gagal.**
- Build privat + publik bersih; string `1.3.0` terkonfirmasi di bundle publik; grep bundle publik `/updates|Pembaruan|pending-count` = **0**.
- Smoke test live end-to-end (DB segar di /tmp, server API lokal, lalu dibersihkan):
  1. `POST /api/updates/resolve` link Shinigami Gukbap (`6db525c6-ef1e-4292-b169-dc4b6ade7484`) → 200: judul "Surviving On The Northern Front With Gukbap", status `reading`, `latestChapter` 6, `totalChapter` 6, `coverUrl` `cdn.shinigami.gg/...`, `mediaType` `manhwa`, `match: null`.
  2. `POST /api/updates/create-from-link` link yang sama → **201**: karya `surviving-on-the-northern-front-with-gukbap` dibuat (cover ter-download lokal ke `covers/...jpg`) + watchlist tertambah.
  3. Resolve lagi → `match: {score: 100}`.
  4. Create-from-link lagi → **409** + `existingWorkId`.
  5. Resolve Komiku `https://komiku.org/manga/fairy-tail/` → **502** `UPSTREAM_ERROR` "komiku: request ... failed with status 403" (gagal graceful, sesuai harapan).
  6. Link tidak dikenali → **400** `VALIDATION_ERROR`.
  7. `POST /api/updates/check` setelah pembuatan → `{checked: 1, proposalsCreated: 1, failures: []}` — 1 proposal itu proposal **cover** (lihat "Catatan" di bawah).

## Koreksi saat verifikasi

- Grep bundle publik sempat 2 hit `/updates`: berasal dari entri changelog 1.3.0 yang menulis path literal `POST /api/updates/resolve` dan `POST /api/updates/create-from-link` (changelog ikut ter-bundle ke build publik). Sudah diparafrase di `changelog.ts` + `CHANGELOG.md` menjadi "resolve link" / "buat karya dari link", lalu build publik diulang + grep ulang = 0. Detail endpoint lengkap tetap ada di `docs/UPDATES.md` (tidak ikut ter-bundle).

## Catatan (bukan blocker)

- Proposal cover di smoke test langkah 7 adalah perilaku diff yang sudah ada sebelumnya, bukan regresi: karya yang baru dibuat menyimpan `coverPath` lokal, sementara snapshot membawa URL cover sumber, jadi check menganggapnya berbeda dan mengusulkan cover. Sama seperti karya hasil import ber-cover yang dicek pertama kali. Perilaku apply/check tidak diubah di build ini.

## Yang belum terverifikasi

- Halaman `/updates` belum dilihat visual di browser (flow link-saja hanya dites via jsdom + API live).
- Resolve live untuk MangaDex / Jikan / AniList hanya dites via mock (fetch di-mock di test); live dari VM hanya Shinigami (berhasil) dan Komiku (403, diharapkan).
- Cek live Komiku dari PC/homelab user (IP Indonesia) tetap belum terverifikasi.

## Langkah user di PC

`git pull`, `pnpm install`, `pnpm db:migrate` (tidak ada migrasi baru, no-op), `pnpm dev`, buka **Pembaruan**, tempel link judul di kolom "Tempel link judul" → "Kenali link" (atau tempel langsung) → karya cocok terpilih otomatis, atau klik "Buat karya baru dari link ini" kalau belum ada di library.
