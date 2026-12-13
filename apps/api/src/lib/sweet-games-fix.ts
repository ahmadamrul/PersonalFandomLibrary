// Perbaikan satu-kali sampul + penerbit Sweet Games (v1.8.8).
//
// v1.8.7 menambahkan Sweet Games dengan sampul yang SALAH (foto
// pantai dari MDL, bukan poster resmi) dan penerbit 'Tencent Video
// & WeTV'. Di repo, cover-fill.json sudah diperbaiki (poster resmi
// TMDB w500 + fallback MDL) dan work-additions.json sudah
// 'Tencent Video, WeTV & iQIYI' — tapi bulk-apply TIDAK menimpa
// data yang sudah ada (DoD: hanya mengisi kolom kosong), jadi
// entri live yang sudah terlanjur salah tidak ikut terperbaiki.
//
// Fungsi ini yang memperbaikinya di DB live, SEKALI:
//   1. hapus file sampul lama dari storage (bila ada) — HANYA bila
//      sampul yang ada BUKAN sampul yang benar (nama file tidak
//      cocok dengan coverUrl/fallback di cover-fill.json), supaya
//      rerun setelah cover-fill tidak menghapus poster yang benar,
//   2. kosongkan works.cover_path supaya apply-cover-fill bisa
//      mengisi sampul yang benar,
//   3. set works.publisher = 'Tencent Video, WeTV & iQIYI'.
// Idempoten: bila cover_path sudah kosong/benar dan publisher
// sudah benar, tidak ada yang diubah (status 'already-ok').

import { existsSync, rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { works } from '../db/schema.js';
import { config } from '../config.js';
import { loadJsonData } from './json-data.js';
import { resolveInsideRoot, sanitizeCoverFilename } from './storage.js';

export const SWEET_GAMES_CORRECT_PUBLISHER = 'Tencent Video, WeTV & iQIYI';

export type SweetGamesFixResult =
  | { status: 'not-found' }
  | { status: 'already-ok'; coverState: 'empty' | 'correct' | 'unknown' }
  | {
      status: 'fixed';
      coverCleared: boolean;
      publisherFixed: boolean;
      oldCoverPath: string | null;
      oldPublisher: string;
      coverState: 'wrong' | 'empty' | 'correct' | 'unknown';
    };

// Nama file sampul yang benar, dari cover-fill.json (entri Sweet
// Games): coverUrl TMDB + fallback MDL, disanitasi seperti nama
// file hasil unduhan (saveCoverBuffer memakai
// '<uuid>-<nama-disantasi>'). Bila JSON/entri tidak bisa dibaca,
// kembalikan null — pemanggil JANGAN menghapus sampul yang tidak
// dikenal (fail-safe: sampul salah lebih baik daripada sampul
// benar yang terhapus).
function expectedCoverBasenames(): Set<string> | null {
  try {
    const entries = loadJsonData<
      { work?: unknown; coverUrl?: unknown; fallbackCoverUrl?: unknown }[]
    >(new URL('../db/cover-fill.json', import.meta.url), 'cover-fill.json');
    const entry = entries.find((e) => e.work === 'Sweet Games');
    if (!entry || typeof entry.coverUrl !== 'string') return null;
    const names = new Set<string>();
    for (const url of [entry.coverUrl, entry.fallbackCoverUrl]) {
      if (typeof url !== 'string') continue;
      const ext = (url.split('.').pop() ?? 'jpg').toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      names.add(sanitizeCoverFilename(url.split('/').pop() ?? 'cover', mime));
    }
    return names.size > 0 ? names : null;
  } catch {
    return null;
  }
}

export async function fixSweetGamesCover(options?: {
  dryRun?: boolean;
}): Promise<SweetGamesFixResult> {
  const dryRun = options?.dryRun === true;
  const rows = await db
    .select({
      id: works.id,
      title: works.title,
      coverPath: works.coverPath,
      publisher: works.publisher,
    })
    .from(works)
    .where(eq(works.title, 'Sweet Games'));
  if (rows.length === 0) return { status: 'not-found' };

  const row = rows[0]!;
  const expected = expectedCoverBasenames();
  const base = row.coverPath?.split('/').pop() ?? '';
  const coverState: 'empty' | 'correct' | 'wrong' | 'unknown' =
    row.coverPath === null || row.coverPath === ''
      ? 'empty'
      : expected === null
        ? 'unknown'
        : [...expected].some((name) => base.endsWith(name))
          ? 'correct'
          : 'wrong';
  // Hanya sampul yang SALAH yang dihapus; yang sudah benar (atau
  // tidak bisa dikenali) dibiarkan.
  const needsCover = coverState === 'wrong';
  const needsPublisher = row.publisher !== SWEET_GAMES_CORRECT_PUBLISHER;
  if (!needsCover && !needsPublisher) return { status: 'already-ok', coverState };

  if (!dryRun) {
    if (needsCover) {
      const file = resolveInsideRoot(config.storageRoot, row.coverPath!);
      if (existsSync(file)) rmSync(file);
      await db
        .update(works)
        .set({ coverPath: null, updatedAt: Date.now() })
        .where(eq(works.id, row.id));
    }
    if (needsPublisher) {
      await db
        .update(works)
        .set({ publisher: SWEET_GAMES_CORRECT_PUBLISHER, updatedAt: Date.now() })
        .where(eq(works.id, row.id));
    }
  }
  return {
    status: 'fixed',
    coverCleared: needsCover,
    publisherFixed: needsPublisher,
    oldCoverPath: row.coverPath,
    oldPublisher: row.publisher,
    coverState,
  };
}
