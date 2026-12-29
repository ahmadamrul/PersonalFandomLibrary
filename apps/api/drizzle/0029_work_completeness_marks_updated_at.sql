-- v1.8.15 (P1-3/P1-4, 29 Des 2026): kolom updated_at di
-- work_completeness_marks — tanda "sudah dicari, tidak ketemu" kini
-- bisa di-refresh note-nya lewat PATCH resmi (bukan tulis langsung
-- DB), dan kapan refresh itu terjadi tercatat. Baris lama di-backfill
-- dari created_at (belum pernah di-refresh, jadi sama dengan waktu
-- dibuat). Idempoten terhadap rerun sebagian: kolom ditambah sekali,
-- backfill aman diulang.
ALTER TABLE work_completeness_marks ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
UPDATE work_completeness_marks SET updated_at = created_at WHERE updated_at = 0;
