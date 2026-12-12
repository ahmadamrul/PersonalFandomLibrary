# Nano Machine — PFL update spec (untuk Gemini di homelab)

User sudah setuju update ini (10 Des 2026). LYNX tidak bisa mencapai DB PFL homelab
dari VM (curl ke 100.74.101.44:5173 gagal — Tailscale + login), jadi file ini adalah
spesifikasi persis untuk diterapkan di homelab via SSH.

## Fakta terverifikasi (sumber: Nano Mashine Wiki / Fandom + Asura Scans ch. 339–341)

- Cheon Yeo-Woon punya **2 istri** (harem menurut definisi user: MC berakhir dengan
  lebih dari satu pasangan):
  1. **Mun Ku** — istri pertama, nikah karena cinta. Anaknya laki-laki (pewaris).
  2. **Wang Yogun** — istri kedua, putri Wang Jing (salah satu dari 5 pendekar
     terkuat Murim). Nikah karena kondisi energi yin ekstrem di tubuhnya yang
     hanya bisa ditangani Yeo-Woon (novel ch. 326 / manhwa ch. 173).
- **Gumiho berambut emas BUKAN istri** — companion saja. Jangan tambah sebagai
  partner. Banyak fans yang berharap dia jadi istri ketiga, tapi canon: bukan.
- Yeo-Woon sebetulnya pengen monogami (trauma: ayahnya Cheon Yu-Jong punya 7 istri
  yang saling sikut; ibunya Lady Hwa adalah istri ke-7, seorang pelayan), tapi
  ujung-ujungnya tetap nikah 2 kali.
- Kedua istri **saling menerima** (consensual, keduanya setuju) tapi **suka ribut /
  bersaing** — side story manhwa "Two Women" (ch. 339–341, epilog setelah ending
  resmi) isinya "battle of the wifeys": rebutan perhatian dan rebutan gelar
  Istri Pertama. Nuansa komedi, bukan konflik serius.
- Waktu: pernikahan kedua terjadi **pertengahan cerita** (novel ch. 326 / manhwa
  ch. 173), BUKAN di ending.

## Langkah di homelab

1. **Backup dulu**: copy `~/apps/pfl-data` ke folder backup baru bertanggal
   (sudah ada `~/apps/pfl-data-backup-20261209` — jangan timpa, buat yang baru).
2. **Cek work "Nano Machine"** di DB (`~/apps/pfl-data/database/pfl.db`):
   `SELECT id, title FROM works WHERE title LIKE '%Nano Machine%';`
   Kalau belum ada, tambahkan work-nya dulu (manhwa + novel; cek status terbaru
   saat apply, jangan isi asal).
3. **Cek karakter** Cheon Yeo-Woon, Mun Ku, Wang Yogun:
   `SELECT id, name FROM characters WHERE name IN ('Cheon Yeo-Woon','Mun Ku','Wang Yogun');`
   Yang belum ada, tambahkan via `POST /api/characters` (login dulu) atau
   sqlite3 langsung. Role Yeo-Woon = main; Mun Ku & Wang Yogun = main/supporting
   (Mun Ku salah satu Six Swords).
4. **Tambah relasi** di `character_relationships` (directed row, `type='partner'`,
   tidak ada endpoint POST relasi di API — insert via sqlite3):
   - Cheon Yeo-Woon -> Mun Ku, `type='partner'`, description: "Istri pertama, menikah karena cinta"
   - Cheon Yeo-Woon -> Wang Yogun, `type='partner'`, description: "Istri kedua, menikah karena kondisi energi yin di tubuhnya"
   - JANGAN tambah baris partner untuk gumiho.
   - Cek duplikat dulu: jangan insert kalau baris yang sama sudah ada.
5. **Verifikasi**: `GET /api/characters/<id>/relationships` (login) atau tanya PELY
   "istri yeo-woon berapa" — harus jawab 2 (Mun Ku, Wang Yogun).
6. Jangan ubah apa pun di Supabase / Arsip. Jangan commit file ini ke repo PFL.
