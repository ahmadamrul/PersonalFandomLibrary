// Satu sumber kebenaran status personal karya (v1.7.9).
//
// works.status dan reading_progress.status memakai kosakata yang
// sama (planned/reading/watching/completed/paused/dropped/on_hold)
// dan ditampilkan berdampingan di halaman karya (infobox + panel
// Progress) — keduanya TIDAK boleh berbeda. Setiap jalur yang
// mengubah salah satunya wajib menyinkronkan yang lain lewat helper
// di sini: routes/progress, routes/works (edit karya), PELY, dan
// apply proposal Arsip.
//
// Gate Selesai (v1.8.16, P0-1): `completed` HANYA boleh ditulis
// lewat markWorkCompleted() di bawah — helper ini mengecek
// getWorkCompleteness dulu dan menolak (422 INCOMPLETE_WORK di
// pemanggil) bila karya belum lengkap, lalu membuat/menaikkan baris
// progress ke `completed` supaya tidak pernah ada karya Selesai
// tanpa baris progress. Menulis 'completed' langsung ke DB dari
// jalur mana pun adalah bypass gate — jangan dilakukan lagi.

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import { db } from '../db/index.js';
import { readingProgress, works } from '../db/schema.js';
import { getWorkCompleteness, type CompletenessReport } from './completeness.js';

export const WORK_PROGRESS_STATUSES = [
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
] as const;

export function isWorkProgressStatus(status: string): boolean {
  return (WORK_PROGRESS_STATUSES as readonly string[]).includes(status);
}

/** Status diubah dari panel Progress/PELY/Arsip -> works.status ikut. */
export async function syncWorkStatusFromProgress(
  workId: string,
  status: string,
): Promise<void> {
  if (!isWorkProgressStatus(status)) return;
  await db
    .update(works)
    .set({ status, updatedAt: Date.now() })
    .where(eq(works.id, workId));
}

/** Status diubah dari edit karya -> reading_progress.status ikut
 *  (hanya bila baris progress sudah ada; tidak membuat baris baru). */
export async function syncProgressStatusFromWork(
  workId: string,
  status: string,
): Promise<void> {
  if (!isWorkProgressStatus(status)) return;
  await db
    .update(readingProgress)
    .set({ status, updatedAt: Date.now() })
    .where(eq(readingProgress.workId, workId));
}

// --- Gate Selesai (v1.8.16, P0-1) ----------------------------------------
// Bentuk 422 yang sama seperti POST /api/works/:id/complete dan
// POST/PATCH /api/progress, supaya pemanggil dapat daftar kekurangan
// yang sama persis.

export function sendIncompleteWork(reply: FastifyReply, report: CompletenessReport): void {
  const summary = report.missing.map((item) => item.message).join('; ');
  void reply.status(422).send({
    error: {
      code: 'INCOMPLETE_WORK',
      message: `karya belum lengkap (${report.missing.length} kekurangan): ${summary}`,
    },
    missing: report.missing,
    accepted: report.accepted,
    warnings: report.warnings,
  });
}

/**
 * Laporan gate bila karya belum lolos; null bila karya tidak ada
 * atau sudah lolos. Pemanggil yang mengembalikan 422 memakai ini
 * supaya tidak menduplikasi pengecekan di tiap route.
 */
export async function getIncompleteReport(workId: string): Promise<CompletenessReport | null> {
  const report = await getWorkCompleteness(workId);
  if (report === null || report.missing.length === 0) return null;
  return report;
}

/**
 * Satu-satunya jalan resmi menuju `completed` (v1.8.16).
 * Cek gate dulu; bila lolos, baris progress dibuat (bila belum ada)
 * atau dinaikkan ke `completed` (completedAt dipertahankan bila sudah
 * terisi), lalu works.status ikut. Bila gagal, TIDAK ADA yang
 * diubah dan laporan kekurangan dikembalikan supaya pemanggil bisa
 * menjawab 422 INCOMPLETE_WORK dengan daftar yang sama.
 */
export async function markWorkCompleted(
  workId: string,
): Promise<{ ok: true } | { ok: false; report: CompletenessReport }> {
  const report = await getIncompleteReport(workId);
  if (report !== null) return { ok: false, report };
  const now = Date.now();
  const progressRows = await db
    .select({ id: readingProgress.id, completedAt: readingProgress.completedAt })
    .from(readingProgress)
    .where(eq(readingProgress.workId, workId))
    .limit(1);
  if (progressRows[0] === undefined) {
    await db.insert(readingProgress).values({
      id: randomUUID(),
      workId,
      status: 'completed',
      currentChapter: null,
      currentEpisode: null,
      currentVolume: null,
      currentSeason: null,
      currentPage: null,
      startedAt: null,
      completedAt: now,
      rating: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(readingProgress)
      .set({
        status: 'completed',
        completedAt: progressRows[0].completedAt ?? now,
        updatedAt: now,
      })
      .where(eq(readingProgress.id, progressRows[0].id));
  }
  await syncWorkStatusFromProgress(workId, 'completed');
  return { ok: true };
}

/** True bila perubahan posisi ini melanggar lock baris `completed`. */
export function progressPositionChangeRequested(
  existing: {
    currentChapter: number | null;
    currentEpisode: number | null;
    currentVolume: number | null;
    currentSeason: number | null;
    currentPage: number | null;
  },
  patch: {
    currentChapter?: number;
    currentEpisode?: number;
    currentVolume?: number;
    currentSeason?: number;
    currentPage?: number;
  },
): boolean {
  return (
    (patch.currentChapter !== undefined && patch.currentChapter !== existing.currentChapter) ||
    (patch.currentEpisode !== undefined && patch.currentEpisode !== existing.currentEpisode) ||
    (patch.currentVolume !== undefined && patch.currentVolume !== existing.currentVolume) ||
    (patch.currentSeason !== undefined && patch.currentSeason !== existing.currentSeason) ||
    (patch.currentPage !== undefined && patch.currentPage !== existing.currentPage)
  );
}
