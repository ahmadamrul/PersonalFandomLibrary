-- Personal Fandom Library — Rating dari Arsip + data Pemeran (cast) drama, v1.7.0
--
-- 1. Tabel pemeran (cast) drama:
--    - persons: satu baris per aktor. Dikenali TMDB id-nya (tmdb_id,
--      UNIQUE) dan/atau MyDramaList id-nya (mdl_id, UNIQUE) — MDL
--      adalah sumber UTAMA (HTML publik, tanpa key/login), TMDB hanya
--      cadangan opsional. CHECK memastikan minimal satu id terisi.
--      profile_path adalah path relatif "portraits/<file>" (foto
--      diunduh ke storage lokal, seperti cover di covers/) atau NULL.
--    - work_cast: siapa memerankan siapa di karya mana (urutan
--      billing sumber). Satu orang bisa memerankan beberapa karakter
--      di karya yang sama, jadi uniknya (work, person, character).
--    - person_credits: filmografi per orang — maks 20 teratas per
--      orang, urut seperti di sumber (MDL: terbaru dulu; TMDB:
--      popularitas). `source` ('mydramalist' | 'tmdb') +
--      `external_show_id` (id acara di sumber itu). poster_path
--      adalah path poster TMDB ("/abc.jpg"), TIDAK diunduh; untuk
--      kredit MDL poster_path selalu NULL (tidak hotlink gambar MDL).
-- 2. Rating di proposal refresh Arsip: kolom old_rating / new_rating
--    (skala 0–100, sama seperti works.rating) di arsip_sync_proposals.
-- 3. Backfill tautan untuk 8 drama seed — TMDB (ID terverifikasi,
--    lihat cover-fill-11-seed.json) dan MyDramaList (ID terverifikasi
--    dari URL halaman MDL, dicek 10 Des 2026):
--      Sunshine Through the Rain  TMDB 307853 / MDL 760711-solar-rain-today
--      The First Frost            TMDB 250060 / MDL 722171-first-frost
--      Never Ending Summer        TMDB 288603 / MDL 767383-zhui-luo
--      Love For You               TMDB 291392 / MDL 760407-ye-gou-gu-tou
--      Twelve Letters             TMDB 263292 / MDL 754413-hou-hui-you-qi
--      Lighter and Princess       TMDB 134331 / MDL 68429-the-lighter-and-the-princess-gown
--      Falling Into Your Smile    TMDB 95486  / MDL 49241-falling-into-your-smile
--      Eat Run Love               TMDB 255095 / MDL 767813-chi-fan-pao-bu-he-lian-ai
--    entity_type 'work' mengikuti konvensi seed + resolve Pembaruan.
--    INSERT OR IGNORE (id deterministik) supaya aman diulang.
--    external_references tidak punya FK (polymorphic), jadi baris ini
--    aman disisipkan sebelum seed membuat works-nya di DB baru.
--
-- Tidak ada perubahan tabel yang sudah ada selain dua kolom baru di
-- atas; tidak ada data karya yang diubah.

CREATE TABLE persons (
  id TEXT PRIMARY KEY,
  tmdb_id INTEGER UNIQUE,
  mdl_id INTEGER UNIQUE,
  name TEXT NOT NULL,
  profile_path TEXT,
  biography TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (tmdb_id IS NOT NULL OR mdl_id IS NOT NULL)
);
CREATE INDEX persons_tmdb_id_idx ON persons(tmdb_id);
CREATE INDEX persons_mdl_id_idx ON persons(mdl_id);

CREATE TABLE work_cast (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  character_name TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(work_id, person_id, character_name)
);
CREATE INDEX work_cast_work_id_idx ON work_cast(work_id);
CREATE INDEX work_cast_person_id_idx ON work_cast(person_id);

CREATE TABLE person_credits (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_show_id INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  title TEXT NOT NULL,
  character TEXT,
  year INTEGER,
  poster_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(person_id, source, external_show_id)
);
CREATE INDEX person_credits_person_id_idx ON person_credits(person_id);

ALTER TABLE arsip_sync_proposals ADD COLUMN old_rating INTEGER;
ALTER TABLE arsip_sync_proposals ADD COLUMN new_rating INTEGER;

INSERT OR IGNORE INTO external_references (id, entity_type, entity_id, label, url, created_at, updated_at) VALUES
  ('tmdb-sunshine-through-the-rain', 'work', 'sunshine-through-the-rain', 'TMDB', 'https://www.themoviedb.org/tv/307853', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-the-first-frost', 'work', 'the-first-frost', 'TMDB', 'https://www.themoviedb.org/tv/250060', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-never-ending-summer', 'work', 'never-ending-summer', 'TMDB', 'https://www.themoviedb.org/tv/288603', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-love-for-you', 'work', 'love-for-you', 'TMDB', 'https://www.themoviedb.org/tv/291392', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-twelve-letters', 'work', 'twelve-letters', 'TMDB', 'https://www.themoviedb.org/tv/263292', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-lighter-and-princess', 'work', 'lighter-and-princess', 'TMDB', 'https://www.themoviedb.org/tv/134331', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-falling-into-your-smile', 'work', 'falling-into-your-smile', 'TMDB', 'https://www.themoviedb.org/tv/95486', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('tmdb-eat-run-love', 'work', 'eat-run-love', 'TMDB', 'https://www.themoviedb.org/tv/255095', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-sunshine-through-the-rain', 'work', 'sunshine-through-the-rain', 'MyDramaList', 'https://mydramalist.com/760711-solar-rain-today', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-the-first-frost', 'work', 'the-first-frost', 'MyDramaList', 'https://mydramalist.com/722171-first-frost', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-never-ending-summer', 'work', 'never-ending-summer', 'MyDramaList', 'https://mydramalist.com/767383-zhui-luo', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-love-for-you', 'work', 'love-for-you', 'MyDramaList', 'https://mydramalist.com/760407-ye-gou-gu-tou', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-twelve-letters', 'work', 'twelve-letters', 'MyDramaList', 'https://mydramalist.com/754413-hou-hui-you-qi', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-lighter-and-princess', 'work', 'lighter-and-princess', 'MyDramaList', 'https://mydramalist.com/68429-the-lighter-and-the-princess-gown', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-falling-into-your-smile', 'work', 'falling-into-your-smile', 'MyDramaList', 'https://mydramalist.com/49241-falling-into-your-smile', strftime('%s','now') * 1000, strftime('%s','now') * 1000),
  ('mdl-eat-run-love', 'work', 'eat-run-love', 'MyDramaList', 'https://mydramalist.com/767813-chi-fan-pao-bu-he-lian-ai', strftime('%s','now') * 1000, strftime('%s','now') * 1000);
