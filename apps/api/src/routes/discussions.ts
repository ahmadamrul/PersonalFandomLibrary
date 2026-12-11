import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { discussions, works, type Discussion, type NewDiscussion } from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Discussions API (Phase 6) — archive of discussion topics, entered by
// hand. This endpoint only stores and lists topics the user types in
// themselves (title, content, conclusions, ...). It does NOT read, import
// or claim access to any AI assistant conversation, chat history or
// external thread — there is no automatic import here, and nothing in
// this file, its comments or its responses says otherwise.
// ---------------------------------------------------------------------------
// Columns (Phase 1 schema): title, dateText (free text, e.g. "8 Des
// 2026"), workId (nullable — a discussion can be work-agnostic, e.g. the
// seeded "Watchlist dracin berikutnya" has workId null), topic, content,
// conclusions, unresolved, source (free text naming where the material
// came from, e.g. "Chat" or "Namu Wiki, MADNovels, ...").

const listQuerySchema = z.object({
  q: z.string().optional(),
  workId: z.string().optional(),
  topic: z.string().optional(),
  sort: z.enum(['newest', 'oldest', 'title']).optional(),
});

const discussionInputSchema = z.object({
  title: z.string().min(1),
  dateText: z.string().nullable().optional(),
  workId: z.string().nullable().optional(),
  topic: z.string().optional(),
  content: z.string().optional(),
  conclusions: z.string().nullable().optional(),
  unresolved: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
});

const discussionPatchSchema = discussionInputSchema.partial();

type DiscussionInput = z.infer<typeof discussionInputSchema>;

async function findDiscussion(id: string): Promise<Discussion | undefined> {
  const rows = await db.select().from(discussions).where(eq(discussions.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

export function discussionsRoutes(app: FastifyInstance): void {
  app.get('/api/discussions', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, topic, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          like(discussions.title, pattern),
          like(discussions.content, pattern),
          like(discussions.topic, pattern),
        ),
      );
    }
    if (workId !== undefined) {
      conditions.push(eq(discussions.workId, workId));
    }
    if (topic !== undefined) {
      conditions.push(eq(discussions.topic, topic));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(discussions.createdAt)
        : sort === 'title'
          ? asc(discussions.title)
          : desc(discussions.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(discussions).where(where),
      db
        .select()
        .from(discussions)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/discussions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const discussion = await findDiscussion(id);
    if (discussion === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `discussion ${id} not found`);
      return;
    }
    return discussion;
  });

  app.post('/api/discussions', async (request, reply) => {
    const parsed = discussionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: DiscussionInput = parsed.data;

    if (data.workId !== undefined && data.workId !== null) {
      const workRows = await db
        .select({ id: works.id })
        .from(works)
        .where(eq(works.id, data.workId))
        .limit(1);
      if (workRows.length === 0) {
        sendError(reply, 404, 'NOT_FOUND', `work ${data.workId} not found`);
        return;
      }
    }

    const now = Date.now();
    const id = randomUUID();
    const values: NewDiscussion = {
      id,
      title: data.title,
      dateText: data.dateText ?? null,
      workId: data.workId ?? null,
      topic: data.topic ?? '',
      content: data.content ?? '',
      conclusions: data.conclusions ?? null,
      unresolved: data.unresolved ?? null,
      source: data.source ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(discussions).values(values);
    const created = await findDiscussion(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'discussion was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'discussion',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/discussions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = discussionPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findDiscussion(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `discussion ${id} not found`);
      return;
    }
    const data = parsed.data;
    if (data.workId !== undefined && data.workId !== null) {
      const workRows = await db
        .select({ id: works.id })
        .from(works)
        .where(eq(works.id, data.workId))
        .limit(1);
      if (workRows.length === 0) {
        sendError(reply, 404, 'NOT_FOUND', `work ${data.workId} not found`);
        return;
      }
    }
    const patch: Partial<NewDiscussion> = { updatedAt: Date.now() };
    if (data.title !== undefined) patch.title = data.title;
    if (data.dateText !== undefined) patch.dateText = data.dateText;
    if (data.workId !== undefined) patch.workId = data.workId;
    if (data.topic !== undefined) patch.topic = data.topic;
    if (data.content !== undefined) patch.content = data.content;
    if (data.conclusions !== undefined) patch.conclusions = data.conclusions;
    if (data.unresolved !== undefined) patch.unresolved = data.unresolved;
    if (data.source !== undefined) patch.source = data.source;
    await db.update(discussions).set(patch).where(eq(discussions.id, id));
    const updated = await findDiscussion(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'discussion was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'discussion',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/discussions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findDiscussion(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `discussion ${id} not found`);
      return;
    }
    await db.delete(discussions).where(eq(discussions.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'discussion',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });
}
