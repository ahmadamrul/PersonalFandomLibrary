-- Personal Fandom Library — Tambah pemeran manual, v1.7.1
--
-- 1. work_cast.role (TEXT NOT NULL DEFAULT 'support') — peran pemeran
--    menurut sumber/pengetik: 'main' | 'support' | 'guest'. Kolom ini
--    tidak ada di 0016 karena fetch/confirm v1.7.0 memakai order
--    billing sumber saja; entri manual butuh peran yang eksplisit.
-- 2. persons: hapus CHECK (tmdb_id IS NOT NULL OR mdl_id IS NOT NULL)
--    dari 0016. Orang yang ditambah manual tanpa link MDL (upsert by
--    nama) tidak punya id sumber sama sekali, dan CHECK itu akan
--    menolak barisnya. Relaksasi ini TIDAK mengubah alur fetch/
--    confirm v1.7.0 — orang dari sumber tetap membawa id-nya.
--
-- Menghapus CHECK butuh recreate tabel (SQLite tidak punya DROP
-- CONSTRAINT). Recreate dilakukan via temp table DI DALAM transaksi
-- migrator — data dipertahankan: baris persons + work_cast +
-- person_credits disalin dulu, anak dikosongkan supaya DROP tidak
-- memicu cascade, lalu disisipkan kembali. Cara ini terverifikasi
-- (node:sqlite, FK ON): baris utuh, CHECK hilang, FK + UNIQUE tetap
-- ditegakkan. JANGAN ganti urutan ini dengan RENAME — RENAME menulis
-- ulang referensi FK anak ke nama lama dan DROP sesudahnya akan
-- menghapus baris anak.

ALTER TABLE work_cast ADD COLUMN role TEXT NOT NULL DEFAULT 'support';

CREATE TEMP TABLE tmp_persons_0017 AS SELECT * FROM persons;
CREATE TEMP TABLE tmp_work_cast_0017 AS SELECT * FROM work_cast;
CREATE TEMP TABLE tmp_person_credits_0017 AS SELECT * FROM person_credits;
DELETE FROM work_cast;
DELETE FROM person_credits;
DROP TABLE persons;
CREATE TABLE persons (
  id TEXT PRIMARY KEY,
  tmdb_id INTEGER UNIQUE,
  mdl_id INTEGER UNIQUE,
  name TEXT NOT NULL,
  profile_path TEXT,
  biography TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX persons_tmdb_id_idx ON persons(tmdb_id);
CREATE INDEX persons_mdl_id_idx ON persons(mdl_id);
INSERT INTO persons SELECT * FROM tmp_persons_0017;
INSERT INTO work_cast SELECT * FROM tmp_work_cast_0017;
INSERT INTO person_credits SELECT * FROM tmp_person_credits_0017;
DROP TABLE tmp_persons_0017;
DROP TABLE tmp_work_cast_0017;
DROP TABLE tmp_person_credits_0017;
