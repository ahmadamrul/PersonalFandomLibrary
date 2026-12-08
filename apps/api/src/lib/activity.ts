import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { activityLogs } from '../db/schema.js';

// ---------------------------------------------------------------------------
// Activity log writer (Phase 8)
// ---------------------------------------------------------------------------
// Decision (Phase 8): only the NEW routes write log rows — attachment
// create/delete (routes/attachments.ts) and bulk import
// (routes/backup.ts). The pre-existing routes were deliberately NOT
// touched: retrofitting create/update/delete logging across every old
// route is follow-up work, and the read endpoints (GET /api/activity,
// GET /api/export, GET /api/backup) never write rows — a read must not
// pollute the log it reports.
//
// Best-effort by design: logging must never break the operation it
// records, so a failure here is swallowed after a console warning and
// the caller keeps its own (already committed) result.
export async function logActivity(
  action: string,
  entityType: string,
  entityId: string | null,
  detail: Record<string, unknown> | null = null,
): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      id: randomUUID(),
      action,
      entityType,
      entityId,
      detail,
      createdAt: Date.now(),
    });
  } catch (err) {
    console.warn('activity log write failed', err);
  }
}
