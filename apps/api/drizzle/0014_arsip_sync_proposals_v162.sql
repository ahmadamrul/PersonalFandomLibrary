-- Personal Fandom Library — Arsip refresh proposals, v1.6.2 fields
-- ("Sync Arsip: Apply All + data lengkap + proposal cover-only").
--
-- Adds the full-data columns to arsip_sync_proposals (created in
-- 0013): a proposal can now carry the Arsip description, genres and
-- reading links, so applying an 'add' creates a complete work
-- (description + genres + external_references) instead of a bare
-- title. old_* is the PFL side (for the update/conflict diff),
-- new_* is the Arsip side; genres/links are JSON strings
-- (genres: string[], links: { label, url }[]).
--
-- No data migration: existing proposal rows keep NULL in the new
-- columns (unknown = not carried). A refresh overwrites only the
-- still-pending proposals, so the user must press Refresh again
-- after deploying v1.6.2 for the new fields to appear.

ALTER TABLE arsip_sync_proposals ADD COLUMN new_description TEXT;
ALTER TABLE arsip_sync_proposals ADD COLUMN old_description TEXT;
ALTER TABLE arsip_sync_proposals ADD COLUMN new_genres TEXT;
ALTER TABLE arsip_sync_proposals ADD COLUMN old_genres TEXT;
ALTER TABLE arsip_sync_proposals ADD COLUMN new_links TEXT;
ALTER TABLE arsip_sync_proposals ADD COLUMN old_links TEXT;
