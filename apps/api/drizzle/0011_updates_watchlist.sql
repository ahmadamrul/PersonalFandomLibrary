-- Personal Fandom Library — update watchlist + proposals ("Pembaruan" v1).
--
-- Adds the two tables behind the auto-update-with-diff-review feature:
-- - watchlist: one row per (work, source) the user wants checked for
--   new chapters/episodes/status. A work can be watched on several
--   sources at once, but only once per source (UNIQUE work_id, source).
-- - update_proposals: one row per detected difference between a source
--   snapshot and the works row. Nothing is ever applied automatically:
--   a proposal sits 'pending' until the user applies or rejects it
--   (POST /api/updates/apply | /reject). status is
--   'pending' | 'applied' | 'rejected'; is_ending marks a status
--   proposal whose new value is 'completed'.
-- - works gains latest_chapter / latest_episode: the newest chapter or
--   episode the source reports (NULL = not known yet, never guessed).
--
-- source is 'mangadex' | 'jikan' | 'anilist'; field is
-- 'latest_chapter' | 'latest_episode' | 'status' | 'total_chapter' |
-- 'total_episode' | 'cover'. Enforced in the app layer (Zod), like
-- ratings, not by a CHECK constraint, so this file and schema.ts stay
-- in sync.

ALTER TABLE works ADD COLUMN latest_chapter INTEGER;
ALTER TABLE works ADD COLUMN latest_episode INTEGER;

CREATE TABLE watchlist (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works (id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  source_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (work_id, source)
);
CREATE INDEX watchlist_work_id_idx ON watchlist (work_id);

CREATE TABLE update_proposals (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works (id) ON DELETE CASCADE,
  watchlist_id TEXT REFERENCES watchlist (id) ON DELETE SET NULL,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  is_ending INTEGER NOT NULL DEFAULT 0,
  detected_at INTEGER NOT NULL,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX update_proposals_work_id_idx ON update_proposals (work_id);
CREATE INDEX update_proposals_status_idx ON update_proposals (status);
CREATE INDEX update_proposals_detected_at_idx ON update_proposals (detected_at);
