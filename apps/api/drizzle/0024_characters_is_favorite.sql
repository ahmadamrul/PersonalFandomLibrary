-- v1.8.4: karakter favorit (pribadi, hanya build private).
-- Kolom baru di characters; 0 = bukan favorit (default, semua baris
-- lama), 1 = favorit. Tidak mengubah data yang sudah ada.
ALTER TABLE characters ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
