-- Aturan upload (19 Des 2026): tanda "sudah dicari, tidak ketemu" per field.
-- Satu baris = satu butir kekurangan yang penambah karya nyatakan sudah
-- dicari dari sumber terverifikasi tapi tidak ketemu, jadi butir itu
-- TIDAK memblokir POST /api/works/:id/complete — TAPI tetap tercatat
-- dan tampil di laporan kelengkapan (daftar accepted), bukan diam-diam
-- hilang. Prinsip "tidak ada yang diam-diam dianggap lengkap" tetap
-- berlaku; yang berubah: ketidaklengkapan yang sudah dicari tidak
-- memblokir penyimpanan.
-- code = kode kekurangan (HANYA kode yang ada di MARKABLE_CODES di
-- lib/completeness.ts: cover-missing, character-no-portrait,
-- character-gallery-short, cast-no-photo, cast-no-filmography,
-- main-cast-no-verified-social). subject_id = id karakter/pemeran yang
-- bersangkutan (NULL untuk butir level karya, mis. cover-missing);
-- subject_name = nama yang tampil di laporan; note = catatan apa yang
-- sudah dicari (mis. "dicari di MDL + TMDB, tidak ketemu").
-- Satu tanda per butir (unik per work, code, subject). Tanda yang
-- butirnya sudah terisi (mis. foto akhirnya ketemu) menjadi basi dan
-- tidak berpengaruh apa-apa — hapus lewat
-- DELETE /api/works/:id/completeness/marks/:markId.
CREATE TABLE work_completeness_marks (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  subject_id TEXT,
  subject_name TEXT,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX work_completeness_marks_work_code_subject_unique
  ON work_completeness_marks(work_id, code, subject_id);
CREATE INDEX work_completeness_marks_work_id_idx
  ON work_completeness_marks(work_id);
