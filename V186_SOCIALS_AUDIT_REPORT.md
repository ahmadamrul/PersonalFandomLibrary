# Laporan Audit Media Sosial Pemeran — PFL v1.8.6

Audit + perbaikan media sosial pemeran: Instagram mati Zhang Miao Yi,
pengisian sosial 5 pemeran Pursuit of Jade, dan cek sampel sosial
pemeran lain. Tanggal riset: 13 Des 2026.

Aturan yang dipakai: hanya akun resmi/terverifikasi; link mati dihapus
(ditandai + alasan di laporan ini) — tidak ada mekanisme penanda link
mati di kode/data sosial, jadi diterapkan di level data/laporan sesuai
tugas (tidak dibangun sistem baru). Data diubah hanya di
`apps/api/src/db/person-socials.json` + tes regresi di
`apps/api/src/__tests__/person-socials-bulk.test.ts`.

## 1. Zhang Miao Yi — Instagram @kiimoucom DIHAPUS (link mati)

- Dihapus: Instagram `@kiimoucom` (`https://instagram.com/kiimoucom`)
  dari entri Zhang Miao Yi. Weibo `@张淼怡`
  (`https://weibo.com/n/张淼怡`) tetap — tidak ada bukti link itu mati.
- Alasan: Instagram menjawab "Sorry, this page isn't available" untuk
  @kiimoucom; percobaan fetch profil juga mengembalikan "no public
  profile data" (akun tidak ada / tidak tersedia). Handle ini memang
  pernah jadi akunnya (Famous Birthdays, KPopSingers, dan banyak akun
  fans menunjuk @kiimoucom; Verified Handles masih mendaftarkannya),
  tapi sekarang tidak bisa dibuka — kemungkinan dihapus / diganti nama.
- Pengganti yang terverifikasi TIDAK KETEMU, jadi tidak ditebak:
  klaim yang bersaing — `@zhangmiaoyi0913_` (hanya disebut di bio akun
  fans), `@zhang_miao_yi_official` (akun mirip fans, 6 follower, tidak
  terverifikasi), `@zhangmiaoyiofficial_` (218 follower, tidak
  terverifikasi) — tidak ada satu pun yang didukung sumber resmi /
  centang biru / MDL / TMDB. Kalau user bisa menunjukkan handle baru
  yang resmi, tinggal tambahkan lewat form manual di halaman orang.
- Catatan deploy: hapus link ini dari DB live juga — bulk apply hanya
  menambah, tidak menghapus. Caranya: buka halaman orang Zhang Miao Yi
  di aplikasi lalu hapus tautan Instagram @kiimoucom lewat tombol hapus
  (DELETE /api/persons/:id/socials/:socialId), atau hapus baris
  `person_social_links` yang platform=instagram dan
  url=https://instagram.com/kiimoucom untuk orang tersebut. Setelah itu
  jalankan bulk apply seperti biasa untuk 8 tautan baru di bawah.

## 2. Pursuit of Jade — sosial baru (8 tautan, 4 orang)

| Orang        | Instagram                                                              | Weibo                                   | Douyin / Xiaohongshu                                                                                           |
| ------------ | ---------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Zhang Linghe | @zhanglinghe__1230 ✓                                                   | 张凌赫z ✓                               | — tidak ketemu URL yang bisa diverifikasi                                                                      |
| Tian Xiwei   | @vv.tian ✓                                                             | 田曦薇 ✓ (UID 2731935637)               | ada akunnya (±15,1 jt Douyin, ±3,9 jt XHS per fan tracker) tapi TIDAK ketemu URL profil yang bisa diverifikasi |
| Kong Xue'er  | @sherrykong7777 (belum terkonfirmasi badge)                            | THE9-孔雪儿 (belum terkonfirmasi badge) | — tidak ketemu                                                                                                 |
| Deng Kai     | @kai9950208 (belum terkonfirmasi badge; tidak aktif sejak 22 Sep 2020) | 邓凯-Kai (UID 2874676653)               | — tidak ketemu                                                                                                 |
| Cao Yanning  | —                                                                      | —                                       | — tidak ada satu pun yang bisa diverifikasi                                                                    |

Detail + sumber verifikasi per tautan (juga tercatat di field `source`
di `person-socials.json`):

- **Zhang Linghe — IG @zhanglinghe__1230, verified: true.**
  Metro.Style (9 Apr 2026) + tangkapan layar profil terverifikasi
  (centang biru, 5 jt follower); Verified Handles
  (verifiedhandles.org/64818622901). Catatan: satu artikel
  (Women's Weekly) menulis @zhanglinghe_1230 (satu underscore) —
  itu typo; yang benar dua underscore, sesuai Metro.Style, tangkapan
  layar profil, dan Verified Handles.
- **Zhang Linghe — Weibo 张凌赫z, verified: true.**
  Profil Weibo: 18,9 jt follower, label "众星时代演员 张凌赫";
  HerWorld menyebut 18 jt+ fans Weibo. URL bentuk nama
  `weibo.com/n/张凌赫z` (UID numerik tidak ketemu di sumber terbuka;
  bentuk /n/ + verified: true sudah ada presedennya di data, mis.
  Xu Kai dan Zhou Yi Ran).
- **Tian Xiwei — IG @vv.tian, verified: true.** Postingan IG
  @vv.tian: verified author, 2,4 jt follower (Apr 2026);
  chineseidioms.com (1 jt+ follower @vv.tian). Handle ini juga sudah
  tercatat di memori sebagai IG terverifikasinya.
- **Tian Xiwei — Weibo 田曦薇, verified: true.**
  `weibo.com/u/2731935637` — "@田曦薇 的个人主页", 14,4 jt follower,
  label "演员田曦薇".
- **Kong Xue'er — IG @sherrykong7777, verified: false.** KProfiles
  (Personal Instagram: @sherrykong7777); akun resmi WeTV men-tag
  @sherrykong7777 sebagai Kong Xueer (18 Mar 2026). Konflik sumber:
  CPOP HOME menulis kong_xueerr7, thecityceleb menulis
  @kongxueer_snow — dipakai yang di-tag akun resmi WeTV; badge biru
  belum teramati, jadi verified: false.
- **Kong Xue'er — Weibo THE9-孔雪儿, verified: false.** KProfiles +
  CPOP HOME (Weibo: THE9-孔雪儿). DramaWiki menautkan Weibo lama
  weibo.com/2pmyoona dan studio weibo.com/u/7372106981 (akun studio,
  bukan personal) — tidak dipakai.
- **Deng Kai — IG @kai9950208, verified: false.** Metro.Style
  (22 Apr 2026) menautkan langsung ke profil IG ini; profil:
  邓凯-Kai, 156.669 follower; akun tidak aktif sejak 22 Sep 2020
  (Metro.Style). Badge belum teramati.
- **Deng Kai — Weibo 邓凯-Kai, verified: false.**
  `weibo.com/u/2874676653` — UID ini diambil dari kolom Website di
  profil Instagram resminya sendiri (@kai9950208); nama 邓凯-Kai
  dikonfirmasi Metro.Style + Hello Singapore.
- **Cao Yanning — 0 tautan (sengaja tidak dimasukkan).** Aktris anak,
  debut 2024. Satu YouTube Short mengkredit "cao yanning Official
  Douyin Account" tanpa handle/URL; artikel Tonboriday hanya
  mencantumkan gambar berlabel "Weibo" tanpa tautan. Tidak ada
  handle/URL yang bisa diverifikasi di platform mana pun, jadi tidak
  ditebak — sesuai aturan, yang tidak terverifikasi dikosongkan.
- **Yang tidak ketemu URL-nya (dilaporkan, bukan ditebak):** Douyin
  Zhang Linghe (dia memang posting di Douyin, tapi tidak ketemu URL
  profil), Douyin + Xiaohongshu Tian Xiwei (akunnya ada menurut fan
  tracker, URL profil tidak ketemu), Douyin/Xiaohongshu Kong Xue'er
  dan Deng Kai.

Total data sekarang: **98 orang, 148 tautan** (sebelumnya 94 orang,
141 tautan: +4 orang, +8 tautan baru, −1 tautan mati).

## 3. Cek sosial pemeran lain (sampel)

Cakupan: semua yang terkait Pursuit of Jade (di atas) + sampel 8
handle Instagram lain — 6 yang paling meragukan menurut laporan
11 Des 2026 (verified: false, sumber tunggal) + 2 pemeran utama
paling sering dipakai. Metode: pencarian web atas handle + postingan
terbaru; curl anonim ke instagram.com tidak bisa dipakai (semua
handle, termasuk yang hidup, dialihkan ke halaman login yang sama).
Hasil:

- **Hidup / terkonfirmasi (5):** @liangjingkang_ (Liang Jing Kang —
  postingan asli 24 Jul 2026, 27 rb follower; Verified Handles juga
  mendaftarkannya), @zeawo (Yao Chi — postingan asli Jun–Jul 2026,
  280 rb follower), @jennyy_lyzzz (Li Yu Zhen — komentar MDL
  mengonfirmasi ini akun IG-nya), @thechenarthur (Arthur Chen —
  akun fans men-tag-nya, thecityceleb + KProfiles mencantumkannya),
  @sosoalive7 (Xu Kai — postingan 11 Des 2026 oleh verified account
  sosoalive7; Metro.Style).
- **Tidak terbukti mati, tapi tetap satu sumber / belum terkonfirmasi
  (3, TIDAK diubah):** @bluelan1979 (Lan Cheng Lung — hanya
  thecityceleb yang menulisnya, tidak ada postingan IG yang ketemu),
  @linboyang00 (Lin Bo Yang — tidak ada bukti langsung yang ketemu di
  pencarian; sumber aslinya satu postingan IG), @vc_fire_0523
  (Hu Wen Xuan — hanya KProfiles). Ketiganya dibiarkan apa adanya
  (verified: false) karena tidak ada bukti link-nya mati; butuh cek
  langsung di Instagram (login) untuk memastikan.
- **Mati / dihapus (1):** @kiimoucom (Zhang Miao Yi) — lihat bagian 1.
- **Tidak dicek satu per satu:** 90+ tautan Weibo/Douyin/Xiaohongshu
  sisanya — Weibo memblokir cek anonim (login wall) dan URL Douyin
  berbentuk token panjang yang tidak bisa divalidasi dari luar tanpa
  login; tidak ada indikasi massal link mati di luar kasus
  @kiimoucom. Kalau koordinator mau, cek lanjutan bisa dilakukan
  dari browser yang sudah login Instagram/Weibo.

## 4. Penanda link mati

Tidak ada mekanisme penanda link mati di kode/data sosial (grep
"dead/broken/mati" di `routes/cast.ts`, `lib/person-socials.ts`,
`web/src/lib/cast.ts` = nihil), jadi sesuai tugas diterapkan di
level data/laporan: link mati dihapus dari `person-socials.json`
dan dicatat alasannya di laporan ini (bagian 1) + tes regresi
(bagian 5). Tidak dibangun sistem baru. Penghapusan di DB live ikut
instruksi deploy di bagian 1 (endpoint DELETE sudah ada).

## 5. Tes + typecheck

- Tes baru di `apps/api/src/__tests__/person-socials-bulk.test.ts`
  (describe "person-socials.json v1.8.6", 4 tes): (1) @kiimoucom
  tidak ada lagi di JSON dan Zhang Miao Yi tinggal Weibo;
  (2) 4 pemeran Pursuit of Jade ada di data, masing-masing 2 tautan
  dengan handle yang benar, dan Cao Yanning sengaja tidak ada;
  (3) SEMUA 148 tautan di JSON lolos `validatePersonSocialInput`
  (host cocok platform); (4) bulk apply 8 tautan baru -> ok (4
  verified), lalu idempotent (skipped) saat diulang, 2 baris/orang
  di `person_social_links`.
- Hasil: file `person-socials-bulk.test.ts` 12/12 lolos (8 lama + 4
  baru). Catatan: hook `beforeAll` default 10 detik terlalu ketat di
  VM ini (setup server + 25 migrasi + seed) — jalan dengan
  `--hookTimeout=120000`.
- Full suite API: **479 lolos, 3 gagal** — ketiganya di
  `src/__tests__/cast.test.ts` (cast confirm/manual soal download
  foto portrait) dan gagal identik saat file itu dijalankan sendiri
  (13 lolos / 3 gagal). Tidak terkait perubahan ini: tes cast tidak
  membaca `person-socials.json` sama sekali, dan tidak ada file
  lib/route/foto yang diubah. Dugaan: perilaku download foto di
  sandbox ini (pre-existing / lingkungan).
- Typecheck API: `npx tsc -p tsconfig.json --noEmit` bersih
  (`TYPECHECK_API_OK`).
- Prettier: bersih untuk kedua file yang diubah.
- TIDAK diubah: versi (tetap 1.8.5 di package.json), CHANGELOG /
  changelog.ts, Dashboard.tsx. TIDAK push (repo kerja bukan git repo).

## 6. Yang masih terbuka (untuk koordinator / user)

- Hapus tautan IG @kiimoucom Zhang Miao Yi dari DB live (bagian 1),
  lalu jalankan bulk apply (`apply-person-socials.ts`) untuk 8
  tautan baru — yang diharapkan: 8 applied (atau skipped bila sudah
  ditambahkan manual), 0 failed, 0 not-found.
- Douyin Zhang Linghe + Douyin/Xiaohongshu Tian Xiwei: akunnya ada,
  URL profilnya belum ketemu — bisa dilengkapi nanti dari aplikasi
  Douyin/Xiaohongshu langsung.
- Cek lanjutan 3 handle satu-sumber (@bluelan1979, @linboyang00,
  @vc_fire_0523) butuh Instagram login; kalau ada yang mati,
  perlakukan sama seperti @kiimoucom (hapus + catat).
