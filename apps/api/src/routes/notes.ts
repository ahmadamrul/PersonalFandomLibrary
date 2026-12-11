import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { notes, type NewNote, type Note } from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Notes API (Phase 6) — markdown notes attached to any entity.
// ---------------------------------------------------------------------------
// Notes are polymorphic: entityType names the owner kind and entityId its
// row (no FK by design, same as the Phase 1 schema comment). The values
// stored are exactly the ones the seed uses: 'work' and 'character'
// (singular, as written in seed-data.json — NOT 'works'/'characters').
// There is no work_id column on notes, so ?workId=... is implemented as
// entityType='work' AND entityId=<workId>; a note on a character of that
// work is NOT matched by the workId filter.

const listQuerySchema = z.object({
  q: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  workId: z.string().optional(),
  sort: z.enum(['newest', 'oldest', 'title']).optional(),
});

const noteInputSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  title: z.string().min(1),
  bodyMarkdown: z.string().optional(),
  tags: z.array(z.string()).nullable().optional(),
});

const notePatchSchema = noteInputSchema.partial();

type NoteInput = z.infer<typeof noteInputSchema>;

async function findNote(id: string): Promise<Note | undefined> {
  const rows = await db.select().from(notes).where(eq(notes.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

export function notesRoutes(app: FastifyInstance): void {
  app.get('/api/notes', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, entityType, entityId, workId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(notes.title, pattern), like(notes.bodyMarkdown, pattern)));
    }
    if (entityType !== undefined) {
      conditions.push(eq(notes.entityType, entityType));
    }
    if (entityId !== undefined) {
      conditions.push(eq(notes.entityId, entityId));
    }
    if (workId !== undefined) {
      // A work's own notes only (see header comment).
      conditions.push(and(eq(notes.entityType, 'work'), eq(notes.entityId, workId)));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(notes.createdAt)
        : sort === 'title'
          ? asc(notes.title)
          : desc(notes.createdAt);

    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count(notes.id) })
        .from(notes)
        .where(where),
      db
        .select()
        .from(notes)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/notes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const note = await findNote(id);
    if (note === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `note ${id} not found`);
      return;
    }
    return note;
  });

  app.post('/api/notes', async (request, reply) => {
    const parsed = noteInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: NoteInput = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewNote = {
      id,
      entityType: data.entityType,
      entityId: data.entityId,
      title: data.title,
      bodyMarkdown: data.bodyMarkdown ?? '',
      tags: data.tags ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(notes).values(values);
    const created = await findNote(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'note was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'note',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/notes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = notePatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findNote(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `note ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewNote> = { updatedAt: Date.now() };
    if (data.entityType !== undefined) patch.entityType = data.entityType;
    if (data.entityId !== undefined) patch.entityId = data.entityId;
    if (data.title !== undefined) patch.title = data.title;
    if (data.bodyMarkdown !== undefined) patch.bodyMarkdown = data.bodyMarkdown;
    if (data.tags !== undefined) patch.tags = data.tags;
    await db.update(notes).set(patch).where(eq(notes.id, id));
    const updated = await findNote(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'note was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'note',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/notes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findNote(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `note ${id} not found`);
      return;
    }
    await db.delete(notes).where(eq(notes.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'note',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });
}
