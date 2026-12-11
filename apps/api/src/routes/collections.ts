import { randomUUID } from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { collectionItems, collections } from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';

const collectionInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});

export function collectionsRoutes(app: FastifyInstance): void {
  app.get('/api/collections', async () => {
    const rows = await db
      .select({
        id: collections.id,
        name: collections.name,
        description: collections.description,
        createdAt: collections.createdAt,
        updatedAt: collections.updatedAt,
        itemsCount: count(collectionItems.id),
      })
      .from(collections)
      .leftJoin(collectionItems, eq(collectionItems.collectionId, collections.id))
      .groupBy(collections.id)
      .orderBy(collections.name);
    return rows;
  });

  app.get('/api/collections/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
    const collection = rows[0];
    if (collection === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const items = await db
      .select({
        id: collectionItems.id,
        entityType: collectionItems.entityType,
        entityId: collectionItems.entityId,
        createdAt: collectionItems.createdAt,
      })
      .from(collectionItems)
      .where(eq(collectionItems.collectionId, id))
      .orderBy(collectionItems.createdAt);
    return { ...collection, items };
  });

  app.post('/api/collections', async (request, reply) => {
    const parsed = collectionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const now = Date.now();
    const id = randomUUID();
    await db.insert(collections).values({
      id,
      name: parsed.data.name,
      description: parsed.data.description ?? '',
      createdAt: now,
      updatedAt: now,
    });
    const rows = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
    const created = rows[0];
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'collection was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'collection',
      entityId: id,
      title: created.name,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send({ ...created, items: [] });
  });
}
