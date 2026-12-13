-- v1.8.6: poster lokal + rating multi-sumber untuk kredit
-- filmografi eksternal (person_credits).
-- poster_local_path: path lokal "covers/<file>" hasil unduhan
-- poster MDL/TMDB lewat script apply-person-credits — TIDAK
-- pernah hotlink; NULL = belum ada poster. poster_path lama
-- (path mentah TMDB) tetap ada tapi tidak lagi dipakai tampil.
-- ratings_json: JSON array [{source, value, scale}] — mis.
-- MyDramaList 8.6/10 + TMDB 7.9/10; NULL = belum ada rating.
-- Kedua kolom NULL-able supaya baris lama (termasuk 8 kredit
-- manual Zhang Ruonan) tetap valid; script backfill yang
-- mengisinya (idempoten, memperkaya baris yang sudah ada).
ALTER TABLE person_credits ADD COLUMN poster_local_path TEXT;
ALTER TABLE person_credits ADD COLUMN ratings_json TEXT;
