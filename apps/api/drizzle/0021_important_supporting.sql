-- Personal Fandom Library — Pendukung penting tampil penuh, v1.7.9
--
-- Kriteria user: NPC/pemeran pendukung yang SERING MUNCUL dan
-- PENTING (berpengaruh ke cerita) ditampilkan penuh (kartu foto
-- kecil, bisa diklik, halaman detail); yang tidak penting dan tidak
-- berpengaruh cukup nama teks biasa. Migrasi 0020 hanya menandai
-- pemeran utama + karakter main/partner/family. Backfill sekali
-- jalan ini memperluasnya dengan sinyal kepentingan dari data yang
-- ada — TANPA menandai semua pendukung:
--
-- persons (aktor) jadi penting bila:
--   * pemeran pendukung dengan billing teratas (3 teratas per karya
--     menurut order_index — urutan cast MyDramaList, pendukung yang
--     paling sering muncul biasanya di atas), ATAU
--   * muncul sebagai cast di >= 2 karya berbeda (sering muncul).
--   Tamu (guest) tidak dipromosikan dari billing.
--
-- characters jadi penting bila:
--   * ujung relationship apa pun (bukan hanya partner/family —
--     rival/ally/mentor/friend/enemy/crush juga berpengaruh), ATAU
--   * peserta event/timeline, ATAU
--   * muncul (appearance) di >= 2 karya berbeda.
--
-- Ini backfill SEKALI jalan (migrasi): koreksi manual user sesudahnya
-- lewat toggle penting di mode Edit tidak akan ditimpa ulang.

UPDATE persons SET detail_important = 1
WHERE id IN (
  SELECT person_id FROM (
    SELECT person_id,
           ROW_NUMBER() OVER (
             PARTITION BY work_id
             ORDER BY order_index ASC, character_name ASC
           ) AS rn
    FROM work_cast
    WHERE role = 'support'
  )
  WHERE rn <= 3
)
OR id IN (
  SELECT person_id FROM work_cast
  GROUP BY person_id
  HAVING COUNT(DISTINCT work_id) >= 2
);

UPDATE characters SET detail_important = 1
WHERE id IN (SELECT from_id FROM character_relationships)
   OR id IN (SELECT to_id FROM character_relationships)
   OR id IN (SELECT character_id FROM event_participants)
   OR id IN (
     SELECT character_id FROM character_appearances
     GROUP BY character_id
     HAVING COUNT(DISTINCT work_id) >= 2
   );
