# PFL v1.7.8 — Detail ala Fandom, Relationship Berlabel, Mode Edit, Progress

Tanggal: 12 Des 2026. Status: **build + test + push selesai di VM; belum
di-deploy ke homelab** (deploy + bulk-apply + verifikasi UI live dilakukan
user/Gemini di homelab dengan prompt deploy dari laporan akhir).

## Permintaan user

Isi bio/deskripsi yang kosong dan detail ala Fandom: aktor drama (contoh
Yang Chao Yue "Belum ada biografi"), karakter komik/manhwa + relationship
(wife/concubine/lover dll), tanggal lahir, drama/manhwa diisi detail.

Koreksi scope yang diterapkan:

1. Karakter/pemeran pendukung **yang tidak terlalu penting** tidak perlu
   lengkap — cukup nama teks biasa, tidak bisa diklik. Pendukung yang
   **penting** tetap dilengkapi + bisa diklik. Semua char utama diisi;
   kalau data belum ada, dicari dari sumber valid, tidak dikarang.
2. Foto pemeran kekecilan grid-nya: kartu cast jauh lebih kecil/rapat.
3. Tombol Hapus dan semua aksi ubah/hapus/tambah (termasuk ganti/hapus
   gambar) hanya muncul setelah klik **Edit** — tampilan normal bersih
   seperti web asli (Fandom/MyDramaList), murni membaca. Pengecualian:
   panel Progress boleh update cepat (tracker harian, ringkas).
4. Status/progress karya jelas + bisa di-update dari halaman karya:
   Watching/Reading/Completed/On Hold/Dropped/Planned dengan label
   Indonesia, posisi episode/chapter/halaman sesuai media.

## Kriteria kepentingan (`detail_important`)

Flag `detail_important` (0/1) di `persons` dan `characters`.

- **Penting (detail lengkap + nama bisa diklik + ikut backfill aktor):**
  pemeran utama (`work_cast.role='main'`), karakter utama (appearance
  `main`), dan pendukung yang perannya besar: istri/pacar/selir MC,
  pasangan utama, keluarga inti MC, antagonis/rival utama, pemeran
  pendukung drama peran besar.
- **Tidak terlalu penting (nama polos, tidak bisa diklik, tanpa
  bio/detail, tanpa backfill):** pendukung kecil di luar kriteria di
  atas. Di cast tampil sebagai baris nama (bukan kartu foto), di daftar
  karakter sebagai kartu nama saja, di relationship sebagai nama+label.
- Migrasi 0020 menandai otomatis: persons pemeran utama; characters
  utama ATAU ujung relationship partner/family (istri MC tidak jadi nama
  polos hanya karena billing supporting). Bulk-apply menandai 14 aktor +
  30 karakter riset. Karakter baru manual default penting (checkbox di
  form bisa dimatikan); aktor manual/confirm role main atau eksplisit
  ditandai penting; PATCH person bisa toggle.

## Skema (migrasi 0020, total 20)

- `persons`: `birth_date`, `birth_place`, `nationality`, `occupation`,
  `alt_names`, `detail_important`.
- `characters`: `birth_date_text` (fleksibel), `gender`, `age_text`,
  `status`, `species`, `occupation_title`, `detail_important`.
- `character_relationships`: `label` terstruktur (wife, husband,
  concubine, lover, girlfriend, boyfriend, fiancee, fiance, ex,
  crush_unrequited, affection_unconfirmed, concubine_aspirant, mother,
  father, sister, brother, cousin, grandchild, grandparent, friend,
  ally, rival, mentor, other). Label = peran `to_id` terhadap `from_id`;
  tampilan Indonesia (Istri, Suami, Selir, Kekasih, Pacar, Tunangan,
  Mantan, Naksir sepihak, Suka (belum terkonfirmasi), Bercita-cita jadi
  selir, Ibu, Ayah, Kakak/Adik perempuan/laki-laki, Sepupu, Cucu,
  Kakek/Nenek, Teman, Sekutu, Rival, Mentor, Lainnya). Type lama
  (partner/family/other) dipertahankan dan diturunkan dari label —
  partner hanya wife/husband/concubine/lover/girlfriend/boyfriend/
  fiancee/fiance; naksir sepihak/aspirasi selir/mantan bukan partner.
- Progress buku: `reading_progress.current_page`, `works.total_page`,
  `progress_history.page`.

## UI

- Halaman aktor: infobox (tanggal lahir + umur terhitung, tempat lahir,
  kewarganegaraan, pekerjaan, nama lain) + biografi + sosmed + filmografi.
- Halaman karakter: infobox (gender, tanggal lahir, umur, status,
  ras/spesies, pekerjaan/gelar, afiliasi, kemampuan, pertama muncul) +
  deskripsi + kepribadian; relationship dikelompokkan
  Pasangan/Keluarga/Lainnya dengan badge label Indonesia; target tidak
  penting nama polos.
- Form edit semua field baru; relationship bisa ditambah/edit
  label/hapus (di balik mode Edit, konfirmasi hapus tetap).
- Mode Edit konsisten: karya, karakter, orang/aktor, wiki/teori/
  catatan/diskusi/universe, rating manual, link baca, cast, sosmed,
  lampiran, goal Tracker, pantauan Updates, percakapan PELY. Di luar
  mode Edit tidak ada tombol ubah/hapus/tambah; ada Selesai/Batal.
  Mode publik tetap tanpa edit/hapus sama sekali.
- Cast: pemeran utama/penting kartu foto kecil grid rapat
  (3/4/6/8 kolom); pendukung tidak penting baris nama polos terpisah.
- Panel Progress halaman karya: status per media (drama/anime/series/
  movie = Lagi Ditonton + episode/season; manhwa/manga/komik = Lagi
  Dibaca + chapter/volume; novel/buku = Lagi Dibaca + halaman/volume),
  label Selesai/Ditahan/Di-drop/Rencana, tombol +1 langsung simpan,
  input angka, persen selesai, riwayat termasuk halaman.

## Backfill aktor otomatis

- Parser MDL person page diperluas: Born, Birthplace, Nationality,
  Also Known As, dan Biography dari body halaman (sebelumnya cuma meta
  description). TMDB person: birthday, place_of_birth, biography,
  occupation dari known_for_department+gender.
- `POST /api/persons/backfill` {personId?}: **hanya pemeran
  utama/penting** (personId non-utama → 400), MDL dulu lalu TMDB bila
  key ada dan field masih kosong, hanya field kosong, jeda 700 ms antar
  orang, laporan per orang filled/no-data/failed/skipped + alasan,
  activity log. Tombol per orang di panel edit halaman aktor + panel
  "semua pemeran utama" di admin cast.
- Cast add (confirm/manual) yang sudah ada ikut mengisi field baru,
  hanya yang kosong.
- **Batasan jujur:** MDL pernah 403 Cloudflare dari homelab/VM, dan
  persons hanya menyimpan `mdl_id` tanpa slug — fetch
  `https://mydramalist.com/people/{id}` mengandalkan redirect MDL yang
  belum terverifikasi live. Error dilaporkan jelas per orang, tidak
  gagal diam-diam. Data riset bulk-apply tidak bergantung ke MDL.
  TMDB butuh `TMDB_API_KEY` (belum diatur di homelab).

## Data riset (`apps/api/src/db/detail-backfill.json`)

Bulk-apply idempoten seperti pola person-socials: hanya mengisi field
kosong; deskripsi karakter diganti hanya bila lama <200 karakter dan
baru lebih panjang; deskripsi karya hanya bila lama <180 karakter
(sinopsis seed berisi catatan pribadi user dipertahankan, yang dilewati
dilaporkan sebagai proposal); kepribadian diisi bila lama <15 karakter;
label kosong diisi + type diselaraskan, label terisi berbeda = konflik
dilaporkan tidak ditimpa; relationship baru ditambah, cek dua arah,
arah sebaliknya dilewati. Sumber tercantum per entri di field `source`.
Script homelab: `node apps/api/dist/scripts/apply-detail-backfill.js`
(di dalam container api). Seed fresh DB (`seed-data.json`) juga
diperbarui: 32 relationship berlabel + infobox/kepribadian karakter +
sinopsis karya.

Jumlah data teriset:

- **Aktor: 14** pemeran utama unik 8 drama — semua punya bio Bahasa
  Indonesia (268–400 karakter), tanggal lahir, tempat lahir,
  kewarganegaraan, pekerjaan. Yang Chao Yue 1998-07-31 Dafeng/Yancheng/
  Jiangsu; Dong Sicheng 1997-10-28 Wenzhou; Zhang Ruonan 1996-11-14
  Wenzhou; Bai Jingting 1993-10-15 Huairou/Beijing; Bao Shang En
  2002-05-23 Shenzhen; Daniel Zhou 2002-05-17 Amerika Serikat
  (kewarganegaraan Tiongkok); Song Weilong 1999-03-25 Dalian; Zhang
  Jingyi 1999-07-10 Shaoyang; Zhou Yiran 2000-11-22 Chongqing; Wang
  Yinglu 2000-08-19 Mianyang; Arthur Chen 2000-04-09 Amerika Serikat
  (Tiongkok); Xu Kai 1995-03-05 Shenzhen; Cheng Xiao 1998-07-15
  Nanshan/Shenzhen; Zhuang Dafei 2001-02-28 Shenyang, kewarganegaraan
  "Tiongkok (Makau)".
- **Karakter: 30** (Legendary Hero 15, Overgeared 7, Damn Reincarnation
  4, drama Zheng Yu/Chen Yanzhou/Wen Yifan/Sang Yan) — deskripsi
  diperdalam, kepribadian diisi, infobox gender/status/ras/gelar.
- **Relationship: 32** berlabel — wife 6, crush_unrequited 4,
  affection_unconfirmed 4, ally 3, lover 3, girlfriend 2, boyfriend 2,
  concubine_aspirant 1, cousin 1, fiance 1, brother 1, grandchild 1,
  rival 1, sister 1, friend 1.
  - Grid: 6 istri (Irene, Basara Ella von Saharan, Mercedes, Marie
    Rose, Yura, Jishuka) — Mercedes/Marie Rose gelar istana selir
    kekaisaran tapi tetap dihitung istri sesuai bukti pernikahan.
  - Leo: 2 pacar (Lysinas, Luna Rubinance), 0 istri; Chelsea/Chen Xia/
    Chloe/Elena naksir sepihak; Lunia/Melina/Ar/Eiran suka belum
    terkonfirmasi; Iliana bercita-cita jadi selir; Celia sepupu;
    Renacion cucu.
  - Damn Reincarnation: Eugene–Sienna, Eugene–Anise, Eugene–Kristina
    lover (mutual, terkonfirmasi sumber); Anise–Kristina kakak/adik;
    Sienna–Anise teman; Sienna–Kristina sekutu.
  - Drama: Zheng Yu–Chen Yanzhou dan Wen Yifan–Sang Yan pacar resmi.
- **Karya: 11** sinopsis detail 615–743 karakter (8 drama tanpa spoiler
  ending + 3 manhwa). Di DB live hanya mengganti deskripsi pendek
  (<180): Overgeared, Damn Reincarnation, Never Ending Summer, Love For
  You, Twelve Letters, Lighter and Princess, Falling Into Your Smile,
  Eat Run Love. Deskripsi Legendary Hero (399), Sunshine Through the
  Rain (274), The First Frost (213) dipertahankan; sinopsis risetnya
  jadi proposal di file data.

Tidak ketemu / sengaja dikosongkan (tidak dikarang):

- Umur + tanggal lahir semua 30 karakter: tidak kanon/tidak
  terverifikasi (Wen Yifan hanya disebut lahir pada hari Frost's
  Descent) → kosong.
- Status Lysinas & Luna Rubinance: tidak terkonfirmasi → kosong.
- Renacion Plov: gender/status/ras/gelar tidak terverifikasi → kosong
  (deskripsi + kepribadian + relasi cucu tetap diisi).
- Pendukung tidak terlalu penting (205 baris cast di luar pemeran
  utama, karakter kecil): tidak diriset/dilengkapi sesuai keputusan
  user.

## Ensiklopedia / Wiki

Ensiklopedia/Wiki tidak lagi 0: 11 halaman wiki beneran untuk karya utama (3 manhwa + 8 drama) berisi ringkasan, sinopsis, karakter utama + relationship presisi (istri/pacar/selir/naksir sepihak), dunia/universe & sistem kekuatan manhwa, timeline/event, trivia, dan sumber; spoiler_level major untuk manhwa dan mild untuk drama (sinopsis drama tanpa spoiler ending), source_verification community. Bulk-apply hanya membuat halaman bila karya belum punya wiki — wiki edit user tidak ditimpa. Karya lain tidak dibuatkan template kosong: tab Wiki karya punya tombol Buat draf wiki dari data (di balik mode Edit) yang menyusun draf markdown dari deskripsi, karakter, relationship, cast, dan event yang sudah ada. Dashboard kini menampilkan hitungan Ensiklopedia (Wiki) dari halaman yang benar-benar ada.

Halaman wiki masuk bulk-apply yang sama (`wikiPages` di
`detail-backfill.json`, 11 halaman) dan seed fresh DB. Isi manhwa
paling dalam (Legendary Hero ±21 ribu karakter, Overgeared ±10 ribu,
Damn Reincarnation ±8 ribu) karena karakter/relationship/event-nya
sudah teriset; drama ±2–5 ribu karakter (sinopsis, pemeran utama +
profil aktor, relationship sentral, trivia, sumber).

## PELY

- Relationship dijawab dari label: "istri grid berapa" tetap **6**,
  "istri leo berapa" tetap **0 istri, 2 pacar**; pertanyaan spesifik
  selir/mantan/naksir dijawab dari labelnya termasuk nol yang jujur;
  baris lama tanpa label jatuh ke heuristik deskripsi lama.
- Intent baru bio/tanggal lahir: "tanggal lahir yang chao yue kapan",
  "bio grid" — cari persons (termasuk nama lain) lalu characters, hanya
  field terisi yang disebut.
- Update progress halaman: "update progress <buku> sampai halaman 200".

## Verifikasi (VM, sebelum deploy)

- API: typecheck bersih, **398 test lolos** (31 file), termasuk 16 test
  baru v1.7.8 (bulk-apply isi-kosong/idempoten/konflik label/not-found,
  backfill utama saja + pendukung ditolak + MDL 403 dilaporkan + parser
  MDL facts, relationship CRUD + label Indonesia, progress halaman
  create/patch/persen/riwayat, PELY istri/selir/naksir/bio/tanggal
  lahir).
- Web: typecheck bersih, **231 test lolos** (29 file); test v1.7.8 baru (infobox aktor/karakter,
  label grup + nama polos, daftar karakter pendukung polos, tidak ada
  Hapus sebelum Edit, ProgressPanel drama episode/manhwa chapter/buku
  halaman +1 dan status per media, rating mode baca) + test lama yang
  disesuaikan ke mode Edit/label status baru.
- Build private + public, smoke, dan grep bundle publik: lihat laporan
  akhir (panel privat cast-admin/relationship-admin/person-socials-admin
  dan path backfill tidak boleh bocor ke bundle publik).

## Batasan

- Belum live: deploy homelab, bulk-apply di DB live, backfill aktor
  live, dan cek visual UI (cast kecil, tanpa Hapus sebelum Edit,
  progress drama/manhwa/buku, footer 1.7.8) belum dilakukan dari VM —
  VM tidak bisa akses DB live/Tailscale.
- MDL 403 + slug orang MDL (di atas). TMDB tanpa key tidak tersedia.
- Foto tidak di-hotlink; cast guest/voice actor tidak dimasukkan;
  Supabase/service_role tidak disentuh; `.env` dan
  `docker-compose.override.yml` tidak di-push.
