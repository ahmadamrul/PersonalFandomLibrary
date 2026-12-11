-- Personal Fandom Library — character roles for the per-work wiki
-- (round 2, part 5).
--
-- character_appearances.role already exists since 0001_init.sql
-- (nullable TEXT) but was never filled: the seed leaves
-- character_appearances empty and POST /api/characters/:id/appearances
-- accepted any string or NULL. This migration makes the column usable
-- for the per-work wiki (grouping Main / Supporting / NPC):
-- - Backfill one appearance per character from its primary work
--   (characters.work_id), with the role the seed data supports:
--   'main' for the protagonists/leads named below, 'supporting' for
--   the rest. Characters with no primary work get no row (nothing
--   invented). Existing rows for those characters keep their row id;
--   only a missing pair is inserted.
-- - Normalize pre-existing rows: NULL or an out-of-vocabulary role
--   becomes 'supporting' (the 'main' leads are normalized first, so a
--   legacy NULL row for a protagonist does not lose its role).
-- - Index (work_id, role) for the wiki's per-work role grouping.
-- Roles: 'main' | 'supporting' | 'npc'. The vocabulary is enforced in
-- the app layer (Zod enum, default 'supporting'), matching how ratings
-- are validated, so no CHECK rebuild is needed here. Re-running is
-- safe: INSERT OR IGNORE + the UNIQUE (character_id, work_id) pair,
-- and the UPDATEs are idempotent.
-- Main-role basis (from seed-data.json descriptions, no invented roles):
-- - leo-plove: reincarnated hero / protagonist of Legendary Hero.
-- - grid: protagonist player of Overgeared.
-- - eugene-lionhart: explicitly "Protagonis Damn Reincarnation".
-- - zheng-yu / chen-yanzhou: "Pemeran utama cewek/cowok"
--   Sunshine Through the Rain.
-- - wen-yifan / sang-yan: "Pemeran utama cewek/cowok" The First Frost.
-- Every other seeded character is 'supporting' (the safe default);
-- no 'npc' is assigned from the seed because no seed row supports it.

INSERT OR IGNORE INTO character_appearances (id, character_id, work_id, role, created_at)
SELECT
  'seed-appearance-' || c.id,
  c.id,
  c.work_id,
  CASE c.id
    WHEN 'leo-plove' THEN 'main'
    WHEN 'grid' THEN 'main'
    WHEN 'eugene-lionhart' THEN 'main'
    WHEN 'zheng-yu' THEN 'main'
    WHEN 'chen-yanzhou' THEN 'main'
    WHEN 'wen-yifan' THEN 'main'
    WHEN 'sang-yan' THEN 'main'
    ELSE 'supporting'
  END,
  unixepoch('now') * 1000
FROM characters c
WHERE c.work_id IS NOT NULL;

UPDATE character_appearances
SET role = 'main'
WHERE role IS NULL
  AND character_id IN (
    'leo-plove', 'grid', 'eugene-lionhart', 'zheng-yu',
    'chen-yanzhou', 'wen-yifan', 'sang-yan'
  );

UPDATE character_appearances
SET role = 'supporting'
WHERE role IS NULL OR role NOT IN ('main', 'supporting', 'npc');

CREATE INDEX IF NOT EXISTS character_appearances_work_role_idx
  ON character_appearances (work_id, role);
