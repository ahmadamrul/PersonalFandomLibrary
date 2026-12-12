# Database

SQLite + Drizzle ORM. File database: `data/database/pfl.db` (dibuat saat
runtime, **tidak pernah di-commit**). Skema sumber kebenaran:
`apps/api/src/db/schema.ts`; migrasi SQL berversi di
`apps/api/drizzle/`; migrasi diterapkan oleh
`apps/api/src/db/migrate.ts` dan dilacak di tabel `_migrations`.
**Jangan edit migrasi yang sudah diterapkan; tambah migrasi baru.**

## Konvensi

- **Mode:** WAL (`journal_mode = WAL`), `foreign_keys = ON`,
  `busy_timeout = 5000`.
- **ID:** TEXT berisi string UUID (dibuat di app layer dengan
  `randomUUID()`).
- **Timestamp:** INTEGER epoch milidetik (UTC); diisi eksplisit di app
  layer — tidak ada default di DB.
- **Kolom JSON** (`alt_titles`, `alt_names`, `abilities`, `affiliations`,
  `tags`, `detail`) disimpan sebagai TEXT berisi JSON string (Drizzle
  `mode: 'json'`).
- **Rating:** INTEGER 0–100; rentang divalidasi di app layer (Zod),
  bukan CHECK constraint.
- **Driver:** `node:sqlite` bawaan Node via `drizzle-orm/node-sqlite`
  (Drizzle ORM 1.0.0-rc.6 — stable 0.45 tidak punya driver
  `node:sqlite`). Di 1.0 RC, `drizzle()` tidak lagi menerima argumen
  `schema`; driver-nya async meski `node:sqlite` sendiri sinkron.

## Daftar tabel (30)

> Catatan: dokumen lama menyebut 29 tabel; hitungan langsung dari
> `schema.ts` dan migrasi adalah **30** (termasuk `application_settings`
> dari migrasi 0005).

### Inti — karya & kosakata

| Tabel         | Kolom kunci                                                                                                                                                                                                                                                                                                                          | Keterangan                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `work_types`  | `id` (PK), `label`                                                                                                                                                                                                                                                                                                                   | Kosakata tipe media (novel, manga, …). Tanpa timestamp. `works.media_type` adalah TEXT polos (tanpa FK) supaya karya tidak rusak bila kosakata diganti nama. |
| `genres`      | `id`, `name` (UNIQUE), timestamps                                                                                                                                                                                                                                                                                                    | Kosakata genre.                                                                                                                                              |
| `tags`        | `id`, `name` (UNIQUE), timestamps                                                                                                                                                                                                                                                                                                    | Kosakata tag.                                                                                                                                                |
| `works`       | `id`, `title`, `original_title`, `alt_titles` (JSON), `description`, `media_type`, `status`, `release_year`, `author`, `artist`, `studio`, `publisher`, `rating` (0–100), `cover_path`, `total_chapter`, `total_episode`, `total_volume`, `total_season` (total yang diketahui, `null` = belum diketahui — migrasi 0009), timestamps | Karya utama. Indeks `media_type`, `status`.                                                                                                                  |
| `work_tags`   | `id`, `work_id` → works (cascade), `tag_id` → tags (cascade), `created_at`                                                                                                                                                                                                                                                           | Link karya↔tag. UNIQUE (`work_id`, `tag_id`).                                                                                                                |
| `work_genres` | `id`, `work_id` → works (cascade), `genre_id` → genres (cascade), `created_at`                                                                                                                                                                                                                                                       | Link karya↔genre. UNIQUE (`work_id`, `genre_id`).                                                                                                            |

### Karakter & relasi

| Tabel                     | Kolom kunci                                                                                                                                                                                                                     | Keterangan                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `characters`              | `id`, `work_id` → works (SET NULL, opsional — karakter bisa lintas karya), `name`, `alt_names` (JSON), `portrait_path`, `description`, `personality`, `abilities` (JSON), `affiliations` (JSON), `first_appearance`, timestamps | Karakter. Indeks `work_id`, `name`.                                  |
| `character_relationships` | `id`, `from_id` → characters (cascade), `to_id` → characters (cascade), `type` (family \| friend \| enemy \| rival \| mentor \| student \| partner \| other), `description`, timestamps                                         | Relasi antar karakter (satu arah per baris; graph membaca dua arah). |
| `character_appearances`   | `id`, `character_id` → characters (cascade), `work_id` → works (cascade), `role`, `first_appearance`, `created_at`                                                                                                              | Penampilan karakter di karya. UNIQUE (`character_id`, `work_id`).    |

### Dunia cerita

| Tabel                | Kolom kunci                                                                                                                                                                                                                                     | Keterangan                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `universes`          | `id`, `name`, `description`, `work_id` → works (SET NULL), timestamps                                                                                                                                                                           | Universe/semesta.                                              |
| `locations`          | `id`, `name`, `description`, `universe_id` → universes (SET NULL), `parent_id` → locations (SET NULL, hierarki), `work_id` → works (SET NULL), timestamps                                                                                       | Lokasi.                                                        |
| `organizations`      | `id`, `name`, `description`, `universe_id` → universes (SET NULL, sejak 0003), `parent_id` → organizations (SET NULL), `work_id` → works (SET NULL), timestamps                                                                                 | Organisasi.                                                    |
| `events`             | `id`, `universe_id` → universes (SET NULL), `work_id` → works (SET NULL), `title`, `description`, `date_text`, `sort_order`, `importance`, `spoiler_level`, `source_chapter`, `source_episode`, `source_url`, `source_verification`, timestamps | Event timeline. Indeks `universe_id`, `work_id`, `sort_order`. |
| `event_participants` | `id`, `event_id` → events (cascade), `character_id` → characters (cascade), `role`, `created_at`                                                                                                                                                | Partisipan event. UNIQUE (`event_id`, `character_id`).         |

### Knowledge: wiki, catatan, teori, diskusi, koleksi

| Tabel              | Kolom kunci                                                                                                                                                                                                                                         | Keterangan                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `wiki_pages`       | `id`, `work_id` → works (cascade, UNIQUE — maksimal satu halaman wiki per karya; nullable untuk halaman mandiri), `title`, `content_markdown`, `spoiler_level`, `source_chapter`, `source_episode`, `source_url`, `source_verification`, timestamps | Halaman wiki.                                                                                                         |
| `notes`            | `id`, `entity_type`, `entity_id`, `title`, `body_markdown`, `tags` (JSON), timestamps                                                                                                                                                               | Catatan. Pemilik polimorfik (`entity_type` + `entity_id`, tanpa FK — disengaja). Indeks (`entity_type`, `entity_id`). |
| `discussions`      | `id`, `title`, `date_text`, `work_id` → works (SET NULL), `topic`, `content`, `conclusions`, `unresolved`, `source`, timestamps                                                                                                                     | Arsip diskusi.                                                                                                        |
| `theories`         | `id`, `work_id` → works (SET NULL), `title`, `body`, `status` (open \| unconfirmed \| confirmed \| refuted), `evidence`, `counterarguments`, `spoiler_level`, `source_chapter`, `source_episode`, `source_url`, `source_verification`, timestamps   | Teori. Indeks `work_id`, `status`.                                                                                    |
| `collections`      | `id`, `name`, `description`, timestamps                                                                                                                                                                                                             | Koleksi.                                                                                                              |
| `collection_items` | `id`, `collection_id` → collections (cascade), `entity_type`, `entity_id`, `created_at`                                                                                                                                                             | Anggota koleksi (polimorfik, tanpa FK). UNIQUE (`collection_id`, `entity_type`, `entity_id`).                         |

### Tracker

| Tabel              | Kolom kunci                                                                                                                                                                                                                                                                                                                 | Keterangan                                                                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reading_progress` | `id`, `work_id` → works (cascade, **UNIQUE — satu karya satu baris progress aktif**), `status` (planned \| reading \| watching \| completed \| paused \| dropped \| on_hold), `current_chapter`, `current_episode`, `current_volume`, `current_season`, `started_at`, `completed_at`, `rating` (0–100), `notes`, timestamps | Progres baca/tonton. Indeks `status`.                                                                                                                                                        |
| `progress_history` | `id`, `progress_id` → reading_progress (cascade), `chapter`, `episode`, `volume`, `season`, `status`, `note`, `created_at`                                                                                                                                                                                                  | **Append-only.** Satu snapshot per perubahan posisi/status progress (ditulis otomatis oleh POST/PATCH progress; edit rating/catatan saja tidak menulis). Indeks `progress_id`, `created_at`. |
| `goals`            | `id`, `kind` (chapters_per_week \| episodes_per_week \| works_per_month \| custom), `target_value`, `period` (week \| month, default week), `work_id` → works (SET NULL, opsional — null = goal global), timestamps                                                                                                         | Target sederhana, tanpa streak/gamifikasi. Indeks `kind`.                                                                                                                                    |

### File, referensi, log

| Tabel                 | Kolom kunci                                                                                                                | Keterangan                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `attachments`         | `id`, `entity_type`, `entity_id` (polimorfik, tanpa FK), `file_name`, `stored_path`, `mime_type`, `size_bytes`, timestamps | Metadata lampiran; byte file ada di `data/storage/`, bukan di DB.                          |
| `external_references` | `id`, `entity_type`, `entity_id` (polimorfik, tanpa FK), `label`, `url`, timestamps                                        | Tautan eksternal per entitas.                                                              |
| `activity_logs`       | `id`, `action`, `entity_type`, `entity_id`, `detail` (JSON), `created_at`                                                  | **Append-only** (tanpa `updated_at`). Jejak aktivitas; termasuk aksi PELY yang dieksekusi. |

### PELY & settings

| Tabel                  | Kolom kunci                                                                                                                                                             | Keterangan                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `pely_conversations`   | `id`, `title`, timestamps                                                                                                                                               | Percakapan PELY.                                                                                         |
| `pely_messages`        | `id`, `conversation_id` → pely_conversations (cascade), `role` (user \| pely), `content`, `links_json` (JSON `{ label, href }[]`), `intent`, `created_at`               | Pesan chat.                                                                                              |
| `pely_action_logs`     | `id`, `conversation_id` → pely_conversations (cascade, nullable), `action`, `summary`, `payload_json` (JSON), `status` (pending \| executed \| cancelled), `created_at` | Audit trail + penyimpanan aksi pending PELY (mutasi dua langkah).                                        |
| `application_settings` | `key` (PK), `value`, `updated_at`                                                                                                                                       | Key/value generik; PELY memakai key `pely_provider` (`local` satu-satunya nilai yang diterima saat ini). |

## Relasi penting

```text
works ──< work_tags >── tags
works ──< work_genres >── genres
works ──< characters (work_id, opsional)
works ──< character_appearances >── characters
characters ──< character_relationships >── characters  (from_id / to_id)
works ──< universes ──< locations (parent_id: hierarki)
universes ──< organizations ──< organizations (parent_id: hierarki)
universes ──< events ──< event_participants >── characters
works ──1 wiki_pages            (work_id UNIQUE)
works ──1 reading_progress      (work_id UNIQUE)
reading_progress ──< progress_history
works ──< goals (work_id opsional; NULL = global)
works/characters/... ──< notes, attachments, external_references
                        (polimorfik: entity_type + entity_id, tanpa FK)
collections ──< collection_items (polimorfik)
pely_conversations ──< pely_messages
pely_conversations ──< pely_action_logs
```

Hapus karya (`ON DELETE CASCADE`) menghapus halaman wiki, progress
(+ history-nya), penampilan karakter, dan link tag/genre-nya; karakter/
universe/lokasi/organisasi/event yang menunjuk karya itu hanya kehilangan
tautannya (`SET NULL`). Hapus percakapan PELY menghapus pesan dan action
log-nya (cascade).

## Migrasi

| Migrasi                                    | Isi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001_init.sql`                            | 23 tabel inti: work_types, genres, tags, works, work_tags, characters, character_relationships, character_appearances, universes, locations, organizations, events, event_participants, wiki_pages, notes, discussions, theories, collections, collection_items, reading_progress, attachments, external_references, activity_logs.                                                                                                                                                                                                                                             |
| `0002_work_genres.sql`                     | Tabel `work_genres` (link karya↔genre; Phase 1 hanya punya genre sebagai kosakata, sehingga filter `?genre=` tidak bisa menyempit per karya).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `0003_organizations_universe.sql`          | Kolom `organizations.universe_id` (nullable, `ON DELETE SET NULL`) + indeks — cerminan `locations.universe_id`. Baris lama tetap NULL (seed tidak memetakan organisasi ke universe).                                                                                                                                                                                                                                                                                                                                                                                            |
| `0004_fts5_search.sql`                     | Virtual table FTS5 `search_fts` + trigger sinkronisasi (lihat di bawah). Bukan entitas Drizzle — tidak ada perubahan di `schema.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `0005_pely.sql`                            | `pely_conversations`, `pely_messages`, `pely_action_logs`, `application_settings`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `0006_progress_spoiler.sql`                | `progress_history`, `goals`, dan kolom `spoiler_level` / `source_chapter` / `source_episode` / `source_url` / `source_verification` di `wiki_pages`, `theories`, `events` (default aman `none`/`unverified` untuk baris lama).                                                                                                                                                                                                                                                                                                                                                  |
| `0007_character_roles.sql`                 | Backfill `character_appearances` dari `characters.work_id`: satu baris per karakter yang punya karya utama, dengan role `main` untuk 7 protagonis seed (leo-plove, grid, eugene-lionhart, zheng-yu, chen-yanzhou, wen-yifan, sang-yan) dan `supporting` untuk sisanya; baris lama yang role-nya NULL/di luar kosakata dinormalisasi ke `supporting`. Kosakata role: `main` \| `supporting` \| `npc` (divalidasi di app layer, default `supporting`). Indeks `(work_id, role)` untuk pengelompokan peran di wiki per karya. Idempotent (`INSERT OR IGNORE` + UPDATE idempotent). |
| `0008_fts5_search_broad.sql`               | FTS5 diperluas dari 5 ke 10 tipe entitas: trio trigger INSERT/UPDATE/DELETE + backfill untuk `universes` (name/description), `locations` (name/description), `organizations` (name/description), `discussions` (title/content), `events` (title/description). Tanpa perubahan di `schema.ts` (`search_fts` bukan entitas Drizzle).                                                                                                                                                                                                                                              |
| `0009_work_totals.sql`                     | Empat kolom nullable INTEGER di `works`: `total_chapter`, `total_episode`, `total_volume`, `total_season`. NULL berarti total belum diketahui — tidak ada baris lama yang diberi nilai. Dipakai `GET /api/progress/work/:workId` untuk menghitung `progressPercent`; `reading_progress` tidak disentuh.                                                                                                                                                                                                                                                                         |
| `0010_character_descriptions_backfill.sql` | Backfill deskripsi (+ `abilities`/`affiliations`) 3 karakter Damn Reincarnation yang seed-nya kosong — Sienna Merdein, Anise Slywood, Kristina Rogeris — dari riset novel terverifikasi (23 Nov 2026, cross-check NovelPantheon 8 Des 2026). Hanya mengisi field yang masih kosong (NULL/`''`/`[]`); edit user tidak pernah ditimpa. `personality`/`first_appearance` tidak diisi karena riset tidak mendukung nilai singkat — kecuali `abilities` Sienna (`"Archmage"`).                                                                                                       |

## Spoiler & sumber (kolom 0006)

- `spoiler_level`: `none` | `mild` | `major` | `full`. Di web,
  konten `major`/`full` default **collapsed** (komponen `SpoilerContent`)
  dan harus dibuka manual.
- `source_verification`: `unverified` | `canon` | `official` |
  `community` | `personal` | `speculation`. Spekulasi tidak pernah
  disajikan sebagai canon; UI web menampilkan status verifikasi secara
  eksplisit (`SpoilerBadge` / `SourceInfo`).
- Nilai-nilai ini divalidasi di app layer (Zod), bukan CHECK constraint.

## Full-text search (FTS5)

- Satu virtual table `search_fts` (tokenizer `unicode61`,
  case-insensitive, Unicode-aware) mengindeks 10 tipe entitas:
  works (title + description), characters (name + description),
  wiki_pages (title + content_markdown), notes (title + body_markdown),
  theories (title + body) — dari migrasi 0004 — ditambah universes,
  locations, organizations (name + description), discussions
  (title + content), dan events (title + description) dari migrasi 0008.
- `entity_type` / `entity_id` berstatus `UNINDEXED`: hanya pengenal,
  bukan yang dicari.
- **Trigger** `AFTER INSERT / UPDATE / DELETE` di tiap tabel sumber
  menjaga indeks tetap sinkron — route API tidak perlu mengingat update
  indeks. Backfill `INSERT ... SELECT` di akhir migrasi mengisi indeks
  untuk baris yang sudah ada sebelum Phase 6.
- Route `/api/search` membaca indeks lewat handle `node:sqlite` mentah
  (`routes/search.ts`), memakai `MATCH`, `snippet()`, dan `bm25()`;
  tidak ada fallback LIKE. Terverifikasi di Node 24.

## WAL & backup

- WAL mode: pembaca tidak memblokir penulis; file database terdiri dari
  `pfl.db` + `pfl.db-wal` + `pfl.db-shm` saat berjalan. Jangan salin
  file `pfl.db` mentah saat server berjalan — pakai endpoint backup.
- Backup konsisten: `GET /api/backup` (`VACUUM INTO`, aman terhadap
  WAL). Selalu backup `data/storage` (cover/lampiran) bersama database —
  DB hanya menyimpan path.
- Export/import JSON: `GET /api/export`, `POST /api/import` (idempotent;
  import hanya memulihkan metadata lampiran, bukan byte file).
  Prosedur lengkap: [docs/backup.md](backup.md).

## Seed data

`apps/api/src/db/seed-data.json` — export situs statis lama, di-parse
ulang. `pnpm db:seed` bersifat idempotent (tidak melakukan apa-apa bila
works sudah ada). Isi seed:

| Data          | Jumlah                                 |
| ------------- | -------------------------------------- |
| Works         | 11                                     |
| Characters    | 30                                     |
| Relationships | 23                                     |
| Universes     | 4                                      |
| Locations     | 4                                      |
| Organizations | 2                                      |
| Events        | 18                                     |
| Progress rows | 11 (reading 2, completed 3, planned 6) |
| Notes         | 6                                      |
| Theories      | 4                                      |
| Discussions   | 8                                      |
| Collections   | 4                                      |

Wiki pages **tidak** di-seed (export lama tidak punya) — wiki mulai
kosong. Semua 11 karya seed tidak punya cover (`cover_path` NULL),
sehingga `GET /api/insights` melaporkan `worksWithoutCover: 11` pada
database hasil seed. Semua 30 karakter seed kini berdeskripsi (30/30):
tiga karakter Damn Reincarnation (Sienna Merdein, Anise Slywood,
Kristina Rogeris) yang dulu kosong sudah terisi di `seed-data.json`,
dan migrasi 0010 mengisi ketiganya di database yang sudah ter-seed
sebelumnya.

## Perintah

```bash
pnpm db:generate   # buat migrasi dari perubahan skema (drizzle-kit)
pnpm db:migrate    # terapkan migrasi yang tertunda
pnpm db:seed       # seed dari apps/api/src/db/seed-data.json
```

API juga menjalankan migrasi otomatis saat startup, jadi database baru
mendapatkan tabelnya sebelum request pertama. `tsc` tidak menyalin
`seed-data.json` ke `dist/`; Dockerfile API menyalinnya di samping
script seed yang sudah dikompilasi supaya
`node apps/api/dist/db/seed.js` bekerja di dalam container. Secara
lokal, selalu seed lewat `pnpm db:seed` (tsx dari source).
