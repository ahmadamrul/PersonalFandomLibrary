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
// v1.7.6 (menu Log): edit history ditambahkan ke route CRUD yang
// sudah ada lewat logEntityChange di bawah. Setiap entri menyimpan
// detail JSON lengkap: { actor, title, changes: [{ field, old, new }] }
// — field apa yang berubah, nilai lama -> baru, siapa yang mengubah,
// dan judul entitas terkait; kapan dari created_at baris log. Halaman
// /log (privat) menampilkan detail itu apa adanya. Kemajuan baca
// (reading_progress) sengaja TIDAK dilog ke sini — terlalu bising dan
// sudah punya progress_history sendiri.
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

export interface ActivityFieldChange {
  field: string;
  old: unknown;
  new: unknown;
}

// Kolom yang tidak pernah ditampilkan sebagai "perubahan": id dan
// timestamp (updatedAt selalu berubah di setiap edit — bukan
// informasi; createdAt tetap).
const DIFF_SKIP_FIELDS = new Set(['id', 'createdAt', 'updatedAt']);

// Nilai panjang (deskripsi, isi wiki) dipotong supaya log tidak
// membengkak; array/objek di-stringify untuk ditampilkan.
const DIFF_VALUE_MAX = 300;

function diffValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'string') {
    return value.length > DIFF_VALUE_MAX ? `${value.slice(0, DIFF_VALUE_MAX)}…` : value;
  }
  if (value !== null && typeof value === 'object') {
    const text = JSON.stringify(value);
    return text.length > DIFF_VALUE_MAX ? `${text.slice(0, DIFF_VALUE_MAX)}…` : text;
  }
  return value;
}

/**
 * Bandingkan baris sebelum/sesudah (atau patch terhadap baris lama)
 * dan kembalikan daftar field yang benar-benar berubah.
 * before null = penambahan; after null = penghapusan.
 */
export function diffRows(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): ActivityFieldChange[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: ActivityFieldChange[] = [];
  for (const field of keys) {
    if (DIFF_SKIP_FIELDS.has(field)) continue;
    const oldValue = before === null ? null : (before[field] ?? null);
    const newValue = after === null ? null : (after[field] ?? null);
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue;
    changes.push({ field, old: diffValue(oldValue), new: diffValue(newValue) });
  }
  return changes;
}

/**
 * Catat penambahan/edit/penghapusan entitas dengan detail lengkap
 * untuk menu Log (v1.7.6). Edit yang tidak mengubah apa pun tidak
 * ditulis. actor default 'pengguna' (edit lewat UI); subsistem
 * otomatis menyebut namanya sendiri (mis. 'Arsip Refresh').
 */
export async function logEntityChange(input: {
  action: 'create' | 'update' | 'delete';
  entityType: string;
  entityId: string;
  title: string | null;
  actor?: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}): Promise<void> {
  const changes = diffRows(input.before, input.after);
  if (input.action === 'update' && changes.length === 0) return;
  await logActivity(input.action, input.entityType, input.entityId, {
    actor: input.actor ?? 'pengguna',
    title: input.title,
    changes,
  });
}
