# PFL v1.7.9 — Fix pencocokan nama berkurung (Dong Sicheng / Winwin)

## Masalah

Deploy v1.7.8 live di homelab (head `c6d0a480`, migrasi 20). Bulk-apply:
94 applied, 3 skipped (proposal sinopsis Legendary Hero / Sunshine
Through the Rain / The First Frost — memang dipertahankan), 1 failed:
`NOT-FOUND [person] Dong Sicheng`.

Di DB live namanya `Winwin (Dong Si Cheng)`, sedangkan
`detail-backfill.json` memakai `person: "Dong Sicheng"` dengan alias
WinWin/Winwin/董思成/昀昀. `normalizePersonName` membuang tanda baca
sehingga nama DB menjadi `winwindongsicheng` — tidak sama dengan
`dongsicheng` maupun `winwin`, jadi tidak pernah cocok. Pola yang sama
pernah membuat 4 tautan sosial Winwin gagal di v1.7.4.

## Fix

- `personNameVariants()` baru di `apps/api/src/lib/person-socials.ts`:
  varian ternormalisasi dari sebuah nama — nama utuh, nama tanpa
  bagian kurung, tiap isi kurung (dipecah per `;` `,` `/`, awalan
  deskriptor seperti "nama asli" dibuang), plus bagian latin saja dan
  CJK saja. Contoh: `Winwin (Dong Si Cheng)` → `winwin`,
  `dongsicheng`, `winwindongsicheng`;
  `Yang Chao Yue (杨超越)` → `yangchaoyue`, `杨超越`.
- Bulk-apply detail (`detail-backfill.ts`) dan bulk media sosial
  (`person-socials.ts` `findPersonId`) mencocokkan per varian.
  Pencocokan tetap persis — tanpa fuzzy. Bila varian cocok ke lebih
  dari satu orang: ambigu → `not-found`, tidak diisi, tidak ditebak.
- Alias `Dong Si Cheng` ditambahkan ke entri Dong Sicheng di
  `detail-backfill.json` (ejaan nama asli yang tampil di DB).
- Cek cast files lokal: dari 14 aktor utama hanya Winwin yang
  namanya berkurung di DB; pola kurung lain (mis. hanzi di belakang
  nama) tertangani varian latin/CJK secara umum, bukan hardcode.

## Verifikasi

- Tes regresi baru di `detail-v178.test.ts`: entri Dong Sicheng
  cocok ke DB `Winwin (Dong Si Cheng)`, bio + lahir 1997-10-28
  terisi, ulangan idempoten (skipped), kasus ambigu tidak mengisi
  siapa pun, dan unit `personNameVariants`.
- Hasil test/typecheck/build: lihat laporan rilis v1.7.9.

## Deploy

Tanpa migrasi. Setelah pull + rebuild, jalankan ulang sekali:

```bash
docker compose exec api node apps/api/dist/scripts/apply-detail-backfill.js
```

Idempoten: hanya Dong Sicheng yang baru terisi; 3 proposal sinopsis
tetap skipped. Verifikasi halaman Winwin (Dong Si Cheng): bio ada,
lahir 28 Okt 1997, infobox tampil, footer v1.7.9.

## Audit detail_important (kriteria NPC penting)

Temuan audit v1.7.8: penandaan otomatis hanya pemeran utama +
karakter main/partner/family + kurasi bulk-apply. Pendukung
top-billing yang sering muncul dan karakter rival/ally/event bisa
tetap jadi teks polos. Toggle penting memang ada di halaman detail
aktor/karakter, tapi nama yang tidak penting tidak bisa diklik —
user tidak bisa sampai ke toggle-nya.

Fix v1.7.9:
- Migrasi 0021 (sekali jalan): aktor pendukung billing 3 teratas
  per karya atau cast di >= 2 karya jadi penting; karakter ujung
  relationship apa pun, peserta event, atau appearance >= 2 karya
  jadi penting. Tamu dan pendukung billing bawah tetap teks biasa.
- Toggle "Tandai penting"/"Jadikan teks biasa" di mode Edit:
  baris cast halaman karya (aktor) dan daftar karakter. Pemeran/
  karakter utama selalu tampil penuh (tanpa toggle). Koreksi user
  tidak ditimpa karena promosi otomatis hanya migrasi sekali jalan.

## Status karya vs progress tidak sinkron

Bug: ProgressPanel menginisialisasi dropdown dari data yang belum
ter-load (default Rencana) dan tidak sinkron setelah data datang;
Simpan mengirim status Rencana menimpa Selesai (Sunshine Ep. 24/24,
works.status completed tapi progress jadi planned).

Fix v1.7.9:
- Panel sinkron state saat progress ter-load/berubah; tombol
  nonaktif saat pending; status hanya dikirim bila dropdown diubah.
- Satu sumber kebenaran: ubah status di progress -> works.status
  ikut; edit karya -> progress ikut; PELY dan proposal Arsip sama.
  Infobox STATUS memakai label Indonesia yang sama dengan panel.
- Rekonsiliasi di bulk-apply: progress planned + posisi >= total +
  works completed -> completed, dilaporkan jumlah barisnya;
  planned belum mencapai total tidak disentuh.
