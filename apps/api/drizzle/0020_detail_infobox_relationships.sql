-- Personal Fandom Library — Detail ala Fandom (infobox + bio +
-- progress halaman +
-- relationship berlabel), v1.7.8
--
-- persons: kolom infobox aktor — birth_date (ISO YYYY-MM-DD, hanya
-- bila terverifikasi), birth_place, nationality, occupation,
-- alt_names (JSON array nama lain). detail_important INTEGER 0/1:
-- 1 = pemeran penting (detail lengkap + nama bisa diklik), 0 =
-- pendukung yang tidak terlalu penting (cukup nama teks biasa,
-- tidak bisa diklik, tidak di-backfill). Backfill migrasi: pemeran
-- utama (work_cast.role = 'main') otomatis penting; pendukung yang
-- perannya besar bisa ditandai manual lewat UI / bulk-apply.
--
-- characters: kolom infobox karakter — birth_date_text (teks bebas:
-- karakter fiksi sering hanya tanggal/bulan, tahun fiksi, atau
-- tidak diketahui), gender, age_text, status (hidup/mati/dll),
-- species (ras/spesies), occupation_title (pekerjaan/gelar).
-- detail_important sama seperti persons. Backfill migrasi: karakter
-- utama (appearance role 'main') DAN ujung relationship partner/
-- family (istri/pacar/selir/keluarga inti MC) otomatis penting —
-- istri MC tidak boleh jadi nama polos hanya karena billing-nya
-- supporting. Karakter kurasi lain ditandai bulk-apply v1.7.8.
--
-- character_relationships: kolom label (subtype terstruktur:
-- wife/husband/concubine/lover/girlfriend/boyfriend/fiancee/fiance/
-- ex/crush_unrequited/affection_unconfirmed/concubine_aspirant/
-- mother/father/sister/brother/cousin/grandchild/grandparent/
-- friend/ally/rival/mentor/other). Label = peran to_id terhadap
-- from_id. Kolom type lama (partner/family/other/...) TETAP ada
-- untuk kompatibilitas PELY/graph; naksir sepihak dan aspirasi
-- selir BUKAN partner. Label lama kosong (NULL) diisi bulk-apply.
-- Tidak ada tabel/kolom lama yang diubah, jadi data lama aman.

ALTER TABLE persons ADD COLUMN birth_date TEXT;
ALTER TABLE persons ADD COLUMN birth_place TEXT;
ALTER TABLE persons ADD COLUMN nationality TEXT;
ALTER TABLE persons ADD COLUMN occupation TEXT;
ALTER TABLE persons ADD COLUMN alt_names TEXT;
ALTER TABLE persons ADD COLUMN detail_important INTEGER NOT NULL DEFAULT 0;

ALTER TABLE characters ADD COLUMN birth_date_text TEXT;
ALTER TABLE characters ADD COLUMN gender TEXT;
ALTER TABLE characters ADD COLUMN age_text TEXT;
ALTER TABLE characters ADD COLUMN status TEXT;
ALTER TABLE characters ADD COLUMN species TEXT;
ALTER TABLE characters ADD COLUMN occupation_title TEXT;
ALTER TABLE characters ADD COLUMN detail_important INTEGER NOT NULL DEFAULT 0;

ALTER TABLE character_relationships ADD COLUMN label TEXT;

UPDATE persons SET detail_important = 1
WHERE id IN (SELECT person_id FROM work_cast WHERE role = 'main');

UPDATE characters SET detail_important = 1
WHERE id IN (SELECT character_id FROM character_appearances WHERE role = 'main')
   OR id IN (SELECT from_id FROM character_relationships WHERE type IN ('partner', 'family'))
   OR id IN (SELECT to_id FROM character_relationships WHERE type IN ('partner', 'family'));

-- Progress buku/novel (v1.7.8): current_page di reading_progress,
-- total_page di works, page di progress_history. NULL = belum
-- diketahui, tidak pernah ditebak.
ALTER TABLE reading_progress ADD COLUMN current_page INTEGER;
ALTER TABLE works ADD COLUMN total_page INTEGER;
ALTER TABLE progress_history ADD COLUMN page INTEGER;
