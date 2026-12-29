# Laporan — Adapter Sumber Shinigami (Personal Fandom Library)

Tanggal: 9 Des 2026 (sore WIB). Repo: `ahmadamrul/PersonalFandomLibrary` (public).
Semua push ke `main` via GitHub API (Contents API, tanpa force-push, tanpa rewrite history).

## Ringkasnya

Sumber **Shinigami** kini didukung fitur Pembaruan (v1.1.0): pantau karya dari
`api.shinigami.io` (gratis, tanpa key), tempel link series langsung terdeteksi.
Tidak ada auto-apply — tetap lewat proposal diff + centang user.

## Yang dibangun

### API (`apps/api/src/`)

- `lib/sources.ts`: `'shinigami'` di `UPDATE_SOURCES`; `fetchShinigamiSnapshot`
  - `GET /v1/manga/detail/{uuid}` → status, `latest_chapter_number`
    (via `parseCount`), `total_chapters` (via `intField`), `cover_image_url`.
  - `GET /v1/chapter/{uuid}/list` hanya dipanggil kalau latest dari detail
    tidak valid (mis. desimal) — hemat request. Walk berhenti di
    `has_next === false` atau maks 50 halaman.
  - `retcode != 0` / HTTP error / non-JSON → `SourceError` (gagal untuk
    karya itu saja, bukan crash). Timeout 15 detik.
- `lib/storage.ts`: `'cdn.shinigami.gg'` ditambah ke
  `COVER_DOWNLOAD_ALLOWED_HOSTS` (cover Shinigami bisa di-download saat
  proposal cover diterapkan).
- `routes/updates.ts`: `'shinigami'` ditambah ke `SOURCE_VALUES` (validasi Zod).

### UI (privat saja)

- `apps/web/src/lib/updates.ts`: `"shinigami"` di `UpdateSource` +
  `UPDATE_SOURCES`; `parseSourceUrl` kenal `s1.shinigami.mx/series/<uuid>`
  dan `shinigami.mx/series/<uuid>` (termasuk `www.`).
- `apps/web/src/pages/Updates.tsx`: teks bantuan form menyebut Shinigami.
- Tidak ada string `/updates` / `Pembaruan` / `pending-count` baru di bundle
  publik (grep = 0).

### Dokumen + versi

- `docs/UPDATES.md`: bagian Shinigami (base URL, endpoint, paginasi,
  pemetaan status + bukti, batasan). README: daftar sumber Pembaruan
  - Shinigami.
- Versi naik **1.0.0 → 1.1.0** (`package.json` root): entri baru di
  `apps/web/src/lib/changelog.ts` + `CHANGELOG.md` (Shinigami, tombol
  Pantau, tempel-link auto-detect). Kata "Pembaruan" dihindari di entri
  changelog supaya grep bundle publik tetap 0 (parafrase "pengecekan
  update karya", seperti entri v1.0.0).

## Pemetaan status — TERVERIFIKASI (bukan tebakan)

| Status Shinigami | PFL         | Bukti                                                                                                                                                                                                                                           |
| ---------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1`              | `reading`   | "Surviving On The Northern Front With Gukbap", status 1, website tulis Ongoing                                                                                                                                                                  |
| `2`              | `completed` | "The Greatest Estate Developer" (UUID `6193d77a-…`), status 2, latest 222; Wikipedia/MAL/ChapterBrief konfirmasi tamat di 222 chapter (final 5 Mar 2026)                                                                                        |
| `3`              | `reading`   | Hiatus — PFL tidak punya status hiatus (konvensi sama seperti MangaDex/AniList). "Mercenary Enrollment" status 3, latest 280, hiatus sejak Apr 2026 (break flag on, belum tamat); "Reaper of the Drifting Moon" status 3, terdaftar "On hiatus" |

## Paginasi chapter list — TERVERIFIKASI live

- **Cursor-based: `?cursor=<meta.next_cursor>`** — halaman 2 Mercenary
  Enrollment mengembalikan ch 268–257 (lanjut dari 280–269).
- **`?page=2` dan `?offset=12` TIDAK berfungsi** — keduanya mengembalikan
  halaman 1 persis. Implementasi memakai cursor.
- Walk penuh Mercenary Enrollment: 24 halaman / 281 baris, max ch 280,
  min ch 0 (ada chapter 0, kemungkinan prolog).

## Verifikasi akhir (koordinator, independen)

- Typecheck bersih (API + web).
- Test: **API 18 file / 202 lolos, web 18 file / 130 lolos — total 332, 0 gagal.**
- Build privat + publik bersih; string `1.1.0` terkonfirmasi di bundle publik.
- Grep bundle publik `/updates|Pembaruan|pending-count` = **0**.
- Smoke test live end-to-end (DB fresh di /tmp, server API lokal, lalu
  dibersihkan): tambah watchlist shinigami UUID Gukbap → cek →
  `{checked:1, proposalsCreated:3, failures:[]}` — proposal
  `latest_chapter` null→6, `total_chapter` null→6,
  `cover` null→`cdn.shinigami.gg/thumbnail/cover/banner_1796223061895_6qyr9j.jpg`.
  Tidak ada proposal status (karya seed sudah `reading` — benar, bukan bug).
- Verifikasi live API dari VM: detail + chapter list 4 judul (Gukbap ch 6,
  TGED ch 222, Mercenary Enrollment ch 280, Reaper ch 135) — semua cocok.

## Anomali yang dicatat (bukan blocker)

- **The Greatest Estate Developer: `total_chapters` live = 243,
  sementara `latest_chapter_number` = 222.** Selisih 21 tidak dijelaskan
  API-nya (kemungkinan side/extra chapter). Kode memakai apa adanya
  (`totalChapter: 243`) sesuai konvensi "laporkan apa yang dikatakan
  sumber, jangan ditebak". Proposal total 243 untuk karya ini adalah
  data sumber, bukan karangan.
- Chapter desimal (contoh 112.3, Eternally Regressing Knight) di-skip
  oleh `parseCount` — dites via mock, tidak dicek ulang live.

## Yang belum terverifikasi / batasan

- **Komiku TIDAK masuk build ini** — butuh inspeksi terpisah (juga
  diblokir Cloudflare dari VM).
- Cek live dari PC user / homelab belum dicoba (API sudah terverifikasi
  dari VM; jaringan Indonesia kemungkinan besar juga jalan).
- Halaman `/updates` belum dilihat secara visual di browser.
- Website Shinigami tetap tidak bisa dibuka dari server non-Indonesia
  (`COUNTRY NOT ALLOWED` + bot-wall) — adapter sengaja pakai API saja,
  bukan scraping HTML (halaman web-nya React SPA, HTML mentah kosong).

## Langkah user di PC

```
git pull
pnpm dev
```

Tidak perlu `pnpm install` (tidak ada dependensi baru) dan tidak perlu
`pnpm db:migrate` (tidak ada migrasi baru — tabel watchlist sudah ada
sejak 0011). Lalu buka **Pembaruan** di sidebar, tempel link series
Shinigami (mis. `https://s1.shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484`)
di kolom URL sumber — sumber + ID terisi otomatis — lalu "Tambah pantauan"
dan "Cek update".
