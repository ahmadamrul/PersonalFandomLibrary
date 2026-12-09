-- Personal Fandom Library — Arsip refresh proposals ("Refresh Arsip"
-- v1.6.0).
--
-- Adds one table behind the Supabase-backed Arsip refresh
-- (routes/arsip-sync.ts, POST /api/sync/arsip/refresh): each refresh
-- builds one proposal row per Arsip comic that would add a work or
-- change one — kind 'add' (comic not in PFL), 'update' (Arsip is
-- newer by the AND merge rule: chapter higher AND time newer), or
-- 'conflict' (chapter and time disagree, so no side wins
-- automatically). Nothing is applied by the refresh itself: a
-- proposal only changes data when the user explicitly applies it
-- (POST /api/sync/arsip/proposals/:id/apply), and a re-apply is a
-- no-op. A refresh overwrites only the still-pending proposals for
-- the comics it saw (same arsip_comic_id, status 'pending');
-- applied/rejected rows stay as history.
--
-- One proposal per comic per refresh: the refresh dedupes by
-- arsip_comic_id (a comic is listed once), and work_id is NULL for
-- 'add' proposals until the work is created by applying one.
-- old_* is the PFL side, new_* is the Arsip side. Cover is stored as
-- the Arsip URL (new_cover_url); the file is only downloaded at
-- apply time, via the existing cover helper. works.latest_chapter is
-- never touched by the refresh — it is source data, not progress.

CREATE TABLE arsip_sync_proposals (
  id TEXT PRIMARY KEY,
  arsip_comic_id TEXT NOT NULL,
  work_id TEXT REFERENCES works (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  old_chapter INTEGER,
  new_chapter INTEGER,
  old_cover_path TEXT,
  new_cover_url TEXT,
  old_status TEXT,
  new_status TEXT,
  arsip_updated_at INTEGER,
  pfl_updated_at INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX arsip_sync_proposals_arsip_comic_id_idx ON arsip_sync_proposals (arsip_comic_id);
CREATE INDEX arsip_sync_proposals_status_idx ON arsip_sync_proposals (status);
CREATE INDEX arsip_sync_proposals_work_id_idx ON arsip_sync_proposals (work_id);
