-- 0002: work <-> genre link table (Phase 2 fix).
-- Phase 1 shipped genres as vocabulary only, so the ?genre= filter could
-- not narrow per work and GET /api/genres always reported 0. This table
-- mirrors work_tags and makes genres a real per-work category.
CREATE TABLE IF NOT EXISTS work_genres (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works (id) ON DELETE CASCADE,
  genre_id TEXT NOT NULL REFERENCES genres (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (work_id, genre_id)
);
CREATE INDEX IF NOT EXISTS work_genres_work_id_idx ON work_genres (work_id);
CREATE INDEX IF NOT EXISTS work_genres_genre_id_idx ON work_genres (genre_id);
