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
    version: "1.2.0",
    date: "2026-12-09",
    changes: [
      "Sumber Komiku di fitur cek update karya: cek chapter/status dari komiku.org (fetch HTML, gratis, tanpa key); tempel link judul atau chapter langsung terdeteksi.",
      "Chapter desimal ikut dihitung (mis. 489.5); chapter terbaru = nilai maksimum dan total chapter = chapter terbaru.",
      "Status “End” → tamat, “Ongoing” → sedang dibaca; nilai status lain tidak ditebak.",
      "Tidak ada proposal cover dari Komiku (og:image tidak terbukti).",
      "Batasan: Cloudflare menolak fetch dari VM (HTTP 403) — cek gagal graceful per karya; tanggal di tabel chapter Komiku tidak bisa dipercaya; cek live dari PC/homelab belum terverifikasi.",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-09",
    changes: [
      "Sumber Shinigami di fitur pengecekan update karya: cek update chapter/status/cover dari api.shinigami.io (gratis, tanpa key); tempel link series langsung terdeteksi.",
      "Tombol Pantau di halaman karya: langsung ke halaman pengecekan update dengan karya sudah terpilih.",
      "Tempel link judul di form pantauan → sumber dan External ID terisi otomatis (MangaDex, Jikan, AniList, Shinigami).",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-09",
    changes: [
      "Rilis berversi pertama — sebelumnya aplikasi tidak berversi.",
      "Fitur pengecekan update karya v1: pantau karya dari MangaDex, Jikan, dan AniList; tiap perubahan jadi proposal diff (kiri data lama, kanan data baru); apply hanya yang dicentang, tidak ada auto-apply.",
      "Import Arsip Buku + auto-metadata dari Jikan/TMDB, cover di-download ke storage lokal.",
      "Favicon PFL baru: kotak indigo bertuliskan PFL putih + garis emas.",
      "Search header rata kiri, tepat setelah tombol menu.",
      "Versi aplikasi tampil di footer sidebar + halaman Log Update ini.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-12-08",
    changes: [
      "Rebuild full-stack: React + TypeScript + Vite + Tailwind, Fastify + SQLite + Drizzle (30 tabel), seed 11 karya / 30 karakter.",
      "PELY: asisten lokal 21 intent (termasuk tanya istri/pacar dari data relasi), halaman /pely + panel floating.",
      "Build public dan private terpisah: publik hanya wiki read-only, privat aplikasi lengkap + kunci password.",
      "Audit: CI yang sempat merah jadi hijau; search jadi 10 tipe FTS5; progress % per karya; halaman detail event; deskripsi Sienna, Anise, dan Kristina terisi.",
      "Sidebar bisa di-hide di desktop + jadi drawer di mobile; ikon hamburger; branding “PFL”.",
    ],
  },
];
