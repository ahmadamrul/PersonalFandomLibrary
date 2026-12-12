# PFL v1.6.6 — Fix 414 cover nama file panjang + resolve parsial di /updates

Tanggal: 10 Des 2026. Head sebelum: `d81e831` (v1.6.5). Versi: **1.6.5 → 1.6.6**.
Tidak ada migrasi baru (skema tidak berubah; migrasi terakhir tetap `0015`).

## Masalah live yang diperbaiki

### 1. Cover tampil inisial padahal file ada (HTTP 414)

Diagnosis Gemini homelab 10 Des 2026 ~11:01 WIB (read-only, DB +
storage): semua 137 works punya `cover_path` lokal (`covers/...`),
0 NULL, 0 file hilang, 0 berukuran 0 byte, 0 bukan gambar (semua
valid JPEG/PNG/WebP). Tapi cek visual browser 10 Des ~10:50 WIB
menunjukkan beberapa kartu Library tetap tampil placeholder inisial
(TJ, IW, YS, YP, YW).

Akar masalah: Fastify batas default `maxParamLength: 100` untuk
parameter route. `GET /api/covers/:file` dengan nama file > 100
karakter langsung ditolak dengan HTTP 414 sebelum masuk handler:

```json
{
  "error": "Bad Request",
  "code": "FST_ERR_MAX_PARAM_LENGTH",
  "message": "'/api/covers/84110e97-...webp' is exceeding the max param length",
  "statusCode": 414
}
```

Sebanyak **46 dari 137 karya** punya nama file cover 101–122
karakter (format `<uuid>-<slug>-cover-<timestamp>.webp`). Contoh:
The Jack of All Trades... (122), I Who Command a Thousand
Swords... (122), I Want to Be You, Just For A Day - Your Throne
(107), I Was Thrown into an Unfamiliar Manga (101+), Yuusha Party
wo Kubi ni Natta... (122), Yuusha Party wo Oidasareta Kiyoubinbou...
(122), Yuusha Shoukan ni Makikomareta... (121), Yondome wa Iya na
Shizokusei Majutsushi (101). Pembanding: Yowayowa Sensei (89
karakter) tidak kena 414. `<img>` gagal load → `CoverImage` jatuh
ke inisial 2 huruf.

### 2. Tempel link MangaDex gagal total padahal karya dikenali

Cek visual browser 10 Des ~10:50 WIB, halaman `/updates`: tempel
link `https://mangadex.org/title/6e769716-df1e-4d66-89cc-32f3b46e17dc/damn-reincarnation`
terdeteksi ("MangaDex — ID 6e769716-..."), Source + External ID
terisi — TAPI fetch metadata gagal (`mangadex: request to
https://api.mangadex.org/manga/6e769716-df1e-4d66-89cc-32f3b46e17dc?includes[]=cover_art
failed: fetch failed`), judul tidak ter-resolve, dan dropdown
"Karya" TIDAK terpilih otomatis. Penyebab: resolve lama
mengembalikan 502 begitu snapshot gagal, dan match karya hanya
dihitung dari judul hasil fetch — jadi ketika fetch gagal, match
ikut hilang.

## Yang berubah (v1.6.6)

### 1. Fix 414 — `apps/api/src/index.ts`

`Fastify({ ..., routerOptions: { maxParamLength: 255 } })`.

Verifikasi versi dulu (bukan asal tempel): repo memakai Fastify
**5.12.8**. `maxParamLength` ada sebagai opsi top-level (default 100) DAN di dalam `routerOptions` — tetapi pemakaian top-level di
v5 memicu peringatan depresiasi (FSTDEP022), jadi penempatan
`routerOptions` yang dipakai. Validator konfigurasi Fastify
menerima `routerOptions.maxParamLength` integer. 255 memberi ruang
untuk nama file terpanjang yang ada (122) tanpa rename file, tanpa
perubahan DB, tanpa migrasi.

Route lain yang diperiksa: hanya `/api/covers/:file` yang memakai
parameter nama file; parameter lain semuanya UUID (36 karakter) —
tidak ada yang berisiko sama.

### 2. Resolve parsial — `apps/api/src/routes/updates.ts`, `apps/api/src/lib/resolve.ts`

- `ParsedSourceUrl` (server, `lib/resolve.ts`) kini membawa `slug?`:
  slug judul dari link MangaDex (`/title/<uuid>/<slug>`). Parser
  client tidak diubah (tidak butuh slug).
- `resolveLink` (server): kalau fetch snapshot gagal, sebelum
  mengembalikan 502 ia mencoba `matchWorkWithoutSnapshot` — dua
  sinyal, berurutan:
  - (a) external reference tersimpan (`entityType 'work'`) yang
    URL-nya di-parse ke source + external id yang sama → skor 100;
  - (b) slug judul di link dicocokkan ke judul karya lewat
    `matchWork` yang sama (threshold 60).
- Kalau ketemu: resolve menjawab **200 parsial** — `title` =
  judul karya yang cocok, `match` terisi, `mediaType` default
  per sumber, plus field baru **`snapshotError`** berisi pesan
  gagal fetch-nya; field snapshot lain kosong. Kalau tidak ada
  yang cocok: tetap **502** seperti dulu.
- `create-from-link` tidak diubah kodenya, tapi ikut membaik:
  resolve parsial dengan match → `matchWork` menemukan karya itu
  → **409** (karya sudah ada), bukan 502.
- Slug hit hanya pernah memilih awal karya di dropdown (user
  tetap bisa ganti manual dan harus klik "Tambah pantauan");
  tidak pernah membuat/mengubah data sendiri.
- Route `/api/updates/resolve` meneruskan `snapshotError` ke
  respons. Perilaku resolve sukses penuh tidak berubah; alir
  manual tidak berubah.

### 3. UI peringatan — `apps/web/src/lib/updates.ts`, `apps/web/src/pages/Updates.tsx`

- `ResolveResult` bertambah `snapshotError?: string | null`.
- `handleResolve`: hasil dengan `snapshotError` tetap dipasang
  sebagai `resolveResult` (karya cocok tetap terpilih otomatis)
  dan disimpan ke state baru `resolveWarning`; kegagalan fetch
  tampil di dalam kotak hasil sebagai peringatan kuning
  ("Metadata dari sumber tidak bisa diambil (...), tapi karya di
  bawah sudah dikenali — kamu bisa langsung tambah pantauan"),
  bukan error merah. Warning dibersihkan saat link berubah atau
  resolve gagal total / karya baru dibuat.

### 4. Yang TIDAK berubah

- Tidak ada rename file cover, tidak ada perubahan DB/migrasi,
  tidak ada perubahan aturan merge/proposal/dedupe, tidak ada
  perubahan refresh Arsip, tidak ada perubahan alir manual
  watchlist, tidak ada perubahan perilaku resolve sukses penuh
  atau resolve gagal-tanpa-match (tetap 502).
- Catatan yang ditemukan saat smoke test (bukan regresi):
  `GET /api/covers/:file` tanpa sesi menjawab 401 di mode
  private — itu perilaku yang sudah ada (endpoint butuh sesi di
  mode private; "publik" di komentar kode berarti tidak butuh
  password di mode public, bukan tanpa sesi di mode private).

## Verifikasi

- Typecheck API + web bersih (0 error).
- Prettier bersih (file kode yang disentuh; dua file docs
  `docs/UPDATES.md` + `docs/IMPORT.md` sudah tidak lolos
  Prettier SEBELUM perubahan ini — format tabel lama — jadi
  tidak di-format ulang supaya diff tetap fokus; paragraf baru
  yang ditambahkan mengikuti gaya sekitar).
- Test API **286 lolos** (281 → +5 baru), test web **185 lolos**
  (184 → +1 baru), 0 gagal.
- Test baru API:
  - cover nama file 122 karakter → 200 + bytes gambar (sebelum
    fix: 414); nama file 100 karakter (batas lama) tetap 200;
  - resolve MangaDex fetch-gagal + slug cocok (Damn
    Reincarnation, karya seed) → 200 parsial, match skor 100,
    `snapshotError` mengandung "mangadex";
  - resolve fetch-gagal + tidak ada yang cocok → tetap 502
    UPSTREAM_ERROR;
  - resolve fetch-gagal + external reference tersimpan cocok →
    200 parsial (tanpa slug di link);
  - create-from-link fetch-gagal + karya sudah ada → 409
    (bukan 502).
- Test baru web: resolve parsial → dropdown Karya terpilih
  otomatis + peringatan "Metadata dari sumber tidak bisa
  diambil" tampil, tanpa error merah dan tanpa tombol buat karya
  baru.
- Build API, web privat, dan web publik bersih. String `1.6.6`
  terkonfirmasi di bundle publik (2 kemunculan: versi + entri
  changelog). Grep bundle publik untuk string privat baru = **0**
  (arsip-sync, apply-all, Sync Arsip, Terapkan Semua, /api/sync,
  Pembaruan, pending-count, snapshotError,
  resolveCoverFromStorage, coverFromStorageFallback,
  SUPABASE_SERVICE_ROLE, /api/updates, /updates, arsip_refresh —
  semua 0). Satu-satunya yang kena, `service_role` 4x, semuanya
  dari entri changelog LAMA v1.6.0–v1.6.3 (kata prose, bukan nilai
  key); entri v1.6.6 tidak menambah apa-apa. Entri changelog
  v1.6.6 memakai frasa "halaman cek update karya" (bukan
  "Pembaruan") supaya grep bundle publik tetap 0, mengikuti pola
  entri v1.2.0/v1.3.0.
- Smoke test live `~/workspace/smoke-pfl-v166/smoke.mts`:
  **10/10 lolos** (DB segar + seed 11 karya, server API HTTP
  asli, tanpa stub Supabase, tanpa key asli): health, login,
  karya seed Damn Reincarnation ketemu, PATCH coverPath nama
  panjang, GET cover 122 + 100 karakter → 200 + bytes sama,
  resolve parsial → 200 + match skor 100 + snapshotError,
  resolve tanpa match → 502, create-from-link → 409.
  KETERBATASAN smoke: resolve parsial di smoke memakai UUID
  yang tidak ada — fetch ke api.mangadex.org gagal dengan cara
  apa pun (404 kalau terjangkau, error jaringan kalau tidak),
  jadi fallback terbukti jalan; fetch sukses dari sumber asli
  tidak diuji di smoke (sama seperti smoke sebelumnya).

## File yang berubah (15)

- `apps/api/src/index.ts` — routerOptions maxParamLength 255.
- `apps/api/src/lib/resolve.ts` — ParsedSourceUrl + slug MangaDex.
- `apps/api/src/routes/updates.ts` — fallback match + snapshotError.
- `apps/web/src/lib/updates.ts` — ResolveResult.snapshotError.
- `apps/web/src/pages/Updates.tsx` — resolveWarning + render peringatan.
- `apps/api/src/__tests__/import.test.ts` — test cover nama panjang.
- `apps/api/src/__tests__/updates.test.ts` — test resolve parsial (4).
- `apps/web/src/__tests__/updates.test.tsx` — test UI resolve parsial.
- `package.json`, `README.md`, `CHANGELOG.md`,
  `apps/web/src/lib/changelog.ts` — versi 1.6.6.
- `docs/UPDATES.md` — resolve parsial. `docs/IMPORT.md` — batas
  255 karakter di route cover.
- `ARSIP_SYNC_V166_REPORT.md` (baru).

## Yang BELUM terverifikasi

- **Deploy homelab v1.6.6 belum dilakukan** (butuh: backup baru →
  pull head baru → rebuild → verifikasi footer 1.6.6; tidak ada
  migrasi baru).
- **Cek live 46 cover di Library belum dilakukan:** setelah deploy,
  buka Library dan pastikan kartu-kartu yang tadinya inisial (TJ,
  IW, YS, YP, YW, dan 38 lainnya) kini menampilkan cover.
- **Retry tempel link MangaDex di /updates belum dilakukan:**
  setelah deploy, tempel link Damn Reincarnation lagi — karya
  harus terpilih otomatis + peringatan metadata tampil (bukan
  error merah).
- Modal konfirmasi Terapkan Semua v1.6.3 tetap belum bisa dites
  visual (butuh proposal pending).
