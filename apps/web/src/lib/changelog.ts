/**
 * Log update (changelog) — data terstruktur, satu file ini sumbernya
 * untuk halaman /changelog. Harus dijaga sinkron dengan CHANGELOG.md
 * di root repo. Urutan: terbaru dulu. Hanya fakta terverifikasi.
 */

export interface ChangelogEntry {
  /** Nomor versi, mis. "1.0.0". */
  version: string;
  /** Tanggal rilis, ISO YYYY-MM-DD. */
  date: string;
  /** Butir perubahan, singkat, berbahasa Indonesia. */
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.8.21',
    date: '2026-12-30',
    changes: [
      'Podium Ranking kini dikelompokkan per skor: satu slot podium = semua karya dengan skor sama (mis. 11 karya skor 100/100 semuanya #1), tampil menumpuk (sampul ke-2/3 mengintip di belakang) + badge jumlah karya; klik slot membuka dialog berisi semua karya di peringkat itu, klik satu karya menuju halaman karya. Podium menampilkan 3 skor tertinggi (peringkat dense 1–2–3); grup 1 karya tetap link langsung seperti sebelumnya. Kriteria ranking tidak berubah (`rankWorks` tidak disentuh); list berperingkat dan bagian Belum dinilai tetap paginasi 20/halaman. Tes baru di `v180-nav-ranking-list.test.tsx`.',
    ],
  },
  {
    version: '1.8.20',
    date: '2026-12-30',
    changes: [
      'Lebar konten tab Ringkasan dan Wiki di halaman karya kini sama: satu konstanta layout bersama (`WORK_DETAIL_CONTENT_GRID_CLASS`, `md:grid-cols-[240px_minmax(0,1fr)]`) dipakai kedua tab — sebelumnya Wiki memakai `lg:grid-cols-[280px_...]` sehingga kolom kirinya lebih lebar dan konten bergeser saat pindah tab. Tes baru di `workWiki.test.tsx`.',
      'Bintang rating kini emas gradien + glow lewat komponen bersama baru `RatingStar` (pola yang sama dengan `FavoriteHeart`): dipakai `StarRating` (Ranking + List Saya), kartu Rating Tertinggi di Dashboard, kartu karya grid + list di Perpustakaan (menggantikan karakter `★` teks), dan editor rating personal di `RatingsPanel`. Skor penuh 100/100 tampil istimewa — gradien lebih terang + glow lebih kuat; bintang kosong tetap outline abu-abu. Tes baru `ratingStar.test.tsx` + `library.test.tsx` + `ratings.test.tsx`.',
      'Thumbnail kartu Karakter kini sinkron dengan tab Wiki: `GET /api/characters` mengembalikan `firstGalleryImagePath` via helper `findFirstGalleryImages()` yang sama (satu query per halaman, tanpa N+1); kartu Karakter dan home publik memakai `resolveCharacterImage()` (still → portrait → inisial). Kartu Pemeran tidak berubah (memang foto aktor). Tes baru di `character-gallery.test.ts` + `characterListStills.test.tsx`.',
    ],
  },
  {
    version: '1.8.19',
    date: '2026-12-30',
    changes: [
      'Halaman Ranking kini punya podium 3 teratas (emas/perak/perunggu, cover besar + rating, klik → halaman karya; urutan visual 2–1–3, belum dinilai tidak masuk podium) + list berperingkat dan bagian Belum dinilai dipaginasi 20/halaman (param URL `?page=` / `?upage=`, reset saat filter media/urutan berubah, clamp bila halaman melebihi total). Kriteria ranking tidak berubah (`rankWorks` tidak disentuh); seri peringkat menampilkan peringkat kompetisi (bisa dua #2). Tes baru di `v180-nav-ranking-list.test.tsx`.',
    ],
  },
  {
    version: '1.8.18',
    date: '2026-12-30',
    changes: [
      'Foto utama halaman detail karakter kini memakai still in-character pertama dari galeri (fallback headshot aktor, lalu inisial) — berlaku semua karakter: 136 karakter tampil still, 148 fallback (141 portrait, 7 inisial) dari 284. `GET /api/characters/:id` mengembalikan `firstGalleryImagePath` via helper `findFirstGalleryImages()` yang sama dengan tab Wiki (satu query, tanpa N+1); helper bersama `resolveCharacterImage()` dipakai kartu tab Wiki dan foto utama detail supaya tidak drift; `primaryImage` galeri ikut still pertama + dedup by src supaya still pertama tidak tampil dua kali di grid/lightbox. Tes baru di `character-gallery.test.ts` + `gallery.test.tsx`.',
      'Tab aktif halaman karya kini tersimpan di URL (`?tab=wiki`): tombol back (browser/mouse maupun tombol Kembali) dari halaman karakter kembali ke tab asal — Wiki → karakter → back → Wiki, Ringkasan → karakter → back → Ringkasan. Klik tab memakai `replace` supaya tidak menambah langkah back ekstra; param lain di URL dipertahankan. Tes baru di `workWiki.test.tsx` (`parseWorkDetailTab`).',
      'Ikon hati favorit baru (`FavoriteHeart`): hati terisi gradien merah→pink + glow halus, hati kosong outline abu-abu — dipakai judul "Karakter/Pemeran Favorit" di Dashboard, tombol toggle + badge favorit karakter dan pemeran (detail + daftar). Tombol filter "Favorit" yang aktif sengaja tetap hati putih polos (kontras di atas tombol berwarna). Tes baru `favoriteHeart.test.tsx`.',
    ],
  },
  {
    version: '1.8.17',
    date: '2026-12-29',
    changes: [
      'Foto pemeran tab Wiki kini memakai still in-character pertama dari galeri karakter (fallback headshot aktor, lalu inisial). `GET /api/works/:id/characters` mengembalikan `firstGalleryImagePath` per karakter via helper baru `findFirstGalleryImages()` (satu query untuk semua karakter, tanpa N+1). Tes regresi baru di `works.test.ts` + `workWiki.test.tsx`.',
    ],
  },
  {
    version: '1.8.16',
    date: '2026-12-29',
    changes: [
      'Tutup semua jalur bypass gate/kunci Selesai (audit menyeluruh kedua 29 Des 2026, P0-1 + P1-1/P1-2/P1-3/P1-7). Satu helper `markWorkCompleted()` kini satu-satunya jalan resmi menuju `completed`: cek `getWorkCompleteness` dulu (422 `INCOMPLETE_WORK` bila gagal), lalu buat/naikkan baris progress ke `completed` supaya tidak pernah ada karya Selesai tanpa baris progress. Dipakai `PATCH /api/works/:id` dan `POST /api/works` (karya baru yang minta `completed` ditolak 422 dan tidak jadi dibuat), `POST /api/works/:id/complete`, PELY (`UPDATE_WORK_STATUS`/`UPDATE_PROGRESS` — konfirmasi yang ditolak gate/lock kini 422, bukan 500, dan aksi tetap pending supaya bisa dilengkapi lalu dikonfirmasi ulang), apply proposal Arsip (status `completed` dicek gate sesudah field lain diterapkan; karya baru dari Arsip dibuat sebagai Rencana + peringatan `statusWarning`), dan bulk-apply (karya baru yang minta `completed` dibuat sebagai Rencana lalu dicek gate di akhir run; gagal → tetap Rencana + hasil `failed`). `DELETE /api/progress/:id` kini mengembalikan `works.status` ke `planned` supaya hapus baris `completed` tidak meninggalkan karya Selesai tanpa baris progress. Tombol "Tandai Selesai" baru di panel Progress halaman karya, memanggil `POST /complete`; pesan 422 server ditampilkan apa adanya bila gate gagal. Tes regresi baru di `completeness.test.ts`, `pely.test.ts`, `arsip-refresh.test.ts`, `progress-completed-lock.test.tsx`; ekspektasi `v187.test.ts` + `completeness.test.ts` (C-BARU-1) disesuaikan — bulk-apply tidak lagi bisa melahirkan karya Selesai tanpa lolos gate.',
    ],
  },
  {
    version: '1.8.15',
    date: '2026-12-29',
    changes: [
      'Perbaikan semua temuan P1 audit menyeluruh 29 Des 2026 (temuan P2 TIDAK disentuh). Kebocoran mode publik (P1-5, P1-6, P1-E1): rating personal kini disembunyikan di `GET /api/works`, `GET /api/works/:id`, dan filmografi `GET /api/persons/:id` (rating eksternal MDL/TMDB tetap tampil); filter `?minRating=` dan `?sort=rating` diabaikan di mode publik supaya rating tidak bisa dienumerasi/diurutkan; judul teori disaring dari graf publik; note dan markId privat plus path storage internal dicopot dari laporan kelengkapan di mode publik. Gate + kunci Selesai (P1-1, P1-2): `POST /api/works/:id/complete` kini BENAR-BENAR menandai Selesai (sebelumnya hanya mencatat log tanpa mengubah state) dan menolak karya yang gagal gate (422 `INCOMPLETE_WORK`); `PATCH /api/progress` juga menolak transisi ke `completed` bila gate gagal, dan baris yang sudah `completed` terkunci posisinya (chapter/episode/volume/season/page tidak bisa diubah; status boleh diubah kembali). Tanda kelengkapan (P1-3, P1-4): pembuatan dan pencabutan tanda "sudah dicari" kini tercatat di Log Aktivitas; endpoint baru `PATCH /api/works/:id/completeness/marks/:markId` untuk me-refresh note tanda (hanya note yang berubah), kolom `work_completeness_marks.updated_at` baru lewat migrasi 0029. Rate limit per-IP (P1-7): Fastify kini `trustProxy: true` dan nginx mengirim `X-Forwarded-For`, jadi `request.ip` adalah IP klien asli — sebelumnya semua klien berbagi satu bucket karena IP-nya selalu IP container nginx (172.29.0.3). Pencarian (P1-8): `searchResultLink` untuk Lokasi dan Organisasi kini mengembalikan rute detailnya (`/locations/:id`, `/organizations/:id`). Status ganda (C-BARU-1): bulk-apply kini menyelaraskan baris progress ke `works.status` (satu sumber kebenaran) — 5 baris live yang divergen sudah disinkronkan 29 Des 2026; tes `v187.test.ts` disesuaikan. Tes: 10 tes baru di `v184-public.test.ts` (kebocoran publik); ekspektasi galeri `v188.test.ts` diperbarui 15 karakter/48 foto menjadi 30 karakter/88 foto — datanya benar (ronde galeri kedua, cocok dengan live), hanya ekspektasi tes yang basi.',
    ],
  },
  {
    version: '1.8.14',
    date: '2026-12-28',
    changes: [
      'BUG navigasi filmografi (laporan user 28 Des 2026): klik judul "W" di filmografi Han Hyo Joo mendarat di Twelve Letters. Akar masalah: GET /api/persons/:id menghitung workId kredit eksternal lewat matchWork, yang memberi skor 85 untuk substring tanpa pengaman panjang minimum — huruf "w" cocok di dalam kata "tWelve". Perbaikan hanya di jalur filmografi: workId kini hanya dari matchWorkExactFilmography (kecocokan kanonis persis, skor 100) — matchWork global untuk alur resolve link yang dikonfirmasi manusia TIDAK diubah. Kanonikalisasi filmografi (normalizeTitle + & menjadi and + buang semua token the) menjaga varian sejati tetap ter-link (Legend of the Female General, Lighter & Princess); dedupe mergeFilmography memakai kunci kanonis yang sama supaya varian itu tampil sekali (entri library menang). Dampak terverifikasi atas data live 28 Des 2026: dari 3.552 kredit, yang ter-link jadi 284 (274 exact + 10 varian sejati); 107 link tebakan (skor < 100) hilang, hampir semuanya karya berbeda — pengecualian yang diketahui adalah edisi karya yang sama (2x The First Frost: Main CP Edition, 1x Falling into Your Smile (Movie)) yang sengaja tetap tidak ter-link; tautan seperti itu milik work_cast, bukan tebakan judul. Test updates.test.ts + v186-filmography.test.ts (5 test baru).',
    ],
  },
  {
    version: '1.8.13',
    date: '2026-12-28',
    changes: [
      'BUG relasi ganda (laporan user 28 Des 2026): pasangan resiprokal — dua baris A -> B + B -> A seperti bulk-add Happiness — tampil dua kali di halaman karakter yang sama (dua kartu "Suami Jung Yi-hyun" di halaman Yoon Sae-bom). Akar masalah: endpoint detail/relasi mengembalikan kedua arah tanpa dedup. Perbaikan: findRelationships kini mengembalikan satu kartu per (karakter lawan, displayLabel), utamakan baris outgoing (deskripsi dari sudut pandang karakter yang dibuka); relasi searah tetap tampil dari sisi yang dituju; label berbeda ke orang yang sama tetap tampil dua-duanya. Baris DB TIDAK dihapus — pasangan resiprokal itu sah dan dibutuhkan halaman karakter lawan, grafik, dan PELY. Test characters.test.ts (2 test baru).',
    ],
  },
  {
    version: '1.8.12',
    date: '2026-12-28',
    changes: [
      'Bintang rating personal di halaman karya kini selalu bisa diklik di build privat tanpa masuk mode Edit (laporan user 28 Des 2026: bintang tidak bisa diklik) — klik bintang langsung tersimpan otomatis (auto-save, PATCH works.rating seperti sebelumnya) dan tercatat di Log rating; tombol Hapus rating juga selalu tampil selama ada rating. Kontrol rating eksternal (Refresh rating otomatis, Tambah rating manual, edit/hapus rating manual) tetap di belakang mode Edit seperti sebelumnya. Test ratings.test.tsx (3 test baru) + detail-v178.test.tsx disesuaikan.',
    ],
  },
  {
    version: '1.8.11',
    date: '2026-12-19',
    changes: [
      'Validasi kelengkapan tambah karya (docs/aturan-upload.md, migrasi 0028, tabel work_completeness_marks): endpoint POST /api/works/:id/complete kini menolak karya yang belum lengkap (422 INCOMPLETE_WORK + daftar kekurangan persis) — cover, sinopsis, genre, karakter + foto + galeri min 3 foto, cast minimal 1 dengan 1 main, foto pemeran, filmografi minimal 1 kredit, sosmed terverifikasi untuk main cast; foto dicek file-nya benar ada di storage, bukan cuma path di DB. Butir hasil pencarian eksternal (sosmed + foto apa pun) yang sudah dicari tapi tidak ketemu bisa ditandai per-butir lewat endpoint marks (POST/GET/DELETE /api/works/:id/completeness/marks) supaya tidak memblokir — tandanya tersimpan di DB dan tetap tampil di laporan sebagai diterima-karena-sudah-dicari, dan bisa dicabut (butir kembali memblokir). Yang tidak bisa ditandai: sinopsis/genre/total episode/season/negara asal/karakter dan cast yang belum diisi, dan file yang hilang dari storage (itu kerusakan data). Test completeness.test.ts 10/10.',
      'Tombol Kembali di semua 11 halaman detail (Karakter, Karya, Wiki, Pemeran, Semesta, Lokasi, Organisasi, Peristiwa, Diskusi, Teori, Catatan): komponen bersama BackButton + helper hasPreviousHistoryEntry — kembali ke history sebelumnya sehingga query filter di URL pulih seperti BACK browser (perilaku v1.8.10 tidak diubah); kalau halaman dibuka langsung tanpa history, fallback ke halaman daftar induknya. Tiga halaman yang sebelumnya punya link Semua ... (Lokasi, Organisasi, Peristiwa) kini memakai tombol yang sama supaya perilaku seragam. Test backButton.test.tsx (7 test); total test web 343/343.',
    ],
  },
  {
    version: '1.8.10',
    date: '2026-12-14',
    changes: [
      'BUG filter list hilang setelah BACK (laporan user 14 Des 2026): di halaman Karakter, klik toggle "Favorit" → list jadi 3 karakter, tapi URL tetap /characters; buka 1 karakter lalu BACK → filter reset ke "Semua (63)". Akar masalah: filter Karakter hanya hidup di state halaman, tidak ditulis ke URL — saat BACK, halaman me-mount ulang dari state awal. Perpustakaan tidak kena karena tab-nya sudah sinkron ke URL (?tab=drama). Perbaikan: SEMUA halaman list kini memakai pola yang sama lewat hook bersama lib/urlFilters.ts — filter/tab ditulis ke query param (replace, seperti Library) sehingga URL jadi sumber kebenaran dan BACK/FORWARD browser mengembalikan filter yang sama. Karakter: ?favorite=true + ?media= + ?work= + ?page=; Pemeran: ?tab=favorit + ?occupation=Aktris|Aktor + ?page=; List Saya: ?media= + ?country= (?status= sudah dari URL sejak awal); Ranking: ?media= + ?sort=personal|external; Wiki: ?media= + ?work= + ?country= + ?sort= + ?page=; Catatan (?type=), Teori (?status=), Diskusi, Lokasi, Organisasi, Semesta, Linimasa (?universe=): ?work= + ?page=; Log Aktivitas + Log (tab Pengaturan): ?activityType=/?activityPage= dan ?logKind=/?logType=/?logPage=. Perilaku filter itu sendiri tidak diubah — hanya cara state-nya disimpan/dibaca; pencarian teks tetap lokal seperti di Perpustakaan, dan param ?favorite= diabaikan di build publik (favorit itu data pribadi). Test regresi v1810-url-filters.test.tsx (5 test, MemoryRouter beneran): Favorit Karakter menulis ?favorite=true lalu BACK filter tetap terpilih, deep link ?favorite=true langsung terfilter, tab Favorit Pemeran + pemisah Aktris menulis ?tab=favorit&occupation=Aktris lalu BACK tetap terpilih, chip Manhwa Wiki menulis ?media=manhwa lalu BACK tetap terpilih. Tanpa migrasi database dan tanpa script apply — cukup deploy seperti biasa.',
    ],
  },
  {
    version: '1.8.9',
    date: '2026-12-14',
    changes: [
      'BUG favorit karakter (laporan user 14 Des 2026): toggle hati Favorit di halaman detail karakter, lalu BACK ke daftar Karakter — hati tampil kosong, seolah favorit tidak tersimpan dan harus diklik ulang. Akar masalah di web (bukan server — PATCH isFavorite + GET sudah teruji menyimpan di API v1.8.4): mutasi favorit lama hanya invalidateQueries. Query daftar yang sedang tidak aktif (user lagi di halaman detail) hanya ditandai usang, tidak di-refetch; saat BACK, daftar me-mount ulang dan menampilkan cache lama (isFavorite=0) selama refetch berjalan — user melihat hati kosong. Perbaikan: toggle favorit kini meng-update SEMUA cache yang menampilkan status itu secara sinkron (optimistis) lewat helper baru lib/favorites.ts — query detail + semua query list di bawah prefix yang sama (daftar, filter Favorit, Dasbor "Karakter Favorit") — lalu invalidasi saat selesai untuk mengonfirmasi kebenaran server; bila PATCH gagal, cache di-rollback ke snapshot semula (bukan nyangkut terisi). Diterapkan di keempat tempat toggle: daftar + detail karakter, daftar + detail pemeran (pemeran punya pola bug yang sama). Tombol hati di dalam kartu <Link> juga diberi stopPropagation() (selain preventDefault() yang sudah ada) supaya klik aksi tidak pernah ikut menavigasi. Test regresi v189-favorite-back.test.tsx (8 test, mock server stateful + staleTime produksi 30 dtk): toggle di daftar tidak menavigasi, toggle lalu ke detail lalu BACK hati tetap terisi, toggle di detail lalu BACK hati di daftar langsung terisi (tanpa menunggu refetch), batalkan favorit lalu BACK hati kembali kosong, karakter baru difavoritkan muncul di filter Favorit, hal yang sama untuk pemeran, dan rollback saat PATCH 500. Tanpa migrasi database dan tanpa script apply — cukup deploy seperti biasa.',
    ],
  },
  {
    version: '1.8.8',
    date: '2026-12-13',
    changes: [
      'Dasbor dua kolom: seksi "Lanjut Baca/Tonton" dan "Sedang Dibaca/Ditonton" (atau "Rencana Berikutnya" sebagai fallback) kini berdampingan di layar lebar — urutan DOM dan logika slice tidak berubah (seksi 1 maks 2, seksi 2 sisanya maks 4).',
      'Halaman karya: seksi Rating (privat) pindah sejajar dengan Terkait dalam dua kolom (Rating kiri, Terkait kanan; di build publik Terkait full-width); grid dalam Terkait dikecilkan; baris "Rating progress" di kartu Pribadi dihapus (rating personal sudah ada di seksi Rating). Filmografi pemeran jadi daftar baris compact dalam satu kartu (thumbnail kecil, judul + peran + tahun + rating + badge) — jumlah kredit tidak dipotong.',
      'BUG filmografi — akar masalah ditemukan: docker/api.Dockerfile TIDAK menyalin person-credits.json ke image (tsc tidak meng-emit JSON), jadi apply-person-credits crash ENOENT di container dan tabel person_credits live kosong. Perbaikan: Dockerfile kini menyalin SEMUA src/db/*.json lewat satu pola wildcard supaya JSON baru tidak terulang ketinggalan; script loadData gagal dengan pesan jelas bila JSON hilang; findPerson mdlId cocok >1 baris kini ambigu (samakan dengan person-photos); tiap orang dilaporkan rekonsiliasinya (diharapkan vs cocok vs dilewati + jalur mdlId/nama); test regresi memastikan tiap JSON yang dirujuk script manapun tercakup COPY Dockerfile. Setelah deploy WAJIB jalankan apply-person-credits (dry-run dulu) — script ini terlewat di deploy v1.8.6/v1.8.7, jadi filmografi eksternal live masih kosong sampai script itu jalan.',
      'Galeri foto karakter (baru): tabel character_gallery_images (migrasi 0027) + character-galleries.json + script apply-character-galleries (idempoten, --dry-run, activity log) + tampil di halaman karakter (foto utama dulu, lalu foto galeri, dengan lightbox). Terisi 48 foto untuk 15 karakter: Fan Changyu 7, Xie Zheng 7, Yu Qianqian 1, Qi Min 4 (Pursuit of Jade, stills resmi MDL News/TMDB); Grid 4, Irene 3, Mercedes 2, Marie Rose 1, Yura 3, Jishuka 3 (Overgeared); Eugene Lionhart 3, Sienna Merdein 3, Anise Slywood 3, Kristina Rogeris 3 (Damn Reincarnation); Leo Plove 1 — semua diunduh ke storage/portraits/, bukan hotlink; URL TMDB disimpan bentuk image.tmdb.org/t/p/original/.... Yang belum lengkap dicatat: Yu Qianqian (2 foto, kurang 1), Fan Changning (1 foto, kurang 2 — tidak ketemu still tambahan), Marie Rose (2, gallery Fandom habis), Leo Plove (2, kurang 1), 8 karakter The Legendary Hero (1 foto — halaman Namu hanya me-rotate URL yang sama), Wen Yifan/Sang Yan/Zheng Yu/Chen Yanzhou (1 foto — tidak ketemu still tambahan). Foto fan edit / fan art / suggestive / identitas tak pasti yang ketemu saat riset sengaja tidak dipakai.',
      'Koreksi Sweet Games (v1.8.7 salah sampul): cover-fill.json memakai 7r3nEj_1f.jpg — dicek visual 13 Des 2026 ternyata foto wanita di pantai saat matahari terbenam, BUKAN poster drama. Sampul diganti poster resmi TMDB w500 (ZvlfjoGWYyKECjA0G3q9sN0L96.jpg, He Hongshan + Winwin di bawah payung) dengan cadangan poster resmi MDL (QJnp66_4f.jpg, 900x1600). Field lain sudah benar dan tidak diubah: MDL 731369, TMDB 229259, 24 episode 1 season, rating MDL 7.6/10 + TMDB 6.8/10, FL He Hongshan (An Ran) + ML Winwin (Yan Yue, sudah ada — tidak diduplikat), sinopsis sesuai MDL/TMDB. Platform dilengkapi jadi "Tencent Video, WeTV & iQIYI". Sutradara Ma Shanshan terverifikasi (CPOP HOME) tapi belum bisa disimpan — skema works tidak punya kolom sutradara (dicatat sebagai gap). Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau): apply-person-credits (WAJIB, terlewat sebelumnya), apply-character-galleries, apply-cover-fill (sampul Sweet Games yang benar), lalu apply-work-additions bila v1.8.7 belum di-deploy. Karena bulk-apply tidak menimpa data yang sudah ada, sampul + penerbit Sweet Games yang sudah terlanjur salah di DB live diperbaiki script sekali-pakai fix-sweet-games-cover (idempoten, --dry-run, hanya menghapus sampul bila bukan sampul yang benar) — jalankan SEBELUM apply-cover-fill.',
    ],
  },
  {
    version: '1.8.7',
    date: '2026-12-13',
    changes: [
      'Empat drama China baru lewat pola work-additions.json + script apply-work-additions (idempoten, ada --dry-run): Sweet Games (2023, 24 episode, Tencent Video & WeTV, MDL 7.6/10, TMDB 6.8/10), The Early Spring (2026, 24 episode, Youku & Netflix, MDL 8.5/10, TMDB 8.2/10, adaptasi web novel Zao Chun Qing Lang karya Gu Niang Bie Ku), A Journey to Love (2023, 40 episode, iQIYI, MDL 8.7/10, TMDB 8.1/10, naskah orisinal, Linmon Pictures), The Double (2024, 40 episode, Youku, MDL 8.8/10, TMDB 8.2/10, adaptasi novel Di Jia Qian Jin karya Qian Shan Cha Ke). Keempatnya status tamat, progress Rencana (belum mulai, episode 0), rating pribadi kosong (user tidak memberi rating), sinopsis Bahasa Indonesia tanpa spoiler ending, FL + ML + pendukung lengkap (28 pemeran, 28 karakter, 28 cast; Yang Chaoyue sebagai Jiang Li asli di The Double berperang guest), relasi utama FL-ML berlabel Kekasih. Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau): apply-work-additions, lalu apply-person-photos, apply-cover-fill, apply-person-socials.',
      'Foto 28 pemeran (semua foto profil utama MyDramaList, diunduh ke storage/portraits/, bukan hotlink) dan sampul keempat drama (Sweet Games + A Journey to Love dari MDL, The Early Spring + The Double dari TMDB w500, diunduh ke storage/covers/). Foto MDL dipakai varian besar (_5c 300x360 untuk foto pemeran, _1f untuk poster) karena varian kecil yang diriset (_5s 101x142, _1t 64x64) terlalu kecil untuk tampil. Winwin (Dong Si Cheng) dan Yang Chaoyue yang sudah ada di PFL tidak diduplikat — kredit drama baru ditambahkan ke entri mereka yang sudah ada. Media sosial resmi/terverifikasi untuk 10 pemeran baru (He Hong Shan, Jing Bo Ran, Liu Shi Shi, Liu Yu Ning, Wang Yi Zhe, Wu Jinyan, Wang Xingyue, Liang Yongqi, Li Meng, Joe Chen); sisanya dikosongkan karena tidak ketemu atau konflik, bukan dikarang.',
      'Pengaman nama kembar di work-additions + person-photos: entri yang membawa mdlId tapi namanya cocok ke baris yang mdlId-nya terisi dan berbeda kini ditolak (ambigu), bukan digabung ke orang yang salah — melindungi aktor Chen Kang (mdlId 95011, ada aktor lain bernama sama) dan aktor Wang Yi Zhe (mdlId 19296, jangan tertukar dengan aktris Wang Yizhe lahir 23 November 1995). Entri cast kini boleh membawa mdlId supaya cocok ke orang yang benar. Tanpa migrasi database baru (total tetap 26). Yang tetap kosong: gambar karakter (stills) ke-28 karakter — tidak ketemu dari sumber terverifikasi, jadi dicatat "belum lengkap", bukan memakai foto aktor sebagai gambar karakter; sosmed Douyin/Xiaohongshu Wu Jinyan dan Wang Xingyue (hanya nama tampil yang terverifikasi, tanpa user ID sehingga URL tidak bisa dibuat); tanggal lahir Qi Tian Qing (tahun belum pasti) dan mdlId Liu Xiao Bei, Qi Tian Qing, Zhang Ye Zi; sutradara/penulis Sweet Games (konflik antar sumber, tidak dimasukkan); link MDL A Journey to Love memakai ID polos tanpa slug (halaman MDL mengembalikan 500 saat verifikasi, jadi slug tidak terkonfirmasi).',
    ],
  },
  {
    version: '1.8.6',
    date: '2026-12-13',
    changes: [
      'Dasbor dirapikan: "Lanjut Baca/Tonton" kini hanya 2 karya teratas (paling baru diupdate); sisanya di seksi baru "Sedang Dibaca/Ditonton" (maks 4, tanpa duplikat, tombol +1 tetap jalan). Kalau tidak ada sisa, seksi itu jadi "Rencana Berikutnya" (maks 3) dengan tombol "Mulai Baca"/"Mulai Tonton" sekali klik — Rencana tidak pernah muncul dua kali.',
      'Favorit untuk pemeran/aktor: tombol hati besar di pojok foto halaman detail pemeran (sekali klik, tanpa mode Edit); halaman daftar Pemeran baru (/persons, privat) dengan tab Semua/Favorit dan pemisah Aktris/Aktor di dalam tab Favorit (berdasarkan kolom Pekerjaan — pemeran dari MDL yang Pekerjaannya kosong hanya tampil di "Semua", tidak ditebak dari nama); seksi "Pemeran Favorit" di Dasbor. Migrasi 0025 (kolom persons.is_favorite). Private-only seperti favorit karakter.',
      'Gambar 5 karakter Pursuit of Jade akhirnya terisi (selama ini cuma inisial): Fan Changyu, Xie Zheng, Yu Qianqian, Qi Min, Fan Changning — stills resmi drama dari artikel MyDramaList, diverifikasi visual satu per satu, lewat character-portraits.json (23 → 28 entri). Setelah deploy jalankan script apply-character-portraits sekali di container API.',
      'Tombol "Edit" redundan di bawah Sinopsis (tab Wiki halaman detail karya) dihapus — tombol itu bukan mengedit sinopsis, hanya toggle mode edit lokal. "Buat draf wiki dari data" dan "Edit halaman wiki" kini tampil langsung. Tombol Edit utama di header tetap satu-satunya Edit dan tetap mengedit sinopsis.',
      'Kunci Progress saat Selesai: posisi otomatis terisi ke total karya dan input + tombol +1 dikunci selama status Selesai; kunci TIDAK permanen — begitu status diganti ke Ditonton/Dibaca, Ditahan, atau Di-drop, kunci langsung lepas. Saat Rencana, posisi tidak bisa diisi. Label "Belum mulai" tidak lagi tampil untuk karya Selesai tanpa posisi.',
      "BUG filmografi diperbaiki sampai tuntas: filmografi kini juga menampilkan semua karya tempat pemeran tercantum sebagai cast (work_cast), termasuk Pursuit of Jade untuk kelima pemerannya (FL dan ML dicek eksplisit); ditambah filmografi lengkap dari TMDB/MDL lewat person-credits.json (126 kredit: Tian Xiwei 19, Zhang Linghe 17, Kong Xue'er 19, Deng Kai 35, Cao Yanning 10, Zhang Ruonan 26). Kartu filmografi menampilkan poster (diunduh ke storage) dan rating multi-sumber. Migrasi 0026. Setelah deploy jalankan script apply-person-credits sekali di container API.",
      'Media sosial pemeran diaudit: Instagram Zhang Miao Yi @kiimoucom DIHAPUS (link mati, pengganti terverifikasi tidak ketemu). Sosial resmi baru untuk pemeran Pursuit of Jade (8 tautan; Cao Yanning 0, sengaja). Setelah deploy: hapus dulu tautan IG @kiimoucom dari DB live, lalu jalankan bulk apply person-socials.',
      'Total episode/season kini tampil di infobox halaman detail karya (Total Episode, Total Season, Total Chapter, Total Volume, Total Halaman — masing-masing hanya bila datanya ada; mis. Pursuit of Jade: Total Episode 40, Total Season 1).',
    ],
  },
  {
    version: '1.8.5',
    date: '2026-12-13',
    changes: [
      "Foto 5 pemeran Pursuit of Jade akhirnya terisi (selama ini kosong): Zhang Linghe, Tian Xiwei, Kong Xue'er, Deng Kai, Cao Yanning — foto profil utama MyDramaList, diunduh ke storage/portraits/ (bukan hotlink) lewat pola baru person-photos.json + script apply-person-photos (idempoten, ada --dry-run). Orang dicocokkan by mdlId dulu lalu varian nama, foto yang sudah ada tidak ditimpa. Sekalian mengisi mdlId yang selama ini kosong: Tian Xiwei 28627, Kong Xue'er 40759, Deng Kai 20380, Cao Yanning 161188. Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau).",
      'Sampul Pursuit of Jade akhirnya terisi (selama ini kosong): poster resmi TMDB w500 (hash terverifikasi dari halaman serial TMDB), diunduh ke storage/covers/ lewat pola baru cover-fill.json + script apply-cover-fill (idempoten, ada --dry-run; cadangan poster MDL bila unduhan TMDB gagal). Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau).',
      'Ikon love di halaman detail karakter diperjelas: tombol hati v1.8.4 yang tadinya tombol ghost kecil di header dipindah jadi tombol hati BESAR menempel di pojok kanan bawah foto utama — kelihatan langsung tanpa mode Edit dan tanpa buka menu, sekali klik untuk favorit/batalkan; hati merah terisi = favorit (plus label kecil "Favorit" di bawah foto). Tetap private-only dan memakai state + mutation favorit yang sama seperti v1.8.4. Tanpa migrasi database baru (total tetap 24). Yang tetap kosong: backdrop (tidak didukung PFL) dan stills karakter resmi (tidak ditemukan dari sumber terverifikasi).',
    ],
  },
  {
    version: '1.8.4',
    date: '2026-12-13',
    changes: [
      'Drama China baru: Pursuit of Jade (逐玉, Zhu Yu) — 40 episode, 1 season, tayang 6–26 Mar 2026 di Tencent Video & iQIYI (juga Netflix), sutradara Zeng Qingjie, adaptasi novel JJWXC "Zhu Yu" karya Tuanzi Laixi. Status tamat, rating pribadi 10/10 (100/100), genre Romance, Historical, Drama, Action & Adventure. Pemeran utama Zhang Linghe sebagai Xie Zheng dan Tian Xiwei sebagai Fan Changyu; pendukung Kong Xue\'er (Yu Qianqian), Deng Kai (Qi Min), Cao Yanning (Fan Changning). Karakter Fan Changyu dan Xie Zheng (pasangan suami-istri) plus Yu Qianqian, Qi Min, Fan Changning. Data masuk lewat pola baru work-additions.json + script apply-work-additions (idempoten, ada --dry-run): karya dibuat bila belum ada, orang dicocokkan by mdlId/varian nama sehingga Tian Xiwei yang sudah ada di DB tidak diduplikat. Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau).',
      'Karakter Favorit: tiap karakter bisa ditandai favorit sekali klik (ikon hati) dari daftar Karakter dan halaman karakter — tanpa mode Edit, seperti tombol +1 progress. Filter "Favorit" di halaman Karakter dan seksi kecil "Karakter Favorit" di Dasbor (hanya muncul bila ada favorit). Favorit itu data pribadi: hanya di build private — API mode publik tidak mengirim isFavorite, filter ?favorite=true 404 di publik, dan tidak ada tombol favorit di build publik. Migrasi 0024 (kolom characters.is_favorite, total migrasi 24).',
      'Audit menyeluruh PFL (UI/UX, fitur, alur, banding Fandom/MyDramaList/AniList) — hanya rekomendasi, tidak dibangun di rilis ini; daftar terprioritasi ada di laporan v1.8.4.',
    ],
  },
  {
    version: '1.8.3',
    date: '2026-12-12',
    changes: [
      'Audit penuh klasifikasi komik satu per satu dari semua sumber lokal (seed, laporan Arsip/import/update, file update Nano Machine, laporan rating): daftar master 91 judul komik/novel dicek — 91 terklasifikasi (Manga 25, Manhwa 44, Manhua 11, Novel 5, Light Novel 5, Webtoon 1) + 6 judul live baru yang belum terverifikasi. Dua judul yang terlewat di v1.8.1/v1.8.2 ditambahkan: Nano Machine (Manhwa Korea, Naver Webtoon sejak 2020) dan One Piece (Manga Jepang, Weekly Shonen Jump sejak 1997).',
      "Tipe media baru 'Webtoon' (slug webtoon, label Webtoon): komik web berbahasa Inggris/global tanpa asal JP/KR/CN yang terverifikasi — Restart Demon King! (WEBTOON Canvas self-published, Cheezemate) pindah dari belum terklasifikasi ke Webtoon, tanpa negara asal. Tab Perpustakaan Webtoon sendiri, chip filter List Saya/Ranking/Wiki/Karakter, breakdown Dasbor, label Title Case, PELY kenal 'webtoon'.",
      'Filter negara kini jalan untuk komik/novel: script apply-comic-classification mengisi origin_country yang masih kosong — dari entri riset dulu (manga→Jepang, manhwa→Korea Selatan, manhua→China, novel/light novel sesuai asal bahasanya), lalu dari tipe media saat ini untuk judul tanpa riset; novel/light novel tanpa riset tidak ditebak, webtoon sengaja dibiarkan kosong. Form karya: negara asal terisi otomatis dari tipe komik bila masih kosong (bisa diubah); tetap wajib hanya untuk Drama/Series. Setelah deploy jalankan script sekali di container API (dry-run dulu bila mau).',
      'Enam judul dari Library live dicek satu per satu — semuanya belum terverifikasi dan masuk daftar manual, bukan digabung asal: Yarikon de Ita Game no Sekai ni, Watashi wa Juu-yon-sai no Shoujo ni Natte...; Tsuki no Joou to Hanabira no Musume; Taida na Akujo de wa Arimasen node, Watashi wa Tada no Zangyaku Kizoku desu; Suterare Ouji no Eiyuutan; The Yellow-haired Villain in the Exorcist World Is Actually Me; Dominating the Wasteland, Becoming the God of Chaos. Koreksi: 4 dari 6 padanan yang dikira ada di klasifikasi v1.8.2 ternyata tidak ada di file itu. Butuh cek link baca/cover di Arsip/PFL untuk memutuskan.',
      "Verifikasi ulang 6 judul yang buktinya paling lemah di v1.8.2 — semuanya terkonfirmasi dan tipenya tidak berubah: Sovereign of a Hundred Blades (Manga), The Giantess Who Unleashed My Inner Monster, Gods' Gambit, Juvenile Prison, Day Walker (Manhwa), The Great Villain Senior Brother (Manhua); buktinya diperkuat dengan sumber MAL/MangaBaka/MangaPark/Naver.",
      'Tanpa migrasi database baru (total tetap 23). Batasan jujur: daftar lengkap 137 karya live di homelab tidak ada di repo — ~38 karya lain di homelab tidak bernama di sumber lokal mana pun, jadi hanya bisa dicek dari dump database homelab (perintahnya di docs/reports/import/MANHUA_CLASSIFICATION_REPORT.md); keanggotaan One Piece di library disimpulkan dari contoh rating di laporan v1.7.6 dan belum terkonfirmasi dari dump DB — bila tidak ada, script melaporkannya not-found.',
    ],
  },
  {
    version: '1.8.2',
    date: '2026-12-12',
    changes: [
      'Klasifikasi sisa 65 judul selesai diriset per judul (MangaDex originalLanguage, AniList countryOfOrigin, Jikan type, Shinigami, Komiku, NovelUpdates, Naver/Kakao, MAL/Wikipedia): 16 Manga Jepang, 28 Manhwa Korea, 10 Manhua Cina, 5 Novel, 5 Light Novel, 1 belum terklasifikasi. Total di comic-classification.json kini 88 terklasifikasi + 1 belum (Restart Demon King! — seri Canvas self-published berbahasa Inggris tanpa asal JP/KR/CN yang bisa diverifikasi). Setelah deploy jalankan script apply-comic-classification sekali di container API (dry-run dulu bila mau); di database homelab sebagian besar judul akan diterapkan, sisanya dilaporkan not-found bila judul di DB berbeda.',
      'Entri riset novel/light_novel kini boleh mengoreksi karya yang selama ini dilabeli manga padahal bentuknya novel (mis. City Of Witches, i who command a thousand swords..., the extra of the bad ending game) — script hanya mengubah media_type, tidak menyentuh field lain; karya non-komik dilewati, tipe riset di luar manga/manhwa/manhua/novel/light_novel ditolak. Judul yang judulnya sama dengan novel tapi adaptasi komiknya ada dicatat di laporan supaya user bisa membalik bila yang dibaca justru adaptasinya.',
      'Tanpa migrasi database baru (total tetap 23) dan tanpa perubahan tampilan. Batasan jujur: tiga judul berisiko salah arah novel-vs-komik (Something as Simple as Reincarnation…, The Failed Hero Becomes the Great Evil King, worthless profession dragon tamer) — entri PFL-nya menaut ke novelnya, adaptasi komiknya ada dengan judul berbeda; dua judul bukti terlemah (Sovereign of a Hundred Blades, The Giantess Who Unleashed My Inner Monster — tidak ketemu di MangaDex) dan satu Shinigami 502 saat riset (The Great Villain Senior Brother…), semua dicatat di docs/reports/import/MANHUA_CLASSIFICATION_REPORT.md.',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-12',
    changes: [
      'Manga, Manhwa, dan Manhua dipisah beneran lewat field Tipe media yang sudah ada: tab Perpustakaan terpisah per tipe, chip filter List Saya/Ranking/Wiki/Karakter ada Manhua sejajar dengan hitungan, filter media di Wiki dan Karakter, PELY membedakan manga/manhwa/manhua. Tipe media sekarang mandatory: form tidak bisa disimpan tanpa tipe dan API menolak tipe kosong/tidak dikenal.',
      'Klasifikasi ulang komik lama: script apply-comic-classification mengoreksi media_type yang salah dari data riset terverifikasi per judul (8 Manga Jepang, 15 Manhwa Korea, 1 Manhua Cina, 1 belum terklasifikasi) dan dari bukti link tersimpan (MangaDex originalLanguage, AniList countryOfOrigin, Jikan type, Shinigami, Komiku Tipe) dengan konsensus bukti — konflik/tidak dikenal dilaporkan, tidak ditebak, idempoten, ada --dry-run. Jalur masuk diperbaiki: sync Arsip dan buat-dari-link tidak lagi meng-hardcode manga.',
      'Label Title Case di semua tampilan lewat satu helper: Light Novel, Manga, Manhwa, Manhua, status Rencana/Lagi Dibaca/Lagi Ditonton/Selesai/Ditahan/Di-drop, status karakter Hidup/Mati — tidak ada lagi label mentah huruf kecil seperti completed atau light novel. Teks Tipe: di halaman wiki lama dirapikan jadi Title Case oleh script yang sama.',
      'Genre dan Tag di form karya jadi dropdown multi-select checkbox dengan chip terpilih, pencarian, dan tambah baru eksplisit — tidak lagi ketik bebas pisah koma. Pilihan standar digabung genre/tag yang sudah ada di database, label Title Case, nilai simpan konsisten tanpa dobel kapitalisasi.',
      'Koleksi di-upgrade: kartu daftar berkolase thumbnail cover item, detail grid item, CRUD lengkap di mode Edit (buat/edit/hapus koleksi, tambah item lewat dropdown pencarian karya/karakter/pemeran, hapus item, urutan naik/turun persisten), duplikat ditolak ramah. Mode publik koleksi tetap tidak ada dan kontrol CRUD tidak masuk bundle publik.',
      'Dasbor redesain efektif: Lanjut Baca/Tonton paling atas dengan progress dan +1 cepat, Rencana Berikutnya, ringkasan status bisa diklik, breakdown media terpisah Manga/Manhwa/Manhua/Light Novel/Novel/Drama/Anime/Film/Series/Game dengan hitungan. Statistik Karakter/Semesta/Peristiwa/Catatan/Diskusi/Teori bukan kartu besar lagi, cukup satu baris ringkas di bawah.',
      'Negara asal karya wajib untuk Drama dan Series: dropdown Korea Selatan, China, Jepang, Indonesia, Thailand, Taiwan, Hong Kong, Amerika Serikat, Inggris, India, Filipina, Vietnam, Malaysia, Lainnya; form dan API menolak drama/series tanpa negara. Badge negara tampil di kartu/detail, filter negara di Perpustakaan/List Saya/Wiki, PELY paham dracin/drakor. Delapan drama yang sudah ada diisi China oleh script bila kosong; drama/series lain tanpa negara dilaporkan, tidak ditebak.',
      'Migrasi 0022 (urutan item koleksi) dan 0023 (works.origin_country), total migrasi 23. Setelah deploy jalankan script apply-comic-classification sekali di container API (dry-run dulu bila mau); exit 1 berarti masih ada daftar manual (konflik/belum terklasifikasi/drama tanpa negara), bukan script crash. Batasan: judul riset yang terpotong di laporan lama tidak exact-match dan dilaporkan not-found; klasifikasi runtime bergantung fetch sumber dari homelab, yang gagal masuk daftar belum terklasifikasi dengan alasan.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-12',
    changes: [
      'Audit UI menyeluruh standar website hosted + fix crash Koleksi: halaman /collections/watchlist-dracin sebelumnya crash total (Cannot read properties of undefined reading replaceAll) karena API item koleksi hanya mengirim entityType/entityId sedangkan web membaca judul/mediaType. API kini me-resolve entity terkait (karya, karakter, pemeran, semesta, lokasi, organisasi, peristiwa, wiki, catatan, teori, diskusi) lengkap judul/media/status/cover; entity yang sudah terhapus tampil jujur sebagai sudah dihapus tanpa link salah. Satu helper label bersama yang aman null/undefined dipakai di semua halaman, dan error boundary per route membuat satu halaman bermasalah tidak menjatuhkan seluruh aplikasi (pesan Bahasa Indonesia + tombol kembali).',
      'Sidebar standar web tracker/fandom: menu utama harian Dasbor, Perpustakaan, List Saya, Ranking, Wiki, Karakter, Koleksi, PELY; menu jarang dipakai masuk sub-menu collapsible Ensiklopedia (Semesta, Lokasi, Organisasi, Linimasa, Grafik Relasi) dan Pengetahuan (Catatan, Teori, Diskusi) yang mengingat keadaan buka/tutup; Search dobel di sidebar dihapus; label konsisten Bahasa Indonesia; judul tab per halaman; 404 ramah.',
      'Pengaturan jadi hub admin bertab: Umum (tema + keamanan akun), Data & Backup, Pembaruan, Sync Arsip, Impor, Aktivitas, Log, Kesehatan Data, dan PELY (pengaturan/status, chat PELY tetap di sidebar). Semua tab berfungsi penuh seperti halaman asalnya tanpa duplikasi logika; route lama /updates, /sync-arsip, /import, /activity, /log, /health redirect ke tab yang sesuai dengan query dipertahankan, jadi bookmark dan tombol Pantau tidak rusak.',
      'Tab baru Ranking dan List Saya (privat): Ranking peringkat karya dari rating personal bintang 1-5 dengan filter media dan opsi urutan rating eksternal, karya belum dinilai di bagian terpisah bukan rating 0. List Saya mengelompokkan karya Lagi Ditonton/Lagi Dibaca/Selesai/Ditahan/Di-drop/Rencana dengan filter media, posisi episode/chapter/halaman, tombol +1/-1, ganti status, dan rating bintang langsung; menyerap Tracker termasuk Goals, route /tracker redirect ke /list.',
      'Foto kotak jelas: portrait karakter, foto aktor, dan kartu cast jadi kotak/persegi panjang sudut membulat ukuran cukup besar (bukan lingkaran kecil terpotong), konsisten di halaman karakter/aktor, daftar Karakter, cast drama, relasi, dan wiki; fallback inisial ukuran sama; cover karya tetap poster. Overflow teks terpotong tepi kanan (kasus Eugene Lionhart) diperbaiki pola umumnya: lebar baca maksimum, min-w-0/break-words, infobox bertumpuk di HP.',
      'Wiki ala Fandom: kartu daftar Wiki kini ber-thumbnail cover kecil di kanan kartu sebaris teks; halaman wiki karya punya infobox detail lengkap (tipe, tahun, penulis, artis, studio, penerbit/platform, genre, status, total volume/chapter/episode), bagian Galeri (cover, portrait karakter penting, foto cast penting, lampiran gambar lokal) dengan lightbox, dan bagian Volume hanya bila datanya memang ada — tidak dikarang. Halaman karakter dan aktor punya Galeri foto (foto utama + lampiran) dengan lightbox; unggah/hapus foto galeri hanya di mode Edit dan tidak masuk bundle publik.',
      'Organisasi dan Linimasa lebih jelas enak dibaca: organisasi dikelompokkan per karya dengan karya/semesta terkait, deskripsi, dan chip anggota penting yang bisa diklik (tidak penting teks polos); linimasa vertikal dengan penanda tanggal/chapter menonjol, deskripsi utuh berlabel spoiler, filter karya, dan chip peserta event berfoto kotak; kartu Semesta/Lokasi diselaraskan polanya.',
      'Polish production-grade: loading skeleton, gambar lazy-load, target sentuh dan fokus keyboard, aria-label tombol ikon, alt text, empty/error state Bahasa Indonesia, dark mode konsisten di halaman baru. Tanpa migrasi database baru (total tetap 21); endpoint agregat baru hanya baca (galeri wiki, rating eksternal privat). Batasan jujur: belum verifikasi visual live desktop/HP/dark mode dan belum ada resize thumbnail server-side, jadi kartu kecil masih memuat file gambar asli secara lazy-load.',
    ],
  },
  {
    version: '1.7.9',
    date: '2026-12-12',
    changes: [
      'Perbaikan pencocokan nama aktor di bulk-apply: nama di database yang berbentuk “Nama Panggung (Nama Asli)” — mis. “Winwin (Dong Si Cheng)” — kini cocok dengan entri riset “Dong Sicheng”/alias “Winwin” lewat varian nama (nama utuh, nama tanpa kurung, isi kurung, bagian latin/CJK). Sebelumnya bulk-apply v1.7.8 melaporkan Dong Sicheng NOT-FOUND sehingga bio/tanggal lahirnya belum terisi. Pencocokan tetap persis per varian: bila cocok ke lebih dari satu orang hasilnya ambigu dan tidak diisi, tidak ditebak. Jalur media sosial aktor memakai pencocokan yang sama.',
      'Pendukung penting tampil penuh (kriteria user): NPC/pemeran pendukung yang sering muncul dan penting berpengaruh ke cerita ditampilkan kartu foto kecil + bisa diklik + halaman detail, yang tidak penting cukup teks nama. Migrasi 0021 sekali jalan mempromosikan pendukung billing 3 teratas per karya dan aktor yang muncul di 2+ karya, serta karakter yang punya relationship apa pun (termasuk rival/ally/mentor), ikut event, atau muncul di 2+ karya — tidak semua pendukung ditandai. Koreksi manual: toggle Tandai penting/Jadikan teks biasa di mode Edit halaman karya (aktor) dan daftar karakter; koreksi user tidak ditimpa backfill otomatis.',
      'Status karya satu sumber kebenaran: infobox STATUS dan panel Progress tidak bisa lagi berbeda (label Bahasa Indonesia yang sama, mis. Selesai). Mengubah status di panel Progress menyinkronkan status karya dan sebaliknya edit karya menyinkronkan progress, termasuk lewat PELY dan proposal Arsip. Panel Progress diperbaiki: status awal dari data yang ter-load (bukan default Rencana yang menimpa Selesai), tombol nonaktif saat data belum ter-load, dan menyimpan episode/chapter/halaman tanpa mengubah dropdown tidak mengubah status.',
      'Rekonsiliasi data lama di bulk-apply: progress Rencana yang posisinya sudah mencapai total (episode/chapter/halaman) dan status karyanya Selesai diubah jadi Selesai (kasus Sunshine Through the Rain Ep. 24/24), jumlah barisnya dilaporkan; Rencana yang belum mencapai total tidak disentuh.',
      'Tanpa perubahan skema (migrasi 0021 hanya backfill tanda penting). Setelah deploy, jalankan ulang script apply-detail-backfill sekali (idempoten): Dong Sicheng terisi, rekonsiliasi status jalan, 3 proposal sinopsis yang kemarin dilewati tetap dilewati.',
    ],
  },
  {
    version: '1.7.8',
    date: '2026-12-12',
    changes: [
      'Detail ala Fandom: halaman aktor kini punya infobox (tanggal lahir + umur terhitung, tempat lahir, kewarganegaraan, pekerjaan, nama lain) + biografi; halaman karakter punya infobox (gender, tanggal lahir, umur, status, ras/spesies, pekerjaan/gelar, afiliasi, kemampuan, pertama muncul) + deskripsi + kepribadian. Form edit untuk semua field baru (privat).',
      'Relationship berlabel terstruktur (Istri, Suami, Selir, Kekasih, Pacar, Tunangan, Mantan, Naksir sepihak, Suka belum terkonfirmasi, Bercita-cita jadi selir, Ibu, Ayah, Kakak/Adik, Sepupu, Cucu, Kakek/Nenek, Teman, Sekutu, Rival, Mentor) dikelompokkan Pasangan/Keluarga/Lainnya di halaman karakter, bisa ditambah/edit label/hapus dari mode Edit. Naksir sepihak dan aspirasi selir tidak pernah dihitung pasangan oleh PELY — istri Grid tetap 6, Leo tetap 0 istri dan 2 pacar.',
      'Kriteria kepentingan (keputusan user): pemeran/karakter utama dan pendukung yang penting (istri/pacar/selir MC, pasangan utama, keluarga inti MC, antagonis/rival utama, pemeran pendukung drama peran besar) dilengkapi + namanya bisa diklik; pendukung yang tidak terlalu penting cukup nama teks biasa tidak bisa diklik di cast, daftar karakter, dan relationship, tanpa bio/detail dan tanpa backfill.',
      'Data riset terverifikasi (bulk-apply idempoten, hanya mengisi yang kosong, tidak menimpa edit user): 14 pemeran utama drama (bio Bahasa Indonesia, tanggal/tempat lahir, kewarganegaraan, pekerjaan), 30 karakter penting (infobox, kepribadian, deskripsi diperdalam), 32 relationship berlabel, 11 sinopsis karya (8 drama tanpa spoiler ending + 3 manhwa; deskripsi lama yang sudah panjang dipertahankan sebagai proposal). Umur/tanggal lahir karakter yang tidak kanon dikosongkan, tidak dikarang.',
      'Backfill aktor otomatis (privat, pemeran utama/penting saja): tombol Lengkapi bio & tanggal lahir per orang dan untuk semua pemeran utama; sumber MyDramaList dulu (Born/Birthplace/Nationality/Also Known As/Biography dari body halaman), TMDB cadangan bila key ada. Hanya field kosong yang diisi, jeda sopan antar orang, laporan per orang (terisi/tidak ada data/gagal + alasan, termasuk MDL 403 Cloudflare) dan activity log. Cast add yang sudah ada ikut mengisi field baru.',
      'UI bersih seperti web asli: mode normal murni membaca — semua aksi ubah/hapus/tambah (ganti/hapus gambar cover/foto aktor/portrait, edit field, media sosial, relationship, rating manual, link baca, cast, lampiran, goal, pantauan, percakapan PELY) hanya muncul setelah klik Edit, dengan tombol Selesai untuk keluar; konfirmasi hapus tetap ada; mode publik tetap tanpa edit/hapus. Kartu cast jauh lebih kecil dan rapat (grid banyak kolom); pendukung tidak penting jadi baris nama polos, bukan kartu foto besar.',
      'Panel Progress menonjol di halaman karya dan bisa di-update cepat tanpa mode Edit (fungsi tracker harian): status per media (Lagi Ditonton untuk drama/anime/series, Lagi Dibaca untuk manhwa/buku, Selesai, Ditahan, Di-drop, Rencana), posisi episode+season / chapter / halaman+volume dengan tombol +1 dan input angka, persen selesai dan riwayat progress (termasuk halaman). PELY bisa menjawab selir/mantan/naksir, bio dan tanggal lahir aktor/karakter, dan update halaman.',
      'Perubahan data: migrasi 0020 — persons +birth_date/birth_place/nationality/occupation/alt_names/detail_important; characters +birth_date_text/gender/age_text/status/species/occupation_title/detail_important; character_relationships +label; reading_progress +current_page; works +total_page; progress_history +page. Backfill migrasi menandai pemeran utama dan ujung relationship partner/family sebagai penting.',
      'Ensiklopedia/Wiki tidak lagi 0: 11 halaman wiki beneran untuk karya utama (3 manhwa + 8 drama) berisi ringkasan, sinopsis, karakter utama + relationship presisi (istri/pacar/selir/naksir sepihak), dunia/universe & sistem kekuatan manhwa, timeline/event, trivia, dan sumber; spoiler_level major untuk manhwa dan mild untuk drama (sinopsis drama tanpa spoiler ending), source_verification community. Bulk-apply hanya membuat halaman bila karya belum punya wiki — wiki edit user tidak ditimpa. Karya lain tidak dibuatkan template kosong: tab Wiki karya punya tombol Buat draf wiki dari data (di balik mode Edit) yang menyusun draf markdown dari deskripsi, karakter, relationship, cast, dan event yang sudah ada. Dashboard kini menampilkan hitungan Ensiklopedia (Wiki) dari halaman yang benar-benar ada.',
      'Batasan: deploy homelab belum dilakukan dari sini — setelah deploy jalankan script apply-detail-backfill lalu backfill aktor dari UI. MDL pernah menjawab 403 Cloudflare dari homelab dan halaman orang MDL diakses by id tanpa slug (redirect belum terverifikasi), jadi backfill bisa melaporkan failed dengan alasan jelas; data riset bulk-apply tidak bergantung ke MDL. Rating TMDB tetap butuh TMDB_API_KEY.',
    ],
  },
  {
    version: '1.7.7',
    date: '2026-12-12',
    changes: [
      'Perbaikan pagination menu Log (privat): filter jenis (Penambahan/Edit/Penghapusan) kini diterapkan di server, jadi total halaman mengikuti hasil terfilter. Sebelumnya filter hanya diterapkan di client pada item halaman saat ini sedangkan total halaman dihitung tanpa filter — label “Halaman 1 dari 17” tetap tampil walau hasil filter kosong, dan entri jenis terpilih di halaman lain tidak pernah kelihatan. Ganti filter kembali ke halaman 1; hasil kosong tidak lagi menampilkan pagination.',
      'Entri Log lama (sebelum v1.7.6) kini menampilkan judul entitasnya — mis. nama karya pada entri penambahan cast manual — yang di-resolve server dari entitas terkait bila masih ada, bukan hanya label generik “Karya”. Detail diff entri lama tetap tidak tercatat karena memang tidak pernah disimpan; tidak ada yang dikarang.',
      'Batasan: tanpa migrasi dan tanpa perubahan data. Deploy homelab + cek visual menu Log (filter Edit/Penghapusan dan label pagination-nya) belum dilakukan.',
    ],
  },
  {
    version: '1.7.6',
    date: '2026-12-11',
    changes: [
      'Rating multi-sumber di halaman karya (privat): rating personal kini bisa diedit langsung sebagai bintang 1–5 (disimpan sebagai nilai 0–100 yang sama seperti rating dari Arsip, bintang dikali 20); rating eksternal otomatis dari TMDB (opsional, butuh key — tanpa key tampil tidak tersedia, bukan error), AniList, MyAnimeList, dan MangaDex diambil lewat tombol refresh dari sumber yang tertaut (watchlist/link baca; TMDB dicari dari judul) dan bersifat read-only; rating Netflix, WeTV, MyDramaList, dan Webtoon ditambah manual (nilai, skala, URL sumber wajib) dan boleh diedit/dihapus — Netflix tidak terhubung API apa pun, ratingnya dicari lalu diketik manual. Di bawahnya ada Log rating: riwayat tiap perubahan nilai (personal maupun eksternal, termasuk dari Arsip Refresh), dan fetch yang nilainya tidak berubah tidak menulis log.',
      'Menu Log baru di sidebar (privat): log perubahan sistem secara keseluruhan — history edit + penambahan + penghapusan karya/karakter/entitas lain dari Activity Log, disisipi milestone rilis dari changelog, kronologis dengan filter jenis (Penambahan/Edit/Penghapusan/Rilis) dan tipe entitas. Tiap entri menampilkan detail lengkap: field yang diubah, nilai lama → baru, siapa yang mengubah, kapan, dan entitas terkait. Edit karya/karakter/universe/lokasi/organisasi/event/catatan/teori/diskusi/wiki/koleksi kini tercatat ke Activity Log dengan detail old/new per field (sebelumnya belum tercatat). Log rating tetap hanya di halaman karya, bukan di menu Log.',
      'Form Daftar pantauan (watchlist) di halaman Pembaruan jadi link-only: cukup tempel link judul, resolve jalan otomatis (debounce, tanpa klik; tombol Kenali link tetap ada) dan karya yang cocok tampil terpilih — dropdown Karya/Sumber/External ID disembunyikan di balik toggle “isi manual” untuk link yang tidak dikenali. Kalau karya yang cocok sudah tertaut ke Arsip, link baca Arsip-nya ikut tampil dan bisa ditambahkan ke karya sekali klik (link yang sudah ada tidak diduplikat/ditimpa).',
      'Kesehatan link: link baca dicek saat Refresh Arsip dan saat resolve link, plus tombol Cek link di bagian Link baca halaman karya (baru, privat — daftar link baca karya, tambah/hapus manual). Link mati ditandai “Link mati” + alasannya (HTTP 404/5xx, DNS gagal, timeout); situs ber-bot-check/Cloudflare yang menjawab 403 ditandai “Tidak bisa dicek”, bukan mati.',
      'Perubahan data: migrasi 0019 — tabel baru work_external_ratings (rating eksternal per karya) dan rating_history (riwayat rating), plus kolom link_health di proposal Sync Arsip. Data lama tidak diubah; rating personal yang sudah terisi tetap.',
      'Batasan: deploy homelab + cek visual bagian Rating/Link baca/menu Log/form watchlist belum dilakukan. Rating TMDB butuh TMDB_API_KEY (belum diatur — tampil tidak tersedia). Cek kesehatan link saat Refresh dibatasi 60 URL per refresh supaya tidak memperlambat; sisanya tampil belum dicek.',
    ],
  },
  {
    version: '1.7.5',
    date: '2026-12-11',
    changes: [
      'Library kembali memakai pagination bernomor (infinite scroll v1.7.2 dihapus): tidak ada lagi muat otomatis saat scroll atau tombol "Muat lagi" — halaman dipilih lewat nomor halaman + tombol Sebelumnya/Berikutnya, dengan hitungan "Menampilkan X–Y dari Z karya".',
      'Ukuran halaman grid adaptif: diukur dari grid yang benar-benar ter-render (jumlah kolom hasil auto-fill pada density saat ini) × 3 baris tetap — kartu paling besar 3 kolom × 3 baris = 9 per halaman; kartu dikecilkan, kolom bertambah, isi halaman ikut bertambah supaya grid halaman penuh selalu penuh tanpa slot kosong. Ganti density atau resize jendela menghitung ulang ukuran halaman dan kembali ke halaman 1. Halaman terakhir boleh menampilkan sisa yang lebih sedikit (137 karya tidak habis dibagi).',
      'Tampilan list juga berpaginasi (tanpa infinite scroll) dengan ukuran halaman tetap 12 baris. Ganti filter, sort, pencarian, atau tab kembali ke halaman 1; halaman lama tetap tampil saat pindah halaman, dan error pindah halaman tampil di footer dengan tombol coba lagi tanpa menghapus daftar.',
      'Batasan: deploy homelab selesai 11 Des 2026 dan cek visual Library lolos (footer v1.7.5, pagination bernomor, grid penuh 18/halaman di density awal dan 9/halaman di kartu paling besar).',
    ],
  },
  {
    version: '1.7.4',
    date: '2026-12-11',
    changes: [
      'Halaman orang kini punya bagian media sosial: daftar tautan (Instagram, Weibo, Douyin, Xiaohongshu, X, TikTok, YouTube, atau Lainnya) dengan handle bila ada dan penanda akun terverifikasi — tampil di mode privat maupun publik. Di mode privat, tautan bisa ditambahkan (platform, handle opsional, alamat web, dan centang terverifikasi hanya untuk akun resmi yang sudah dicek, bukan akun fans) dan dihapus per tautan dengan konfirmasi dua langkah. Semua tautan diketik manual; tidak ada pengambilan data dari platform mana pun, dan tautan yang sama tidak bisa disimpan dua kali untuk orang dan platform yang sama.',
      'Perubahan data: tabel baru person_social_links (migrasi 0018) — id, id orang, platform, handle, alamat web, penanda terverifikasi, dan waktu; tautan ikut terhapus kalau orangnya dihapus. Dua tautan Instagram terverifikasi yang sudah ada di data awal (Yang Chaoyue, Zhang Ruonan) tidak diubah — keduanya tetap sebagai tautan level karya.',
      'Bulk apply sekali-pakai: data 141 tautan sosmed untuk 94 pemeran (dari riset 8 drama, 205 baris pemeran — 65 tautan terverifikasi, sisanya akun resmi yang sumbernya tercatat tapi centang verifikasinya tidak teramati langsung) + script yang mencocokkan orang by nama persis atau nama ternormalisasi; boleh dijalankan ulang — yang sudah ada dilewati, yang gagal/tidak ketemu dilaporkan tanpa mengubah yang sudah ada. Dijalankan di homelab setelah deploy, di dalam container API.',
      'Batasan: deploy homelab + bulk apply 141 tautan selesai 11 Des 2026 (4 tautan Winwin sempat gagal karena nama, diperbaiki lalu di-apply ulang); cek visual bagian media sosial di halaman orang masih pending.',
    ],
  },
  {
    version: '1.7.3',
    date: '2026-12-10',
    changes: [
      'Foto karakter kini bisa dipasang dari halaman detail karakter (mode privat) lewat tombol ganti foto: tempel URL gambar atau pilih file dari perangkat; foto disimpan lokal di server seperti foto pemeran, dan tampil di kartu Characters, halaman detail, beranda publik, dan tab wiki karya. Sebelumnya foto karakter yang sudah tersimpan tidak tampil karena path-nya dipakai mentah sebagai alamat gambar; sekarang semua tempat itu memakai resolver yang sama dengan foto pemeran. Hapus foto kembali ke inisial (konfirmasi dua langkah).',
      'Unduhan foto karakter memakai daftar host yang lebih luas dari cover karya: ditambah CDN gambar Namu Wiki dan CDN gambar statis Fandom Wiki — keduanya hanya menyajikan file gambar statis dan jadi sumber art resmi 23 portrait karakter yang terverifikasi 10 Des 2026. Cover karya tetap memakai daftar host yang lama.',
      'Bulk apply sekali-pakai: data 23 portrait resmi + script yang mencocokkan karakter by nama persis, mengunduh tiap foto lewat helper yang sama, dan mengisi foto karakter; boleh dijalankan ulang — yang sudah berfoto dilewati, yang gagal dilaporkan tanpa mengubah foto yang sudah ada. Dijalankan di homelab setelah deploy, di dalam container API.',
      'Batasan: bulk apply 23 portrait selesai di homelab 11 Des 2026 (23 applied, 0 gagal); cek visual 23 foto karakter di halaman Characters masih pending. Tujuh karakter tanpa art resmi terverifikasi tetap tanpa foto. Dua gambar Damn Reincarnation (Anise Slywood, Kristina Rogeris) berasal dari infobox Fandom Wiki — art resmi, tapi mediumnya (panel manhwa vs ilustrasi novel) tidak terdokumentasi eksplisit di halaman file wiki.',
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-10',
    changes: [
      'Library kini memakai infinite scroll: saat scroll mendekati bawah, karya berikutnya dimuat otomatis dan ditambahkan ke grid yang sudah ada — tidak ada lagi tombol halaman dan ruang kosong besar di bawah baris kartu terakhir. Tombol "Muat lagi" tetap tampil selama masih ada halaman berikutnya (dipakai kalau pemuatan otomatis gagal atau dimatikan), dan hitungan "Menampilkan X dari Y karya" ikut bertambah setiap halaman baru dimuat. Ganti filter, tab, sort, atau pencarian kembali ke halaman pertama. Berlaku di tampilan grid dan list, dan di build privat maupun publik.',
      'Batasan: deploy homelab + cek visual live bahwa ruang kosong di bawah grid sudah terisi karya berikutnya saat scroll belum dilakukan.',
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-10',
    changes: [
      'Pemeran kini bisa diisi secara manual per karya: form di bagian Pemeran (mode privat) menerima nama aktor, nama karakter, peran (Utama/Pendukung/Tamu), tautan foto, tautan halaman orang MyDramaList, dan filmografi (satu drama per baris, "Judul — Karakter (Tahun)") — berguna saat pengambilan otomatis dari server ditolak (MyDramaList diblokir Cloudflare dari homelab, kunci TMDB belum ada). Data yang diketik langsung disimpan tanpa mengambil data dari sumber mana pun; foto diunduh dan disimpan lokal di server seperti sebelumnya, dan kalau gagal pemeran tetap tersimpan tanpa foto. Baris filmografi yang tidak terbaca dilewati dengan peringatan.',
      'Baris pemeran yang salah ketik bisa dihapus dari kartu pemeran (mode privat, konfirmasi inline dua langkah, bukan dialog browser) — hanya baris pemerannya yang dihapus; orang dan filmografinya tetap. Kartu pemeran kini menampilkan peran (Utama/Pendukung/Tamu).',
      'Perubahan data: kolom peran ditambahkan ke daftar pemeran, dan syarat "orang harus punya id sumber" dihapus supaya entri manual tanpa tautan bisa disimpan; migrasi mempertahankan data pemeran yang sudah ada secara utuh.',
      'Batasan: deploy homelab + pengisian pemeran manual live untuk 8 drama + cek visual form belum dilakukan.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-10',
    changes: [
      'Rating dari Arsip kini ikut refresh: kalau komik Arsip punya rating (0–5) dan rating PFL berbeda atau masih kosong, proposal Update membawa rating barunya (dikonversi ke skala 0–100) — tampil sebagai baris diff lama → baru di kartu proposal, dan baru diterapkan saat proposal diterapkan. Rating Arsip 0 berarti belum dinilai, jadi tidak pernah menimpa rating PFL dengan 0. Rating yang sudah ada di kartu Library tampil sebagai "★ 80/100" (mode privat). Aturan merge chapter (chapter lebih tinggi DAN waktu lebih baru) tidak berubah.',
      'Data pemeran (cast) untuk drama: halaman karya kini punya bagian Pemeran — foto, nama asli aktor, dan nama karakter — dengan halaman detail orang yang menampilkan biografi dan filmografi (drama lain yang pernah dimainkan, menaut ke karya library bila judulnya cocok). Pengambilan data dua langkah (preview dulu, lalu simpan yang dipilih) dari MyDramaList (utama, tanpa kunci) dengan cadangan TMDB bila kuncinya terpasang; foto profil diunduh dan disimpan lokal di server, tidak pernah hotlink. Kalau satu foto gagal diunduh, pemeran tetap tersimpan tanpa foto dan kegagalannya dilaporkan. Mode publik menampilkan Pemeran dan halaman orang read-only, tanpa tombol pengambilan.',
      'Tempel link MyDramaList kini dikenali di halaman cek update karya: link drama /{id}-{slug} dan link orang /people/{id}-{slug}; link orang ditolak dengan pesan jelas karena bukan link judul.',
      'Batasan: fetch pemeran MyDramaList dari server homelab belum terverifikasi (dari VM diblokir Cloudflare, HTTP 403 — dari IP residensial kemungkinan lolos seperti Komiku dulu, tapi belum terbukti); live fetch TMDB butuh kunci yang belum dipasang; refresh live yang membawa rating + deploy homelab belum dilakukan.',
    ],
  },
  {
    version: '1.6.6',
    date: '2026-12-10',
    changes: [
      'Batas panjang nama file di route cover dinaikkan dari 100 jadi 255 karakter: 46 cover dengan nama file 101–122 karakter (format id acak + slug judul + cover + waktu) sebelumnya ditolak server sebelum sempat dibaca, jadi kartunya tampil inisial — sekarang semuanya tampil. Tidak ada file yang di-rename dan tidak ada perubahan database.',
      'Tempel link di halaman cek update karya kini tetap mengenali karya walau metadata sumber tidak bisa diambil: kalau link-nya mengarah ke karya yang sudah ada (lewat tautan tersimpan yang sama atau slug judul di link), karya itu langsung terpilih di dropdown dan kegagalan fetch tampil sebagai peringatan, bukan kegagalan seluruh kenali link. Kalau tidak ada karya yang cocok, error seperti dulu.',
      'Batasan: deploy homelab + cek live 46 cover di Library + retry tempel link MangaDex belum dilakukan.',
    ],
  },
  {
    version: '1.6.5',
    date: '2026-12-10',
    changes: [
      'Fallback cover dari penyimpanan Arsip saat apply: kalau tautan cover di proposal gagal diunduh (misalnya 404 atau host tidak terjangkau dari server), apply kini mencoba sekali lagi dengan file cover yang tersimpan di bucket "covers" Arsip — dicari lewat daftar isi bucket berdasarkan id komik — sebelum menyerah. Kalau fallback berhasil, cover terpasang seperti biasa dan pemakaiannya tercatat di log aktivitas; kalau keduanya gagal, error gabungan menyebut kedua percobaan supaya jelas apa yang sudah dicoba. Berlaku untuk proposal Baru maupun Update; kegagalan satu proposal tidak menggagalkan yang lain. Tanpa konfigurasi Supabase di server, fallback dilewati diam-diam dan error aslinya yang dikembalikan.',
      "Batasan: retry live dua proposal sisa (Komik Please Don't Die! dan Teacher's Efforts) + deploy homelab belum dilakukan.",
    ],
  },
  {
    version: '1.6.4',
    date: '2026-12-10',
    changes: [
      'Cover dari penyimpanan Arsip: refresh kini menemukan cover yang tautannya kosong di katalog — file cover di bucket "covers" (jalur <id-user>/<id-komik>/<nama-file>) dicari lewat daftar isi bucket, dan tautan cover berupa path relatif dibangun jadi URL publik. Ringkasan refresh menampilkan statistik cover: berapa dari tautan, berapa dari path, berapa dari daftar bucket, berapa yang masih tanpa cover. Karya yang sudah masuk library tapi cover-nya kosong kini muncul sebagai proposal Update cover-only begitu cover-nya ketemu — terapkan seperti biasa, tidak ada backfill khusus.',
      'Grid Library seragam: judul kartu grid di-clamp 2 baris dengan area judul tinggi tetap, jadi semua kartu dalam satu baris tingginya sama walau judulnya panjang; judul lengkap tampil di tooltip. Teks judul tidak diubah (data Arsip verbatim).',
      'Cover rusak tidak lagi menampilkan ikon gambar rusak: semua gambar cover (Library grid + list, halaman karya, tab Wiki, beranda publik, thumbnail proposal) kini jatuh ke placeholder inisial kalau file-nya gagal load — sama seperti saat cover memang kosong.',
      'Batasan: listing bucket asli + tampilan grid belum dicek visual di browser; refresh live setelah deploy masih diperlukan supaya proposal cover-only terbentuk.',
    ],
  },
  {
    version: '1.6.3',
    date: '2026-12-10',
    changes: [
      'Jendela konfirmasi untuk terapkan sekaligus di halaman sinkronisasi Arsip: bukan lagi dialog JavaScript bawaan browser — kartu di tengah dengan ikon, judul, dan tombol Batal/Terapkan; tidak ada proposal yang diterapkan sebelum Terapkan ditekan di jendela itu. Terapkan per baris tetap langsung tanpa jendela.',
      'Progress saat terapkan sekaligus berjalan: jendela berubah ke status berjalan — spinner + teks "Menerapkan X dari N proposal…" + bilah progress + judul yang sedang diproses; tombol ditutup selama berjalan; selesai → ringkasan (diterapkan X, gagal Y + judul gagal + alasan singkat). Tombol Terapkan di baris juga menampilkan loading saat prosesnya berjalan.',
      "Tiga host cover ditambahkan ke allowlist: thumbnail.komiku.org (CDN thumbnail Komiku), komikindo.ch, dan cdn.toonverse.net (CDN ToonVerse). Ketiganya terbukti di refresh live 10 Des 2026: cover God of Martial Arts, Komik Please Don't Die!, dan Teacher's Efforts ditolak HANYA karena host-nya belum ada di daftar. Validasi MIME + batas 10 MB + timeout tidak berubah.",
      'Error apply kini persisten: migrasi baru menambah kolom last_error di tabel proposal; saat apply gagal (per baris maupun terapkan sekaligus), pesan error disimpan dan tampil di kartu proposal sampai diterapkan/ditolak/dibangun ulang oleh refresh. Sebelumnya error hanya ada di banner hasil yang hilang saat reload.',
      'Batasan: verifikasi live dengan kunci service_role asli + halaman sinkronisasi Arsip belum dicek visual di browser.',
    ],
  },
  {
    version: '1.6.2',
    date: '2026-12-10',
    changes: [
      'Terapkan sekaligus di halaman sinkronisasi Arsip: satu tombol menerapkan semua proposal pending sekaligus (loop di server), dengan konfirmasi yang menyebut jumlah proposal dulu; ringkasan hasil menampilkan berapa yang diterapkan, berapa konflik yang dilewati, dan mana yang gagal.',
      'Proposal cover-only: komik Arsip yang chapter dan waktunya tidak memicu update tapi cover-nya belum ada di PFL kini tetap diusulkan sebagai Update yang hanya mengubah cover; aturan AND untuk chapter tidak berubah.',
      'Proposal kini membawa data lengkap: deskripsi (catatan Arsip), genre (label kind genre), dan link baca (sumber komik) — Baru menyimpannya saat diterapkan; Update mengganti deskripsi/genre dan menambah link yang belum ada. Link buatan user tidak pernah dihapus, dan genre Arsip yang kosong tidak menghapus genre PFL.',
      'Migrasi baru menambah kolom deskripsi/genre/link di tabel proposal; proposal pending lama (v1.6.0) tidak punya field baru — tekan Refresh lagi setelah update supaya proposal dibangun ulang.',
      'Batasan: verifikasi live dengan kunci service_role asli + halaman sinkronisasi Arsip belum dicek visual di browser.',
    ],
  },
  {
    version: '1.6.1',
    date: '2026-12-09',
    changes: [
      'Slider kepadatan di toolbar Library (privat saja): satu kontrol untuk mode grid dan list, tersimpan di localStorage, default = tampilan sekarang.',
      'Mode grid: kolom tetap diganti auto-fill minmax — dikecilin, kolom nambah 4 → 5 → 6 → 7 → 8 → 9 (mentok 9); jendela disempitin, kolom ngurang sendiri.',
      'Mode list: slider mengatur skala baris 100% → 25% — thumbnail dari ukuran sekarang turun proporsional sampai seperempat, padding dan gap ikut mengecil; teks menyusut lebih pelan supaya tetap terbaca.',
      'Menahan Ctrl sambil menggulir mouse di area Library juga mengubah kepadatan (ala zoom Windows Explorer).',
      'Batasan: kontrol hanya di build privat — halaman Library juga dipakai build publik, jadi di build publik density selalu 0; belum dicek visual di browser.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-09',
    changes: [
      'Refresh katalog Arsip dari Supabase (hanya dibaca, kunci service_role dari env server): tiap judul yang mau ditambah atau diubah muncul sebagai proposal — Baru, Update, atau Konflik — dengan beda lama-vs-baru (chapter, cover, status); tidak ada yang berubah sebelum Apply eksplisit.',
      'Aturan merge AND (lebih ketat dari last-write-wins v1.5.0): update hanya diusulkan kalau chapter Arsip LEBIH TINGGI DAN waktu Arsip LEBIH BARU; kalau satu sisi chapter lebih tinggi tapi sisi lain waktu lebih baru → Konflik, user pilih sisi manual. Aturan yang sama dipakai dorongan chapter v1.5.0 (push basi kini ditolak sebagai stale).',
      'Apply proposal: Baru membuat karya + link Arsip + progres + cover (best-effort); Update mengubah chapter/cover/status + riwayat progres kalau chapter berubah; Konflik sisi PFL menandai applied tanpa mengubah data; apply ulang = no-op. Satu proposal pending per komik Arsip.',
      'Cover Arsip hanya di-download saat Apply; cover lokal yang sudah ada tidak pernah diusulkan diganti. Halaman refresh Arsip (privat saja) dengan checkbox + apply/reject massal dan per baris.',
      'PFL tetap jalan penuh tanpa Supabase: refresh adalah satu-satunya fitur yang bergantung ke Supabase — tanpa kunci di .env server, refresh menjawab 503 dan semua fitur lain tidak terpengaruh; PFL tidak pernah menulis ke Supabase dan tidak pernah menyimpan/log kunci.',
      'Batasan: verifikasi live dengan kunci service_role asli belum dilakukan (langkah homelab: user menaruh kunci di .env server, restart API, cek halaman refresh Arsip); halaman refresh Arsip belum dicek visual di browser.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-09',
    changes: [
      'Sinkronisasi chapter dengan Arsip Buku Gua: endpoint dorong chapter dari Arsip (upsert progres baca + tulis riwayat kalau chapter berubah + simpan link komik Arsip ke karya) dan endpoint tarik semua chapter dari PFL.',
      'Cocok karya via ID/slug, lalu link komik Arsip yang sudah tersimpan, lalu judul ternormalisasi; judul tak dikenal tidak membuat karya baru; push basi ditolak (last-write-wins pakai waktu kiriman); link yang bentrok ditolak.',
      'PFL tetap tanpa Supabase: tidak ada kode, env, atau SDK Supabase — sync diinisiasi dari sisi Arsip saat HP di Tailscale; di luar itu Arsip tetap jalan lokal + Supabase seperti biasa.',
      'Batasan: sisi Flutter Arsip belum dibangun; kolom progres Arsip belum dikonfirmasi — kontrak endpoint sengaja generik supaya sisi Arsip tinggal memetakan kolomnya sendiri; verifikasi live dari PC/homelab belum dilakukan.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-09',
    changes: [
      'Tema tersimpan di server: ganti tema sekali, berlaku sama di semua device dan browser (tidak lagi hanya localStorage per alamat).',
      'Endpoint baru untuk tema di server (privat saja; mode public 404, tanpa sesi 401; hanya dark|light, selain itu 400); tema disimpan di application_settings key theme.',
      'Tema tetap tersimpan lokal sebagai fallback: kalau server tidak terjangkau atau belum login, toggle tetap jalan; halaman login tetap pakai tema lokal.',
      'Batasan: verifikasi live dari PC/homelab belum dilakukan — langkah user: git pull + rebuild + cek tema di dua device.',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-09',
    changes: [
      'Flow link di halaman cek update karya: tempel link judul sumber saja (MangaDex, Jikan, AniList, Shinigami, Komiku) → judul, status, dan chapter/cover terdeteksi tanpa isi External ID manual.',
      'Karya di library dicocokkan otomatis dari judul (normalisasi lowercase + buang tanda baca; skor 100 cocok persis, 85 mengandung, token-overlap %; threshold 60) — kalau cocok, karya terpilih otomatis.',
      'Kalau tidak cocok, tombol “Buat karya baru dari link ini” membuat karya dari metadata + menambah watchlist dalam satu klik; cover gagal di-download tidak menggagalkan pembuatan; duplikat judul → 409.',
      'Endpoint baru resolve link (tanpa tulis DB; 400 link tidak dikenali, 502 sumber gagal) dan buat karya dari link (201).',
      'Batasan: Komiku dari VM/server non-Indonesia ditolak Cloudflare 403 (gagal graceful, verifikasi live dari PC/homelab masih tertunda); tidak ada auto-apply proposal; kolom External ID tetap ada sebagai fallback manual.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-09',
    changes: [
      'Sumber Komiku di fitur cek update karya: cek chapter/status dari komiku.org (fetch HTML, gratis, tanpa key); tempel link judul atau chapter langsung terdeteksi.',
      'Chapter desimal ikut dihitung (mis. 489.5); chapter terbaru = nilai maksimum dan total chapter = chapter terbaru.',
      'Status “End” → tamat, “Ongoing” → sedang dibaca; nilai status lain tidak ditebak.',
      'Tidak ada proposal cover dari Komiku (og:image tidak terbukti).',
      'Batasan: Cloudflare menolak fetch dari VM (HTTP 403) — cek gagal graceful per karya; tanggal di tabel chapter Komiku tidak bisa dipercaya; cek live dari PC/homelab belum terverifikasi.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-09',
    changes: [
      'Sumber Shinigami di fitur pengecekan update karya: cek update chapter/status/cover dari api.shinigami.io (gratis, tanpa key); tempel link series langsung terdeteksi.',
      'Tombol Pantau di halaman karya: langsung ke halaman pengecekan update dengan karya sudah terpilih.',
      'Tempel link judul di form pantauan → sumber dan External ID terisi otomatis (MangaDex, Jikan, AniList, Shinigami).',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-09',
    changes: [
      'Rilis berversi pertama — sebelumnya aplikasi tidak berversi.',
      'Fitur pengecekan update karya v1: pantau karya dari MangaDex, Jikan, dan AniList; tiap perubahan jadi proposal diff (kiri data lama, kanan data baru); apply hanya yang dicentang, tidak ada auto-apply.',
      'Import Arsip Buku + auto-metadata dari Jikan/TMDB, cover di-download ke storage lokal.',
      'Favicon PFL baru: kotak indigo bertuliskan PFL putih + garis emas.',
      'Search header rata kiri, tepat setelah tombol menu.',
      'Versi aplikasi tampil di footer sidebar + halaman Log Update ini.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-12-08',
    changes: [
      'Rebuild full-stack: React + TypeScript + Vite + Tailwind, Fastify + SQLite + Drizzle (30 tabel), seed 11 karya / 30 karakter.',
      'PELY: asisten lokal 21 intent (termasuk tanya istri/pacar dari data relasi), halaman /pely + panel floating.',
      'Build public dan private terpisah: publik hanya wiki read-only, privat aplikasi lengkap + kunci password.',
      'Audit: CI yang sempat merah jadi hijau; search jadi 10 tipe FTS5; progress % per karya; halaman detail event; deskripsi Sienna, Anise, dan Kristina terisi.',
      'Sidebar bisa di-hide di desktop + jadi drawer di mobile; ikon hamburger; branding “PFL”.',
    ],
  },
];
