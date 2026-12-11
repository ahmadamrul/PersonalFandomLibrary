-- Personal Fandom Library — Arsip chapter sync ("Arsip Sync" v1.5.0).
--
-- Adds one table behind the chapter-only sync with Arsip Buku Gua
-- (Flutter, offline-first, Drift/SQLite + Supabase cloud sync):
-- - arsip_sync_links: one row per (Arsip comic, PFL work) pair. An
--   Arsip comic id maps to exactly one work, and a work maps to
--   exactly one Arsip comic (both UNIQUE), so a chapter push from
--   Arsip always lands on the same work even if the title it sends
--   changes later.
--
-- PFL talks to NOBODY here: no Supabase code, no Supabase env, no
-- Supabase SDK anywhere in the app. The Arsip Flutter client initiates
-- the sync (push chapter to PFL, pull chapters from PFL) while the
-- phone is on Tailscale; PFL only serves the two small endpoints in
-- routes/arsip-sync.ts and stores the link + reading_progress rows.
-- works.latest_chapter is deliberately NOT touched by the sync — it is
-- the newest chapter a source reports, not personal reading progress.

CREATE TABLE arsip_sync_links (
  id TEXT PRIMARY KEY,
  arsip_comic_id TEXT NOT NULL UNIQUE,
  work_id TEXT NOT NULL UNIQUE REFERENCES works (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX arsip_sync_links_work_id_idx ON arsip_sync_links (work_id);
