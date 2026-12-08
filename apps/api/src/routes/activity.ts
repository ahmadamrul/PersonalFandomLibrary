import { and, count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { activityLogs } from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Activity Log API (Phase 8) — READ-ONLY
// ---------------------------------------------------------------------------
// GET /api/activity lists the append-only activity_logs table, newest
// first, with optional ?entityType= and ?action= filters + pagination.
// There is deliberately NO write endpoint: rows are written only by
// the server itself (lib/activity.ts, called from the new attachment /
// import routes in Phase 8 — older routes do not log yet, see
// lib/activity.ts). Reading never writes a row.
const listQuerySchema = z.object({
  entityType: z.string().optional(),
  action: z.string().optional(),
});

export function activityRoutes(app: FastifyInstance): void {
  app.get('/api/activity', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { entityType, action } = parsed.data;
    const { page, limit } = parsePagination(request.query);
    const conditions = [];
    if (entityType !== undefined) {
      conditions.push(eq(activityLogs.entityType, entityType));
    }
    if (action !== undefined) {
      conditions.push(eq(activityLogs.action, action));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(activityLogs).where(where),
      db
        .select()
        .from(activityLogs)
        .where(where)
        .orderBy(desc(activityLogs.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);
    return paginatedResponse(
      rows,
      totalRows[0]?.value ?? 0,
      page,
      limit,
    );
  });
}
