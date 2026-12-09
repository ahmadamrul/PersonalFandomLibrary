# API Reference

REST API Personal Fandom Library. Base URL: sama-origin `/api` (dev: Vite
proxy ke `http://127.0.0.1:3001`; Docker: nginx proxy). Semua route
didefinisikan di `apps/api/src/routes/` dan didaftarkan oleh
`apps/api/src/routes/index.ts`.

- **123 route di mode privat, 25 route dilayani di mode publik**
  (dihitung dari registrasi `app.get/post/put/patch/delete` di
  `routes/*.ts`, 10 Des 2026 — termasuk 2 registrasi multi-baris, 8
  route Pembaruan baru di `updates.ts`, 2 route resolve/buat-dari-link
  di `updates.ts`, 2 route settings baru di `settings.ts`, 2 route
  sync chapter Arsip baru di `arsip-sync.ts`, 4 route refresh
  Arsip baru di `arsip-sync.ts`, dan 1 route terapkan-semua Arsip
  baru di `arsip-sync.ts`). Mode publik
  mendaftarkan 110 route (tanpa `POST /api/auth/login` dan `POST
/api/auth/logout`), tapi mode-guard (`lib/mode-guard.ts`) hanya
  melayani GET pada prefix publik (`works`, `tags`, `genres`,
  `characters`, `universes`, `locations`, `organizations`, `events`,
  `wiki`, `search`, `graph`, `dashboard`, `covers`) ditambah
  `/api/health` dan `/api/auth/status`; sisanya dijawab 404.
- **Envelope error:** semua error memakai
  `{ error: { code, message } }` dan tidak pernah membocorkan detail
  internal (stack/SQL). Kode umum: `VALIDATION_ERROR` (400),
  `NOT_FOUND` (404), `CONFLICT` (409), `INTERNAL_ERROR` (500).
- **Paginasi:** `?page=&limit=` (default 20, maks 100 — nilai lebih besar
  di-clamp ke 100). Respons list:
  `{ items, total, page, limit, totalPages }`.
  Pengecualian: `GET /api/collections` mengembalikan array polos, dan
  `GET /api/goals` juga mengembalikan array polos (lihat di bawah).
- **ID:** string UUID. **Timestamp:** epoch milidetik (UTC).
- **Validasi:** semua input divalidasi Zod (skema di `packages/shared`).

Contoh respons di bawah ini disingkat; field lengkap mengikuti
`apps/api/src/db/schema.ts` dan `packages/shared/src/index.ts`.

## Health & dashboard

| Endpoint             | Deskripsi                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/health`    | Liveness probe: `{ status: "ok", version, time }`.                                         |
| `GET /api/dashboard` | Hitungan per modul + `recentlyAdded` (karya terbaru; field-nya `mediaType`, bukan `type`). |

## Works (library)

| Endpoint                        | Deskripsi                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/works`                | List karya, paginasi + filter (di bawah).                                    |
| `GET /api/works/:id`            | Detail satu karya.                                                           |
| `GET /api/works/:id/characters` | Karakter karya itu, dikelompokkan per `role` (dari `character_appearances`). |
| `POST /api/works`               | Buat karya (201).                                                            |
| `PATCH /api/works/:id`          | Ubah karya.                                                                  |
| `DELETE /api/works/:id`         | Hapus karya (204).                                                           |
| `POST /api/works/:id/cover`     | Upload cover (multipart, ≤ 10 MB).                                           |
| `GET /api/genres`               | Kosakata genre.                                                              |
| `GET /api/tags`                 | Kosakata tag.                                                                |

Filter `GET /api/works`: `q` (teks), `type` (media type — satu nilai
atau daftar dipisah koma, mis. `?type=manga,manhwa`; nilai yang tidak
dikenal dijawab 400), `status`, `tag`, `genre`, `minRating` (0–100),
`year` (release year), `sort` (`newest` | `oldest` | `title` |
`rating` | `recent` | `updated`).

Respons karya menyertakan `totalChapter`, `totalEpisode`,
`totalVolume`, `totalSeason` (migrasi 0009): total yang diketahui untuk
karya itu, atau `null` bila totalnya belum diketahui — tidak pernah
angka tebakan. Nilai ini juga dipakai `GET /api/progress/work/:workId`
untuk menghitung `progressPercent`.

## Characters

| Endpoint                                               | Deskripsi                                       |
| ------------------------------------------------------ | ----------------------------------------------- |
| `GET /api/characters`                                  | List karakter (paginasi, filter `q`, `workId`). |
| `GET /api/characters/:id`                              | Detail karakter.                                |
| `POST /api/characters`                                 | Buat karakter (201).                            |
| `PATCH /api/characters/:id`                            | Ubah karakter.                                  |
| `DELETE /api/characters/:id`                           | Hapus karakter (204).                           |
| `GET /api/characters/:id/relationships`                | Relasi karakter (dua arah).                     |
| `POST /api/characters/:id/appearances`                 | Tautkan karakter ke karya.                      |
| `DELETE /api/characters/:id/appearances/:appearanceId` | Lepas tautan penampilan (204).                  |

## Story world: universes, locations, organizations, events

Masing-masing modul punya CRUD lengkap (`GET` list + detail, `POST`,
`PATCH`, `DELETE`):

| Modul         | List                     | Detail                       |
| ------------- | ------------------------ | ---------------------------- |
| Universes     | `GET /api/universes`     | `GET /api/universes/:id`     |
| Locations     | `GET /api/locations`     | `GET /api/locations/:id`     |
| Organizations | `GET /api/organizations` | `GET /api/organizations/:id` |
| Events        | `GET /api/events`        | `GET /api/events/:id`        |

Tambahan event:

| Endpoint                                             | Deskripsi                              |
| ---------------------------------------------------- | -------------------------------------- |
| `POST /api/events/:id/participants`                  | Tambah partisipan (karakter) ke event. |
| `DELETE /api/events/:id/participants/:participantId` | Hapus partisipan (204).                |

## Wiki, notes, theories, discussions

CRUD lengkap per modul (`GET` list + detail, `POST`, `PATCH`,
`DELETE`):

| Modul       | List                   | Detail                     |
| ----------- | ---------------------- | -------------------------- |
| Wiki        | `GET /api/wiki`        | `GET /api/wiki/:id`        |
| Notes       | `GET /api/notes`       | `GET /api/notes/:id`       |
| Theories    | `GET /api/theories`    | `GET /api/theories/:id`    |
| Discussions | `GET /api/discussions` | `GET /api/discussions/:id` |

Wiki, teori, dan event mendukung metadata spoiler/sumber (lihat
[DATABASE.md](DATABASE.md)): `spoilerLevel` (`none` | `mild` | `major` |
`full`), `sourceChapter`, `sourceEpisode`, `sourceUrl`,
`sourceVerification` (`unverified` | `canon` | `official` |
`community` | `personal` | `speculation`).

## Tracker: progress, history, goals

### Progress

| Endpoint                         | Deskripsi                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/progress`              | List progress. Filter `workId`, `status`, `sort` (`newest` \| `oldest`).                                                                                                                                                                                                                                   |
| `GET /api/progress/stats`        | Statistik: `totalTracked`, `byStatus` (semua 7 status, termasuk 0), `totalChaptersRead`, `totalEpisodesWatched`, `ratedCount`, `averageRating` (null bila belum ada rating; dibulatkan 1 desimal).                                                                                                         |
| `GET /api/progress/work/:workId` | Progress satu karya. 404 bila karya belum punya baris progress. Menyertakan field turunan `progressPercent` (0–100, 1 desimal): pasangan current/total pertama yang tersedia, urutan chapter → episode → volume → season; `null` bila karya tidak punya total untuk counter yang dilacak, atau totalnya 0. |
| `GET /api/progress/:id`          | Detail satu baris progress.                                                                                                                                                                                                                                                                                |
| `POST /api/progress`             | Buat progress (201). Satu karya hanya boleh punya **satu** baris progress (`work_id` UNIQUE) — POST kedua untuk karya yang sama dijawab 409 `CONFLICT`. `workId` yang tidak dikenal dijawab 404. Menulis snapshot awal ke `progress_history`.                                                              |
| `PATCH /api/progress/:id`        | Ubah progress. `workId` tidak bisa diubah (diabaikan bila dikirim). Bila chapter/episode/volume/season/status berubah, snapshot baru ditulis ke `progress_history`; edit rating/catatan saja tidak menulis history.                                                                                        |
| `DELETE /api/progress/:id`       | Hapus progress (204). History ikut terhapus (FK cascade).                                                                                                                                                                                                                                                  |

Status progress: `planned` | `reading` | `watching` | `completed` |
`paused` | `dropped` | `on_hold`. Rating memakai skala integer
0–100, sama seperti `works.rating`.

### Progress history (baru)

`progress_history` adalah log append-only: satu snapshot setiap kali
posisi/status progress berubah (chapter/episode/volume/season/status).
Ditulis otomatis oleh `POST` (snapshot awal) dan `PATCH` (bila posisi
berubah); tidak ada endpoint tulis manual.

| Endpoint                        | Deskripsi                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/progress/history`     | Semua snapshot, terbaru dulu. Filter `progressId`, `since`, `until` (epoch ms). Dipakai Tracker untuk menghitung capaian goal minggu/bulan ini. |
| `GET /api/progress/:id/history` | Snapshot satu baris progress, terbaru dulu. 404 bila progress tidak ada.                                                                        |

Contoh respons (paginasi standar):

```json
{
  "items": [
    {
      "id": "…",
      "progressId": "…",
      "chapter": 120,
      "episode": null,
      "volume": null,
      "season": null,
      "status": "reading",
      "note": null,
      "createdAt": 1765110000000
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 20,
  "totalPages": 1
}
```

### Goals (baru)

Target sederhana, tanpa streak/gamifikasi. `kind`:
`chapters_per_week` | `episodes_per_week` | `works_per_month` |
`custom`; `period`: `week` | `month` (default `week`); `workId`
opsional (null = goal global — form di Tracker saat ini hanya membuat
goal global, tapi API sudah mendukung `workId`).

| Endpoint                | Deskripsi                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/goals`        | Daftar semua goal, terbaru dulu. **Mengembalikan array polos** (bukan envelope paginasi).                                                |
| `POST /api/goals`       | Buat goal (201). Body `{ kind, targetValue, period?, workId? }`; `targetValue` integer positif. `workId` yang tidak dikenal dijawab 404. |
| `DELETE /api/goals/:id` | Hapus goal (204). Tidak ada PATCH — ubah goal berarti hapus lalu buat baru.                                                              |

Contoh respons `POST /api/goals`:

```json
{
  "id": "…",
  "kind": "chapters_per_week",
  "targetValue": 10,
  "period": "week",
  "workId": null,
  "createdAt": 1765110000000,
  "updatedAt": 1765110000000
}
```

Capaian goal dihitung di sisi web (Tracker) dari
`GET /api/progress/history` — membandingkan posisi terbaru dengan posisi
di awal periode — bukan di API.

## Collections

| Endpoint                   | Deskripsi                                                                |
| -------------------------- | ------------------------------------------------------------------------ |
| `GET /api/collections`     | Daftar koleksi. **Mengembalikan array polos** (bukan envelope paginasi). |
| `GET /api/collections/:id` | Detail koleksi + item-itemnya.                                           |
| `POST /api/collections`    | Buat koleksi (201).                                                      |

Belum ada PATCH/DELETE untuk koleksi.

## Search & graph

| Endpoint                       | Deskripsi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/search?q=…`          | Pencarian global FTS5 atas 10 tipe entitas: `work`, `character`, `wiki`, `note`, `theory`, `universe`, `location`, `organization`, `discussion`, `event`. Tanpa `q` dijawab 400. Filter `type` opsional (satu nilai atau daftar dipisah koma). **Mode publik:** hanya 7 tipe wiki yang boleh dicari (`work`, `character`, `wiki`, `universe`, `location`, `organization`, `event`) — meminta `note`, `theory`, atau `discussion` dijawab 400, dan tanpa `type` hanya 7 tipe itu yang dicari. |
| `GET /api/graph`               | Seluruh graph: semua karakter + relasi.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /api/graph/character/:id` | Subgraph satu karakter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Insights (baru)

### `GET /api/insights`

Temuan kualitas data yang dihitung dari database asli — dipakai seksi
"PELY Insights" di Dashboard dan halaman Health (Data Quality).
Tidak ada aksi perbaikan otomatis di balik temuan ini: sengaja tidak ada
endpoint merge/delete.

Respons: `{ counts, items }` — `counts` berisi jumlah per kategori,
`items` berisi sampai 5 contoh item per kategori, masing-masing
`{ id, label, href }` (tautan ke halaman record terkait; kategori
duplikat memakai `duplicateOf: { id, label }` untuk karya pasangannya).

| Kategori                         | Arti                                                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `worksWithoutCover`              | Karya tanpa `cover_path`. (Pada seed: semua 11 karya.)                                                                                                    |
| `worksMissingDescription`        | Karya dengan deskripsi kosong.                                                                                                                            |
| `worksMissingMetadata`           | Karya tanpa author **dan** tanpa release year.                                                                                                            |
| `charactersWithoutRelationships` | Karakter tanpa baris di `character_relationships` di kedua arah.                                                                                          |
| `unresolvedTheories`             | Teori berstatus `open` atau `unconfirmed`.                                                                                                                |
| `worksWithoutProgress`           | Karya tanpa baris `reading_progress`.                                                                                                                     |
| `potentialDuplicates`            | Karya yang judulnya sama setelah dinormalisasi (huruf kecil + buang semua karakter non-alfanumerik). Jumlah dihitung dari grup duplikat, bukan dari item. |

Contoh respons (disingkat):

```json
{
  "counts": {
    "worksWithoutCover": 11,
    "worksMissingDescription": 0,
    "worksMissingMetadata": 2,
    "charactersWithoutRelationships": 5,
    "unresolvedTheories": 3,
    "worksWithoutProgress": 0,
    "potentialDuplicates": 0
  },
  "items": {
    "worksWithoutCover": [{ "id": "…", "label": "Overgeared", "href": "/library/…" }],
    "potentialDuplicates": []
  }
}
```

## PELY (baru)

Asisten lokal. Dokumentasi lengkap: [docs/PELY.md](PELY.md).

| Endpoint                             | Deskripsi                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/pely/chat`                | Kirim pesan. Body `{ conversationId?, message }` (message 1–4000 karakter). Tanpa `conversationId`, percakapan baru dibuat (judul dari 40 karakter pertama pesan). Respons `{ conversationId, message, intent, pendingConfirmation? }`; `pendingConfirmation` berisi `{ actionId, summary, danger }` bila PELY mengusulkan mutasi. |
| `POST /api/pely/chat/confirm`        | Konfirmasi/batalkan usulan aksi. Body `{ conversationId, actionId, confirmed }`. `true` → aksi dijalankan (`status: "executed"`); `false` → dibatalkan (`status: "cancelled"`, tidak ada perubahan). Aksi yang sudah resolved dijawab 404.                                                                                         |
| `GET /api/pely/conversations`        | Daftar percakapan, terbaru dulu: `{ conversations: [...] }`.                                                                                                                                                                                                                                                                       |
| `GET /api/pely/conversations/:id`    | Satu percakapan + pesannya: `{ conversation, messages }`.                                                                                                                                                                                                                                                                          |
| `DELETE /api/pely/conversations/:id` | Hapus percakapan + pesan (204).                                                                                                                                                                                                                                                                                                    |
| `GET /api/pely/provider`             | Provider aktif: `{ provider: "local", available: true }`.                                                                                                                                                                                                                                                                          |
| `PUT /api/pely/provider`             | Ganti provider. Hanya `"local"` yang diterima; nilai lain → 400.                                                                                                                                                                                                                                                                   |

Contoh respons `POST /api/pely/chat` (dengan usulan mutasi):

```json
{
  "conversationId": "…",
  "message": {
    "id": "…",
    "role": "pely",
    "content": "Oke, aku siapin update-nya: Overgeared ke chapter 120. Konfirmasi dulu ya?",
    "links": [{ "label": "Overgeared", "href": "/library/…" }],
    "intent": "UPDATE_PROGRESS",
    "createdAt": 1765110000000
  },
  "intent": "UPDATE_PROGRESS",
  "pendingConfirmation": {
    "actionId": "…",
    "summary": "Update progress Overgeared ke chapter 120",
    "danger": false
  }
}
```

## Attachments, export / import / backup, activity

| Endpoint                            | Deskripsi                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/attachments`              | List lampiran (filter `entityType`, `entityId`).                                                                                                 |
| `GET /api/attachments/:id`          | Metadata satu lampiran.                                                                                                                          |
| `GET /api/attachments/:id/download` | Unduh file lampiran.                                                                                                                             |
| `POST /api/attachments`             | Upload lampiran (multipart, ≤ 10 MB).                                                                                                            |
| `DELETE /api/attachments/:id`       | Hapus lampiran (204).                                                                                                                            |
| `GET /api/export`                   | Export seluruh library sebagai JSON (unduhan).                                                                                                   |
| `POST /api/import`                  | Import JSON export (idempotent: baris yang sudah ada dilewati, bukan diduplikasi). Hanya metadata lampiran yang dipulihkan, bukan byte file-nya. |
| `POST /api/import/arsip/preview`    | Pratinjau import JSON Arsip: validasi + deteksi duplikat, tidak menulis DB. Detail: [docs/IMPORT.md](IMPORT.md).                                 |
| `POST /api/import/arsip`            | Import item Arsip (per-item, duplikat dilewati, cover di-download).                                                                              |
| `POST /api/import/lookup`           | Cari metadata di Jikan (tanpa key) / TMDB (butuh `TMDB_API_KEY`). Tidak menulis DB.                                                              |
| `POST /api/import/confirm`          | Buat karya dari satu hasil lookup (201; duplikat → 409).                                                                                         |
| `GET /api/covers/:file`             | Sajikan cover lokal dari `STORAGE_ROOT/covers/` (publik, traversal ditolak).                                                                     |
| `GET /api/backup`                   | Snapshot SQLite konsisten (`VACUUM INTO`, aman terhadap WAL).                                                                                    |
| `GET /api/activity`                 | Log aktivitas (read-only, terbaru dulu).                                                                                                         |

## Settings (baru)

Tema aplikasi tersimpan di server (bukan hanya localStorage) supaya sama
di semua device/browser. Disimpan sebagai key `theme` di
`application_settings` (dipakai bersama key `pely_provider`).

| Endpoint            | Deskripsi                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/settings` | Tema tersimpan: `{ theme: "dark" \| "light" }` (default `"dark"` kalau belum pernah diset). Privat: mode public 404, tanpa sesi 401.                  |
| `PUT /api/settings` | Simpan tema: body `{ theme: "dark" \| "light" }` saja (field lain atau nilai lain → 400 `VALIDATION_ERROR`). Privat: mode public 404, tanpa sesi 401. |

Web memakai endpoint ini saat load (tema server menang atas localStorage)
dan saat toggle tema (fire-and-forget); localStorage tetap jadi fallback
kalau server tidak terjangkau atau belum login, dan halaman login tetap
pakai tema lokal.

## Sync chapter Arsip (baru)

Sinkronisasi chapter saja dengan Arsip Buku Gua (Flutter), diinisiasi
dari sisi Arsip saat HP di Tailscale. PFL tidak bicara ke Supabase.
Detail kontrak: [docs/ARSIP_SYNC.md](ARSIP_SYNC.md).

| Endpoint                       | Deskripsi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/sync/arsip/chapter` | Dorong chapter dari Arsip: upsert `reading_progress` (status baru `reading`, kecuali karya `completed` → `completed`; status lama dipertahankan) + tulis `progress_history` kalau chapter berubah + simpan link Arsip↔karya. Cocok karya via `workId`/`slug`, lalu link `arsipComicId`, lalu judul ternormalisasi. Judul tak dikenal → 404 `NO_MATCH` (karya tidak pernah dibuat); push basi → `{ applied: false, reason: "stale" }`; link bentrok → 409. `works.latestChapter` tidak disentuh. Privat: mode public 404, tanpa sesi 401. |
| `GET /api/sync/arsip/chapters` | Tarik semua karya yang punya `reading_progress`, urut judul, beserta `arsipComicId` yang ter-link (atau `null`). Privat: mode public 404, tanpa sesi 401.                                                                                                                                                                                                                                                                                                                                                                                |

## Refresh Arsip dari Supabase (baru v1.6.0, Terapkan Semua + data lengkap v1.6.2)

Tarik katalog Arsip Buku Gua dari Supabase (read-only, service_role
key dari env server) dan bangun satu proposal per judul — tidak ada
data yang berubah sebelum Apply eksplisit. Detail kontrak:
[docs/ARSIP_REFRESH.md](ARSIP_REFRESH.md).

| Endpoint                                    | Deskripsi                                                                                                                                                                                                                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/sync/arsip/refresh`              | Baca katalog Supabase → bangun proposal (pending lama per komik ditimpa). Jawaban `{ checked, added, updated, conflicts, failures[] }`. 503 kalau Supabase belum dikonfigurasi; 502 kalau Supabase gagal. Privat: mode public 404, tanpa sesi 401.                                 |
| `GET /api/sync/arsip/proposals`             | Proposal pending saja, urut judul, beserta diff lama-vs-baru (chapter, cover, status, deskripsi, genre, link). Privat: mode public 404, tanpa sesi 401.                                                                                                                            |
| `POST /api/sync/arsip/proposals/:id/apply`  | Terapkan satu proposal; body `{ side?: "arsip" \| "pfl" }` (hanya berarti untuk `conflict`). Cover gagal di-download pada update/konflik → tetap pending (bisa retry); pada add → karya tetap dibuat + `coverError`. Apply ulang = no-op. Privat: mode public 404, tanpa sesi 401. |
| `POST /api/sync/arsip/proposals/apply-all`  | (v1.6.2) Terapkan semua proposal pending, loop di server. Jawaban `{ applied, failed: [{ id, title, error }], skipped, total }`; konflik dilewati (`skipped`); yang gagal tetap pending. Privat: mode public 404, tanpa sesi 401.                                                  |
| `POST /api/sync/arsip/proposals/:id/reject` | Tolak satu proposal pending. Privat: mode public 404, tanpa sesi 401.                                                                                                                                                                                                              |
