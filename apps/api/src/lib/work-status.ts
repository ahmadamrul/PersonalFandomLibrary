// Satu sumber kebenaran status personal karya (v1.7.9).
//
// works.status dan reading_progress.status memakai kosakata yang
// sama (planned/reading/watching/completed/paused/dropped/on_hold)
// dan ditampilkan berdampingan di halaman karya (infobox + panel
// Progress) — keduanya TIDAK boleh berbeda. Setiap jalur yang
// mengubah salah satunya wajib menyinkronkan yang lain lewat helper
// di sini: routes/progress, routes/works (edit karya), PELY, dan
// apply proposal Arsip.

import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { readingProgress, works } from '../db/schema.js';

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
