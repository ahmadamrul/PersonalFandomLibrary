-- v1.8.6: pemeran favorit (pribadi, hanya build private).
-- Kolom baru di persons; 0 = bukan favorit (default, semua baris
-- lama), 1 = favorit. Tidak mengubah data yang sudah ada.
ALTER TABLE persons ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
