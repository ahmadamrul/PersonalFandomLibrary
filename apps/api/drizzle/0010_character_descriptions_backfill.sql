-- Personal Fandom Library — backfill descriptions for the three
-- Damn Reincarnation characters the seed left blank.
--
-- Sienna Merdein, Anise Slywood and Kristina Rogeris (all three wives of
-- Eugene Lionhart) shipped with an empty description because the legacy
-- site had no info on them ("Tidak ada info di situs lama…"). Their
-- descriptions are now known from verified novel research (23 Nov 2026,
-- cross-checked against NovelPantheon character pages on 8 Dec 2026).
-- Updating seed-data.json alone would not help databases that were
-- already seeded, so this migration fills the fields in place.
--
-- Idempotency / user edits are never overwritten (same pattern as
-- 0007_character_roles.sql): every UPDATE only touches a row whose
-- field is still empty — description/personality/first_appearance when
-- NULL or '', abilities/affiliations when NULL, '' or the empty JSON
-- array '[]' the seed writes. A user who already filled any of these
-- fields keeps their own text. Re-running changes nothing.
--
-- Only facts from the verified research are used; nothing is invented:
-- - Sienna: archmage jenius keluarga Merdein, party Hamel, "cutie",
--   berbagi mimpi, tetap sendiri ratusan tahun setelah Hamel wafat,
--   kekasih kedua Eugene (Anise yang pertama), ch. 588 menyatakan akan
--   menikahi Eugene dan bersedia menerima Anise dan Kristina.
-- - Anise: Saintess Yuras, "Imitation Incarnation" dari sisa Holy
--   Emperor, stigmata tumbuh seiring mukjizat, sakit diredam alkohol /
--   air suci, kekasih pertama Eugene, menyatakan cinta di hari ulang
--   tahunnya, menyukai Hamel karena merawat luka stigmatanya tanpa
--   nafsu, bunuh diri Holy Calendar 529 di makam Hamel di Gurun Nahama
--   sebagai pemberontakan terhadap Yuras, jiwanya berdiam di Kristina.
-- - Kristina: Saint saat ini, tubuh dari pengorbanan Anise, replika
--   nyaris sempurna hasil kloning 300 tahun, ditinggalkan di biara,
--   diadopsi Kardinal Sergio Rogeris, menyatakan cinta pada Eugene
--   (ch. 310), meninggalkan Yuras bersama Lionhearts, independen dari
--   Paus, satu dari tiga calon istri Eugene.
-- Affiliations follow the same facts (Merdein family / Yuras /
-- Lionhearts; all three were in Hamel's Five Heroes party). No
-- personality, abilities or firstAppearance is filled: the research
-- does not support a short value for those fields, so they stay empty
-- rather than guessed — except Sienna's abilities, "Archmage", which
-- is exactly what the research calls her.

-- Sienna Merdein ----------------------------------------------------------
UPDATE characters
SET description = 'Archmage jenius dari keluarga Merdein dan anggota party Hamel di kehidupan lalu. Hamel pernah menyelamatkannya dan memanggilnya "cutie", dan mereka berbagi mimpi; Sienna jatuh cinta padanya dan tetap sendiri selama ratusan tahun setelah Hamel wafat. Kekasih kedua Eugene Lionhart — Anise Slywood yang pertama — dan di novel ch. 588 ia menyatakan akan menikahi Eugene setelah semuanya selesai, serta bersedia menerima Anise dan Kristina.'
WHERE id = 'sienna-merdein'
  AND (description IS NULL OR description = '');

UPDATE characters
SET abilities = '["Archmage"]'
WHERE id = 'sienna-merdein'
  AND (abilities IS NULL OR abilities = '' OR abilities = '[]');

UPDATE characters
SET affiliations = '["Keluarga Merdein", "Lima Pahlawan"]'
WHERE id = 'sienna-merdein'
  AND (affiliations IS NULL OR affiliations = '' OR affiliations = '[]');

-- Anise Slywood -----------------------------------------------------------
UPDATE characters
SET description = 'Saintess Yuras yang dikenal sebagai "Imitation Incarnation" — senjata suci buatan dari sisa Holy Emperor. Stigmata di tubuhnya tumbuh seiring mukjizat yang ia lakukan, dan rasa sakitnya diredam dengan alkohol dan air suci. Kekasih pertama Eugene Lionhart yang menyatakan cinta di hari ulang tahunnya; ia menyukai Hamel karena Hamel merawat luka stigmatanya tanpa nafsu, dengan tangan kasar yang terasa lembut. Pada Holy Calendar 529 ia bunuh diri di makam Hamel di Gurun Nahama sebagai pemberontakan terhadap Yuras, dan jiwanya kemudian berdiam di dalam Kristina.'
WHERE id = 'anise-slywood'
  AND (description IS NULL OR description = '');

UPDATE characters
SET affiliations = '["Yuras", "Lima Pahlawan"]'
WHERE id = 'anise-slywood'
  AND (affiliations IS NULL OR affiliations = '' OR affiliations = '[]');

-- Kristina Rogeris --------------------------------------------------------
UPDATE characters
SET description = 'Saint Yuras saat ini. Tubuhnya dibuat dari pengorbanan Anise — replika yang nyaris sempurna hasil kloning 300 tahun oleh Yuras — lalu ditinggalkan di biara dan diadopsi oleh Kardinal Sergio Rogeris. Ia menyatakan cinta pada Eugene (novel ch. 310), lalu meninggalkan Yuras bersama Lionhearts dan hidup independen dari Paus. Salah satu dari tiga calon istri Eugene.'
WHERE id = 'kristina-rogeris'
  AND (description IS NULL OR description = '');

UPDATE characters
SET affiliations = '["Lionhearts"]'
WHERE id = 'kristina-rogeris'
  AND (affiliations IS NULL OR affiliations = '' OR affiliations = '[]');
