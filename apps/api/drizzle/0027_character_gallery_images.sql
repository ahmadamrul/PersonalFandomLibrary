-- v1.8.8: galeri foto karakter — foto tambahan selain portrait
-- utama (tabel characters.portrait_path). Satu baris per foto:
-- image_path = path lokal "portraits/<file>" hasil unduhan dari
-- URL resmi (MDL News / TMDB / Fandom / Namu) lewat script
-- apply-character-galleries — TIDAK pernah hotlink. source_url =
-- URL halaman sumber (bukan URL gambar), caption = deskripsi
-- singkat foto, sort_order = urutan tampil di galeri.
-- Idempoten: script melewati foto yang source_image_url-nya sudah
-- ada untuk karakter itu, jadi rerun tidak duplikat.
CREATE TABLE character_gallery_images (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  image_path TEXT NOT NULL,
  source_url TEXT,
  -- URL gambar asli (dipakai kunci idempoten: foto yang
  -- source_image_url-nya sudah ada untuk karakter itu dilewati;
  -- source_url saja TIDAK cukup karena beberapa foto berbeda bisa
  -- berasal dari halaman sumber yang sama).
  source_image_url TEXT,
  caption TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX character_gallery_images_character_id_idx
  ON character_gallery_images(character_id);
