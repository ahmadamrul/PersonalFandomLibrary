# PFL v1.8.7 — 4 Drama China Baru (Sweet Games, The Early Spring, A Journey to Love, The Double) — Laporan

**Versi:** 1.8.7 (dari 1.8.6) · **Tanggal:** 13 Des 2026 · **Repo:** `ahmadamrul/PersonalFandomLibrary` (publik, tetap publik)
**Base commit:** `5f764499780a3efbec2511d93a6786525b9f1f18` (v1.8.6, ter-push 13 Des 2026 11:27 WIB — konflik versi dari brief SUDAH terjadi: v1.8.6 push duluan saat rilis ini dibangun, jadi pekerjaan di-rebase ke head v1.8.6 sebelum push; TIDAK ADA perubahan v1.8.6 yang ditimpa/dihapus)
**Head commit kode v1.8.7:** `6d602bcd83ab074774b92b405829163ddd947ee2`
**Status:** BELUM LIVE — deploy manual oleh user via SSH (perintah di bawah). Jangan klaim live sebelum user konfirmasi.

## Ringkasan

Empat drama China baru masuk lewat pola `work-additions.json` + script `apply-work-additions` (idempoten, `--dry-run`, activity log): Sweet Games (2023), The Early Spring (2026), A Journey to Love (2023), The Double (2024). Total 4 karya + 28 pemeran + 28 karakter + 28 cast + 4 relasi + 4 progress + 8 rating eksternal + 8 link. Foto 28 pemeran + sampul 4 karya diunduh ke storage (bukan hotlink), sosmed terverifikasi untuk 10 pemeran baru. Tanpa migrasi database baru (total tetap 26 — v1.8.6 menambah 0025 + 0026). Plus pengaman nama kembar di `work-additions` + `person-photos` (mdlId beda = ditolak, bukan digabung ke orang yang salah).

## 1. Fakta tiap drama + sumber

| Drama             | MDL / TMDB                             | Judul asli                                                                          | Tayang             | Episode                         | Genre                                          | Platform                                    | Produksi / asal                                                                                                                                                                  | Rating MDL / TMDB                                                        |
| ----------------- | -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------ | ------------------------------- | ---------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Sweet Games       | 731369 / 229259                        | 25小时恋爱 (25 Hours of Love)                                                       | 11–20 Agu 2023     | 24, 1 season, tamat             | Romance, Drama                                 | Tencent Video, WeTV                         | Tencent Penguin Pictures; naskah orisinal (tanpa novel)                                                                                                                          | 7.6/10 (2528 rating, terkonfirmasi dari halaman MDL) / 6.8/10 (4 rating) |
| The Early Spring  | 761231 / 299952                        | 早春晴朗 (Zao Chun Qing Lang), judul lain Bright Early Spring                       | 26 Agu–9 Sep 2026  | 24, 1 season, tamat             | Romance, Life, Drama (MDL)                     | Youku + Netflix                             | Adaptasi web novel Zao Chun Qing Lang karya Gu Niang Bie Ku (JJWXC); sutradara Jiang Ji Zheng (= Chiang Chi Cheng); penulis Gao Xiao Xian                                        | 8.5/10 (20461 rating, terkonfirmasi dari halaman MDL) / 8.2/10           |
| A Journey to Love | 731967 / 210191                        | 一念关山 (Yi Nian Guan Shan)                                                        | 28 Nov–18 Des 2023 | 40, 1 season, tamat             | Historical, Adventure, Romance, Action + Wuxia | iQIYI                                       | Linmon Pictures; naskah orisinal (tanpa novel); sutradara Zhou Yuan Zhou, Zou Xi; penulis Zhang Wei (terkonfirmasi via DramaWiki)                                                | 8.7/10 / 8.1/10                                                          |
| The Double        | 736749 (slug di-jia-qian-jin) / 236033 | 墨雨云间 (Mo Yu Yun Jian), judul lain Di Jia Qian Jin / Marriage of the Di Daughter | 2–22 Jun 2024      | 40 (+1 spesial terpisah), tamat | Historical, Mystery, Comedy, Drama (+Revenge)  | Youku; internasional Netflix, Disney+, Viki | Adaptasi novel Di Jia Qian Jin karya Qian Shan Cha Ke; sutradara Lü Hao Jiji, Bai Yunmo, Ma Shige; penulis Ren Yanan, Yang Zhou, Ma Shige; produser Yu Zheng; Youku, Huanyu Film | 8.8/10 (30444 rating, terkonfirmasi dari halaman MDL) / 8.2/10           |

Sinopsis Bahasa Indonesia keempatnya sesuai brief (tanpa spoiler ending). Status tamat, progress Rencana (belum mulai, episode 0), rating pribadi user KOSONG (user tidak memberi rating — jangan diisi). Relasi utama FL-ML keempatnya berlabel Kekasih (`lover`): Sweet Games (Yan Yue diam-diam sudah lama menyukai An Ran sejak kuliah; keduanya lalu menjadi rekan proyek — label suami-istri TIDAK dipakai: ulasan MDL memang menyebut pernikahan di ending, tapi itu ulasan pengguna, bukan sinopsis resmi, jadi label aman yang dipakai), The Early Spring (hubungan rahasia bos-bawahan; ulasan MDL mengonfirmasi mereka sepakat menjalani hubungan eksklusif), A Journey to Love (rekan seperjalanan yang perlahan saling jatuh cinta), The Double (Adipati Xiao Heng membantu Xue Fangfei; ulasan MDL: "from enemies, they've become friends and finally lovers").

## 2. Cast (28 pemeran, 28 karakter, 28 cast)

FL + ML wajib ada di tiap drama (8 main), sisanya pendukung (19 support + 1 guest: Yang Chaoyue sebagai Jiang Li asli di The Double, peran guest sesuai MDL).

- **Sweet Games** — He Hong Shan (An Ran, FL, mdlId 7761, lahir 10 Apr 1987); Winwin / Dong Sicheng (Yan Yue, ML, 16163, lahir 28 Okt 1997 Wenzhou — SUDAH ADA di PFL sebagai "Winwin (Dong Si Cheng)", tidak diduplikat); Leng Ji Yuan (Hu Ying Jun, 32431); Tan Xiao Fan (Bai Meng Yao, 46673); Jin Zi Xuan (Tian Xin, 71381); Chen Kang (Chang Feng, 95011 — ada aktor lain bernama Chen Kang, dibedakan by mdlId); Hu Bao Sen (A Peng, 111407).
- **The Early Spring** — Jing Bo Ran (Luan Nian, ML, 5987, lahir 19 Apr 1989 Shenyang); Sun Qian (Shang Zhitao, FL, 17512, lahir 18 Apr 1997 Harbin — beberapa situs menulis Song Zhitao, dicatat sebagai altName); Liu Xiao Bei (Sun Yuan Zhu, mdlId belum ketemu); Qi Tian Qing (Sun Yu, mdlId belum ketemu); Zhang Ye Zi (Lu Mi, mdlId belum ketemu); Cristy Guo / Guo Xiaoting (Zang Yao, penampilan spesial, 5248); Peng Yang (Liang Xin, 15574).
- **A Journey to Love** — Liu Shi Shi (Ren Ru Yi / Ren Xin, FL, 1448, lahir 10 Mar 1987); Liu Yu Ning (Ning Yuan Zhou, ML, 36221, lahir 8 Jan 1990 — BUKAN 7 Jan); Alen Fang / Fang Yi Lun (Yu Shi San, 7822); He Lan Dou (Yang Ying, Putri Negara Wu, 15540, lahir 16 Okt 1999 — BUKAN 1994); Chang Hua Sen (Li Tongguang, 44319, lahir 6 Sep 1997 — BUKAN 8 Sep); Chen You Wei (Yuan Lu, 18436, lahir 7 Jul 1998 — BUKAN Okt); Wang Yi Zhe (Qian Zhao, 19296, lahir 14 Mei 1994 — JANGAN tertukar dengan aktris Wang Yizhe lahir 23 Nov 1995).
- **The Double** — Wu Jinyan (Xue Fangfei / Jiang Li, FL, 15799, lahir 16 Agu 1990); Wang Xingyue (Xiao Heng, Adipati Su, ML, 51889, lahir 5 Mar 2002 — BUKAN 15 Mar); Liang Yongqi (Shen Yurong, 62843); Li Meng (Putri Wanning, 20447); Joe Chen (Ji Shuran, 641, lahir 4 Apr 1979); Yang Chaoyue (Jiang Li asli, 20399, lahir 31 Jul 1998 — SUDAH ADA di PFL, tidak diduplikat; peran guest); Chen Xinhai (Ye Shijie, 83319).

Filmografi: cast baru otomatis masuk filmografi pemerannya lewat mekanisme yang sudah ada (v1.8.6: gabungan `work_cast` + `person_credits`) — terverifikasi di smoke test: Winwin menampilkan Sweet Games, Yang Chaoyue menampilkan The Double. Kredit eksternal non-PFL (person-credits) TIDAK ditambahkan untuk pemeran baru — tidak ada riset filmografi eksternal di brief ini.

## 3. Foto + sampul (diunduh ke storage, bukan hotlink)

Foto pemeran: 28 foto profil utama MDL di `person-photos.json`, diunduh ke `storage/portraits/` lewat `apply-person-photos`. **Koreksi ukuran dari brief:** varian `_5s` yang diriset ternyata hanya 101x142 — terlalu kecil. Dipakai varian `_5c` dari hash yang sama (300x360, terverifikasi 200 untuk ke-14 hash SG/ES; AJL/TD memang sudah `_5c`). Sampul: 4 poster di `cover-fill.json`, diunduh ke `storage/covers/`. Sweet Games + A Journey to Love dari MDL — varian `_1t` yang diriset ternyata hanya 64x64, dipakai `_1f` (SG 393x392, AJL 700x700, terverifikasi); The Early Spring + The Double dari TMDB w500 (500x750, hash terverifikasi; MDL-nya .gif placeholder, tidak dipakai). Poster TMDB w500 untuk Sweet Games dan A Journey to Love tetap tidak ketemu (dicek ulang halaman TMDB Sweet Games 229259 — tidak ada poster yang bisa dipakai).

## 4. Media sosial (hanya yang terverifikasi)

10 pemeran baru di `person-socials.json` (15 tautan): He Hong Shan (Weibo vivahe); Jing Bo Ran (IG @jingxiaoxiansheng, Weibo 井柏然); Liu Shi Shi (Weibo 刘诗诗, ID shishi310); Liu Yu Ning (Weibo 摩登兄弟刘宇宁); Wang Yi Zhe (Weibo 演员王一哲 — terverifikasi ulang: CPOP HOME + tautan Weibo eksternal di zh.wikipedia 王一哲; identitas aktor 14 Mei 1994 terkonfirmasi, bukan aktris Wang Yizhe); Wu Jinyan (IG @wujinyan816, Weibo 吴谨言); Wang Xingyue (IG @wangxingyue0305 — BUKAN wangxingyue.official, Weibo 王星越); Liang Yongqi (IG @yongqi._.leung); Li Meng (Weibo 李梦VIVIEN); Joe Chen (IG @iam_joechen, Weibo 陈乔恩, Facebook chenqiaoen.joe via platform `other` — belum dicek bukaannya karena Facebook butuh login). Winwin + Yang Chaoyue sudah punya sosmed sejak 11 Des 2026 — tidak diduplikat. Semua entri baru `verified: false` (mengikuti pola v1.8.6 untuk riset sejenis).

## 5. Yang tetap kosong ("belum lengkap") + alasannya

- **Gambar karakter (stills) ke-28 karakter** — tidak ketemu dari sumber terverifikasi untuk keempat drama. Halaman backdrops TMDB The Double (tv/236033) dibuka — isinya tidak menampilkan stills yang bisa dipetakan ke karakter (halaman JS, tanpa daftar gambar di teks). Foto aktor TIDAK dipakai sebagai gambar karakter. (Catatan: v1.8.6 menemukan stills MDL untuk 5 karakter Pursuit of Jade — pola itu ada, tapi brief v1.8.7 menyatakan stills keempat drama ini tidak ketemu; tidak diriset ulang dari nol.)
- **Sosmed 15 pendukung + Sun Qian** — tidak ketemu / konflik, dikosongkan: Leng Ji Yuan, Tan Xiao Fan, Jin Zi Xuan, Chen Kang, Hu Bao Sen, Liu Xiao Bei, Qi Tian Qing, Zhang Ye Zi, Cristy Guo, Peng Yang, Alen Fang, He Lan Dou, Chang Hua Sen, Chen You Wei, Chen Xinhai; Sun Qian (IG konflik antar sumber, Weibo lama belum pasti aktif).
- **Douyin/Xiaohongshu Wu Jinyan + Wang Xingyue** — hanya nama tampil yang terverifikasi; tanpa user ID, URL `douyin.com/user/...` / `xiaohongshu.com/user/profile/...` tidak bisa dibuat tanpa mengarang.
- **Tanggal lahir Qi Tian Qing** — 26 Jan 2000, tahun belum 100% pasti: field `birthDate` dikosongkan, ketidakpastian dicatat di bio.
- **mdlId Liu Xiao Bei, Qi Tian Qing, Zhang Ye Zi** — belum ketemu, dikosongkan.
- **Sutradara/penulis Sweet Games** — konflik antar sumber, tidak dimasukkan. (Juga: skema `works` tidak punya kolom sutradara/penulis — hanya author/artist/studio/publisher. Sutradara/penulis ketiga drama lain juga tidak tersimpan di field mana pun; tercatat di laporan ini.)
- **Link MDL A Journey to Love tanpa slug** — halaman MDL `731967-yi-nian-guan-shan` mengembalikan HTTP 500 saat verifikasi, jadi slug tidak terkonfirmasi; link memakai ID polos `mydramalist.com/731967` (MDL me-redirect ke slug).
- **Deskripsi/kepribadian karakter pendukung** — hanya terisi minimal dari peran/sinopsis (atau "Pemeran pendukung dalam ..."); tidak dikarang. Status Hidup/Mati karakter dikosongkan (tidak diriset — di A Journey to Love / The Double ada karakter yang mati di cerita).
- **Spesial The Double** — 1 episode spesial terpisah tidak dihitung di total (totalEpisode tetap 40).
- **DoD §9** — gap baru dicatat sebagai #14–#18 di `docs/definition-of-done.md`. Catatan: file DoD di head v1.8.6 sudah gagal `prettier --check` di bawah konfigurasi repo (printWidth 100, tabel lama) — kondisi pra-ada, bukan dari rilis ini; tidak di-reformat supaya diff tetap bersih.

## 6. Pengaman nama kembar (baru di rilis ini)

- `apps/api/src/lib/work-additions.ts` — `findPersonId`: bila entri membawa mdlId/tmdbId tapi tidak ada baris dengan id itu, lalu nama cocok ke SATU baris yang mdlId/tmdbId-nya terisi dan BERBEDA, hasilnya ambigu (not-found), bukan digabung ke orang yang salah. Baris yang id-nya masih kosong tetap boleh digabung (lalu diisi).
- `apps/api/src/lib/person-photos.ts` — pengaman yang sama untuk foto.
- Entri cast kini boleh membawa `mdlId`/`tmdbId` (opsional) supaya cast nama kembar cocok ke orang yang benar; 25 dari 28 cast baru membawanya (3 sisanya tanpa mdlId). 5 cast Pursuit of Jade (v1.8.4) juga ditambah mdlId-nya.
- Perilaku lama tidak berubah untuk kasus normal (Tian Xiwei tanpa mdlId tetap digabung seperti v1.8.4).

## 7. Verifikasi (lokal, 13 Des 2026, di atas head v1.8.6)

- Typecheck API + web: bersih.
- Test API full: **508 lolos (45 file)** — v1.8.6 punya 493, +15 (`v187.test.ts`: data JSON 4 drama, dry-run, real run 136 applied, rerun idempoten, pengaman nama kembar work-additions + person-photos, foto/sampul mock, sosmed 10 pemeran baru). Test web full: **319 lolos (40 file)** — sama seperti v1.8.6 (rilis ini tidak mengubah web).
- Test v184/v185 disesuaikan (filter subset Pursuit of Jade) karena file JSON-nya kini berisi data baru — tetap lolos.
- Build private (8,10 dtk) + public (6,37 dtk): bersih. Grep bundle publik: `apply-work-additions`/`person-photos`/`cover-fill`/`person-socials`/`Sweet Games`/`The Early Spring`/`A Journey to Love`/`The Double`/`Winwin`/`Yang Chaoyue`/`Chen Kang`/`Wang Yi Zhe` masing-masing 1 file — **semuanya prosa changelog yang inert** (preseden v1.8.3–v1.8.5); `bulkApplyWorkAdditions`/`bulkApplyPersonPhotos`/`bulkApplyCoverFill` 0 file. `isFavorite` 1 file — helper PATCH generik yang sama seperti v1.8.5, bukan kebocoran baru.
- Prettier: semua file yang diubah bersih, kecuali `docs/definition-of-done.md` (gagal juga di head v1.8.6 — pra-ada, lihat §5).
- Smoke test script di DB temp (`/tmp/smoke-v187/pfl.db`, migrasi 26 + seed): work-additions dry-run 136 applied / 0 gagal, real 136 applied; person-photos real 33 applied / 0 gagal / 4 mdlId diisi (foto asli MDL terunduh: 33 file JPEG 300x360 di `storage/portraits/`); cover-fill real 5 applied / 0 gagal (sampul asli: 3× TMDB 500x750 + SG 393x392 + AJL 700x700 di `storage/covers/`); person-socials real 30 applied (15 baru + 6 v1.8.6 + 4 Winwin + 3 Yang Chaoyue + 2 Zhang Linghe), 133 not-found = orang yang tidak ada di DB seed (bukan gagal validasi — 0 baris FAILED); rerun semua script 0 applied / semua skipped. DB terkonfirmasi: 4 karya (rating pribadi null), 28 pemeran (25 bermdlId + 3 tanpa mdlId), 28 karakter, 28 cast, 4 relasi lover, 4 progress planned episode 0, 8 rating eksternal, 8 link, 15 tautan sosial baru; Winwin 1 baris (filmografi: Sweet Games), Yang Chaoyue 1 baris (filmografi: The Double).
- Catatan: saat verifikasi, `/tmp` sempat penuh (tmpfs 512 MB, 268 direktori test lama) sehingga satu run suite gagal massal ENOSPC — dibersihkan, lalu suite penuh lolos. Bukan masalah repo.

## 8. Deploy manual (oleh user via SSH — pola v1.8.0–v1.8.6)

```bash
# 1. Backup dulu
cp -r ~/apps/pfl-data ~/apps/pfl-data-backup-20261213-v187

# 2. Catat hash .env + override SEBELUM pull (harus identik sesudahnya)
sha256sum .env docker-compose.override.yml

# 3. Pull ke head persis
cd ~/apps/PersonalFandomLibrary
git status
git pull
git rev-parse HEAD   # harus <HEAD v1.8.7 — lihat §9>

# 4. Build + up (image API + web di-build ulang)
sg docker -c "docker compose up --build -d"
docker compose ps

# 5. Health check
curl -s http://127.0.0.1:3001/api/health | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
docker compose logs api --tail 50

# 6. Pastikan .env + override tidak berubah
sha256sum .env docker-compose.override.yml
# (bandingkan dengan hash sebelum deploy — harus identik)

# 7. Jalankan script — dry-run dulu, lalu real, URUTAN: work-additions,
#    person-photos, cover-fill, person-socials (sosmed terakhir karena
#    butuh orangnya sudah ada; semuanya idempoten, boleh diulang).
#    Migrasi baru: 0025 + 0026 SUDAH masuk di v1.8.6 — rilis ini tidak
#    menambah migrasi (total tetap 26).
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-work-additions.js
# Harapan di DB live: 112 applied, 24 skipped, 0 not-found, 0 failed.
# (Total entri file 136; 24 entri Pursuit of Jade sudah ter-apply sejak
#  v1.8.4 jadi skipped. Di DB smoke yang masih segar harapannya
#  136 applied karena PoJ belum ada di sana.)
# Bila Chen Kang / Wang Yi Zhe di live ternyata sudah ada sebagai orang
# LAIN dengan mdlId berbeda, entrinya akan not-found karena pengaman
# nama kembar — JANGAN dipaksa; laporkan.
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-photos.js
# Harapan: 28 applied (baru) + 5 skipped (PoJ sudah berfoto), 0 not-found, 0 failed
# (Bila di live ada foto yang sudah terisi, entrinya skipped — tidak ditimpa.)
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js
# Harapan: 4 applied, 1 skipped (sampul PoJ sudah ada), 0 not-found, 0 failed
docker compose exec api node apps/api/dist/scripts/apply-person-socials.js --dry-run
docker compose exec api node apps/api/dist/scripts/apply-person-socials.js
# Harapan: tautan baru ter-apply (15 baru + yang belum ada dari v1.8.6);
# tautan orang yang tidak ada di DB live dilaporkan not-found (bukan gagal).
# PENTING (dari v1.8.6): hapus dulu link IG @kiimoucom dari DB live
# SEBELUM bulk-apply person-socials bila v1.8.6 belum di-deploy
# (bulk-apply hanya menambah) — bila v1.8.6 SUDAH di-deploy, lewati ini.
```

## 9. Verifikasi push

- Head commit kode: `6d602bcd83ab074774b92b405829163ddd947ee2` — "PFL v1.8.7: 4 drama China baru + pengaman nama kembar", 13 Des 2026. Push via GitHub Contents API per-file (16 file, hanya file v1.8.7 — TIDAK memakai push seluruh direktori supaya tidak menyentuh file v1.8.6).
- File baru (2): `V187_REPORT.md`, `apps/api/src/__tests__/v187.test.ts`.
- File diubah (14): `CHANGELOG.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/api/src/__tests__/v184.test.ts`, `apps/api/src/__tests__/v185.test.ts`, `apps/api/src/db/work-additions.json`, `apps/api/src/db/person-photos.json`, `apps/api/src/db/cover-fill.json`, `apps/api/src/db/person-socials.json`, `apps/api/src/lib/work-additions.ts`, `apps/api/src/lib/person-photos.ts`, `apps/web/src/lib/changelog.ts`, `docs/definition-of-done.md`.
- Rebase v1.8.6: base awal a4b51a47 (v1.8.5 + docs); v1.8.6 push duluan (head 5f764499780a3efbec2511d93a6786525b9f1f18, 13 Des 2026 11:27 WIB) saat rilis ini dibangun — seluruh 40 file v1.8.6 disinkronkan dari remote, file v1.8.7 di-rebase di atasnya (6 file overlap digabung: 3× package.json versi, CHANGELOG.md, changelog.ts, person-socials.json — termasuk penghapusan IG @kiimoucom dan sosmed Zhang Linghe dari v1.8.6 yang dipertahankan). Diff akhir vs head v1.8.6 = persis 14 file diubah + 1 file baru di atas (tidak ada file v1.8.6 yang hilang/berubah).
