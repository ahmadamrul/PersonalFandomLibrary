// Kelengkapan karya (aturan-upload.md) — satu sumber kebenaran untuk
// "karya sudah lengkap / belum" yang dipakai endpoint API, script
// apply-work-additions, dan audit gap.
//
// Prinsip: menambah karya itu bertahap (draf) — karya baru boleh masuk
// lewat POST /api/works atau script dengan field yang masih kosong.
// "Selesai" adalah status eksplisit: POST /api/works/:id/complete
// menolak (422 INCOMPLETE_WORK + daftar kekurangan) selama masih ada
// butir WAJIB yang belum terpenuhi. Tidak ada jalur yang diam-diam
// menganggap karya lengkap.
//
// Tiga tingkat keparahan:
// - missing (blocking): karya TIDAK boleh ditandai selesai.
// - accepted: butir yang memang masih kosong TAPI penambah karya sudah
//   menandainya "sudah dicari, tidak ketemu" (tabel
//   work_completeness_marks, satu tanda per butir, kode hanya dari
//   MARKABLE_CODES). Tidak memblokir — tapi tetap tercatat dan tampil
//   di laporan (markId + note), jadi kekurangannya tetap kelihatan dan
//   bisa dilengkapi nanti kalau ketemu.
// - warnings: gap yang tercatat eksplisit tapi tidak memblokir
//   (mis. sosmed pendukung yang belum ketemu yang terverifikasi).
//   Warning tetap dikembalikan di laporan supaya tidak ada yang
//   diam-diam dianggap lengkap.
//
// Aturan foto: path di DB saja tidak cukup — file-nya harus benar-benar
// ada di storage (sampul/portrait/galeri yang path-nya menunjuk file
// yang sudah terhapus tetap dihitung kekurangan).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { and, count, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characterGalleryImages,
  characters,
  externalReferences,
  personCredits,
  personSocialLinks,
  persons,
  workCast,
  workCompletenessMarks,
  workGenres,
  works,
} from '../db/schema.js';

/** Satu butir kekurangan / peringatan, dengan kode mesin + pesan manusia. */
export interface CompletenessIssue {
  code: string;
  message: string;
  /** Id karakter/pemeran yang bersangkutan; null = butir level karya. */
  subjectId?: string | null;
  /** Nama yang tampil di laporan (nama karakter/pemeran). */
  subjectName?: string | null;
  /** Hanya pada butir `accepted`: id tanda sudah-dicari-tidak-ketemu. */
  markId?: string;
  /** Hanya pada butir `accepted`: catatan apa yang sudah dicari. */
  note?: string | null;
}

export interface CompletenessReport {
  workId: string;
  title: string;
  mediaType: string;
  /** True hanya bila `missing` kosong (butir `accepted` tidak memblokir). */
  complete: boolean;
  /** Butir WAJIB yang belum terpenuhi — memblokir penanda selesai. */
  missing: CompletenessIssue[];
  /** Butir kosong yang ditandai sudah-dicari-tidak-ketemu — tercatat,
      tampil di laporan, tidak memblokir. */
  accepted: CompletenessIssue[];
  /** Gap tercatat eksplisit — tidak memblokir, tapi tidak disembunyikan. */
  warnings: CompletenessIssue[];
}

/** Jumlah foto galeri minimum per karakter penting (DoD §1/§3). */
export const GALLERY_MIN_PHOTOS = 3;

/**
 * Kode kekurangan yang BOLEH ditandai "sudah dicari, tidak ketemu"
 * (aturan upload 19 Des 2026). Hanya butir yang memang hasil
 * PENCARIAN eksternal: sosmed dan foto apa pun. Butir yang datanya
 * dipegang penambah karya sendiri (sinopsis, genre, total
 * episode/season, negara asal, ada/tidaknya karakter & cast) TIDAK
 * bisa ditandai — itu bukan "tidak ketemu", itu belum diisi.
 * File yang hilang dari storage (…-file-missing) juga tidak bisa
 * ditandai: itu kerusakan data, bukan hasil pencarian.
 */
export const MARKABLE_CODES: ReadonlySet<string> = new Set([
  'cover-missing',
  'character-no-portrait',
  'character-gallery-short',
  'cast-no-photo',
  'cast-no-filmography',
  'main-cast-no-verified-social',
]);

export function isMarkableCode(code: string): boolean {
  return MARKABLE_CODES.has(code);
}

// --- Scrub mode publik (P1-E1 → P1-11) ---------------------------------------
// Pesan `*-file-missing` menanam path storage internal (`covers/…`,
// `portraits/…`) yang tidak boleh keluar di mode publik. Aturannya generik
// supaya pesan file-missing baru di masa depan ikut tersaring tanpa perlu
// menambah string literal per kode:
//  1. Kode apa pun yang berakhiran `-file-missing` → pesan generik tanpa
//     path (pesan aslinya dibuang utuh, bukan diedit per kata).
//  2. Lapis kedua: pola path storage di pesan lain ikut dihapus — jadi
//     tidak ada path storage yang lolos lewat pesan mana pun, termasuk
//     `accepted[]`/`warnings[]` bila suatu hari berisi path.
// Mode privat tidak disentuh: pesan lengkap tetap keluar apa adanya.

/** Pesan generik (tanpa path) untuk kode `*-file-missing` yang dikenal. */
const FILE_MISSING_MESSAGES: Readonly<Record<string, string>> = {
  'cover-file-missing': 'File sampul tidak ditemukan di storage',
  'character-portrait-file-missing': 'File portrait karakter tidak ditemukan di storage',
  'cast-photo-file-missing': 'File foto pemeran tidak ditemukan di storage',
};

/** Pola path storage internal: `covers/<file>`, `portraits/<file>`. */
const STORAGE_PATH_PATTERN = /\b(?:covers|portraits)\/[^\s'")\]]+/g;

export function scrubCompletenessIssueForPublic(
  issue: CompletenessIssue,
): CompletenessIssue {
  if (issue.code.endsWith('-file-missing')) {
    return {
      ...issue,
      message: FILE_MISSING_MESSAGES[issue.code] ?? 'File tidak ditemukan di storage',
    };
  }
  const scrubbed = issue.message.replace(STORAGE_PATH_PATTERN, '[path disembunyikan]');
  return scrubbed === issue.message ? issue : { ...issue, message: scrubbed };
}

export function scrubCompletenessReportForPublic(
  report: CompletenessReport,
): CompletenessReport {
  return {
    ...report,
    missing: report.missing.map(scrubCompletenessIssueForPublic),
    accepted: report.accepted.map(scrubCompletenessIssueForPublic),
    warnings: report.warnings.map(scrubCompletenessIssueForPublic),
  };
}

// Tipe yang memakai aturan cast (pemeran + filmografi + sosmed).
const CAST_MEDIA_TYPES = new Set(['drama', 'series', 'movie']);
// Tipe yang wajib punya total episode (+ season untuk drama/series).
const EPISODE_MEDIA_TYPES = new Set(['drama', 'series', 'anime']);
// Negara asal yang diharapkan per tipe komik (DoD §2).
const COMIC_EXPECTED_ORIGIN: Record<string, string> = {
  manga: 'japan',
  manhwa: 'south_korea',
  manhua: 'china',
};

function fileExists(relativePath: string | null | undefined): boolean {
  if (relativePath === null || relativePath === undefined || relativePath.trim() === '') {
    return false;
  }
  return existsSync(join(config.storageRoot, relativePath));
}

async function countForWork(
  table: typeof workGenres | typeof characterAppearances | typeof workCast,
  workId: string,
): Promise<number> {
  const column =
    table === workGenres
      ? workGenres.workId
      : table === characterAppearances
        ? characterAppearances.workId
        : workCast.workId;
  const rows = await db
    .select({ value: count() })
    .from(table)
    .where(eq(column, workId));
  return rows[0]?.value ?? 0;
}

async function countReferences(workId: string): Promise<number> {
  const rows = await db
    .select({ value: count() })
    .from(externalReferences)
    .where(
      and(
        eq(externalReferences.entityType, 'works'),
        eq(externalReferences.entityId, workId),
      ),
    );
  return rows[0]?.value ?? 0;
}

/**
 * Periksa kelengkapan satu karya. Mengembalikan null bila karya tidak ada.
 * Semua cek dibaca dari DB live (+ keberadaan file di storage); tidak
 * ada yang ditebak dan tidak ada yang ditulis.
 *
 * Butir `missing` yang punya tanda sudah-dicari-tidak-ketemu
 * (work_completeness_marks, cocok code + subjectId) dipindah ke
 * `accepted`: tetap terlihat di laporan, tidak memblokir.
 */
export async function getWorkCompleteness(workId: string): Promise<CompletenessReport | null> {
  const workRows = await db.select().from(works).where(eq(works.id, workId)).limit(1);
  const work = workRows[0];
  if (work === undefined) return null;

  const missing: CompletenessIssue[] = [];
  const warnings: CompletenessIssue[] = [];
  const mediaType = work.mediaType;

  // --- Inti karya (semua tipe media) ------------------------------------
  if (work.coverPath === null || work.coverPath.trim() === '') {
    missing.push({
      code: 'cover-missing',
      message: 'Sampul karya belum diunggah',
      subjectId: null,
    });
  } else if (!fileExists(work.coverPath)) {
    missing.push({
      code: 'cover-file-missing',
      message: `File sampul tidak ditemukan di storage: ${work.coverPath}`,
      subjectId: null,
    });
  }
  if (work.description.trim() === '') {
    missing.push({ code: 'description-missing', message: 'Sinopsis/deskripsi masih kosong' });
  }
  if ((await countForWork(workGenres, workId)) === 0) {
    missing.push({ code: 'genre-missing', message: 'Genre belum diisi (minimal 1)' });
  }

  // --- Negara asal --------------------------------------------------------
  if (mediaType === 'drama' || mediaType === 'series') {
    if (work.originCountry === null || work.originCountry.trim() === '') {
      missing.push({
        code: 'origin-country-missing',
        message: 'Negara asal wajib untuk drama/series',
      });
    }
  } else if (mediaType in COMIC_EXPECTED_ORIGIN) {
    const expected = COMIC_EXPECTED_ORIGIN[mediaType] as string;
    if (work.originCountry === null || work.originCountry.trim() === '') {
      missing.push({
        code: 'origin-country-missing',
        message: `Negara asal belum diisi (harus ${expected} untuk ${mediaType})`,
      });
    } else if (work.originCountry !== expected) {
      missing.push({
        code: 'origin-country-mismatch',
        message:
          `Negara asal ${work.originCountry} tidak cocok untuk ${mediaType} ` +
          `(harus ${expected})`,
      });
    }
  }

  // --- Total episode/season ------------------------------------------------
  if (EPISODE_MEDIA_TYPES.has(mediaType)) {
    if (work.totalEpisode === null || work.totalEpisode <= 0) {
      missing.push({
        code: 'total-episode-missing',
        message: 'Total episode belum diisi',
      });
    }
    const needsSeason = mediaType === 'drama' || mediaType === 'series';
    if (needsSeason && (work.totalSeason === null || work.totalSeason <= 0)) {
      missing.push({
        code: 'total-season-missing',
        message: 'Total season belum diisi',
      });
    }
  }

  // --- Karakter ------------------------------------------------------------
  const appearances = await db
    .select({
      characterId: characterAppearances.characterId,
      role: characterAppearances.role,
    })
    .from(characterAppearances)
    .where(eq(characterAppearances.workId, workId));
  if (appearances.length === 0) {
    missing.push({ code: 'no-characters', message: 'Belum ada karakter yang ditambahkan' });
  }
  for (const appearance of appearances) {
    const charRows = await db
      .select()
      .from(characters)
      .where(eq(characters.id, appearance.characterId))
      .limit(1);
    const character = charRows[0];
    if (character === undefined) continue;
    // Aturan foto/galeri hanya untuk karakter penting (detailImportant)
    // atau pemeran utama — pendukung tidak penting boleh nama saja
    // (DoD §3: kriteria kepentingan).
    const important = character.detailImportant === 1 || appearance.role === 'main';
    if (!important) continue;
    if (character.portraitPath === null || character.portraitPath.trim() === '') {
      missing.push({
        code: 'character-no-portrait',
        message: `Karakter ${character.name} belum punya foto portrait`,
        subjectId: character.id,
        subjectName: character.name,
      });
    } else if (!fileExists(character.portraitPath)) {
      missing.push({
        code: 'character-portrait-file-missing',
        message:
          `File portrait ${character.name} tidak ditemukan di storage: ` +
          character.portraitPath,
        subjectId: character.id,
        subjectName: character.name,
      });
    }
    const galleryRows = await db
      .select({ imagePath: characterGalleryImages.imagePath })
      .from(characterGalleryImages)
      .where(eq(characterGalleryImages.characterId, character.id));
    const galleryCount = galleryRows.filter((row) => fileExists(row.imagePath)).length;
    if (galleryCount < GALLERY_MIN_PHOTOS) {
      missing.push({
        code: 'character-gallery-short',
        message: `Galeri ${character.name} baru ${galleryCount}/${GALLERY_MIN_PHOTOS} foto`,
        subjectId: character.id,
        subjectName: character.name,
      });
    }
  }

  // --- Cast (drama/series/movie) -------------------------------------------
  if (CAST_MEDIA_TYPES.has(mediaType)) {
    const castRows = await db
      .select({
        personId: workCast.personId,
        role: workCast.role,
      })
      .from(workCast)
      .where(eq(workCast.workId, workId));
    if (castRows.length === 0) {
      missing.push({ code: 'no-cast', message: 'Belum ada cast/pemeran yang ditambahkan' });
    }
    if (!castRows.some((row) => row.role === 'main')) {
      missing.push({
        code: 'no-main-cast',
        message: 'Belum ada pemeran utama (role main) — FL/ML wajib ada',
      });
    }
    for (const castRow of castRows) {
      const personRows = await db
        .select()
        .from(persons)
        .where(eq(persons.id, castRow.personId))
        .limit(1);
      const person = personRows[0];
      if (person === undefined) continue;
      if (person.profilePath === null || person.profilePath.trim() === '') {
        missing.push({
          code: 'cast-no-photo',
          message: `Pemeran ${person.name} belum punya foto profil`,
          subjectId: person.id,
          subjectName: person.name,
        });
      } else if (!fileExists(person.profilePath)) {
        missing.push({
          code: 'cast-photo-file-missing',
          message: `File foto ${person.name} tidak ditemukan di storage: ${person.profilePath}`,
          subjectId: person.id,
          subjectName: person.name,
        });
      }
      const creditRows = await db
        .select({ value: count() })
        .from(personCredits)
        .where(eq(personCredits.personId, person.id));
      if ((creditRows[0]?.value ?? 0) === 0) {
        missing.push({
          code: 'cast-no-filmography',
          message: `Filmografi ${person.name} masih kosong (kredit eksternal TMDB/MDL belum ada)`,
          subjectId: person.id,
          subjectName: person.name,
        });
      }
      const verifiedRows = await db
        .select({ value: count() })
        .from(personSocialLinks)
        .where(
          and(eq(personSocialLinks.personId, person.id), eq(personSocialLinks.verified, 1)),
        );
      if ((verifiedRows[0]?.value ?? 0) === 0) {
        if (castRow.role === 'main') {
          missing.push({
            code: 'main-cast-no-verified-social',
            message: `Pemeran utama ${person.name} belum punya sosmed terverifikasi`,
            subjectId: person.id,
            subjectName: person.name,
          });
        } else {
          warnings.push({
            code: 'support-cast-no-verified-social',
            message: `Pemeran pendukung ${person.name} belum punya sosmed terverifikasi`,
            subjectId: person.id,
            subjectName: person.name,
          });
        }
      }
    }
  }

  // --- Referensi eksternal (peringatan, bukan pemblokir) ----------------------
  if ((await countReferences(workId)) === 0) {
    warnings.push({
      code: 'no-external-references',
      message: 'Belum ada link referensi eksternal (MDL/TMDB/Wikipedia/dll)',
    });
  }

  // --- Tanda sudah-dicari-tidak-ketemu --------------------------------------
  // Butir missing yang cocok dengan satu tanda (code + subjectId yang
  // sama; subject null cocok dengan subject null) dipindah ke accepted.
  // Tanda yang butirnya sudah tidak ada lagi (basi — datanya akhirnya
  // ketemu dan terisi) diabaikan: tidak muncul di mana pun.
  const accepted: CompletenessIssue[] = [];
  const marks = await db
    .select()
    .from(workCompletenessMarks)
    .where(eq(workCompletenessMarks.workId, workId));
  const remaining: CompletenessIssue[] = [];
  for (const issue of missing) {
    const mark = marks.find(
      (row) =>
        row.code === issue.code &&
        (row.subjectId ?? null) === (issue.subjectId ?? null),
    );
    if (mark !== undefined) {
      accepted.push({ ...issue, markId: mark.id, note: mark.note });
    } else {
      remaining.push(issue);
    }
  }

  return {
    workId,
    title: work.title,
    mediaType,
    complete: remaining.length === 0,
    missing: remaining,
    accepted,
    warnings,
  };
}
