-- v1.8.1: urutan item koleksi bisa diatur naik/turun dari UI.
-- sort_order di-backfill dari urutan created_at yang selama ini
-- dipakai GET /api/collections/:id, jadi urutan tampil tidak berubah.
ALTER TABLE collection_items ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

UPDATE collection_items
SET sort_order = (
  SELECT COUNT(*)
  FROM collection_items AS earlier
  WHERE earlier.collection_id = collection_items.collection_id
    AND (
      earlier.created_at < collection_items.created_at
      OR (earlier.created_at = collection_items.created_at AND earlier.id < collection_items.id)
    )
);
