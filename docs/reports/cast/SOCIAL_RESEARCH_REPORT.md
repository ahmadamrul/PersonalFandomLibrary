# Laporan Riset Sosmed Pemeran — PFL v1.7.4

Riset akun sosmed resmi/terverifikasi untuk SEMUA pemeran 8 drama
(205 baris: 16 slot utama / 14 orang unik + 189 pendukung).
Tanggal riset: 11 Des 2026. Akun fans tidak pernah dimasukkan;
yang tidak ketemu atau meragukan dilaporkan sebagai tidak ditemukan
di file per drama (bukan ditebak).

## Hasil akhir (setelah rekonsiliasi)

- **94 orang** punya minimal 1 tautan → **141 tautan** total,
  **65 terverifikasi** (centang/badge teramati langsung atau lewat
  cdramatracker), 76 sisanya akun resmi yang sumbernya tercatat
  tapi badge-nya tidak teramati langsung (`verified: false`).
- **106 orang** (dari 205) tidak punya akun yang bisa dipastikan —
  daftar lengkap ada di bawah.
- Platform: Weibo 90, Instagram 26, Douyin 15, Xiaohongshu 10.
  **Tidak ada satu pun tautan X / TikTok / YouTube** — yang ketemu
  di platform itu semuanya akun fans/repost, jadi tidak dicatat.

### Per drama (file riset, sebelum merge)

| Drama                     | Total   | Ada sosmed | Tautan  | Terverifikasi |
| ------------------------- | ------- | ---------- | ------- | ------------- |
| Sunshine Through the Rain | 18      | 13         | 18      | 7             |
| The First Frost           | 36      | 11         | 18      | 9             |
| Never Ending Summer       | 20      | 12         | 17      | 6             |
| Love For You              | 21      | 13         | 21      | 9             |
| Twelve Letters            | 23      | 10         | 14      | 14            |
| Lighter and Princess      | 42      | 19         | 29      | 9             |
| Falling Into Your Smile   | 13      | 8          | 16      | 15            |
| Eat Run Love              | 32      | 13         | 19      | 5             |
| **Total mentah**          | **205** | **99**     | **152** | **74**        |

Merge ke `person-socials.json`: 99 pasangan orang-drama → 94 orang
unik (5 orang main di 2 drama: Arthur Chen, Zhang Jing Yi,
Zhou Yi Ran, Zhai Xiao Wen, Natas Asoka); 152 tautan mentah → 141
setelah dedupe (URL sama di 2 drama + 2 URL kosong Douyin/Xiaohongshu
Arthur Chen yang dibuang + 1 duplikat bentuk URL Weibo Arthur Chen).

## 14 pemeran utama (16 slot)

Semua dicek ulang lewat riset leads (`docs/reports/research/leads-socials-research.md`,
11 Des 2026 ~08:03 WIB — cek badge langsung di platform +
cdramatracker) dan direkonsiliasi. Total: **48 tautan, 47 terverifikasi.**

| Orang                 | Instagram                                         | Weibo          | Douyin         | Xiaohongshu             |
| --------------------- | ------------------------------------------------- | -------------- | -------------- | ----------------------- |
| Yang Chaoyue          | @yang_cyyyyyy_ ✓                                  | 杨超越 ✓       | 杨超越 ✓       | — (belum terkonfirmasi) |
| Winwin / Dong Sicheng | @wwiinn_7 ✓                                       | 董思成WINWIN ✓ | 董思成 ✓       | 董思成Winwin ✓          |
| Zhang Ruonan          | @zhangruonannan ✓                                 | 章若楠 ✓       | 章若楠 ✓       | 章若楠 ✓                |
| Bai Jingting          | @baijingting ✓                                    | 白敬亭 ✓       | 白敬亭 ✓       | —                       |
| Bao Shang En          | — (tidak ada)                                     | 包上恩 ✓       | 包上恩 ✓       | 包上恩 ✓                |
| Daniel Zhou           | — (tidak ada)                                     | 周柯宇 ✓       | 周柯宇 ✓       | 周柯宇 ✓                |
| Song Wei Long         | @songsongswl ✓                                    | 宋威龙99 ✓     | 宋威龙 ✓       | 宋威龙 ✓                |
| Zhang Jing Yi         | @zzhangjoy ✓                                      | 张婧仪 ✓       | 张婧仪 ✓       | 张婧仪 ✓                |
| Zhou Yi Ran           | — (tidak ada)                                     | 周翊然Tz ✓     | 周翊然 ✓       | 周翊然Tz ✓              |
| Wang Ying Lu          | @wangyinglu_ ✓                                    | 王影璐_ ✓      | 王影璐_ ✓      | — (belum terkonfirmasi) |
| Arthur Chen           | @thechenarthur (resmi, badge belum terkonfirmasi) | 陈飞宇Arthur ✓ | 陈飞宇Arthur ✓ | — (tidak ada)           |
| Xu Kai                | @sosoalive7 ✓                                     | 许凯soso ✓     | 许凯 ✓         | 许凯soso ✓              |
| Cheng Xiao            | @chengxiao_0715 ✓                                 | 程潇 ✓         | 程潇 ✓         | 程潇 ✓                  |
| Sabrina Zhuang        | @sssabrinazhuang ✓                                | 庄达菲 ✓       | 庄达菲 ✓       | —                       |

URL lengkap tiap akun ada di `apps/api/src/db/person-socials.json`
dan file `docs/archive/socials/*-socials.json` per drama (field `source` = bukti
verifikasi). Catatan:

- **Arthur Chen** satu-satunya pemeran utama yang Instagram-nya
  belum terverifikasi: akun @thechenarthur resmi (830 rb follower,
  0 following, post brand Dior/Balenciaga) tapi centang biru tidak
  terlihat di profil yang dibuka — jangan anggap terverifikasi.
  Jangan pakai @arthur.chenfeiyu: bio-nya sendiri bilang fanpage.
- **Bao Shang En, Daniel Zhou, Zhou Yi Ran tidak punya Instagram
  resmi** (menurut riset leads). Tiga akun Instagram yang sempat
  dicatat riset per drama — @baoshangen.ivy, @daniel.__.zhou,
  @zrzrzryyy — **dihapus** dari data karena riset leads (cek
  langsung + cdramatracker) menyatakan ketiganya tidak ada.
  Kalau user bisa menunjukkan bukti ketiganya resmi, akun itu bisa
  ditambahkan lagi lewat form manual di halaman orang.
- **Zhang Jing Yi tidak punya TikTok resmi** — TikTok @zzzhangjoy
  (dulu dari cuplikan pencarian saja) dihapus. **Cheng Xiao tidak
  punya X resmi** — X @chengxiao_0715 dihapus.
- **Arthur Chen tidak punya Xiaohongshu** — tautan Xiaohongshu dari
  grafis fanclub dihapus; Douyin-nya diganti dari URL kosong ke
  URL profil lengkap terverifikasi.
- **Douyin Yang Chaoyue** diganti dari short-link v.douyin.com/nrA7Ax
  (tidak terverifikasi) ke URL lengkap terverifikasi.
- **Weibo** semua pemeran utama kini memakai UID numerik
  (`/u/<angka>`) kecuali Zhou Yi Ran dan Xu Kai yang memang
  memakai bentuk nama (`/n/...`) terverifikasi.
- **Xiaohongshu Yang Chaoyue dan Wang Ying Lu belum terkonfirmasi**
  — ada indikasi keduanya punya, tapi tidak ada handle/URL yang
  bisa diverifikasi, jadi tidak dicatat.

## Akun yang meragukan (tetap masuk data, verified: false)

Akun-akun ini sumbernya tercatat tapi keasliannya belum bisa
dipastikan 100% — tampil di PFL tanpa badge terverifikasi.
Paling meragukan:

- **IG Lan Cheng Lung @bluelan1979** — satu-satunya sumber situs
  biografi massal, tanpa bukti centang biru. Sebaiknya diverifikasi
  manual sebelum dipakai.
- **Weibo Ke Chun (@赵柯淳)** — ada dua akun yang mengaku dirinya.
- **IG Liang Jing Kang @liangjingkang_** — hanya dari judul
  "Verified Handles", tanpa bukti lain.
- **IG Zhang Miao Yi @kiimoucom** — ada klaim fans yang bersaing.
- **Weibo Hu Wen Xuan** — KProfiles menulis `SKY-胡文煊`, CPOP HOME
  menulis `胡文宣煊` (satu karakter beda).
- **Weibo Edward Chen (@陈昊森)** — disimpulkan dari nama tampilan
  di postingan, bukan dari tautan profil resmi.
- **Weibo Natas Asoka / Cai Gang** — tautan numerik dari DramaWiki,
  nama tampilan belum terkonfirmasi.
- **Sebagian besar Weibo pendukung** (`verified: false`): nama dari
  CPOP HOME / DramaWiki / Wikipedia, badge V belum teramati
  langsung; banyak URL masih bentuk lookup nama (`weibo.com/n/<nama>`)
  bukan UID numerik.

## 106 pemeran tanpa akun yang bisa dipastikan

Sunshine (5): Zhang Si Min, Sun Yu Shu, Ding Jia Li, Chen Tian Ming,
Wen Xiang Ji. First Frost (25): Yuan Ye, Wei Zi Xin, Deng Ying,
Liu Chu Tian, Chen Jia Nan, Zhang Ke Yuan, Nina Paw, Paul Chun,
Suo Lang Mei Qi, Ji Peng, Li Hong Chen, Zhang Mu Xi, Jiang Zhong Wei,
Teng Zhe, Feng Yun Zhi, Duan Xing Yu, Gao Yu Qing, Wang Sheng,
Yu Shu Xi, Yang Yun Xuan, Lily Wang, Kan Xin, Yuan Li Ruo Xin,
Han Jian Yi, Li Rong Dong. Never Ending Summer (8): Xu Yuan Li Na,
Fang Fang, Ge Si, Zeng Qiu Sheng, Yang Qi Yuan, Quan Tong,
Wang Zhi Min, Zhang Wen Jun. Love For You (8): Zhao Long Hao,
Qu Jing, Sun Yi Hong, Carmen Tong, Wu Qi Jiang, Wu Hong, Hui Yuan,
Bian Yi Ming. Twelve Letters (13): Chen Hao Lan, Lin Xin Yi,
Fang Xiao Li, Cao Yi Xin, Huang Er Chun, Chen Tian Ming,
Yang Dong Qi, Xue Yu Bin, Lu Yuan Yuan, Xu Li, Wang Shuo, Gao Fei,
Zhang Yi Man. Lighter and Princess (23): Qian Di Di, Jiang Zi Xin,
Li Jian Yi, Chen Qi Jie, Young Cao, Bai Zhi Jie, Gao Xuan Ming,
Liu Jie, Qian Qian Yi, Fang Xiao Yue, Liu Chen Xia, Li Yan,
Chen Liang Ping, Wu Gui Song, Mei Nian Jia, Chen Fei, Bai Xiao Hong,
Cao Shi Ping, Lin Ai Jia, Qu Gang, Zhang Da Bao, He Xiao Hu,
Luo Kang Ning. Falling Into Your Smile (5): Wang Ruo Shan,
Xiao Kai Zhong, Cui Shao Yang, Wang Yi Jun, Fa Xuan Ge.
Eat Run Love (19): Yi Da Qian, Zhang Hao Lei, Zhang Yan, Chen Bo Hao,
Liu Zhe Er, Zhao Xu An Sheng, Sissi Yin, Zhou Jin, Fang Jing Han,
Chen Fei, Wang Da Wei, Lv Yi Hao, Ning Yue, Judy Zhou, Huang Ji Yuan,
Sun Hao Fu, He Ze Yuan, Huang He Yuan, Kenneth Zhu.

Catatan: beberapa di antaranya disebut punya Weibo di DramaWiki tapi
tanpa handle/URL — tidak bisa diverifikasi, jadi dilaporkan tidak
ditemukan. Sissi Yin (lahir 2016) dan Liu Jia Xi (lahir 2012) /
Ma Yi Rui (lahir 2011) masih anak-anak — akunnya kalaupun ada
kemungkinan dikelola keluarga/agensi.

## File data & script

- Data gabungan (yang dibaca script bulk):
  `apps/api/src/db/person-socials.json` — 94 orang, 141 tautan.
- Riset per drama (sumber kebenaran, termasuk yang tidak ketemu):
  `docs/archive/socials/sunshine-socials.json`, `docs/archive/socials/first-frost-socials.json`,
  `docs/archive/socials/never-ending-summer-socials.json`, `docs/archive/socials/love-for-you-socials.json`,
  `docs/archive/socials/twelve-letters-socials.json`, `docs/archive/socials/lighter-and-princess-socials.json`,
  `docs/archive/socials/falling-into-your-smile-socials.json`, `docs/archive/socials/eat-run-love-socials.json`.
- Riset leads 14 pemeran utama (dipakai untuk rekonsiliasi):
  `docs/reports/research/leads-socials-research.md`.
- Script bulk apply sekali-pakai:
  `apps/api/src/scripts/apply-person-socials.ts` (+ lib
  `apps/api/src/lib/person-socials.ts`). Cocokkan orang by nama
  persis → nama ternormalisasi → alias (nama panggung/nama asli,
  mis. "Winwin" cocok dengan "Dong Sicheng"); idempotent — yang
  sudah ada dilewati, yang gagal/tidak ketemu dilaporkan.
- Tes: `apps/api/src/__tests__/person-socials-bulk.test.ts`
  (8 tes, termasuk 2 tes alias).

## Verifikasi (11 Des 2026, sebelum push)

- Typecheck API + web bersih. Tes API 351/351 lolos, tes web
  207/207 lolos. Prettier bersih.
- Smoke test script bulk terkompilasi di DB segar (18 migrasi,
  termasuk 0018): 141 applied pada run pertama, 0 applied /
  141 skipped pada run kedua, 141 baris di `person_social_links`
  — termasuk 3 orang yang dimasukkan dengan ejaan tanpa spasi
  (normalisasi) dan Winwin yang dimasukkan sebagai "Dong Sicheng"
  (alias).
- Build web: privat 673,84 kB JS, publik 474,03 kB JS. Bundle
  publik 0 hit untuk string privat (form tambah/hapus sosmed,
  fungsi admin, `person-socials-admin`, `PersonSocialsPanel`).
  "Bulk apply" 1 hit di bundle publik adalah teks changelog
  (halaman Log Update memang publik).

## Prompt deploy Gemini (homelab)

> Deploy PFL v1.7.4 lanjutan (bulk apply sosmed) di homelab.
> v1.7.4 fitur sudah di-deploy sebelumnya (atau deploy dari nol
> mengikuti prompt v1.7.4 yang sudah diberikan); yang ini hanya
> menambahkan file data + script bulk apply + changelog.
>
> 1. Backup dulu: copy folder `~/apps/pfl-data` ke tempat aman
>    (database + storage).
> 2. Masuk ke repo `~/apps/PersonalFandomLibrary`, pastikan
>    `docker/web.Dockerfile` tidak berubah lokal
>    (`git checkout -- docker/web.Dockerfile` bila perlu), lalu
>    `git pull --ff-only origin main`. Head yang diharapkan:
>    commit "PFL v1.7.4: media sosial orang — bulk apply + data
>    riset 205 pemeran" (setelah head v1.7.4 `3acf63aa`).
> 3. `docker compose up --build -d`, lalu `docker compose ps`
>    — pastikan api + web jalan.
> 4. Jalankan bulk apply di dalam container API:
>    `docker compose exec api node apps/api/dist/scripts/apply-person-socials.js`
>    — yang diharapkan: `141 applied, 0 skipped, 0 failed`
>    (atau sebagian skipped kalau sebagian tautan sudah ada dari
>    pengisian manual — yang penting 0 failed).
>    Kalau ada yang `not-found`, catat namanya: berarti nama orang
>    di PFL beda ejaan dari data riset — tambahkan tautannya manual
>    lewat form di halaman orang.
> 5. Verifikasi: buka aplikasi, footer menampilkan 1.7.4;
>    halaman Log Update menampilkan entri v1.7.4 dengan butir
>    bulk apply; buka halaman orang Arthur Chen, Zhang Jing Yi,
>    dan Yang Chaoyue — seksi Media Sosial tampil dengan tautan
>    - badge Terverifikasi (Instagram Arthur Chen tanpa badge,
>      sesuai data); cek satu orang pendukung, mis. Winwin/Dong
>      Sicheng — tautannya ikut terisi.
> 6. Jangan tulis apa pun ke Supabase; jangan ubah data cast/foto
>    yang sudah ada.
