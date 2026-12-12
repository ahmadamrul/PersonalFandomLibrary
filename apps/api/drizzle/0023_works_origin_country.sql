-- v1.8.1: negara asal karya, wajib untuk drama & series (validasi di
-- API POST/PATCH /api/works). NULL = belum diisi (karya lama/media
-- lain); bulk-apply klasifikasi mengisi 8 drama seed China dan
-- melaporkan drama/series lain yang belum terisi.
ALTER TABLE works ADD COLUMN origin_country TEXT;
