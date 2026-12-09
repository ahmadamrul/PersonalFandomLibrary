# Refresh Arsip dari Supabase — Kontrak (v1.6.0, 9 Des 2026)

Tombol **Refresh dari Arsip** di halaman Sync Arsip (privat saja)
menarik katalog Arsip Buku Gua dari Supabase dan membangun **satu
proposal per judul** — tidak ada data karya yang berubah sebelum
Apply eksplisit. Dokumen ini kontrak fiturnya; implementasi:
`apps/api/src/lib/arsip-supabase.ts` (satu-satunya modul yang tahu
soal Supabase), `apps/api/src/routes/arsip-sync.ts`,
`apps/web/src/pages/SyncArsip.tsx`.

## Env yang dibutuhkan (server saja)

| Variabel | Isi |
|---|---|
| `SUPABASE_URL` | URL project Supabase Arsip, mis. `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key project yang sama |

- **Wajib service_role, bukan anon/publishable key.** Query PostgREST
  anon ke tabel `comics` terbukti balik `[]` kosong karena RLS — anon
  tidak cukup untuk fitur ini.
- Salah satu kosong → refresh menjawab **503 `ARSIP_NOT_CONFIGURED`**
  ("Arsip Supabase belum dikonfigurasi"); semua fitur lain tidak
  terpengaruh — PFL tetap jalan penuh tanpa Supabase.
- **Read-only.** PFL tidak pernah menulis ke Supabase (tidak ada
  POST/PUT/DELETE ke sana). Key hanya di `.env` server (chmod 600),
  **tidak pernah di repo, log, atau chat**; key tidak pernah di-log
  (header Authorization tidak pernah dicetak).
- Tanpa SDK Supabase — fetch biasa + timeout 15 detik, seperti
  `lib/sources.ts`.

## Yang dibaca dari Supabase

- `comics` — `id, title, cover_url, reading_status, updated_at`
  (baris `deleted_at` tidak null dilewati).
- `reading_progresses` — `comic_id, chapter_label, client_updated_at`
  (baris `deleted_at` tidak null dilewati; progres terbaru per komik
  menang menurut `client_updated_at`).
- `chapter_label` (STRING) di-parse ke int: angka pertama, desimal
  di-floor (`"Chapter 21"` → 21, `"489.5"` → 489); label yang tidak
  bisa di-parse dilewati — **tidak pernah dikirim 0**.
- `reading_status` Arsip → PFL: `wantToRead` → planned, `reading` →
  reading, `completed` → completed, `dropped` → dropped (label
  Indonesia defensif; nilai tak dikenal → null).

## Aturan merge AND (disetujui user, 9 Des 2026)

Lebih ketat dari last-write-wins v1.5.0. Untuk tiap komik Arsip yang
sudah ter-link ke PFL (via `arsip_sync_links` atau match judul
ternormalisasi seperti `normalizeImportTitle`):

| Kondisi | Hasil |
|---|---|
| chapter Arsip **lebih tinggi DAN** waktu Arsip **lebih baru** | proposal `update` |
| chapter Arsip lebih tinggi tapi waktu lebih lama, **atau** sebaliknya (satu sisi chapter lebih tinggi, sisi lain waktu lebih baru) | proposal `conflict` — tidak auto-apply, user pilih sisi manual |
| PFL lebih tinggi **dan** lebih baru | **tidak ada proposal** (PFL sudah menang) |
| Komik Arsip tidak ada di PFL | proposal `add` |
| PFL belum menyimpan chapter sama sekali | cek waktu dilewati (tidak ada yang dilindungi) |

Aturan yang sama dipakai endpoint dorong chapter v1.5.0 (`POST
/api/sync/arsip/chapter`): apply hanya jika chapter kiriman lebih
tinggi **dan** waktunya lebih baru; selain itu `{ applied: false,
reason: "stale" }`. Ini menutup lubang v1.5.0: push chapter lebih
rendah dengan waktu lebih baru tidak lagi bisa menurunkan chapter PFL.

## Arti kind proposal

- **`add`** — komik Arsip belum ada di PFL. Apply: buat karya baru
  (mediaType `manga`) + link Arsip + progres + cover (best-effort;
  gagal download cover tidak menggagalkan, dilaporkan `coverError`).
- **`update`** — Arsip menang menurut aturan AND. Apply: update
  progres/cover/status sesuai proposal + tulis `progress_history`
  kalau chapter berubah + activity log.
- **`conflict`** — chapter dan waktu berlawanan arah. Apply memakai
  sisi yang dipilih user (`{ side: "arsip" | "pfl" }`); sisi `pfl`
  menandai proposal applied **tanpa mengubah data**.

## Alur tombol refresh

1. Tekan **Refresh dari Arsip** (halaman Sync Arsip, privat saja).
2. API baca katalog Supabase → bangun proposal → jawab
   `{ checked, added, updated, conflicts, failures[] }`.
   `checked` menghitung semua baris katalog yang diperiksa (termasuk
   baris yang di-skip, yang dilaporkan di `failures`).
3. Proposal tampil per judul dengan badge Baru/Update/Konflik +
   diff lama-vs-baru (chapter, cover thumbnail lama vs baru, status).
4. Centang → **Terapkan yang dicentang** (sisi Arsip) / **Tolak yang
   dicentang**, atau per baris Terapkan/Tolak; konflik punya tombol
   **Pakai Arsip** / **Pakai PFL**.
5. Satu proposal pending per `arsip_comic_id`: refresh ulang menimpa
   proposal pending lama untuk komik yang sama — tidak dobel.
   Proposal yang sudah applied/rejected tetap tersimpan sebagai
   riwayat. Apply ulang = no-op (`{ applied: false, error:
   "not pending" }`).

## Cover

- `cover_url` Arsip hanya masuk proposal kalau `cover_path` PFL
  masih null/berbeda. Cover lokal yang sudah ada **tidak pernah**
  diusulkan diganti.
- Download cover **hanya saat Apply**, via helper yang sudah ada
  (allowlist sudah termasuk `*.supabase.co`). Gagal download pada
  update/konflik membiarkan proposal tetap pending (bisa retry);
  pada add, karya tetap dibuat tanpa cover.

## Endpoint (privat saja — mode public 404, tanpa sesi 401)

- `POST /api/sync/arsip/refresh` — tanpa body; jawaban seperti di
  atas. 503 kalau Supabase belum dikonfigurasi; 502 `UPSTREAM_ERROR`
  kalau Supabase gagal.
- `GET /api/sync/arsip/proposals` — pending saja, urut judul.
- `POST /api/sync/arsip/proposals/:id/apply` — body
  `{ side?: "arsip" | "pfl" }` (hanya berarti untuk `conflict`).
- `POST /api/sync/arsip/proposals/:id/reject`.

## Batasan (9 Des 2026)

- Verifikasi live dengan service_role key asli **belum dilakukan** —
  langkah homelab: user menaruh key di `.env` server, restart API,
  buka halaman Sync Arsip, tekan Refresh, cek proposal muncul.
- Halaman Sync Arsip belum dicek visual di browser.
- Katalog dibatasi 1000 baris per query PostgREST (cukup untuk 132
  komik Arsip saat ini); judul duplikat di katalog dilaporkan di
  `failures`, bukan digabung.
