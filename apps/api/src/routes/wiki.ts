import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { wikiPages, type NewWikiPage, type WikiPage } from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Wiki / Encyclopedia API (Phase 3)
// ---------------------------------------------------------------------------
// Notes on the Phase 1 schema (wiki_pages):
// - Only work_id exists as a link column (UNIQUE, nullable: at most one
//   page per work, standalone pages allowed). There is NO character_id or
//   universe_id column, so the list filters by workId only.
// - content_markdown is stored verbatim — no rendering or sanitizing here.
// - A second page for the same work violates the UNIQUE constraint and is
//   answered 409 CONFLICT (see isUniqueConstraintError).

const spoilerLevelSchema = z.enum(['none', 'mild', 'major', 'full']);
const sourceVerificationSchema = z.enum([
  'unverified',
  'canon',
  'official',
  'community',
  'personal',
  'speculation',
]);

const spoilerFieldsSchema = z.object({
  spoilerLevel: spoilerLevelSchema.optional(),
  sourceChapter: z.string().nullable().optional(),
  sourceEpisode: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  sourceVerification: sourceVerificationSchema.optional(),
});

const listQuerySchema = z.object({
  q: z.string().optional(),
  workId: z.string().optional(),
  sort: z.enum(['newest', 'oldest', 'title']).optional(),
});

const wikiInputSchema = z
  .object({
    title: z.string().min(1),
    contentMarkdown: z.string().optional(),
    workId: z.string().nullable().optional(),
  })
  .merge(spoilerFieldsSchema);

const wikiPatchSchema = wikiInputSchema.partial();

type WikiInput = z.infer<typeof wikiInputSchema>;

async function findWikiPage(id: string): Promise<WikiPage | undefined> {
  const rows = await db.select().from(wikiPages).where(eq(wikiPages.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

export function wikiRoutes(app: FastifyInstance): void {
  app.get('/api/wiki', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(wikiPages.title, pattern), like(wikiPages.contentMarkdown, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(wikiPages.workId, workId));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(wikiPages.createdAt)
        : sort === 'title'
          ? asc(wikiPages.title)
          : desc(wikiPages.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(wikiPages).where(where),
      db
        .select()
        .from(wikiPages)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/wiki/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const page = await findWikiPage(id);
    if (page === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `wiki page ${id} not found`);
      return;
    }
    return page;
  });

  app.post('/api/wiki', async (request, reply) => {
    const parsed = wikiInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: WikiInput = parsed.data;
    const now = Date.now();
    const id = randomUUID();

    const values: NewWikiPage = {
      id,
      title: data.title,
      contentMarkdown: data.contentMarkdown ?? '',
      workId: data.workId ?? null,
      spoilerLevel: data.spoilerLevel ?? 'none',
      sourceChapter: data.sourceChapter ?? null,
      sourceEpisode: data.sourceEpisode ?? null,
      sourceUrl: data.sourceUrl ?? null,
      sourceVerification: data.sourceVerification ?? 'unverified',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await db.insert(wikiPages).values(values);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(reply, 409, 'CONFLICT', `a wiki page already exists for work ${data.workId}`);
        return;
      }
      throw err;
    }

    const created = await findWikiPage(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'wiki page was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'wiki',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/wiki/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = wikiPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findWikiPage(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `wiki page ${id} not found`);
      return;
    }
    const data = parsed.data;
    const now = Date.now();

    const patch: Partial<NewWikiPage> = { updatedAt: now };
    if (data.title !== undefined) patch.title = data.title;
    if (data.contentMarkdown !== undefined) {
      patch.contentMarkdown = data.contentMarkdown;
    }
    if (data.workId !== undefined) patch.workId = data.workId;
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

    try {
      await db.update(wikiPages).set(patch).where(eq(wikiPages.id, id));
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(reply, 409, 'CONFLICT', `a wiki page already exists for work ${data.workId}`);
        return;
      }
      throw err;
    }

    const updated = await findWikiPage(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'wiki page was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'wiki',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/wiki/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findWikiPage(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `wiki page ${id} not found`);
      return;
    }
    await db.delete(wikiPages).where(eq(wikiPages.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'wiki',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });
}
