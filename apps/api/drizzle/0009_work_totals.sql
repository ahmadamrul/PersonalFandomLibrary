-- Personal Fandom Library — total counts on works (progress % support).
--
-- works (and reading_progress) had no "total" anywhere, so WorkDetail
-- could only show an absolute "Chapter N" and no progress percentage
-- could ever be computed. This migration adds four nullable INTEGER
-- columns to works:
-- - total_chapter, total_episode, total_volume, total_season.
--
-- NULL means "total not known yet" — never a guessed number. No existing
-- row is given a value by this migration: the seed leaves them NULL and
-- the user (or an import) fills them in when the real total is known.
-- The API validates them as integers >= 0 or NULL (routes/works.ts) and
-- GET /api/progress/work/:workId derives progressPercent from the first
-- available current/total pair (chapter, then episode, volume, season).
-- reading_progress itself is untouched.

ALTER TABLE works ADD COLUMN total_chapter INTEGER;
ALTER TABLE works ADD COLUMN total_episode INTEGER;
ALTER TABLE works ADD COLUMN total_volume INTEGER;
ALTER TABLE works ADD COLUMN total_season INTEGER;
