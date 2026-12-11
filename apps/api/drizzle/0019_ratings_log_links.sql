-- Personal Fandom Library — Multi-sumber rating + Log + kesehatan link, v1.7.6
--
-- Tabel baru work_external_ratings: rating dari sumber luar per karya
-- (TMDB, AniList, Jikan/MAL, MangaDex — otomatis, read-only; Netflix,
-- WeTV, MyDramaList, Webtoon, lainnya — manual, bisa edit/hapus).
-- value REAL dalam skala `scale` (mis. 8.6 dari 10, 92 dari 100);
-- url wajib (tautan sumber, dipakai bukti + cek kesehatan link);
-- manual INTEGER 0/1 (0 = hasil fetch otomatis, 1 = diketik user).
-- Unique (work_id, source, url): satu sumber + satu URL hanya satu
-- baris per karya; fetch otomatis meng-upsert baris yang sama.
-- FK ON DELETE CASCADE: hapus karya -> rating ikut terhapus.
--
-- Tabel baru rating_history: riwayat perubahan nilai rating per karya
-- (personal maupun eksternal). kind 'personal' | 'external'; source
-- NULL untuk rating personal, nama sumber untuk eksternal; old_value /
-- new_value REAL dalam skala `scale` (personal selalu skala 100);
-- new_value NULL = rating dihapus; actor = siapa yang mengubah
-- ('pengguna' untuk edit UI, 'Arsip Refresh' untuk apply refresh,
-- 'fetch' untuk fetch otomatis). Baris HANYA ditulis kalau nilai
-- benar-benar berubah (fetch yang nilainya sama tidak menulis log).
-- Append-only seperti activity_logs (hanya created_at).
--
-- Kolom baru link_health di arsip_sync_proposals: hasil cek kesehatan
-- link (JSON string: { url: { status, reason } } per URL di newLinks)
-- yang dihitung saat Refresh; NULL = belum dicek. Ditampilkan di kartu
-- proposal Sync Arsip. Tidak ada perubahan pada tabel/kolom lain, jadi
-- data lama tidak tersentuh.

CREATE TABLE work_external_ratings (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  value REAL NOT NULL,
  scale REAL NOT NULL,
  url TEXT NOT NULL,
  manual INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (work_id, source, url)
);
CREATE INDEX work_external_ratings_work_id_idx
  ON work_external_ratings(work_id);

CREATE TABLE rating_history (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source TEXT,
  old_value REAL,
  new_value REAL,
  scale REAL,
  actor TEXT NOT NULL DEFAULT 'pengguna',
  created_at INTEGER NOT NULL
);
CREATE INDEX rating_history_work_id_idx ON rating_history(work_id);
CREATE INDEX rating_history_created_at_idx ON rating_history(created_at);

ALTER TABLE arsip_sync_proposals ADD COLUMN link_health TEXT;
