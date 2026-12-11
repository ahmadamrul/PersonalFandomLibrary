-- Personal Fandom Library — Media sosial orang, v1.7.4
--
-- Tabel baru person_social_links: tautan media sosial per orang
-- (Instagram, Weibo, Douyin, Xiaohongshu, X, TikTok, YouTube, atau
-- 'other'). Diisi manual lewat UI halaman orang (mode privat) —
-- TIDAK ada fetch otomatis dari sumber mana pun; user yang mengetik
-- dan mencentang "terverifikasi" hanya untuk akun resmi yang sudah
-- dicek (bukan akun fans). Link tampil di halaman orang di kedua
-- mode (read-only di publik), tambah/hapus hanya di privat.
--
-- platform divalidasi di app layer (Zod), bukan CHECK — mengikuti
-- konvensi repo (lihat schema.ts: validasi di app layer, bukan
-- constraint DB). verified INTEGER 0/1 (SQLite tidak punya boolean).
-- Unique (person_id, platform, url): orang yang sama tidak boleh
-- punya link yang sama dua kali di platform yang sama.
-- FK ON DELETE CASCADE: hapus orang -> link ikut terhapus.
-- Tidak ada perubahan pada tabel yang sudah ada; migrasi ini murni
-- tambah tabel + index, jadi data lama tidak tersentuh.

CREATE TABLE person_social_links (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  handle TEXT,
  url TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX person_social_links_person_platform_url_unique
  ON person_social_links(person_id, platform, url);
CREATE INDEX person_social_links_person_id_idx
  ON person_social_links(person_id);
