# Changelog — Personal Fandom Library

Riwayat perubahan aplikasi. Data yang sama juga tampil di halaman
**Log Update** (`/changelog`) di aplikasi — kedua sumber ini harus
dijaga sinkron.

## v1.8.0 — 12 Des 2026

- Audit UI menyeluruh standar website hosted + fix crash Koleksi: halaman /collections/watchlist-dracin sebelumnya crash total (Cannot read properties of undefined reading replaceAll) karena API item koleksi hanya mengirim entityType/entityId sedangkan web membaca judul/mediaType. API kini me-resolve entity terkait (karya, karakter, pemeran, semesta, lokasi, organisasi, peristiwa, wiki, catatan, teori, diskusi) lengkap judul/media/status/cover; entity yang sudah terhapus tampil jujur sebagai sudah dihapus tanpa link salah. Satu helper label bersama yang aman null/undefined dipakai di semua halaman, dan error boundary per route membuat satu halaman bermasalah tidak menjatuhkan seluruh aplikasi (pesan Bahasa Indonesia + tombol kembali).
- Sidebar standar web tracker/fandom: menu utama harian Dasbor, Perpustakaan, List Saya, Ranking, Wiki, Karakter, Koleksi, PELY; menu jarang dipakai masuk sub-menu collapsible Ensiklopedia (Semesta, Lokasi, Organisasi, Linimasa, Grafik Relasi) dan Pengetahuan (Catatan, Teori, Diskusi) yang mengingat keadaan buka/tutup; Search dobel di sidebar dihapus; label konsisten Bahasa Indonesia; judul tab per halaman; 404 ramah.
- Pengaturan jadi hub admin bertab: Umum (tema + keamanan akun), Data & Backup, Pembaruan, Sync Arsip, Impor, Aktivitas, Log, Kesehatan Data, dan PELY (pengaturan/status, chat PELY tetap di sidebar). Semua tab berfungsi penuh seperti halaman asalnya tanpa duplikasi logika; route lama /updates, /sync-arsip, /import, /activity, /log, /health redirect ke tab yang sesuai dengan query dipertahankan, jadi bookmark dan tombol Pantau tidak rusak.
- Tab baru Ranking dan List Saya (privat): Ranking peringkat karya dari rating personal bintang 1-5 dengan filter media dan opsi urutan rating eksternal, karya belum dinilai di bagian terpisah bukan rating 0. List Saya mengelompokkan karya Lagi Ditonton/Lagi Dibaca/Selesai/Ditahan/Di-drop/Rencana dengan filter media, posisi episode/chapter/halaman, tombol +1/-1, ganti status, dan rating bintang langsung; menyerap Tracker termasuk Goals, route /tracker redirect ke /list.
- Foto kotak jelas: portrait karakter, foto aktor, dan kartu cast jadi kotak/persegi panjang sudut membulat ukuran cukup besar (bukan lingkaran kecil terpotong), konsisten di halaman karakter/aktor, daftar Karakter, cast drama, relasi, dan wiki; fallback inisial ukuran sama; cover karya tetap poster. Overflow teks terpotong tepi kanan (kasus Eugene Lionhart) diperbaiki pola umumnya: lebar baca maksimum, min-w-0/break-words, infobox bertumpuk di HP.
- Wiki ala Fandom: kartu daftar Wiki kini ber-thumbnail cover kecil di kanan kartu sebaris teks; halaman wiki karya punya infobox detail lengkap (tipe, tahun, penulis, artis, studio, penerbit/platform, genre, status, total volume/chapter/episode), bagian Galeri (cover, portrait karakter penting, foto cast penting, lampiran gambar lokal) dengan lightbox, dan bagian Volume hanya bila datanya memang ada — tidak dikarang. Halaman karakter dan aktor punya Galeri foto (foto utama + lampiran) dengan lightbox; unggah/hapus foto galeri hanya di mode Edit dan tidak masuk bundle publik.
- Organisasi dan Linimasa lebih jelas enak dibaca: organisasi dikelompokkan per karya dengan karya/semesta terkait, deskripsi, dan chip anggota penting yang bisa diklik (tidak penting teks polos); linimasa vertikal dengan penanda tanggal/chapter menonjol, deskripsi utuh berlabel spoiler, filter karya, dan chip peserta event berfoto kotak; kartu Semesta/Lokasi diselaraskan polanya.
- Polish production-grade: loading skeleton, gambar lazy-load, target sentuh dan fokus keyboard, aria-label tombol ikon, alt text, empty/error state Bahasa Indonesia, dark mode konsisten di halaman baru. Tanpa migrasi database baru (total tetap 21); endpoint agregat baru hanya baca (galeri wiki, rating eksternal privat). Batasan jujur: belum verifikasi visual live desktop/HP/dark mode dan belum ada resize thumbnail server-side, jadi kartu kecil masih memuat file gambar asli secara lazy-load.

## v1.7.9 — 12 Des 2026

- Perbaikan pencocokan nama aktor di bulk-apply: nama di database yang berbentuk "Nama Panggung (Nama Asli)" — mis. "Winwin (Dong Si Cheng)" — kini cocok dengan entri riset "Dong Sicheng"/alias "Winwin" lewat varian nama (nama utuh, nama tanpa kurung, isi kurung, bagian latin/CJK). Sebelumnya bulk-apply v1.7.8 melaporkan Dong Sicheng NOT-FOUND sehingga bio/tanggal lahirnya belum terisi. Pencocokan tetap persis per varian: bila cocok ke lebih dari satu orang hasilnya ambigu dan tidak diisi, tidak ditebak. Jalur media sosial aktor memakai pencocokan yang sama.
- Pendukung penting tampil penuh (kriteria user): NPC/pemeran pendukung yang sering muncul dan penting berpengaruh ke cerita ditampilkan kartu foto kecil + bisa diklik + halaman detail, yang tidak penting cukup teks nama. Migrasi 0021 sekali jalan mempromosikan pendukung billing 3 teratas per karya dan aktor yang muncul di 2+ karya, serta karakter yang punya relationship apa pun (termasuk rival/ally/mentor), ikut event, atau muncul di 2+ karya — tidak semua pendukung ditandai. Koreksi manual: toggle "Tandai penting"/"Jadikan teks biasa" di mode Edit halaman karya (aktor) dan daftar karakter; koreksi user tidak ditimpa backfill otomatis.
- Status karya satu sumber kebenaran: infobox STATUS dan panel Progress tidak bisa lagi berbeda (label Bahasa Indonesia yang sama, mis. Selesai). Mengubah status di panel Progress menyinkronkan status karya dan sebaliknya edit karya menyinkronkan progress, termasuk lewat PELY dan proposal Arsip. Panel Progress diperbaiki: status awal dari data yang ter-load (bukan default Rencana yang menimpa Selesai), tombol nonaktif saat data belum ter-load, dan menyimpan episode/chapter/halaman tanpa mengubah dropdown tidak mengubah status.
- Rekonsiliasi data lama di bulk-apply: progress Rencana yang posisinya sudah mencapai total (episode/chapter/halaman) dan status karyanya Selesai diubah jadi Selesai (kasus Sunshine Through the Rain Ep. 24/24), jumlah barisnya dilaporkan; Rencana yang belum mencapai total tidak disentuh.
- Tanpa perubahan skema (migrasi 0021 hanya backfill tanda penting). Setelah deploy, jalankan ulang script apply-detail-backfill sekali (idempoten): Dong Sicheng terisi, rekonsiliasi status jalan, 3 proposal sinopsis yang kemarin dilewati tetap dilewati.

## v1.7.8 — 12 Des 2026

- Detail ala Fandom: halaman aktor kini punya infobox (tanggal lahir + umur terhitung, tempat lahir, kewarganegaraan, pekerjaan, nama lain) + biografi; halaman karakter punya infobox (gender, tanggal lahir, umur, status, ras/spesies, pekerjaan/gelar, afiliasi, kemampuan, pertama muncul) + deskripsi + kepribadian. Form edit untuk semua field baru (privat).
- Relationship berlabel terstruktur (Istri, Suami, Selir, Kekasih, Pacar, Tunangan, Mantan, Naksir sepihak, Suka belum terkonfirmasi, Bercita-cita jadi selir, Ibu, Ayah, Kakak/Adik, Sepupu, Cucu, Kakek/Nenek, Teman, Sekutu, Rival, Mentor) dikelompokkan Pasangan/Keluarga/Lainnya di halaman karakter, bisa ditambah/edit label/hapus dari mode Edit. Naksir sepihak dan aspirasi selir tidak pernah dihitung pasangan oleh PELY — istri Grid tetap 6, Leo tetap 0 istri dan 2 pacar.
- Kriteria kepentingan (keputusan user): pemeran/karakter utama dan pendukung yang penting (istri/pacar/selir MC, pasangan utama, keluarga inti MC, antagonis/rival utama, pemeran pendukung drama peran besar) dilengkapi + namanya bisa diklik; pendukung yang tidak terlalu penting cukup nama teks biasa tidak bisa diklik di cast, daftar karakter, dan relationship, tanpa bio/detail dan tanpa backfill.
- Data riset terverifikasi (bulk-apply idempoten, hanya mengisi yang kosong, tidak menimpa edit user): 14 pemeran utama drama (bio Bahasa Indonesia, tanggal/tempat lahir, kewarganegaraan, pekerjaan), 30 karakter penting (infobox, kepribadian, deskripsi diperdalam), 32 relationship berlabel, 11 sinopsis karya (8 drama tanpa spoiler ending + 3 manhwa; deskripsi lama yang sudah panjang dipertahankan sebagai proposal). Umur/tanggal lahir karakter yang tidak kanon dikosongkan, tidak dikarang.
- Backfill aktor otomatis (privat, pemeran utama/penting saja): tombol Lengkapi bio & tanggal lahir per orang dan untuk semua pemeran utama; sumber MyDramaList dulu (Born/Birthplace/Nationality/Also Known As/Biography dari body halaman), TMDB cadangan bila key ada. Hanya field kosong yang diisi, jeda sopan antar orang, laporan per orang (terisi/tidak ada data/gagal + alasan, termasuk MDL 403 Cloudflare) dan activity log. Cast add yang sudah ada ikut mengisi field baru.
- UI bersih seperti web asli: mode normal murni membaca — semua aksi ubah/hapus/tambah (ganti/hapus gambar cover/foto aktor/portrait, edit field, media sosial, relationship, rating manual, link baca, cast, lampiran, goal, pantauan, percakapan PELY) hanya muncul setelah klik Edit, dengan tombol Selesai untuk keluar; konfirmasi hapus tetap ada; mode publik tetap tanpa edit/hapus. Kartu cast jauh lebih kecil dan rapat (grid banyak kolom); pendukung tidak penting jadi baris nama polos, bukan kartu foto besar.
- Panel Progress menonjol di halaman karya dan bisa di-update cepat tanpa mode Edit (fungsi tracker harian): status per media (Lagi Ditonton untuk drama/anime/series, Lagi Dibaca untuk manhwa/buku, Selesai, Ditahan, Di-drop, Rencana), posisi episode+season / chapter / halaman+volume dengan tombol +1 dan input angka, persen selesai dan riwayat progress (termasuk halaman). PELY bisa menjawab selir/mantan/naksir, bio dan tanggal lahir aktor/karakter, dan update halaman.
- Perubahan data: migrasi 0020 — persons +birth_date/birth_place/nationality/occupation/alt_names/detail_important; characters +birth_date_text/gender/age_text/status/species/occupation_title/detail_important; character_relationships +label; reading_progress +current_page; works +total_page; progress_history +page. Backfill migrasi menandai pemeran utama dan ujung relationship partner/family sebagai penting.
- Ensiklopedia/Wiki tidak lagi 0: 11 halaman wiki beneran untuk karya utama (3 manhwa + 8 drama) berisi ringkasan, sinopsis, karakter utama + relationship presisi (istri/pacar/selir/naksir sepihak), dunia/universe & sistem kekuatan manhwa, timeline/event, trivia, dan sumber; spoiler_level major untuk manhwa dan mild untuk drama (sinopsis drama tanpa spoiler ending), source_verification community. Bulk-apply hanya membuat halaman bila karya belum punya wiki — wiki edit user tidak ditimpa. Karya lain tidak dibuatkan template kosong: tab Wiki karya punya tombol Buat draf wiki dari data (di balik mode Edit) yang menyusun draf markdown dari deskripsi, karakter, relationship, cast, dan event yang sudah ada. Dashboard kini menampilkan hitungan Ensiklopedia (Wiki) dari halaman yang benar-benar ada.
- Batasan: deploy homelab belum dilakukan dari sini — setelah deploy jalankan script apply-detail-backfill lalu backfill aktor dari UI. MDL pernah menjawab 403 Cloudflare dari homelab dan halaman orang MDL diakses by id tanpa slug (redirect belum terverifikasi), jadi backfill bisa melaporkan failed dengan alasan jelas; data riset bulk-apply tidak bergantung ke MDL. Rating TMDB tetap butuh TMDB_API_KEY.

## v1.7.7 — 12 Des 2026

- Perbaikan pagination menu Log (privat): filter jenis (Penambahan/Edit/Penghapusan) kini diterapkan di server, jadi total halaman mengikuti hasil terfilter. Sebelumnya filter hanya diterapkan di client pada item halaman saat ini sedangkan total halaman dihitung tanpa filter — label "Halaman 1 dari 17" tetap tampil walau hasil filter kosong, dan entri jenis terpilih di halaman lain tidak pernah kelihatan. Ganti filter kembali ke halaman 1; hasil kosong tidak lagi menampilkan pagination.
- Entri Log lama (sebelum v1.7.6) kini menampilkan judul entitasnya — mis. nama karya pada entri penambahan cast manual — yang di-resolve server dari entitas terkait bila masih ada, bukan hanya label generik "Karya". Detail diff entri lama tetap tidak tercatat karena memang tidak pernah disimpan; tidak ada yang dikarang.
- Batasan: tanpa migrasi dan tanpa perubahan data. Deploy homelab + cek visual menu Log (filter Edit/Penghapusan dan label pagination-nya) belum dilakukan.

## v1.7.6 — 11 Des 2026

- Rating multi-sumber di halaman karya (privat): rating personal kini bisa diedit langsung sebagai bintang 1–5 (disimpan sebagai nilai 0–100 yang sama seperti rating dari Arsip, bintang dikali 20); rating eksternal otomatis dari TMDB (opsional, butuh `TMDB_API_KEY` — tanpa key tampil tidak tersedia, bukan error), AniList, MyAnimeList, dan MangaDex diambil lewat tombol refresh dari sumber yang tertaut (watchlist/link baca; TMDB dicari dari judul) dan bersifat read-only; rating Netflix, WeTV, MyDramaList, dan Webtoon ditambah manual (nilai, skala, URL sumber wajib) dan boleh diedit/dihapus — Netflix tidak terhubung API apa pun, ratingnya dicari lalu diketik manual. Di bawahnya ada Log rating: riwayat tiap perubahan nilai (personal maupun eksternal, termasuk dari Arsip Refresh), dan fetch yang nilainya tidak berubah tidak menulis log.
- Menu Log baru di sidebar (privat): log perubahan sistem secara keseluruhan — history edit + penambahan + penghapusan karya/karakter/entitas lain dari Activity Log, disisipi milestone rilis dari changelog, kronologis dengan filter jenis (Penambahan/Edit/Penghapusan/Rilis) dan tipe entitas. Tiap entri menampilkan detail lengkap: field yang diubah, nilai lama → baru, siapa yang mengubah, kapan, dan entitas terkait. Edit karya/karakter/universe/lokasi/organisasi/event/catatan/teori/diskusi/wiki/koleksi kini tercatat ke Activity Log dengan detail old/new per field (sebelumnya belum tercatat). Log rating tetap hanya di halaman karya, bukan di menu Log.
- Form Daftar pantauan (watchlist) di halaman Pembaruan jadi link-only: cukup tempel link judul, resolve jalan otomatis (debounce, tanpa klik; tombol "Kenali link" tetap ada) dan karya yang cocok tampil terpilih — dropdown Karya/Sumber/External ID disembunyikan di balik toggle "isi manual" untuk link yang tidak dikenali. Kalau karya yang cocok sudah tertaut ke Arsip, link baca Arsip-nya ikut tampil dan bisa ditambahkan ke karya sekali klik (link yang sudah ada tidak diduplikat/ditimpa).
- Kesehatan link: link baca dicek saat Refresh Arsip dan saat resolve link, plus tombol "Cek link" di bagian Link baca halaman karya (baru, privat — daftar link baca karya, tambah/hapus manual). Link mati ditandai "Link mati" + alasannya (HTTP 404/5xx, DNS gagal, timeout); situs ber-bot-check/Cloudflare yang menjawab 403 ditandai "Tidak bisa dicek", bukan mati.
- Perubahan data: migrasi 0019 — tabel baru `work_external_ratings` (rating eksternal per karya) dan `rating_history` (riwayat rating), plus kolom `link_health` di proposal Sync Arsip. Data lama tidak diubah; rating personal yang sudah terisi tetap.
- Batasan: deploy homelab + cek visual bagian Rating/Link baca/menu Log/form watchlist belum dilakukan. Rating TMDB butuh `TMDB_API_KEY` (belum diatur — tampil tidak tersedia). Cek kesehatan link saat Refresh dibatasi 60 URL per refresh supaya tidak memperlambat; sisanya tampil belum dicek.

## v1.7.5 — 11 Des 2026

- Library kembali memakai pagination bernomor (infinite scroll v1.7.2 dihapus): tidak ada lagi muat otomatis saat scroll (sentinel + IntersectionObserver dihapus) atau tombol "Muat lagi" — halaman dipilih lewat nomor halaman (dipadatkan dengan "…" kalau banyak) + tombol Sebelumnya/Berikutnya, dengan hitungan "Menampilkan X–Y dari Z karya".
- Ukuran halaman grid adaptif: diukur dari grid yang benar-benar ter-render lewat getComputedStyle(gridTemplateColumns) + ResizeObserver (fallback hitungan densityStepColumns saat lebar tidak bisa diukur) × 3 baris tetap — kartu paling besar 3 kolom × 3 baris = 9 per halaman; kartu dikecilkan, kolom bertambah, isi halaman ikut bertambah supaya grid halaman penuh selalu penuh tanpa slot kosong. Ganti density atau resize jendela menghitung ulang ukuran halaman dan kembali ke halaman 1. Halaman terakhir boleh menampilkan sisa yang lebih sedikit (137 karya tidak habis dibagi). Semantik pagination API tidak diubah — tidak ada endpoint baru, tidak ada migrasi, tidak ada perubahan data.
- Tampilan list juga berpaginasi (tanpa infinite scroll) dengan ukuran halaman tetap 12 baris. Ganti filter, sort, pencarian, atau tab kembali ke halaman 1; halaman lama tetap tampil saat pindah halaman (placeholderData), dan error pindah halaman tampil di footer dengan tombol coba lagi tanpa menghapus daftar.
- Batasan: deploy homelab selesai 11 Des 2026 dan cek visual Library lolos (footer v1.7.5, pagination bernomor, grid penuh 18/halaman di density awal dan 9/halaman di kartu paling besar).

## v1.7.4 — 11 Des 2026

- Halaman orang kini punya bagian media sosial: daftar tautan (Instagram, Weibo, Douyin, Xiaohongshu, X, TikTok, YouTube, atau Lainnya) dengan handle bila ada dan penanda akun terverifikasi — tampil di mode privat maupun publik. Di mode privat, tautan bisa ditambahkan (platform, handle opsional, alamat web, dan centang terverifikasi hanya untuk akun resmi yang sudah dicek, bukan akun fans) dan dihapus per tautan dengan konfirmasi dua langkah. Semua tautan diketik manual; tidak ada pengambilan data dari platform mana pun, dan tautan yang sama tidak bisa disimpan dua kali untuk orang dan platform yang sama.
- Perubahan data: tabel baru `person_social_links` (migrasi 0018) — id, id orang, platform, handle, alamat web, penanda terverifikasi, dan waktu; tautan ikut terhapus kalau orangnya dihapus. Dua tautan Instagram terverifikasi yang sudah ada di data awal (Yang Chaoyue, Zhang Ruonan) tidak diubah — keduanya tetap sebagai tautan level karya.
- Bulk apply sekali-pakai: data 141 tautan sosmed untuk 94 pemeran (dari riset 8 drama, 205 baris pemeran — 65 tautan terverifikasi, sisanya akun resmi yang sumbernya tercatat tapi centang verifikasinya tidak teramati langsung) + script `apply-person-socials` (cocokkan orang by nama persis, fallback nama ternormalisasi; idempotent — yang sudah ada dilewati, yang gagal/tidak ketemu dilaporkan tanpa mengubah yang sudah ada). Dijalankan di homelab setelah deploy, di dalam container API. Per-drama file riset `*-socials.json` ikut tersimpan di root repo.
- Batasan: deploy homelab + bulk apply 141 tautan selesai 11 Des 2026 (4 tautan Winwin sempat gagal karena nama, diperbaiki lalu di-apply ulang — total 141); cek visual bagian media sosial di halaman orang masih pending.

## v1.7.3 — 10 Des 2026

- Foto karakter kini bisa dipasang: halaman detail karakter (mode privat) punya tombol ganti foto — tempel URL gambar atau pilih file dari perangkat; foto diunduh/disimpan lokal di server seperti foto pemeran, dan tampil di kartu Characters, halaman detail, beranda publik, dan tab wiki karya. Sebelumnya foto karakter yang sudah tersimpan tidak tampil karena path-nya dipakai mentah sebagai alamat gambar; sekarang semua tempat itu memakai resolver yang sama dengan foto pemeran. Hapus foto kembali ke inisial (konfirmasi dua langkah).
- Unduhan foto karakter memakai daftar host yang lebih luas dari cover karya: ditambah CDN gambar Namu Wiki dan CDN gambar statis Fandom Wiki — keduanya hanya menyajikan file gambar statis dan jadi sumber art resmi 23 portrait karakter yang terverifikasi 10 Des 2026. Cover karya tetap memakai daftar host yang lama.
- Bulk apply sekali-pakai: data 23 portrait resmi + script `apply-character-portraits` (cocokkan karakter by nama persis, unduh tiap foto lewat helper yang sama, set foto karakter; idempotent — yang sudah berfoto dilewati, yang gagal dilaporkan tanpa mengubah foto yang sudah ada). Dijalankan di homelab setelah deploy, di dalam container API.
- Batasan: bulk apply 23 portrait selesai di homelab 11 Des 2026 (23 applied, 0 gagal); cek visual 23 foto karakter di halaman Characters masih pending. Tujuh karakter tanpa art resmi terverifikasi (Lunia El Lunda, Iliana Raden, Ar Tune, Eiran Ersar, Renacion Plov, Abad Lewellin, Basara Ella von Saharan) tetap tanpa foto. Dua gambar Damn Reincarnation (Anise Slywood, Kristina Rogeris) berasal dari infobox Fandom Wiki — art resmi, tapi mediumnya (panel manhwa vs ilustrasi novel) tidak terdokumentasi eksplisit di halaman file wiki.

## v1.7.2 — 10 Des 2026

- Infinite scroll di Library: grid tidak lagi dipaginasi per halaman — saat scroll mendekati bawah (sentinel + IntersectionObserver, 600px sebelum ujung), halaman berikutnya dari endpoint listing yang sama dimuat otomatis dan kartunya ditambahkan ke grid yang sudah ada (dedupe by id sebagai pengaman). Tombol "Muat lagi" selalu tampil selama masih ada halaman berikutnya (fallback kalau auto-load gagal atau dimatikan pengguna), hitungan "Menampilkan X dari Y karya" ter-update setiap halaman baru dimuat, dan kalau semua karya sudah tampil muncul "Semua karya sudah ditampilkan." Ganti filter (tab kategori, tipe/status/tag/genre/rating/tahun), sort, atau pencarian kembali ke halaman pertama. Berlaku di tampilan grid dan list, dan di build privat maupun publik (komponen Library dipakai bersama). Semantik pagination API tidak diubah — tidak ada endpoint baru, tidak ada migrasi, tidak ada perubahan data.
- Batasan: deploy homelab + cek visual live bahwa ruang kosong di bawah grid sudah terisi karya berikutnya saat scroll belum dilakukan.

## v1.7.1 — 10 Des 2026

- Tambah pemeran manual: form di bagian Pemeran halaman karya (mode privat) — nama aktor, nama karakter, peran (Utama/Pendukung/Tamu), URL foto (opsional), link halaman orang MyDramaList (opsional), filmografi (opsional, textarea satu drama per baris "Judul — Karakter (Tahun)"). Data yang diketik langsung disimpan lewat `POST /api/works/:id/cast/manual` — tanpa fetch ke sumber mana pun — berguna saat fetch server-side MyDramaList diblokir Cloudflare dari homelab (kasus live 10 Des 2026) dan kunci TMDB belum ada. Orang di-upsert by mdlId (dari link orang) atau nama ternormalisasi; duplikat (karya, orang, karakter) ditolak 409. Foto diunduh ke `storage/portraits/` seperti confirm; kalau gagal, pemeran tetap tersimpan tanpa foto dan kegagalannya dilaporkan (`photoFailed`). Filmografi disimpan sebagai kredit sumber `manual` (id acara = hash judul, maks 20/orang, digabung bukan diganti).
- Hapus satu baris pemeran: tombol Hapus di tiap kartu pemeran (mode privat, konfirmasi inline dua langkah, bukan `window.confirm`), `DELETE /api/works/:id/cast/:castId` — hanya baris work_cast yang dihapus; orang + filmografinya tetap.
- Perubahan data (migrasi 0017): kolom `role` ditambahkan ke `work_cast` (default `'support'`); CHECK `persons` yang memaksa minimal satu id sumber dihapus supaya entri manual tanpa link bisa disimpan — recreate via temp table di dalam transaksi migrator, data pemeran yang sudah ada dipertahankan utuh (terverifikasi: baris persons + work_cast + person_credits utuh, CHECK hilang, FK + UNIQUE tetap ditegakkan). GET daftar pemeran kini juga mengembalikan id baris + peran.
- Batasan: deploy homelab + pengisian pemeran manual live untuk 8 drama + cek visual form belum dilakukan.

## v1.7.0 — 10 Des 2026

- Rating dari Arsip kini ikut refresh: kalau komik Arsip punya rating (0–5) dan rating PFL berbeda atau masih kosong, proposal Update membawa rating barunya (dikonversi ke skala 0–100) — tampil sebagai baris diff lama → baru di kartu proposal, dan baru diterapkan saat proposal diterapkan. Rating Arsip 0 berarti belum dinilai, jadi tidak pernah menimpa rating PFL dengan 0. Rating yang sudah ada di kartu Library tampil sebagai "★ 80/100" (mode privat). Aturan merge chapter (chapter lebih tinggi DAN waktu lebih baru) tidak berubah.
- Data pemeran (cast) untuk drama: halaman karya kini punya bagian Pemeran — foto, nama asli aktor, dan nama karakter — dengan halaman detail orang yang menampilkan biografi dan filmografi (drama lain yang pernah dimainkan, menaut ke karya library bila judulnya cocok). Pengambilan data dua langkah (preview dulu, lalu simpan yang dipilih) dari MyDramaList (utama, tanpa kunci) dengan cadangan TMDB bila kuncinya terpasang; foto profil diunduh dan disimpan lokal di server, tidak pernah hotlink. Kalau satu foto gagal diunduh, pemeran tetap tersimpan tanpa foto dan kegagalannya dilaporkan. Mode publik menampilkan Pemeran dan halaman orang read-only, tanpa tombol pengambilan.
- Tempel link MyDramaList kini dikenali di halaman cek update karya: link drama `/{id}-{slug}` dan link orang `/people/{id}-{slug}`; link orang ditolak dengan pesan jelas karena bukan link judul.
- Batasan: fetch pemeran MyDramaList dari server homelab belum terverifikasi (dari VM diblokir Cloudflare, HTTP 403 — dari IP residensial kemungkinan lolos seperti Komiku dulu, tapi belum terbukti); live fetch TMDB butuh kunci yang belum dipasang; refresh live yang membawa rating + deploy homelab belum dilakukan.

## v1.6.6 — 10 Des 2026

- Batas panjang nama file di route cover dinaikkan dari 100 jadi 255 karakter: 46 cover dengan nama file 101–122 karakter (format id acak + slug judul + cover + waktu) sebelumnya ditolak server sebelum sempat dibaca, jadi kartunya tampil inisial — sekarang semuanya tampil. Tidak ada file yang di-rename dan tidak ada perubahan database.
- Tempel link di halaman cek update karya kini tetap mengenali karya walau metadata sumber tidak bisa diambil: kalau link-nya mengarah ke karya yang sudah ada (lewat tautan tersimpan yang sama atau slug judul di link), karya itu langsung terpilih di dropdown dan kegagalan fetch tampil sebagai peringatan, bukan kegagalan seluruh kenali link. Kalau tidak ada karya yang cocok, error seperti dulu.
- Batasan: deploy homelab + cek live 46 cover di Library + retry tempel link MangaDex belum dilakukan.

## v1.6.5 — 10 Des 2026

- Fallback cover dari penyimpanan Arsip saat apply: kalau tautan cover di proposal gagal diunduh (misalnya 404 atau host tidak terjangkau dari server), apply kini mencoba sekali lagi dengan file cover yang tersimpan di bucket "covers" Arsip — dicari lewat daftar isi bucket berdasarkan id komik — sebelum menyerah. Kalau fallback berhasil, cover terpasang seperti biasa dan pemakaiannya tercatat di log aktivitas; kalau keduanya gagal, error gabungan menyebut kedua percobaan supaya jelas apa yang sudah dicoba. Berlaku untuk proposal Baru maupun Update; kegagalan satu proposal tidak menggagalkan yang lain. Tanpa konfigurasi Supabase di server, fallback dilewati diam-diam dan error aslinya yang dikembalikan.
- Batasan: retry live dua proposal sisa (Komik Please Don't Die! dan Teacher's Efforts) + deploy homelab belum dilakukan.

## v1.6.4 — 10 Des 2026

- Cover dari penyimpanan Arsip: refresh kini menemukan cover yang tautannya kosong di katalog — file cover di bucket "covers" (jalur `<id-user>/<id-komik>/<nama-file>`) dicari lewat daftar isi bucket, dan tautan cover berupa path relatif dibangun jadi URL publik. Ringkasan refresh menampilkan statistik cover: berapa dari tautan, berapa dari path, berapa dari daftar bucket, berapa yang masih tanpa cover. Karya yang sudah masuk library tapi cover-nya kosong kini muncul sebagai proposal Update cover-only begitu cover-nya ketemu — terapkan seperti biasa, tidak ada backfill khusus.
- Grid Library seragam: judul kartu grid di-clamp 2 baris dengan area judul tinggi tetap, jadi semua kartu dalam satu baris tingginya sama walau judulnya panjang; judul lengkap tampil di tooltip. Teks judul tidak diubah (data Arsip verbatim).
- Cover rusak tidak lagi menampilkan ikon gambar rusak: semua gambar cover (Library grid + list, halaman karya, tab Wiki, beranda publik, thumbnail proposal) kini jatuh ke placeholder inisial kalau file-nya gagal load — sama seperti saat cover memang kosong.
- Batasan: listing bucket asli + tampilan grid belum dicek visual di browser; refresh live setelah deploy masih diperlukan supaya proposal cover-only terbentuk.

## v1.6.3 — 10 Des 2026

- Jendela konfirmasi untuk terapkan sekaligus di halaman sinkronisasi Arsip: bukan lagi dialog JavaScript bawaan browser — kartu di tengah dengan ikon, judul, dan tombol Batal/Terapkan; tidak ada proposal yang diterapkan sebelum Terapkan ditekan di jendela itu. Terapkan per baris tetap langsung tanpa jendela.
- Progress saat terapkan sekaligus berjalan: jendela berubah ke status berjalan — spinner + teks "Menerapkan X dari N proposal…" + bilah progress + judul yang sedang diproses; tombol ditutup selama berjalan; selesai → ringkasan (diterapkan X, gagal Y + judul gagal + alasan singkat). Tombol Terapkan di baris juga menampilkan loading saat prosesnya berjalan.
- Tiga host cover ditambahkan ke allowlist: thumbnail.komiku.org (CDN thumbnail Komiku), komikindo.ch, dan cdn.toonverse.net (CDN ToonVerse). Ketiganya terbukti di refresh live 10 Des 2026: cover God of Martial Arts, Komik Please Don't Die!, dan Teacher's Efforts ditolak HANYA karena host-nya belum ada di daftar. Validasi MIME + batas 10 MB + timeout tidak berubah; tidak ada host lain yang ditambahkan.
- Error apply kini persisten: migrasi baru menambah kolom last_error di tabel proposal; saat apply gagal (per baris maupun terapkan sekaligus), pesan error disimpan dan tampil di kartu proposal sampai diterapkan/ditolak/dibangun ulang oleh refresh. Sebelumnya error hanya ada di banner hasil yang hilang saat reload.
- Batasan: verifikasi live dengan kunci service_role asli + halaman sinkronisasi Arsip belum dicek visual di browser.

## v1.6.2 — 10 Des 2026

- Terapkan sekaligus di halaman sinkronisasi Arsip: satu tombol menerapkan semua proposal pending sekaligus (loop di server, bukan satu request per proposal), dengan konfirmasi yang menyebut jumlah proposal dulu; ringkasan hasil menampilkan berapa yang diterapkan, berapa konflik yang dilewati, dan mana yang gagal (gagal tetap pending, bisa dicoba lagi).
- Proposal cover-only: komik Arsip yang chapter dan waktunya tidak memicu update tapi cover-nya belum ada di PFL kini tetap diusulkan sebagai Update yang hanya mengubah cover; aturan AND untuk chapter tidak berubah, dan cover yang gagal di-download membuat proposal tetap pending (bisa retry).
- Proposal kini membawa data lengkap: deskripsi (catatan Arsip), genre (label kind genre), dan link baca (sumber komik) — Baru menyimpannya saat diterapkan; Update mengganti deskripsi/genre dan menambah link yang belum ada. Link buatan user tidak pernah dihapus, dan genre Arsip yang kosong tidak menghapus genre PFL.
- Migrasi baru menambah kolom deskripsi/genre/link di tabel proposal; proposal pending lama (v1.6.0) tidak punya field baru — tekan Refresh lagi setelah update supaya proposal dibangun ulang dengan data lengkap.
- Batasan: verifikasi live dengan kunci service_role asli + halaman sinkronisasi Arsip belum dicek visual di browser.

## v1.6.1 — 9 Des 2026

- Slider kepadatan di toolbar Library (privat saja): satu kontrol untuk mode grid dan list, tersimpan di localStorage (`pfl-library-density`), default = tampilan sekarang.
- Mode grid: kolom tetap diganti `repeat(auto-fill, minmax(<min>px, 1fr))` — dikecilin, kolom nambah 4 → 5 → 6 → 7 → 8 → 9 (mentok 9, dibatasi max-width wadah); jendela disempitin, kolom ngurang sendiri (responsif otomatis).
- Mode list: slider mengatur skala baris 100% → 25% — thumbnail dari h-20 w-14 turun proporsional sampai seperempat (20×14px), padding dan gap ikut mengecil; teks menyusut lebih pelan (judul 16→12px) supaya tetap terbaca.
- Menahan Ctrl sambil menggulir mouse di area Library juga mengubah kepadatan (ala zoom Windows Explorer).
- Batasan: kontrol hanya di build privat — halaman Library juga dipakai build publik, jadi di build publik density selalu 0 dan tidak ada string fitur ini yang ikut ter-bundle; belum dicek visual di browser.

## v1.6.0 — 9 Des 2026

- Refresh katalog Arsip dari Supabase (read-only, service_role key dari env server): tombol refresh membangun satu proposal per judul — Baru (belum ada di PFL), Update, atau Konflik — dengan beda lama-vs-baru (chapter, cover, status); tidak ada data yang berubah sebelum Apply eksplisit.
- Aturan merge AND (lebih ketat dari last-write-wins v1.5.0): update hanya diusulkan kalau chapter Arsip LEBIH TINGGI DAN waktu Arsip LEBIH BARU; kalau satu sisi chapter lebih tinggi tapi sisi lain waktu lebih baru → Konflik, user pilih sisi manual. Aturan yang sama dipakai endpoint dorong chapter v1.5.0 (push basi kini ditolak sebagai stale).
- Apply proposal: Baru membuat karya + link Arsip + progres + cover (best-effort); Update mengubah chapter/cover/status + riwayat progres kalau chapter berubah; Konflik sisi PFL menandai applied tanpa mengubah data; apply ulang = no-op; tolak = rejected. Satu proposal pending per komik Arsip (refresh ulang menimpa yang pending, bukan dobel).
- Cover Arsip hanya di-download saat Apply, via helper yang sudah ada (allowlist sudah termasuk `*.supabase.co`); cover lokal yang sudah ada tidak pernah diusulkan diganti. Halaman baru Sync Arsip (privat saja) dengan checkbox + apply/reject massal dan per baris.
- PFL tetap jalan penuh tanpa Supabase: refresh adalah satu-satunya fitur yang bergantung ke Supabase — tanpa SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY di .env server, refresh menjawab 503 dan semua fitur lain tidak terpengaruh; PFL tidak pernah menulis ke Supabase dan tidak pernah menyimpan/log key.
- Batasan: verifikasi live dengan service_role key asli belum dilakukan (langkah homelab: user menaruh key di .env server, restart API, cek halaman Sync Arsip); halaman Sync Arsip belum dicek visual di browser.

## v1.5.0 — 9 Des 2026

- Sinkronisasi chapter dengan Arsip Buku Gua: endpoint dorong chapter dari Arsip (upsert progres baca + tulis riwayat kalau chapter berubah + simpan link komik Arsip ke karya) dan endpoint tarik semua chapter dari PFL.
- Cocok karya via ID/slug, lalu link komik Arsip yang sudah tersimpan, lalu judul ternormalisasi; judul tak dikenal tidak membuat karya baru; push basi ditolak (last-write-wins pakai waktu kiriman); link yang bentrok ditolak.
- PFL tetap tanpa Supabase: tidak ada kode, env, atau SDK Supabase — sync diinisiasi dari sisi Arsip saat HP di Tailscale; di luar itu Arsip tetap jalan lokal + Supabase seperti biasa.
- Batasan: sisi Flutter Arsip belum dibangun; kolom progres Arsip belum dikonfirmasi — kontrak endpoint sengaja generik supaya sisi Arsip tinggal memetakan kolomnya sendiri; verifikasi live dari PC/homelab belum dilakukan.

## v1.4.0 — 9 Des 2026

- Tema tersimpan di server: ganti tema sekali, berlaku sama di semua device dan browser (tidak lagi hanya localStorage per alamat).
- Endpoint baru untuk tema di server (privat saja; mode public 404, tanpa sesi 401; hanya dark|light, selain itu 400); tema disimpan di application_settings key theme.
- Tema tetap tersimpan lokal sebagai fallback: kalau server tidak terjangkau atau belum login, toggle tetap jalan; halaman login tetap pakai tema lokal.
- Batasan: verifikasi live dari PC/homelab belum dilakukan — langkah user: git pull + rebuild + cek tema di dua device.

## v1.3.0 — 9 Des 2026

- Flow link di halaman cek update karya: tempel link judul sumber saja (MangaDex, Jikan, AniList, Shinigami, Komiku) → judul, status, dan chapter/cover terdeteksi tanpa isi External ID manual.
- Karya di library dicocokkan otomatis dari judul (normalisasi lowercase + buang tanda baca; skor 100 cocok persis, 85 mengandung, token-overlap %; threshold 60) — kalau cocok, karya terpilih otomatis.
- Kalau tidak cocok, tombol “Buat karya baru dari link ini” membuat karya dari metadata + menambah watchlist dalam satu klik; cover gagal di-download tidak menggagalkan pembuatan; duplikat judul → 409.
- Endpoint baru resolve link (tanpa tulis DB; 400 link tidak dikenali, 502 sumber gagal) dan buat karya dari link (201).
- Batasan: Komiku dari VM/server non-Indonesia ditolak Cloudflare 403 (gagal graceful, verifikasi live dari PC/homelab masih tertunda); tidak ada auto-apply proposal; kolom External ID tetap ada sebagai fallback manual.

## v1.2.0 — 9 Des 2026

- Sumber Komiku di fitur cek update karya: cek chapter/status dari komiku.org (fetch HTML, gratis, tanpa key); tempel link judul atau chapter langsung terdeteksi.
- Chapter desimal ikut dihitung (mis. 489.5); chapter terbaru = nilai maksimum dan total chapter = chapter terbaru.
- Status “End” → tamat, “Ongoing” → sedang dibaca; nilai status lain tidak ditebak.
- Tidak ada proposal cover dari Komiku (og:image tidak terbukti).
- Batasan: Cloudflare menolak fetch dari VM (HTTP 403) — cek gagal graceful per karya; tanggal di tabel chapter Komiku tidak bisa dipercaya; cek live dari PC/homelab belum terverifikasi.

## v1.1.0 — 9 Des 2026

- Sumber Shinigami di fitur pengecekan update karya: cek update chapter/status/cover dari api.shinigami.io (gratis, tanpa key); tempel link series langsung terdeteksi.
- Tombol Pantau di halaman karya: langsung ke halaman pengecekan update dengan karya sudah terpilih.
- Tempel link judul di form pantauan → sumber dan External ID terisi otomatis (MangaDex, Jikan, AniList, Shinigami).

## v1.0.0 — 9 Des 2026

- Rilis berversi pertama — sebelumnya aplikasi tidak berversi.
- Fitur pengecekan update karya v1: pantau karya dari MangaDex, Jikan, dan AniList; tiap perubahan jadi proposal diff (kiri data lama, kanan data baru); apply hanya yang dicentang, tidak ada auto-apply.
- Import Arsip Buku + auto-metadata dari Jikan/TMDB, cover di-download ke storage lokal.
- Favicon PFL baru: kotak indigo bertuliskan PFL putih + garis emas.
- Search header rata kiri, tepat setelah tombol menu.
- Versi aplikasi tampil di footer sidebar + halaman Log Update ini.

## v0.9.0 — 8 Des 2026

- Rebuild full-stack: React + TypeScript + Vite + Tailwind, Fastify + SQLite + Drizzle (30 tabel), seed 11 karya / 30 karakter.
- PELY: asisten lokal 21 intent (termasuk tanya istri/pacar dari data relasi), halaman /pely + panel floating.
- Build public dan private terpisah: publik hanya wiki read-only, privat aplikasi lengkap + kunci password.
- Audit: CI yang sempat merah jadi hijau; search jadi 10 tipe FTS5; progress % per karya; halaman detail event; deskripsi Sienna, Anise, dan Kristina terisi.
- Sidebar bisa di-hide di desktop + jadi drawer di mobile; ikon hamburger; branding “PFL”.
