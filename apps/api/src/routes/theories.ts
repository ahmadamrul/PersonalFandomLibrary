import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { theories, type NewTheory, type Theory } from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Theories API (Phase 4)
// ---------------------------------------------------------------------------
// Status vocabulary — taken from the Phase 1 schema comment, NOT invented:
//   unconfirmed | confirmed | refuted | open
// The seed (seed-data.json) uses only two of them: unconfirmed (3 rows)
// and open (1 row). There is NO confirmed theory in the seed, so
// GET /api/theories?status=confirmed returns an empty list on a fresh
// seed until a user confirms one via POST/PATCH.
// Meaning, kept deliberately separate — a theory must never be presented
// as fact:
//   confirmed   — terbukti benar (evidence holds, no longer speculation)
//   unconfirmed — spekulasi yang belum terkonfirmasi (the default for new
//                 fan claims; 3 of the 4 seeded theories)
//   open        — spekulasi yang masih terbuka untuk dibahas (1 seeded)
//   refuted     — terbantahkan oleh evidence / counterarguments
// The API never changes a seeded theory's status; only explicit
// POST/PATCH calls do.

const theoryStatusSchema = z.enum(['unconfirmed', 'confirmed', 'refuted', 'open']);

const listQuerySchema = z.object({
  q: z.string().optional(),
  workId: z.string().optional(),
  status: theoryStatusSchema.optional(),
  sort: z.enum(['newest', 'oldest', 'title']).optional(),
});

const theoryInputSchema = z.object({
  title: z.string().min(1),
  body: z.string().optional(),
  workId: z.string().nullable().optional(),
  status: theoryStatusSchema.optional(),
  evidence: z.string().nullable().optional(),
  counterarguments: z.string().nullable().optional(),
  spoilerLevel: z.enum(['none', 'mild', 'major', 'full']).optional(),
  sourceChapter: z.string().nullable().optional(),
  sourceEpisode: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  sourceVerification: z
    .enum(['unverified', 'canon', 'official', 'community', 'personal', 'speculation'])
    .optional(),
});

const theoryPatchSchema = theoryInputSchema.partial();

type TheoryInput = z.infer<typeof theoryInputSchema>;

async function findTheory(id: string): Promise<Theory | undefined> {
  const rows = await db.select().from(theories).where(eq(theories.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

export function theoriesRoutes(app: FastifyInstance): void {
  app.get('/api/theories', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, status, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(theories.title, pattern), like(theories.body, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(theories.workId, workId));
    if (status !== undefined) conditions.push(eq(theories.status, status));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(theories.createdAt)
        : sort === 'title'
          ? asc(theories.title)
          : desc(theories.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(theories).where(where),
      db
        .select()
        .from(theories)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/theories/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const theory = await findTheory(id);
    if (theory === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `theory ${id} not found`);
      return;
    }
    return theory;
  });

  app.post('/api/theories', async (request, reply) => {
    const parsed = theoryInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: TheoryInput = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewTheory = {
      id,
      workId: data.workId ?? null,
      title: data.title,
      body: data.body ?? '',
      status: data.status ?? 'open',
      evidence: data.evidence ?? null,
      counterarguments: data.counterarguments ?? null,
      spoilerLevel: data.spoilerLevel ?? 'none',
      sourceChapter: data.sourceChapter ?? null,
      sourceEpisode: data.sourceEpisode ?? null,
      sourceUrl: data.sourceUrl ?? null,
      sourceVerification: data.sourceVerification ?? 'unverified',
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(theories).values(values);
    const created = await findTheory(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'theory was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'theory',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/theories/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = theoryPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findTheory(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `theory ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewTheory> = { updatedAt: Date.now() };
    if (data.title !== undefined) patch.title = data.title;
    if (data.body !== undefined) patch.body = data.body;
    if (data.workId !== undefined) patch.workId = data.workId;
    if (data.status !== undefined) patch.status = data.status;
    if (data.evidence !== undefined) patch.evidence = data.evidence;
    if (data.counterarguments !== undefined) {
      patch.counterarguments = data.counterarguments;
    }
    if (data.spoilerLevel !== undefined) {
      patch.spoilerLevel = data.spoilerLevel;
    }
    if (data.sourceChapter !== undefined) {
      patch.sourceChapter = data.sourceChapter;
    }
    if (data.sourceEpisode !== undefined) {
      patch.sourceEpisode = data.sourceEpisode;
    }
    if (data.sourceUrl !== undefined) patch.sourceUrl = data.sourceUrl;
    if (data.sourceVerification !== undefined) {
      patch.sourceVerification = data.sourceVerification;
    }
    await db.update(theories).set(patch).where(eq(theories.id, id));
    const updated = await findTheory(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'theory was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'theory',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/theories/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findTheory(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `theory ${id} not found`);
      return;
    }
    await db.delete(theories).where(eq(theories.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'theory',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });
}
