# Arsip riset PFL

File-file riset mentah yang sudah tidak pantas di root repo, tapi masih disimpan
sebagai jejak/provenance. **Tidak ada kode yang membaca file-file di sini saat
runtime** — data kanonisnya sudah ada di `apps/api/src/db/` dan di database live.

## Isi

- `socials/` — 8 file riset sosmed per drama (`*-socials.json`): daftar pemeran
  per drama + akun sosmed terverifikasi + catatan `notFound` (platform apa saja
  yang sudah dicek tapi tidak ketemu akun terverifikasinya). Semua tautan
  terverifikasi sudah di-merge ke `apps/api/src/db/person-socials.json`
  (108 orang); yang tersisa unik di file-file ini hanyalah catatan riset
  "tidak ketemu" per pemeran.
- `character-art-research.json` — riset 30 potret karakter (novel/manhwa):
  23 yang ketemu sudah ada di `apps/api/src/db/character-portraits.json`;
  7 sisanya berstatus "tidak ketemu" (Lunia, Iliana, Ar Tune, Eiran, Abad,
  Renacion, Basara).
- `cover-fill-11-seed.json` — seed 11 sampul (3 novel/manhwa + 8 drama) yang
  dipakai mengisi sampul; sampulnya sudah ada di live storage. Kanonis
  `apps/api/src/db/cover-fill.json` berisi 5 karya lain (skema berbeda).

## Yang dihapus (bukan dipindah)

- `cover-8-tmdb.zip` (dulu di root) — duplikat byte-per-byte dari `cover-files/`
  (md5 8/8 file sama persis).
- `cover-files/` (dulu di root) — 8 jpg sampul drama; semuanya sudah ada di live
  storage (`/data/storage/covers`, md5 8/8 cocok). Keduanya tetap ada di histori
  git bila sewaktu-waktu dibutuhkan lagi.
