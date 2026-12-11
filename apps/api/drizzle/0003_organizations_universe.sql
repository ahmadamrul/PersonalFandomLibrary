-- Personal Fandom Library — Phase 4: link organizations to universes.
-- Phase 1 shipped organizations with only work_id / parent_id; the Story
-- Knowledge API filters organizations by universe, so this adds the
-- nullable universe_id column (same ON DELETE SET NULL convention as
-- locations.universe_id and events.universe_id). Existing rows keep NULL
-- (the seed does not map organizations to universes).
-- Mirrors apps/api/src/db/schema.ts.

ALTER TABLE organizations ADD COLUMN universe_id TEXT REFERENCES universes (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS organizations_universe_id_idx ON organizations (universe_id);
