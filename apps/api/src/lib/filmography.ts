// Filmografi pemeran (v1.8.6) — gabungan dua sumber, satu daftar.
//
// AKAR BUG (dilaporkan 13 Des 2026): GET /api/persons/:id hanya
// membaca `person_credits`, padahal tabel itu HANYA terisi lewat
// alur fetch→confirm (kredit diambil dari halaman orang MDL/TMDB)
// atau kredit manual yang diketik di form. Tiga jalur lain yang
// justru paling sering dipakai TIDAK PERNAH menulis ke sana:
//   - script work-additions (v1.8.4, Pursuit of Jade + 5 pemeran),
//   - tambah cast manual (v1.7.1),
//   - confirm yang detail orangnya gagal di-fetch (MDL 403).
// Ketiganya menulis `work_cast` — jadi cast-nya ada di halaman
// karya, tapi filmografi orangnya tetap (0).
//
// PERBAIKAN: filmografi dibaca dari DUA sumber dan digabung di
// sini (read-time merge), bukan dengan menduplikasi baris:
//   - `work_cast` = satu-satunya kebenaran untuk karya library:
//     setiap baris cast otomatis muncul di filmografi pemerannya,
//     FL/ML/pendukung/tamu tanpa filter peran, dan karya baru
//     (work-additions, manual, confirm) langsung ikut terhitung
//     tanpa backfill dan tanpa risiko drift (hapus cast = hilang
//     dari filmografi, sesuai semantik DELETE cast).
//   - `person_credits` = filmografi EKSTERNAL (di luar library):
//     kredit MDL/TMDB/manual, termasuk judul yang tidak ada di PFL.
//     Diisi script apply-person-credits (pola manual yang sama
//     seperti kredit Zhang Ruonan) — lihat lib/person-credits.ts.
// Satu judul yang sama di kedua sumber tampil SEKALI: entri
// library menang (punya workId -> judul bisa diklik ke halaman
// karya); entri eksternal yang tidak match karya mana pun tetap
// tampil dengan badge sumbernya (tanpa link).
// Urut: tahun terbaru dulu (null terakhir), lalu judul — sama
// seperti urutan lama.
import { canonicalFilmographyTitle, normalizeTitle } from './resolve.js';

/** Satu nilai rating dari satu sumber (skala `scale`, mis. 8.6 dari 10). */
export interface CreditRating {
  source: string;
  value: number;
  scale: number;
}

/** Satu baris filmografi seperti yang dikembalikan API. */
export interface FilmographyEntry {
  id: string;
  /** 'mydramalist' | 'tmdb' | 'manual' | 'library'. */
  source: string;
  title: string;
  character: string | null;
  year: number | null;
  mediaType: string;
  /** Poster LOKAL "covers/<file>" (diunduh, bukan hotlink); null bila belum ada. */
  posterPath: string | null;
  /** Id karya library bila ada, null untuk entri eksternal murni. */
  workId: string | null;
  /** Rating multi-sumber (MDL, TMDB, PFL untuk karya library); [] bila belum ada. */
  ratings: CreditRating[];
}

/** Satu baris kredit eksternal (bentuk baris person_credits). */
export interface ExternalCreditInput {
  id: string;
  source: string;
  title: string;
  character: string | null;
  year: number | null;
  mediaType: string;
  /** Path poster lokal (poster_local_path); poster_path mentah TIDAK dipakai tampil. */
  posterLocalPath: string | null;
  ratings: CreditRating[];
  /** workId hasil match judul ke library (boleh null). */
  workId: string | null;
}

/** Satu baris cast library (work_cast + judul/tahun karya). */
export interface LibraryCastInput {
  /** Id baris work_cast — jadi id entri filmografi. */
  id: string;
  workId: string;
  title: string;
  characterName: string;
  year: number | null;
  mediaType: string;
  /** Cover karya yang sudah ada di library (works.coverPath) — dipakai apa adanya. */
  coverPath: string | null;
  /** Rating karya: baris work_external_ratings + rating personal (PFL). */
  ratings: CreditRating[];
}

/**
 * Id acara deterministik untuk kredit MANUAL: hash FNV-1a 31-bit dari
 * judul ternormalisasi. person_credits butuh external_show_id integer
 * NOT NULL + unik per (orang, sumber, acara); kredit manual tidak
 * punya id sumber, jadi hash ini yang jadi kuncinya — judul yang sama
 * = acara yang sama (dedupe via unique), dan tabrakan hash praktis
 * tidak terjadi untuk ≤40 kredit per orang. Dipakai route manual
 * (cast.ts) dan script apply-person-credits — satu definisi di sini
 * supaya keduanya tidak pernah drift.
 */
export function manualCreditShowId(title: string): number {
  let hash = 0x811c9dc5;
  const normalized = normalizeTitle(title);
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 0x7fffffff;
}

export function sortFilmography<T extends { year: number | null; title: string }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (a.year === null && b.year !== null) return 1;
    if (a.year !== null && b.year === null) return -1;
    if (a.year !== null && b.year !== null && a.year !== b.year) return b.year - a.year;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Gabung kredit eksternal + cast library jadi satu filmografi.
 * Dedupe per judul kanonis (canonicalFilmographyTitle, v1.8.14);
 * entri library menang atas kredit eksternal berjudul sama (judulnya
 * bisa diklik). Kunci kanonis — bukan normalizeTitle polos — supaya
 * varian sejati judul yang sama ("Legend of the Female General" vs
 * "Legend of Female General", "Lighter & Princess" vs "Lighter and
 * Princess") tetap tampil SEKALI; kunci polos akan menampilkan karya
 * yang sama dua kali. manualCreditShowId di bawah TIDAK ikut berubah:
 * itu kunci unik DB person_credits, bukan kunci tampil.
 */
export function mergeFilmography(
  external: ExternalCreditInput[],
  library: LibraryCastInput[],
): FilmographyEntry[] {
  const byTitle = new Map<string, FilmographyEntry>();
  for (const cast of library) {
    byTitle.set(canonicalFilmographyTitle(cast.title), {
      id: cast.id,
      source: 'library',
      title: cast.title,
      character: cast.characterName,
      year: cast.year,
      mediaType: cast.mediaType,
      posterPath: cast.coverPath,
      workId: cast.workId,
      ratings: cast.ratings,
    });
  }
  for (const credit of external) {
    const key = canonicalFilmographyTitle(credit.title);
    if (!byTitle.has(key)) {
      byTitle.set(key, {
        id: credit.id,
        source: credit.source,
        title: credit.title,
        character: credit.character,
        year: credit.year,
        mediaType: credit.mediaType,
        posterPath: credit.posterLocalPath,
        workId: credit.workId,
        ratings: credit.ratings,
      });
    }
  }
  return sortFilmography([...byTitle.values()]);
}
