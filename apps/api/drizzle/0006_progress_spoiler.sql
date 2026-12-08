-- Personal Fandom Library — progress history, goals, spoiler/source metadata.
--
-- - progress_history: append-only snapshot written on every progress
--   update that changes chapter/episode/volume/season/status (see
--   routes/progress.ts). One row per change, newest first when read.
-- - goals: simple weekly/monthly targets (no streaks, no gamification).
--   kind is validated in the app layer (Zod); period is 'week'|'month'.
-- - spoiler_level + source_* columns on wiki_pages, theories and events:
--   nullable source fields; spoiler_level/source_verification get safe
--   NOT NULL defaults so existing rows read as 'none'/'unverified'.
--   Spoiler levels: none | mild | major | full.
--   Source verification: unverified | canon | official | community |
--   personal | speculation. Speculation is never canon.
-- Mirrors apps/api/src/db/schema.ts.

CREATE TABLE progress_history (
  id TEXT PRIMARY KEY,
  progress_id TEXT NOT NULL REFERENCES reading_progress (id) ON DELETE CASCADE,
  chapter INTEGER,
  episode INTEGER,
  volume INTEGER,
  season INTEGER,
  status TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX progress_history_progress_id_idx ON progress_history (progress_id);
CREATE INDEX progress_history_created_at_idx ON progress_history (created_at);

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target_value INTEGER NOT NULL,
  period TEXT NOT NULL DEFAULT 'week',
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX goals_kind_idx ON goals (kind);

ALTER TABLE wiki_pages ADD COLUMN spoiler_level TEXT NOT NULL DEFAULT 'none';
ALTER TABLE wiki_pages ADD COLUMN source_chapter TEXT;
ALTER TABLE wiki_pages ADD COLUMN source_episode TEXT;
ALTER TABLE wiki_pages ADD COLUMN source_url TEXT;
ALTER TABLE wiki_pages ADD COLUMN source_verification TEXT NOT NULL DEFAULT 'unverified';

ALTER TABLE theories ADD COLUMN spoiler_level TEXT NOT NULL DEFAULT 'none';
ALTER TABLE theories ADD COLUMN source_chapter TEXT;
ALTER TABLE theories ADD COLUMN source_episode TEXT;
ALTER TABLE theories ADD COLUMN source_url TEXT;
ALTER TABLE theories ADD COLUMN source_verification TEXT NOT NULL DEFAULT 'unverified';

ALTER TABLE events ADD COLUMN spoiler_level TEXT NOT NULL DEFAULT 'none';
ALTER TABLE events ADD COLUMN source_chapter TEXT;
ALTER TABLE events ADD COLUMN source_episode TEXT;
ALTER TABLE events ADD COLUMN source_url TEXT;
ALTER TABLE events ADD COLUMN source_verification TEXT NOT NULL DEFAULT 'unverified';
