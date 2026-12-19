# Definition of Done — Personal Fandom Library

Dokumen standar ini menjawab komplain user yang berulang: **"tiap lu nambah
sesuatu, kelarin sampai kelar."** Menambah satu entitas ke PFL tidak selesai
saat barisnya masuk database — selesai saat SEMUA checklist di bawah ini
terpenuhi, atau gap-nya tercatat jujur sebagai "belum lengkap" di audit gap
(§9). Dokumen ini dibuat 13 Des 2026 dari semua komplain user sesi
v1.7.8–v1.8.5 + aturan yang sudah ada di repo (`docs/`, laporan rilis).

Aturan baca dokumen ini:

- **[W]** = wajib. Tanpa ini, penambahan dianggap **belum selesai**.
- **[S]** = sebaiknya / target berikutnya. Boleh tertunda, tapi harus tercatat
  di audit gap.
- **"Tidak ketemu" ≠ "selesai".** Field yang tidak ketemu dari sumber
  terverifikasi dikosongkan dan dicatat sebagai gap — bukan diisi tebakan,
  bukan dianggap beres.
- Aturan umum §1 berlaku untuk SEMUA entitas di bawah ini.

## 0. Ruang lingkup — berlaku umum untuk semua list baru

Dokumen ini **berlaku umum dan mengikat untuk SEMUA penambahan list/entitas
baru di PFL, dari jalur mana pun**:

- **Manual** — user menambah sendiri lewat UI/form PFL.
- **Agent mana pun** — Muse, Codex, Gemini, atau agent lain yang
  mengerjakan penambahan, baik lewat chat, script, maupun bulk-apply.
- **Import / sync** — data yang masuk lewat impor, sync Arsip, maupun
  script penambah data (`apply-*.js`).

Tidak ada jalur yang boleh melewati checklist ini. Sebelum menambah list
baru, baca checklist entitasnya di dokumen ini; setelah menambah, verifikasi
di halaman live (§10: foto tampil? sampul tampil? filmografi terisi? sosial
hidup?). Kalau ada poin yang belum bisa dipenuhi, catat sebagai
"belum lengkap" di audit gap — jangan klaim selesai.

Setiap agent yang diberi tugas penambahan wajib diberi rujukan ke dokumen
ini (`docs/definition-of-done.md`) di dalam brief-nya, dan laporannya wajib
menyatakan checklist mana yang terpenuhi dan mana yang masih gap.

---

## 1. Aturan umum (berlaku untuk semua penambahan)

- **[W] Jangan mengarang.** Nama, angka, tanggal, bio, relasi, dan tautan
  hanya dari sumber terverifikasi (MyDramaList, TMDB, MangaDex, AniList,
  Jikan, MAL, Komiku, Shinigami, NovelUpdates, Naver/Kakao, Wikipedia).
  Kalau tidak ketemu, kosongkan dan laporkan — jangan ditebak, jangan
  diisi dari kemiripan judul.
- **[W] Jangan duplikat.** Cocokkan dulu: by `mdl_id`/`tmdb_id`, lalu nama
  persis / varian nama. Nama yang cocok ke lebih dari satu orang = ambigu →
  tidak diisi. Judul karya duplikat (ternormalisasi) → 409, tidak dibuat
  ganda. Satu karya = satu baris progress, satu halaman wiki.
- **[W] Jangan hotlink.** Semua gambar (foto pemeran, foto karakter, sampul)
  diunduh ke storage homelab (`storage/portraits/`, `storage/covers/`),
  DB hanya menyimpan path relatif. Preview boleh pakai URL sumber; hasil
  akhir yang tersimpan HARUS file lokal.
- **[W] FOTO WAJIB (aturan user, 13 Des 2026).** Foto bukan pelengkap:
  - Foto pemeran/aktor/aktris wajib ada (foto profil resmi).
  - Foto karakter wajib ada (gambar karakter dalam peran / stills resmi).
  - Sampul karya wajib ada.
  - Foto harus tampil benar: kotak/portrait sesuai standar, tidak pecah,
    bukan inisial.
  - Kalau foto dari sumber terverifikasi benar-benar tidak ketemu, entitas
    itu dicatat sebagai **"belum lengkap"** di audit gap — bukan dianggap
    selesai. Jangan pakai foto asal-asalan, fan edit, atau gambar dari
    sumber tak terverifikasi sebagai pengganti.
- **[W] GALERI KARAKTER MINIMAL 3 FOTO, TIDAK ADA MAKSIMAL (aturan
  user, 13 Des 2026).** Setiap karakter wajib punya minimal 3 foto di
  galerinya (foto utama + galeri), dari stills resmi — tidak ada batas
  atas. Karakter dengan galeri <3 foto = belum lengkap, dicatat di
  audit gap.
- **[W] Jangan timpa data yang sudah ada.** Bulk-apply / backfill hanya
  mengisi field kosong. Edit user tidak pernah ditimpa. Foto/sampul yang
  sudah ada tidak ditimpa. Sampul lokal yang sudah ada tidak pernah
  diusulkan diganti.
- **[W] Jangan tambah tamu / voice actor** ke cast PFL. Hanya pemeran
  utama + pendukung penting.
- **[W] Review-gated.** Tidak ada yang diterapkan diam-diam: cast dua
  langkah (preview → simpan yang dipilih), proposal Arsip/Updates hanya
  berubah saat user menekan Terapkan, PELY mutasi dua langkah. Setelah
  riset lore menemukan fakta baru terverifikasi, tanya dulu "mau update ke
  PFL ga?" sebelum update.
- **[W] Private-only untuk data pribadi.** Favorit, rating pribadi, mutasi,
  panel admin (cast, sosmed, portrait, backfill) hanya di build private.
  Build publik read-only wiki; endpoint privat menjawab 404 di publik.
- **[W] Mode Edit.** Semua aksi ubah/hapus/tambah (termasuk ganti/hapus
  gambar) hanya muncul setelah klik Edit; tampilan normal bersih seperti
  web asli, murni membaca. Pengecualian yang sudah disetujui: panel
  Progress boleh update cepat, toggle Favorit tidak digate mode Edit.
- **[W] Bahasa Indonesia.** Semua label UI Bahasa Indonesia, Title Case
  lewat satu helper (Light Novel, Manga, Manhwa, Manhua, Rencana, Lagi
  Dibaca, Selesai, Ditahan, Di-drop, Hidup/Mati).
- **[W] Foto kotak, bukan lingkaran.** Portrait karakter, foto pemeran,
  dan kartu cast tampil kotak/persegi panjang sudut membulat, ukuran
  cukup besar; fallback inisial ukuran sama.
- **[W] Script bulk-apply idempoten.** File data JSON + script apply +
  `--dry-run` + activity log; rerun = 0 applied / semua skipped; yang
  gagal/tidak ketemu dilaporkan, bukan disembunyikan.
- **[W] Link mati dilarang.** Link (baca/sosial) yang mati ditandai +
  alasan, atau dihapus. Link 403/bot-challenge = "tidak bisa dicek",
  bukan "mati". Link buatan user tidak pernah dihapus diam-diam.
- **[W] Total tidak pernah ditebak.** `total_chapter`/`total_episode`/
  `total_volume`/`total_season` = total yang diketahui, atau `null`.

---

## 2. Tambah Karya (work)

### Wajib

- **[W] Tipe media (mandatory, form + API menolak bila kosong/tidak
  dikenal).** Manga = Jepang, Manhwa = Korea, Manhua = Cina — dipisah
  lewat field Tipe media, diklasifikasi per asal judul dari bukti
  terverifikasi (MangaDex `originalLanguage`, AniList `countryOfOrigin`,
  Jikan `type`, Shinigami, Komiku `Tipe:`). Konsensus bukti; konflik /
  link tak dikenal / fetch gagal → daftar manual dengan alasan, tidak
  ditebak. Tipe `webtoon` untuk komik web Inggris/global tanpa asal
  JP/KR/CN yang terverifikasi (contoh: Restart Demon King!, WEBTOON
  Canvas). Jangan hardcode `manga` di jalur masuk mana pun (sync Arsip,
  buat-dari-link).
- **[W] Negara asal (`origin_country`).** Wajib untuk Drama/Series
  (dropdown, form + API menolak tanpa negara). Untuk komik/novel diisi
  dari riset terverifikasi; manga→Jepang, manhwa→Korea Selatan,
  manhua→China; novel/light novel tanpa riset dibiarkan kosong;
  webtoon sengaja kosong. Filter negara harus jalan (Manga+Jepang,
  Manhwa+Korea, Manhua+China tidak boleh 0 padahal datanya ada).
- **[W] Status karya + progress satu sumber kebenaran.** Infobox STATUS
  dan panel Progress tidak boleh berbeda. Progress `planned` + posisi ≥
  total + karya `completed` → `completed`.
- **[W] Sampul karya (foto wajib).** Poster resmi (TMDB w500 / MDL /
  sumber terverifikasi), diunduh ke `storage/covers/`. Karya tanpa
  sampul = belum lengkap.
- **[W] Sinopsis tanpa spoiler ending** (khusus drama; manhwa
  `spoiler_level=major`, drama `mild`). Sinopsis bulk-apply hanya
  mengganti deskripsi lama yang pendek (<180 karakter).
- **[W] Tahun rilis, episode/season atau chapter/volume total (bila
  diketahui), genre, penulis/artis/studio/penerbit bila ada.**
  Episode/season drama wajib terisi bila karyanya drama (contoh:
  Pursuit of Jade 40 episode, 1 season).
- **[W] Cast lengkap.** Pemeran utama (FL + ML wajib ada) dan pendukung
  penting terisi — lihat §4. Karya tanpa cast utama = belum lengkap.
- **[W] Karakter utama terisi** — lihat §3. Karakter utama tanpa
  pemeran = belum lengkap.
- **[W] Rating.** Rating pribadi user bila user menyebutkannya (mis.
  10/10 = 100/100, dicatat apa adanya beserta alasannya). Rating
  eksternal (mis. MDL 9.1) dicatat terpisah, tidak dicampur rating
  pribadi. Rating Arsip 0 = belum dinilai, tidak pernah menimpa
  rating PFL dengan 0.
- **[W] Link baca / referensi eksternal** (MDL/TMDB/Wikipedia/dll)
  bila ada; link mati ditandai + alasan.

### Sebaiknya

- **[S] Halaman Wiki** berisi ringkasan, sinopsis, karakter utama +
  relationship presisi, dunia/sistem kekuatan, timeline/event, trivia,
  sumber. Wiki TIDAK dibuatkan template kosong — karya tanpa wiki
  memakai tombol "Buat draf wiki dari data" di balik mode Edit.
- **[S] Daftar episode untuk drama** (bukan cuma angka progress).
- **[S] "Karya serupa" / rekomendasi** (rekomendasi audit v1.8.4,
  belum dibangun).

---

## 3. Tambah Karakter

### Wajib

- **[W] Harus ada pemerannya (person).** Karakter baru wajib tertaut ke
  orang/pemeran yang memerankannya (cast). Karakter tanpa pemeran =
  belum lengkap. (Komplain user: "tambah karakter = harus ada
  orangnya.")
- **[W] Gambar karakter (foto wajib).** Gambar karakter dalam peran /
  stills resmi, diunduh ke storage, tampil kotak 3:4. Karakter tanpa
  gambar = belum lengkap, dicatat di audit gap. Jangan pakai foto
  profil aktor sebagai gambar karakter tanpa menyebutnya fallback —
  foto aktor dan gambar karakter adalah dua hal berbeda.
- **[W] Infobox karakter:** gender, status (Hidup/Mati), ras/spesies,
  pekerjaan/gelar, afiliasi, kemampuan, pertama muncul. Tanggal
  lahir/umur yang tidak kanon → kosong, tidak dikarang.
- **[W] Deskripsi + kepribadian** terisi (bulk-apply hanya mengisi
  yang kosong; deskripsi diganti hanya bila lama <200 karakter dan
  baru lebih panjang).
- **[W] Relasi berlabel terstruktur** (Istri/Suami/Selir/Kekasih/Pacar/
  Tunangan/Mantan/Naksir sepihak/Suka belum terkonfirmasi/Bercita-cita
  jadi selir/Keluarga/Teman/Sekutu/Rival/Mentor). Naksir sepihak dan
  aspirasi selir TIDAK dihitung pasangan oleh PELY. Relasi menikah
  memakai label `wife`/`husband` (preseden: Grid→Irene `wife`,
  Fan Changyu→Xie Zheng `husband`).
- **[W] Kriteria kepentingan diterapkan:** karakter penting (utama,
  istri/pacar/selir MC, pasangan utama, keluarga inti, antagonis/rival
  utama) tampil penuh + bisa diklik + ikut backfill; pendukung tidak
  penting cukup nama teks biasa, tidak bisa diklik, tanpa bio/detail.
  Koreksi manual user ("Tandai penting"/"Jadikan teks biasa") tidak
  ditimpa backfill otomatis.
- **[W] Ikon love/favorit di detail karakter.** Tombol hati BESAR
  menempel di pojok foto utama, kelihatan langsung tanpa mode Edit,
  sekali klik; hati merah terisi + label "Favorit" = favorit.
  Private-only; di build publik tombol tidak ada sama sekali.

### Sebaiknya

- **[W] Galeri foto karakter MINIMAL 3 FOTO, TIDAK ADA MAKSIMAL
  (aturan user, 13 Des 2026).** Galeri karakter (foto utama + lampiran)
  dengan lightbox; unggah/hapus hanya di mode Edit. Jumlah foto per
  karakter wajib ≥3 (stills resmi); karakter dengan galeri <3 foto =
  belum lengkap, dicatat di audit gap.
- **[S] Rating/relasi lintas karya** tercatat lewat
  `character_appearances` (karakter bisa lintas karya).

---

## 4. Tambah Pemeran / Orang (person)

### Wajib

- **[W] Foto pemeran (foto wajib).** Foto profil resmi (MDL/TMDB),
  diunduh ke `storage/portraits/`. Pemeran tanpa foto = belum lengkap.
  Gagal unduh satu foto tidak menggagalkan pemeran lain; pemeran itu
  disimpan tanpa foto + namanya masuk `photoFailures` beserta alasan.
- **[W] Bio Bahasa Indonesia + infobox:** tanggal lahir (+ umur
  terhitung), tempat lahir, kewarganegaraan, pekerjaan, nama lain.
  Yang belum terverifikasi dikosongkan, tidak dikarang. Pencocokan
  nama persis per varian (by `mdl_id` dulu); nama kembar (mis. Deng Kai
  lahir 1988 vs 1995) dibedakan lewat `mdl_id`.
- **[W] Filmografi LENGKAP (komplain user, 13 Des 2026).** Filmografi
  pemeran harus menampilkan SEMUA film/drama yang dia perankan —
  bukan cuma karya yang ada di library PFL, tapi juga judul eksternal
  dari TMDB/MDL (contoh: Zhang Ruonan menampilkan 8 judul termasuk
  yang tidak ada di PFL, lengkap peran + tahun + badge sumber TMDB).
  - Karya PFL bisa diklik ke halaman karya; judul eksternal tampil
    dengan badge sumber (TMDB/MDL) + link luar.
  - **FL dan ML wajib masuk list filmografi** — pemeran utama tidak
    boleh kelewat/filter keluar dalam kondisi apa pun.
  - Mekanisme harus otomatis: karya baru yang ditambahkan nanti
    otomatis muncul di filmografi pemerannya. Filmografi 0 padahal
    cast-nya ada = BUG, bukan data kosong.
- **[W] Media sosial resmi/terverifikasi SAJA, bukan fans.** Hanya
  akun resmi yang sudah dicek (Instagram, Weibo, Douyin, Xiaohongshu,
  X, TikTok, YouTube, Lainnya); centang terverifikasi hanya untuk akun
  resmi. Yang tidak ketemu/meragukan dilaporkan tidak ditemukan, bukan
  ditebak. **Link sosial mati/fake dilarang** — dicek bukaannya;
  kalau mati (contoh: IG Zhang Miao Yi @kiimoucom yang ternyata
  "page isn't available") dicari gantinya yang resmi, kalau tidak ada
  dihapus. Akun yang terbukti bukan resmi dihapus dari data.
- **[W] `mdl_id` / `tmdb_id` terisi** bila ada (dedupe by id sumber).
  Sejak v1.8.5: Tian Xiwei 28627, Kong Xue'er 40759, Deng Kai 20380,
  Cao Yanning 161188, Zhang Linghe 34991.
- **[W] Ikon love/favorit di detail pemeran + tab Favorit.** Sama
  seperti karakter: hati jelas di detail pemeran (tanpa mode Edit),
  filter "Favorit" di daftar pemeran, dan tab khusus **Aktris Favorit**
  (dan Aktor Favorit) supaya user langsung melihat aktris favoritnya
  tanpa filter manual. Private-only.

### Sebaiknya

- **[S] Halaman pemeran bisa ditemukan lewat pencarian.** (Rekomendasi
  audit v1.8.4: search belum punya tipe `person` — belum dibangun.)
- **[S] Galeri foto pemeran** (foto utama + lampiran) dengan lightbox.

---

## 5. Tambah Cast / Relasi

- **[W] Cast dua langkah** (preview → simpan yang dipilih), tidak ada
  yang diterapkan diam-diam. Preview menampilkan foto, nama aktor,
  nama karakter, peran Utama/Pendukung/Tamu, dan judul drama yang
  cocok supaya user memverifikasi sebelum menyimpan.
- **[W] Sumber utama MyDramaList, TMDB cadangan** (hanya bila
  `TMDB_API_KEY` ada). URL drama MDL wajib pakai slug
  (`mydramalist.com/{id}-{slug}`).
- **[W] Peran cast:** `main` | `support` | `guest`, default
  `support`; unik per (karya, orang, karakter).
- **[W] Cast manual** (bila fetch diblokir): nama aktor + nama
  karakter + peran + foto opsional + link MDL orang + filmografi
  opsional; duplikat ditolak 409; foto gagal = simpan tanpa foto +
  `photoFailed`.
- **[W] Relasi satu arah per baris**, label terstruktur (lihat §3);
  bulk-apply relasi hanya mengisi label kosong, konflik dilaporkan
  tidak ditimpa; cek dua arah.
- **[W] Jangan tambah tamu / voice actor.**

---

## 6. Wiki / Ensiklopedia

- **[W] Satu halaman wiki per karya** (`work_id` UNIQUE). Tidak ada
  template kosong; draf dibuat dari data yang sudah ada (tombol di
  balik mode Edit).
- **[W] Spoiler + verifikasi sumber eksplisit.** `spoiler_level`
  (`none`/`mild`/`major`/`full`; `major`/`full` default collapsed) dan
  `source_verification` (`canon`/`official`/`community`/`personal`/
  `speculation`/`unverified`). Spekulasi tidak pernah disajikan
  sebagai canon. Sinopsis drama tanpa spoiler ending.
- **[W] Spoiler BOLEH, asal berlabel dan klik-untuk-buka (aturan user,
  13 Des 2026).** Konten spoiler (plot twist, ending, kematian karakter,
  identitas rahasia, dll) boleh ditulis sedetail mungkin di wiki — ASAL
  disembunyikan di balik label/tombol "Spoiler" yang harus diklik untuk
  membuka isinya (collapsed secara default, tidak langsung kelihatan).
  Setiap blok spoiler wajib punya label level-nya (mis. "Spoiler — Ending",
  "Spoiler Besar"). Sinopsis di halaman Ringkasan tetap tanpa spoiler
  ending; spoiler hanya di bagian wiki/detail yang sudah diberi label.
- **[W] Kartu wiki ber-thumbnail cover** di kanan kartu, sebaris teks;
  halaman wiki punya infobox detail + Galeri (cover, portrait
  karakter penting, foto cast penting, lampiran) + Volume hanya bila
  datanya memang ada.
- **[W] Label `Tipe:` wiki Title Case** (Manhwa, Manhua, Webtoon, …).

---

## 7. Progress / Tracker

- **[W] Satu karya = satu baris progress** (POST kedua → 409).
  History append-only: snapshot tiap perubahan posisi/status; edit
  rating/catatan saja tidak menulis history.
- **[W] Status + progress satu sumber kebenaran** (lihat §2).
  Panel Progress sinkron saat data ter-load; tombol nonaktif saat
  pending; status hanya dikirim bila dropdown diubah.
- **[W] Aturan kunci saat Selesai (komplain user, 13 Des 2026).**
  Saat status = Selesai: Episode otomatis terisi episode terakhir
  dan Season terisi season terakhir (dari total karya, bila ada),
  lalu input Episode/Season + tombol +1 dikunci — tidak bisa diubah
  selama Selesai. Label kontradiktif ("Selesai" + "Belum mulai"
  bersamaan) dilarang.
  - **Pengecualian:** begitu user mengubah status dari Selesai ke
    Lagi Ditonton/Lagi Dibaca, Ditahan, atau Di-drop, kunci lepas
    dan input bisa diubah lagi (nilai terakhir tampil sebagai titik
    awal). Balik ke Selesai → kunci lagi + isi otomatis.
  - Total episode/season tidak diketahui → jangan mengarang angka;
    kosongkan dengan penjelasan, tapi input tetap terkunci saat
    Selesai.
- **[W] Dasbor ringkas (komplain user, 13 Des 2026).** Seksi "Lanjut
  Baca/Tonton" maksimal 2 karya + tautan "Lihat semua →" ke List
  Saya. Setelah itu seksi yang sedang ditonton/dibaca (tanpa duplikat
  2 di atas); kalau tidak ada yang sedang berjalan, tampilkan Rencana
  Berikutnya dengan tombol "Mulai Baca"/"Mulai Tonton" yang mengubah
  status jadi Lagi Dibaca/Lagi Ditonton.
- **[S] Tombol "Sinkronkan" dasbor harus jalan** (diketahui rusak
  sejak v1.8.4): klik = cek live langsung, dasbor menampilkan apa
  yang sudah dicek.

---

## 8. Koleksi / Rating / Link

- **[W] Koleksi:** CRUD koleksi + item di mode Edit (tambah lewat
  pencarian, hapus, urutan naik/turun persisten); duplikat 409;
  kartu koleksi kolase thumbnail; publik tanpa koleksi/kontrol CRUD.
  Entity terhapus tampil jujur "(sudah dihapus)" tanpa link salah.
- **[W] Rating:** skala 0–100 integer; personal vs eksternal dipisah;
  rating eksternal read-only (TMDB/AniList/Jikan-MAL/MangaDex),
  rating manual editable (Netflix/WeTV/MDL/Webtoon); log rating hanya
  saat nilai berubah; rating Arsip 0 = belum dinilai.
- **[W] Link baca:** link Arsip tersinkron jadi external_references
  sebagai proposal tanpa menimpa/menghapus link PFL; link mati
  ditandai + alasan; 403/bot-challenge = tidak bisa dicek.
- **[W] Hapus tombol Edit redundan (komplain user, 13 Des 2026).**
  Tombol Edit di bawah Sinopsis halaman karya dihapus — Edit utama
  sudah ada di atas dekat Pantau. Tidak boleh ada dua tombol Edit
  dengan fungsi sama di satu halaman.

---

## 9. Audit gap — yang belum memenuhi checklist ini

Audit dari data lokal repo (seed 11 karya / 30 karakter — subset, BUKAN
137 karya DB live) + laporan v1.7.8–v1.8.5, 13 Des 2026. Data lokal
tertinggal dari DB live di beberapa titik (mis. `person-photos`
sudah di-apply live di v1.8.5); angka di bawah adalah apa yang
terlihat dari file lokal — verifikasi akhir tetap dari DB live/dump.

### Prioritas 1 — paling terlihat user

| # | Gap | Detail |
|---|---|---|
| 1 | **Filmografi pemeran Pursuit of Jade kosong di file lokal** | 5 pemeran (Zhang Linghe, Tian Xiwei, Kong Xue'er, Deng Kai, Cao Yanning) tidak ada di `person-socials.json`; filmografi mereka di halaman orang menampilkan 0 (kasus Tian Xiwei) — padahal cast Pursuit of Jade ada. Akar masalah + perbaikan ada di v1.8.6 (in progress). |
| 2 | **Media sosial 5 pemeran Pursuit of Jade = 0** | Tidak ada satu pun tautan sosial tercatat untuk kelimanya di file lokal. Isi dari sumber resmi/terverifikasi (v1.8.6 in progress). |
| 3 | **IG Zhang Miao Yi @kiimoucom mati** | Link di PFL mengarah ke halaman Instagram "Sorry, this page isn't available" — link mati/fake. Cari ganti resmi atau hapus (v1.8.6 in progress). |
| 4 | **7 karakter tanpa gambar** | Lunia El Lunda, Iliana Raden, Ar Tune, Eiran Ersar, Abad Lewellin, Renacion Plov, Basara Ella von Saharan — tanpa art resmi terverifikasi; tetap inisial. Bukan dianggap selesai: tercatat "belum lengkap". |
| 5 | **6 judul komik belum terklasifikasi** | Yarikon de Ita Game no Sekai ni, Watashi wa Juu-yon-sai no Shoujo ni Natte...; Tsuki no Joou to Hanabira no Musume; Taida na Akujo de wa Arimasen node, Watashi wa Tada no Zangyaku Kizoku desu; Suterare Ouji no Eiyuutan; The Yellow-haired Villain in the Exorcist World Is Actually Me; Dominating the Wasteland, Becoming the God of Chaos. Butuh cek link baca/cover di Arsip. |
| 6 | **Gambar 5 karakter Pursuit of Jade kosong** | Fan Changyu, Xie Zheng, Yu Qianqian, Qi Min, Fan Changning tampil inisial (FC/XZ/QM/YQ) di seksi Pemeran — foto aktor ada, gambar karakternya belum ada (v1.8.6 in progress: cari stills resmi). |

### Prioritas 2 — data tidak lengkap

| # | Gap | Detail |
|---|---|---|
| 7 | **3 pemeran Pursuit of Jade minim data** | Kong Xue'er, Deng Kai, Cao Yanning tanpa bio/tanggal lahir/tempat lahir/kewarganegaraan di `work-additions.json` (hanya occupation + alias). Tanggal lahir ketiganya sudah terverifikasi saat riset v1.8.5 tapi belum dimasukkan — masukkan lewat detail-backfill/work-additions. |
| 8 | **64/94 pemeran tanpa satu pun sosial terverifikasi** | Dari 141 tautan sosial (94 orang): 65 terverifikasi, 76 belum terverifikasi; 68/94 tanpa Instagram; 69/94 hanya punya 1 tautan. |
| 9 | **Tanggal lahir/umur karakter: 0/30 terisi** | Di `detail-backfill.json`, `birthDateText` dan `ageText` kosong untuk semua 30 karakter (sengaja: tidak kanon — tapi tetap tercatat sebagai gap, bukan dianggap selesai). |
| 10 | **Rating pribadi kosong di 9/11 karya seed** | Hanya 2 karya seed ber-rating (Sunshine Through the Rain, The First Frost). |
| 11 | **Renacion Plov karakter paling kosong** | Tanpa occupationTitle, species, status, gender, dan tanpa portrait. |
| 12 | **Fan Changning tanpa `personality`** | Satu-satunya field kosong di 5 karakter Pursuit of Jade. |
| 13 | **7/11 karya seed tanpa externalLinks; 7/11 tanpa author** | Semua 7 drama seed tanpa author; Overgeared, Never Ending Summer, Love For You, Twelve Letters, Lighter and Princess, Falling Into Your Smile, Eat Run Love tanpa externalLinks. |

### v1.8.7 (13 Des 2026) — gap baru dari 4 drama China

| # | Gap | Detail |
|---|---|---|
| 14 | **Gambar 28 karakter baru kosong** | Semua karakter Sweet Games, The Early Spring, A Journey to Love, The Double (28 karakter) tanpa gambar karakter — stills resmi tidak ketemu dari sumber terverifikasi (halaman backdrops TMDB The Double tidak menampilkan stills yang bisa dipetakan ke karakter). Foto aktor ada; gambar karakter dicatat "belum lengkap", bukan memakai foto aktor sebagai pengganti. |
| 15 | **Sosmed 15 pendukung baru = 0** | Leng Ji Yuan, Tan Xiao Fan, Jin Zi Xuan, Chen Kang, Hu Bao Sen, Liu Xiao Bei, Qi Tian Qing, Zhang Ye Zi, Cristy Guo, Peng Yang, Alen Fang, He Lan Dou, Chang Hua Sen, Chen You Wei, Chen Xinhai — tidak ketemu sosmed terverifikasi, dikosongkan. Sun Qian juga kosong (IG konflik, Weibo lama belum pasti aktif). Douyin/Xiaohongshu Wu Jinyan + Wang Xingyue kosong (hanya nama tampil terverifikasi, tanpa user ID sehingga URL tidak bisa dibuat). |
| 16 | **mdlId 3 pemeran The Early Spring kosong** | Liu Xiao Bei, Qi Tian Qing, Zhang Ye Zi tanpa mdlId; tanggal lahir Qi Tian Qing (26 Jan 2000) tidak dimasukkan karena tahunnya belum pasti. |
| 17 | **Sutradara/penulis Sweet Games kosong** | Konflik antar sumber — sengaja tidak dimasukkan. Skema `works` juga tidak punya kolom sutradara/penulis (hanya author/artist/studio/publisher). |
| 18 | **Link MDL A Journey to Love tanpa slug** | Halaman MDL mengembalikan 500 saat verifikasi, jadi slug tidak terkonfirmasi — link memakai ID polos `mydramalist.com/731967`. |

### v1.8.8 (13 Des 2026) — gap baru + koreksi

| # | Gap | Detail |
|---|---|---|
| 19 | **Galeri karakter belum lengkap** | Yu Qianqian 2 foto (kurang 1), Fan Changning 1 foto (kurang 2 — tidak ketemu still tambahan dari sumber yang dibolehkan; postingan resmi WeTV/iQIYI Malaysia belum diekstrak direct image URL-nya), Marie Rose 2 foto (gallery Fandom habis), Leo Plove 2 foto (kurang 1), 8 karakter The Legendary Hero — Lysinas, Luna Rubinance, Chelsea Lewellin, Chen Xia, Chloe Mueller, Elena Zeron, Melina, Celia Zerdinger — tetap 1 foto (halaman daftar Namu hanya me-rotate token URL yang sama; halaman individu tiap karakter belum dicek), Wen Yifan, Sang Yan, Zheng Yu, Chen Yanzhou tetap 1 foto (tidak ketemu still tambahan; TMDB/Wikipedia/MDL News belum berhasil). Xie Zheng "probable" (`JBr0lo_2f.png`) sengaja tidak dipakai — belum 100% pasti. |
| 20 | **Sutradara Sweet Games terverifikasi tapi belum tersimpan** | Ma Shanshan terverifikasi 13 Des 2026 (CPOP HOME; situs review lain yang menyebut Zhang Xiaomeng/Zhang Lei adalah farm konten AI, tidak dipakai). Skema `works` tidak punya kolom sutradara — butuh migrasi + form + API + tampil bila mau disimpan. Gap #17 (v1.8.7) diperbarui: konfliknya sudah terjawab, yang kurang tinggal kolomnya. |
| 21 | **Filmografi eksternal live masih kosong sampai apply-person-credits jalan** | Akar masalah v1.8.6 (Dockerfile tidak menyalin `person-credits.json`) sudah diperbaiki di v1.8.8 (pola wildcard), tapi script `apply-person-credits` sendiri terlewat di deploy v1.8.6/v1.8.7 — tabel `person_credits` live masih kosong sampai script itu dijalankan setelah deploy v1.8.8 (dry-run dulu). Yang tampil selama ini hanya 1 judul dari `work_cast`. |

### Prioritas 3 — tidak bisa diaudit dari file lokal

- **Sampul & total episode/chapter karya tidak bisa dihitung dari file
  lokal** — field cover/total tidak ada di `seed-data.json` /
  `detail-backfill.json`; `cover-fill.json` hanya mencatat 1 sampul
  terisi (Pursuit of Jade). Butuh dump DB live untuk angka ini.
  ~38 karya live tidak bernama di sumber lokal mana pun.
- **Foto 94 pemeran lama tidak tercatat di file lokal** — ke-94 orang
  di `person-socials.json` tidak punya entri di `person-photos.json`;
  foto mereka (bila ada) hanya ada di DB live.
- **Keanggotaan One Piece di library belum terkonfirmasi dari dump DB**
  (disimpulkan dari contoh rating v1.7.6); Nano Machine ternyata
  tidak ada di DB live (not-found saat apply v1.8.3).

---

## 10. Cara memakai dokumen ini

1. **Sebelum menambah sesuatu**, baca checklist entitasnya (§2–§8).
   Kalau satu poin [W] tidak bisa dipenuhi, catat alasannya di laporan
   rilis — jangan diam-diam menganggap selesai.
2. **Setelah menambah sesuatu**, jalankan audit gap (§9): cek halaman
   karya/karakter/orang di web live — foto tampil? sampul tampil?
   filmografi terisi? sosial hidup? relasi benar? Kalau ada yang 0 /
   kosong / inisial, itu belum kelar.
3. **Rilis berikutnya** memperbarui §9 (gap yang sudah tertutup
   dicoret dengan tanggal + versi).
4. Dokumen ini bukan rilis fitur — tidak ada bump versi untuk dokumen
   ini saja. Perubahan checklist dicatat di sini + di laporan rilis
   yang mengadopsinya.

---

## 11. Penegakan di API (aturan-upload.md, 19 Des 2026)

Checklist di atas ditegakkan di API oleh `docs/aturan-upload.md`:
checker `apps/api/src/lib/completeness.ts` + `GET
/api/works/:id/completeness` + `POST /api/works/:id/complete`
(menolak 422 `INCOMPLETE_WORK` + daftar kekurangan selama masih ada
butir WAJIB yang belum terpenuhi). Karya baru boleh masuk sebagai draf;
"selesai" adalah tindakan eksplisit yang digate. Script
`apply-work-additions` mencetak laporan kelengkapan per karya yang
ditambahkan. Kalau checklist di dokumen ini berubah, aturan di
`aturan-upload.md` + checker ikut diubah bersamaan.
