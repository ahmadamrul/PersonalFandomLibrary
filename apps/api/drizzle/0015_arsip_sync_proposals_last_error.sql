-- Personal Fandom Library — Arsip refresh proposals, v1.6.3
-- ("Sync Arsip: modal konfirmasi + loading progress + allowlist cover + error persisten").
--
-- Adds last_error to arsip_sync_proposals: the last apply failure
-- message for a still-pending proposal, so the card can show WHY it
-- failed even after a reload. Before this, the error only lived in
-- the apply result banner, which vanished on reload — the user could
-- no longer see why the 3 cover-only proposals failed (10 Des 2026:
-- God of Martial Arts, Komik Please Don't Die!, Teacher's Efforts).
--
-- Set when an apply fails (single or apply-all), cleared when the
-- proposal is applied or rejected, and a proposal rebuilt by a
-- refresh starts with NULL again.
--
-- No data migration: existing rows keep NULL (unknown = never failed).

ALTER TABLE arsip_sync_proposals ADD COLUMN last_error TEXT;
