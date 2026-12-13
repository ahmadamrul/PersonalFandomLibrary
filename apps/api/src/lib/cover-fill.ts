import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { works } from '../db/schema.js';
import { normalizePersonName } from './person-socials.js';
import type { CoverDownloadResult } from './storage.js';

// ---------------------------------------------------------------------------
// Bulk apply sampul karya (v1.8.5)
// ---------------------------------------------------------------------------
// Dipakai script sekali-pakai apply-cover-fill (bukan endpoint): baca
// daftar {work, coverUrl, fallbackCoverUrl} dari
// apps/api/src/db/cover-fill.json, cocokkan karya by judul
// ternormalisasi, unduh sampul lewat downloadCoverToStorage ke
// storage/covers/ (BUKAN hotlink), lalu set works.coverPath.
// Idempotent: karya yang sampulnya sudah terisi dilewati
// ('skipped'); yang gagal unduh dilaporkan dan sampul lama (atau
// kosong) tidak berubah.
//
// Sampul pertama: Pursuit of Jade — poster resmi TMDB w500, hash
// g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg terverifikasi dari halaman serial
// TMDB https://www.themoviedb.org/tv/279388 (poster Image 0, ukuran
// w300_and_h450_face + w220_and_h330_face memakai hash yang sama —
// konvensi PFL pakai image.tmdb.org/t/p/w500/<hash>.jpg, sama seperti
// cover-fill-11-seed.json). Cadangan bila unduhan TMDB gagal: poster
// MDL https://i.mydramalist.com/g03XPW_1t.jpg (host sudah di
// allowlist cover). Poster Wikipedia tidak dipakai (non-free).
// Poster iQIYI resmi (pic9.iqiyipic.com) tidak dipakai: host tidak
// ada di allowlist cover dan tidak ditambahkan hanya untuk satu poster.

export interface CoverFillEntry {
  work: string;
  coverUrl: string;
  fallbackCoverUrl?: string;
  sourceUrl?: string;
}

export type CoverFillStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface CoverFillResult extends CoverFillEntry {
  status: CoverFillStatus;
  coverPath: string | null;
  /** URL yang akhirnya berhasil diunduh (utama atau cadangan). */
  coverUsedUrl: string | null;
  error: string | null;
}

export type CoverDownloader = (url: string) => Promise<CoverDownloadResult>;

export async function bulkApplyCoverFill(
  entries: CoverFillEntry[],
  download: CoverDownloader,
  options: { dryRun?: boolean } = {},
): Promise<CoverFillResult[]> {
  const dryRun = options.dryRun === true;
  const results: CoverFillResult[] = [];
  const allWorks = await db
    .select({ id: works.id, title: works.title, coverPath: works.coverPath })
    .from(works);
  const workByTitle = new Map<string, { id: string; coverPath: string | null }>();
  for (const work of allWorks) workByTitle.set(normalizePersonName(work.title), work);

  for (const entry of entries) {
    const base: CoverFillResult = {
      ...entry,
      status: 'failed',
      coverPath: null,
      coverUsedUrl: null,
      error: null,
    };
    const matched = workByTitle.get(normalizePersonName(entry.work));
    if (matched === undefined) {
      results.push({ ...base, status: 'not-found', error: 'work not found' });
      continue;
    }
    if (matched.coverPath !== null && matched.coverPath !== '') {
      results.push({
        ...base,
        status: 'skipped',
        coverPath: matched.coverPath,
        error: 'sudah punya sampul — tidak ditimpa',
      });
      continue;
    }
    if (dryRun) {
      results.push({ ...base, status: 'ok', coverUsedUrl: entry.coverUrl });
      continue;
    }
    const downloaded = await download(entry.coverUrl);
    if ('coverPath' in downloaded) {
      await db
        .update(works)
        .set({ coverPath: downloaded.coverPath, updatedAt: Date.now() })
        .where(eq(works.id, matched.id));
      results.push({
        ...base,
        status: 'ok',
        coverPath: downloaded.coverPath,
        coverUsedUrl: entry.coverUrl,
      });
      continue;
    }
    // Utama gagal: coba cadangan (poster MDL) sebelum menyerah.
    if (entry.fallbackCoverUrl !== undefined && entry.fallbackCoverUrl !== '') {
      const fallback = await download(entry.fallbackCoverUrl);
      if ('coverPath' in fallback) {
        await db
          .update(works)
          .set({ coverPath: fallback.coverPath, updatedAt: Date.now() })
          .where(eq(works.id, matched.id));
        results.push({
          ...base,
          status: 'ok',
          coverPath: fallback.coverPath,
          coverUsedUrl: entry.fallbackCoverUrl,
          error: `sampul utama gagal (${downloaded.error}), memakai cadangan`,
        });
        continue;
      }
      results.push({
        ...base,
        status: 'failed',
        error: `utama: ${downloaded.error}; cadangan: ${fallback.error}`,
      });
      continue;
    }
    results.push({ ...base, status: 'failed', error: downloaded.error });
  }
  return results;
}

export function summarizeCoverFillResults(results: CoverFillResult[]): {
  applied: number;
  skipped: number;
  notFound: number;
  failed: number;
} {
  return {
    applied: results.filter((r) => r.status === 'ok').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    notFound: results.filter((r) => r.status === 'not-found').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}
