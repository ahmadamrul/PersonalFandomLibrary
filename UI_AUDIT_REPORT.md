# UI Audit Report — Pekerja C (v1.8.0)

Scope: foto kotak + overflow/layout + audit UI halaman harian +
Organisasi/Linimasa/Semesta/Lokasi. Bukan Wiki/WikiDetail (pekerja D),
bukan Layout/router/Collections/Settings/Tracker/Updates (A/B), dan
sejak penyesuaian batas terakhir SyncArsip/Import/Log/Health/Activity/
Pely hanya diaudit baca (judul halaman di Import/Sinkron Arsip/Kualitas
Data/Log Aktivitas sempat diubah ke Bahasa Indonesia sebelum batas itu
diumumkan — pekerja B perlu merekonsiliasi saat ekstraksi ke tab
Settings).

Tidak ada verifikasi visual live (browser/screenshot) dari pekerja ini;
bukti = test komponen/API + typecheck. Jangan klaim sempurna sebelum
screenshot desktop/HP + dark mode dicek saat integrasi/deploy.

## Akar overflow halaman karakter (kasus Eugene Lionhart)

- Layout utama tidak punya max-width; halaman detail ikut selebar
  viewport.
- `Card`/`Badge`/`PageHeader` tidak punya `min-w-0`/`break-words`:
  sebagai grid/flex item, konten panjang (deskripsi, nilai infobox,
  judul karya di badge) mendorong kartu melewati tepi kanan.
- Infobox: `dt w-36 shrink-0` + `dd` tanpa `min-w-0` — nilai panjang
  tidak membungkus.
- Grid dua kolom memakai `1fr` polos (min-content), bukan
  `minmax(0,1fr)`.

Perbaikan pola umum:

- `components/ui.tsx`: Card `min-w-0 break-words`; Badge
  `max-w-full break-words`; PageHeader judul/deskripsi `min-w-0
  break-words`, aksi `flex-wrap`; Button `min-h-10 max-w-full`;
  Input `min-w-0`; EmptyState `break-words`; komponen baru
  `Skeleton`/`CardGridSkeleton`.
- `index.css`: `overflow-x: clip` di html/body (tidak membuat scroll
  container, sidebar sticky aman), `img/video/svg { max-width:100% }`,
  `pre { overflow-x:auto }`, `body { overflow-wrap: break-word }`,
  `:focus-visible` outline aksen.
- Halaman baca dibatasi lebar: CharacterDetail/PersonDetail/
  OrganizationDetail/LocationDetail/UniverseDetail/Note/Theory/
  DiscussionDetail `max-w-5xl`, WorkDetail/Organizations `max-w-6xl`,
  Timeline/EventDetail `max-w-4xl`, semua `mx-auto min-w-0`.
- Infobox karakter/aktor: bertumpuk di layar sempit
  (`flex-col sm:flex-row`), `dd min-w-0 break-words`.
- Grid detail `md:grid-cols-[240px_minmax(0,1fr)]`,
  WorkWikiTab `lg:grid-cols-[280px_minmax(0,1fr)]`.
- Markdown: wadah `min-w-0 break-words`, code/link `break-all`.

## Foto kotak

Semua foto orang/karakter sekarang persegi panjang sudut membulat
`aspect-[3/4] rounded-xl object-cover object-top` (+ border), fallback
inisial ukuran sama:

- CharacterDetail: portrait utama `w-36 sm:w-40` (sebelumnya lingkaran
  h-24), relasi thumbnail `w-11 rounded-lg` + foto lawan relasi
  (API `findRelationships` kini menyertakan `portraitPath`).
- Characters + PublicHome: `w-16` (sebelumnya lingkaran h-14), lazy.
- WorkWikiTab: `w-14` (sebelumnya lingkaran h-12), lazy.
- PersonDetail: sudah kotak, diselaraskan `rounded-xl object-top`.
- WorkDetail cast drama: sudah kotak, `rounded-xl object-top`, lazy.
- CastFetchPanel: `w-14 rounded-xl object-top`.
- Chip anggota organisasi/peserta linimasa: foto kotak kecil
  `w-5 rounded-md` / kartu anggota-peserta `w-14 rounded-xl`.
- Cover karya tetap proporsi poster; badge/pill/progress/timeline
  dot/tombol PELY tetap bulat.
- Search: API hasil pencarian tidak membawa field foto — tidak
  ditambah thumbnail (klausul "bila ada foto"); kartu teks saja.
- Lazy-load: CoverImage + foto kartu/daftar `loading="lazy"
  decoding="async"`; portrait detail tetap eager. Belum ada varian
  thumbnail server-side — file portrait asli tetap diunduh untuk
  kartu kecil (sisa kekurangan, lihat bawah).

## Organisasi / Linimasa / Semesta / Lokasi

API (tanpa ubah skema, `apps/api/src/routes/story.ts`):

- Organisasi list/detail: `workTitle`, `universeName`, `parentName`,
  `childCount`, `memberCount`, `members[]` (maks 24; diturunkan dari
  `characters.affiliations` cocok nama organisasi, karya utama harus
  cocok bila keduanya ada; penting dulu). Catatan: anggota hanya
  muncul bila afiliasi karakter tercatat dengan nama yang sama —
  organisasi tanpa data afiliasi tampil "Belum ada anggota tercatat".
- Lokasi list/detail: `workTitle`, `universeName`, `parentName`,
  `childCount`.
- Semesta list: `workTitle` + `counts {locations, organizations,
  events}`.
- Events list/detail: `participants[]` (sebelumnya list tidak membawa
  peserta sama sekali), `workTitle`, `universeName`; peserta membawa
  `detailImportant` + `portraitPath`.

UI:

- Organizations: dikelompokkan per karya (fallback semesta/"Tanpa
  karya terkait") di dalam halaman pagination, kartu ikon+nama+
  induk+deskripsi+badge karya/semesta/sub-organisasi+chip anggota
  (penting bisa diklik, tidak penting teks polos, "+N lainnya"),
  label filter terlihat, hitungan hasil, skeleton loading, empty
  state dengan saran.
- OrganizationDetail: badge nama semesta asli, seksi Anggota kartu
  foto kotak, sub-organisasi, deskripsi `whitespace-pre-line`.
- Timeline → "Linimasa": garis vertikal + dot, penanda
  tanggal/chapter/episode badge aksen menonjol di atas judul,
  kepentingan/spoiler/verifikasi berlabel, link karya+semesta,
  deskripsi utuh (tidak di-clamp, tetap di balik spoiler),
  chip peserta foto kotak (penting klik, tidak penting polos),
  filter berlabel terlihat, hitungan + keterangan urutan kronologis.
- EventDetail: penanda sama, peserta kartu foto kotak.
- Universes/Locations: pola kartu sama dengan Organisasi (ikon
  kotak, nama, deskripsi, badge); semesta menampilkan hitungan
  lokasi/organisasi/peristiwa; lokasi menampilkan induk + jumlah
  sub-lokasi.
- UniverseDetail: judul seksi Indonesia + hitungan.

## Audit per halaman

Format: temuan → diperbaiki / sengaja tidak diubah + alasan.

- Dashboard → "Dasbor": statistik Inggris (Works/Characters/…) →
  Indonesia; "Tracking/PELY Insights/Data Quality" → Pelacakan/
  Wawasan PELY/Kualitas Data; kind "Note" → Catatan; badge tipe
  media pakai helper label A. Tidak diubah: seksi tetap spinner
  (bukan skeleton) — risiko layout shift kecil, dicatat.
- Library → "Perpustakaan": judul/empty Indonesia; badge tipe/status
  pakai `formatMediaTypeLabel`/`formatWorkStatusLabel`. Tidak
  diubah: tombol "Tambah Karya" di mode normal (CTA buat baru, bukan
  ubah/hapus; tidak konsisten dengan Characters yang menyembunyikan
  Tambah di mode Edit — keputusan koordinator). Density/grid tidak
  disentuh (fitur v1.7.5 sensitif).
- WorkDetail: tab Overview → Ringkasan, Personal → Pribadi, grup
  Note/Event → Catatan/Peristiwa, cast foto kotak, overflow guard.
  Tidak diubah: form ProgressPanel selalu tampil di mode normal
  (aksi utama pelacakan +1/Simpan; menggerbanginya di mode Edit akan
  merusak alur harian — laporkan ke user bila mau diubah). Tombol
  Pantau di mode normal dipertahankan (bukan ubah/hapus).
- CharacterDetail: lihat foto kotak + overflow; label
  Abilities/Relationships/Appearances/Gender → Kemampuan/Relasi/
  Kemunculan/Jenis kelamin; "Lihat di Graph" → Lihat Grafik.
- PersonDetail: infobox responsif, foto kotak, lebar baca.
- Characters → "Karakter": foto kotak, skeleton, nama break-words.
- Timeline/Organizations/Universes/Locations + detail: lihat atas.
- Notes/Theories/Discussions → Catatan/Teori/Diskusi (judul);
  detail lebar baca + break-words; form grid sudah `sm:` responsif,
  label sudah Indonesia. Tidak diubah: "Tambah …" di mode normal
  (alasan sama seperti Library); hapus sudah di mode Edit.
- Search → "Pencarian": label Indonesia. Tidak ada foto di hasil
  (API tidak mengekspos) — sisa kekurangan bila user mau thumbnail.
- PublicHome: foto karakter kotak, "Jelajahi Library/Timeline/
  Update Terbaru" → Perpustakaan/Linimasa/Pembaruan Terbaru, badge
  label helper. Hero tetap.
- Graph → "Grafik Relasi": tipe edge mentah (`belongs_to` dll) →
  `graphEdgeTypeLabel` Indonesia; node → simpul; tabel sudah
  `overflow-x-auto`; SVG `min-w-[560px]` di dalam Card
  `overflow-x-auto` (geser horizontal di HP, disengaja agar graph
  terbaca). Warna badge tipe simpul putih di atas warna kategori —
  kontras belum diverifikasi visual.
- Changelog → "Log Pembaruan".
- Wiki/WikiDetail: tidak disentuh (pekerja D). Temuan baca: judul
  seksi/empty state perlu dicek D untuk label Inggris + overflow
  galeri di HP.
- SyncArsip/Import/Log/Health/Activity/Pely: audit baca saja sejak
  batas terakhir. Temuan: tabel Import `min-w-[640px]` sudah di
  `overflow-x-auto` (belum jadi kartu di HP); judul Inggris sempat
  diubah C sebelum batas (Impor/Sinkron Arsip/Kualitas Data/Log
  Aktivitas) — B rekonsiliasi saat jadi tab Settings; loading masih
  spinner; label filter sebagian tanpa teks terlihat.
- Layout/sidebar/router/Collections/Settings/Tracker/Updates:
  tidak disentuh. Temuan: label sidebar B (Dashboard/Library/
  Universe/Timeline/Graph) belum sama dengan judul halaman C
  (Dasbor/Perpustakaan/Semesta/Linimasa/Grafik Relasi) — koordinator
  samakan satu istilah; tidak ada banner offline (perlu Layout);
  header search placeholder masih "library".

## Mode Edit (ubah/hapus hanya di mode Edit)

- Detail karakter/aktor/karya/wiki/catatan/teori/diskusi/semesta:
  sudah mode Edit (diverifikasi baca + test lama).
- Pelanggaran/inkonsistensi yang ditemukan: (1) tombol Tambah di
  Library/Wiki/Catatan/Teori/Diskusi/Semesta tampil di mode normal,
  sedangkan Characters menyembunyikannya di mode Edit; (2)
  ProgressPanel WorkDetail form simpan selalu tampil. Keduanya
  sengaja tidak diubah (alasan di atas) — perlu keputusan user/
  koordinator, bukan diam-diam diubah.

## Aksesibilitas & production-grade

- Diperbaiki: fokus keyboard terlihat global; tombol min-height
  40px; label filter terlihat di Organisasi/Linimasa; alt foto
  bermakna, inisial fallback `aria-hidden`; chip dekoratif alt
  kosong; skeleton daftar Karakter/Organisasi; lazy-load gambar
  kartu; kontras teks muted: token saat ini stone-600 di atas
  stone-50 (terang) dan zinc-400 di atas zinc-900-ish (gelap) —
  secara hitungan kasar di atas 4.5:1, tidak diubah; border terang
  sangat muda (dekoratif).
- Sisa kekurangan jujur: belum ada thumbnail server-side (foto asli
  untuk kartu kecil); skeleton belum di semua daftar (sebagian
  spinner); tabel Import/Graph di HP masih geser horizontal, belum
  kartu; belum ada banner offline/retry global; target sentuh chip
  kecil dan tombol ghost `px-2 py-1 text-xs` di mode Edit di bawah
  40px; dark mode + responsif tablet/HP belum diverifikasi visual;
  pagination daftar panjang sudah ada di list utama (12–20/halaman),
  relasi/anggota detail dibatasi 24 dari API dengan keterangan.

## Test

- Web baru/diubah: characterDetail (foto kotak, fallback, relasi
  foto+label+guard), workWiki, location-organization, knowledge
  (linimasa), dashboard, library, graph, changelog, event-detail,
  app — lolos pada run terkait.
- API baru: story agregat v1.8.0 (anggota organisasi, peserta list
  events, counts semesta) — story+characters 27 test lolos.
- Typecheck web + API bersih saat laporan ditulis (file pekerja
  lain bisa berubah sesudahnya).

## Bahan verifikasi deploy

1. Screenshot CharacterDetail Eugene (desktop + HP, terang+gelap):
   portrait kotak jelas, deskripsi/infobox tidak terpotong kanan.
2. Organizations: kelompok per karya, chip anggota muncul untuk
   organisasi yang karakternya punya afiliasi tercatat.
3. Linimasa: penanda chapter/tanggal menonjol, chip peserta,
   filter karya/semesta, HP tidak overflow.
4. Samakan istilah sidebar vs judul halaman.
5. Cek dark mode kartu/chip/badge baru + fokus keyboard (Tab).

---

# Integrasi v1.8.0 (koordinator)

Empat slice digabung: A Koleksi/helper label/error boundary,
B sidebar/Pengaturan-hub/Ranking/List Saya, C foto kotak/overflow/
audit halaman harian + Organisasi/Linimasa, D thumbnail Wiki/
galeri/infobox wiki. Galeri dipasang ke halaman karakter + aktor
(foto utama + lampiran, admin unggah/hapus hanya diinject router
privat, hanya tampil mode Edit). Label sidebar/judul tab disamakan
dengan judul halaman Bahasa Indonesia (Dasbor, Perpustakaan,
Semesta, Linimasa, Grafik Relasi).

Keputusan atas temuan mode Edit pekerja C:
- Tombol Tambah di level daftar (Perpustakaan, Catatan, Teori,
  Diskusi, Semesta) dipertahankan tampil: itu aksi utama halaman
  daftar ala website standar, bukan ubah/hapus data yang sudah ada.
  Ubah/hapus/ganti gambar tetap hanya mode Edit.
- Panel Progress di halaman karya tetap selalu tampil: pengecualian
  tracker harian yang sudah disepakati user sejak v1.7.8.

Verifikasi integrasi: test API full, test web full, typecheck,
build privat + publik, grep bundle publik, smoke server temp —
hasilnya dicatat di laporan rilis koordinator. Verifikasi visual
live (desktop/HP/dark mode) tetap wajib setelah deploy; laporan
ini tidak mengklaim sempurna.

Sisa kekurangan yang diketahui (jujur):
- Belum resize thumbnail server-side/srcset; kartu kecil memuat
  file gambar asli secara lazy-load.
- Lightbox belum swipe HP dan belum focus-trap penuh.
- Galeri publik hanya foto utama (lampiran privat menurut aturan).
- Koleksi belum ada UI buat/edit/hapus item + pagination koleksi
  sangat besar (pre-existing).
- Skeleton belum semua daftar; tabel Impor/Grafik di HP masih
  geser horizontal; belum banner offline; sebagian chip/tombol
  edit kecil <40px; kontras belum audit WCAG formal.
- Audit log PELY tidak ditampilkan di tab Pengaturan karena belum
  ada endpoint baca (bukan tombol mati).
- Ranking/List Saya mengambil semua karya+progress sekaligus;
  cukup skala library pribadi ratusan, bukan ribuan.
