import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  characters,
  collectionItems,
  collections,
  discussions,
  events,
  locations,
  notes,
  organizations,
  persons,
  theories,
  universes,
  wikiPages,
  works,
} from '../db/schema.js';
import { logActivity, logEntityChange } from '../lib/activity.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';

// Kontrak lama memakai `name`; web v1.8.1 memakai `title` — terima
// dua-duanya, simpan di kolom name, kembalikan dua-duanya.
const collectionInputSchema = z
  .object({
    name: z.string().optional(),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
  })
  .refine((data) => (data.title ?? data.name ?? '').trim() !== '', {
    message: 'title wajib diisi',
  });

const collectionPatchSchema = z
  .object({
    name: z.string().optional(),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined || data.name !== undefined || data.description !== undefined,
    { message: 'tidak ada field yang diubah (title/description)' },
  )
  .refine((data) => (data.title ?? data.name ?? 'x').trim() !== '', {
    message: 'title tidak boleh kosong',
  });

const collectionItemInputSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
});

const moveItemSchema = z.object({
  direction: z.enum(['up', 'down']),
});

const reorderItemsSchema = z.object({
  itemIds: z.array(z.string().min(1)),
});

/** Bentuk tunggal kanonis entityType item koleksi. */
const CANONICAL_ENTITY_TYPE: Record<string, string> = {
  work: 'work',
  works: 'work',
  character: 'character',
  characters: 'character',
  person: 'person',
  persons: 'person',
  universe: 'universe',
  universes: 'universe',
  location: 'location',
  locations: 'location',
  organization: 'organization',
  organizations: 'organization',
  event: 'event',
  events: 'event',
  wiki: 'wiki',
  wiki_page: 'wiki',
  wiki_pages: 'wiki',
  note: 'note',
  notes: 'note',
  theory: 'theory',
  theories: 'theory',
  discussion: 'discussion',
  discussions: 'discussion',
};

/**
 * Item koleksi bersifat polymorphic (entityType + entityId, tanpa FK).
 * Seed hanya memakai 'work' dan 'character', tapi PELY juga bisa
 * menambahkan entity lain, jadi resolver di bawah mencakup semua tipe
 * yang punya halaman detail. Bentuk tunggal/plural dua-duanya diterima
 * karena data lama tidak konsisten soal itu ('work' vs 'works').
 */
interface ResolvedEntity {
  title: string;
  mediaType: string | null;
  country: string | null;
  status: string | null;
  coverPath: string | null;
  portraitPath: string | null;
}

const ENTITY_LABELS_ID: Record<string, string> = {
  work: 'Karya',
  works: 'Karya',
  character: 'Karakter',
  characters: 'Karakter',
  person: 'Pemeran',
  persons: 'Pemeran',
  universe: 'Universe',
  universes: 'Universe',
  location: 'Lokasi',
  locations: 'Lokasi',
  organization: 'Organisasi',
  organizations: 'Organisasi',
  event: 'Event',
  events: 'Event',
  wiki: 'Halaman Wiki',
  wiki_page: 'Halaman Wiki',
  wiki_pages: 'Halaman Wiki',
  note: 'Catatan',
  notes: 'Catatan',
  theory: 'Teori',
  theories: 'Teori',
  discussion: 'Diskusi',
  discussions: 'Diskusi',
};

function entityLabelId(entityType: string): string {
  return (
    ENTITY_LABELS_ID[entityType] ??
    (entityType.replaceAll('_', ' ').trim() || 'Item')
  );
}

function resolved(
  title: string,
  extra: Partial<Omit<ResolvedEntity, 'title'>> = {},
): ResolvedEntity {
  return {
    title,
    mediaType: extra.mediaType ?? null,
    country: extra.country ?? null,
    status: extra.status ?? null,
    coverPath: extra.coverPath ?? null,
    portraitPath: extra.portraitPath ?? null,
  };
}

/**
 * Resolve sekumpulan entityId untuk satu entityType sekaligus (satu
 * query per tipe, bukan per item). Tipe tak dikenal / id tak ketemu
 * menghasilkan map kosong — pemanggil yang memberi fallback jujur.
 */
async function resolveEntities(
  entityType: string,
  entityIds: string[],
): Promise<Map<string, ResolvedEntity>> {
  const found = new Map<string, ResolvedEntity>();
  if (entityIds.length === 0) return found;

  switch (entityType) {
    case 'work':
    case 'works': {
      const rows = await db
        .select({
          id: works.id,
          title: works.title,
          mediaType: works.mediaType,
          originCountry: works.originCountry,
          status: works.status,
          coverPath: works.coverPath,
        })
        .from(works)
        .where(inArray(works.id, entityIds));
      for (const row of rows) {
        found.set(
          row.id,
          resolved(row.title, {
            mediaType: row.mediaType,
            country: row.originCountry,
            status: row.status,
            coverPath: row.coverPath,
          }),
        );
      }
      return found;
    }
    case 'character':
    case 'characters': {
      const rows = await db
        .select({
          id: characters.id,
          name: characters.name,
          status: characters.status,
          portraitPath: characters.portraitPath,
        })
        .from(characters)
        .where(inArray(characters.id, entityIds));
      for (const row of rows) {
        found.set(
          row.id,
          resolved(row.name, {
            status: row.status,
            portraitPath: row.portraitPath,
          }),
        );
      }
      return found;
    }
    case 'person':
    case 'persons': {
      const rows = await db
        .select({
          id: persons.id,
          name: persons.name,
          profilePath: persons.profilePath,
        })
        .from(persons)
        .where(inArray(persons.id, entityIds));
      for (const row of rows) {
        found.set(row.id, resolved(row.name, { portraitPath: row.profilePath }));
      }
      return found;
    }
    case 'universe':
    case 'universes': {
      const rows = await db
        .select({ id: universes.id, name: universes.name })
        .from(universes)
        .where(inArray(universes.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.name));
      return found;
    }
    case 'location':
    case 'locations': {
      const rows = await db
        .select({ id: locations.id, name: locations.name })
        .from(locations)
        .where(inArray(locations.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.name));
      return found;
    }
    case 'organization':
    case 'organizations': {
      const rows = await db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(inArray(organizations.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.name));
      return found;
    }
    case 'event':
    case 'events': {
      const rows = await db
        .select({ id: events.id, title: events.title })
        .from(events)
        .where(inArray(events.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.title));
      return found;
    }
    case 'wiki':
    case 'wiki_page':
    case 'wiki_pages': {
      const rows = await db
        .select({ id: wikiPages.id, title: wikiPages.title })
        .from(wikiPages)
        .where(inArray(wikiPages.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.title));
      return found;
    }
    case 'note':
    case 'notes': {
      const rows = await db
        .select({ id: notes.id, title: notes.title })
        .from(notes)
        .where(inArray(notes.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.title));
      return found;
    }
    case 'theory':
    case 'theories': {
      const rows = await db
        .select({ id: theories.id, title: theories.title, status: theories.status })
        .from(theories)
        .where(inArray(theories.id, entityIds));
      for (const row of rows) {
        found.set(row.id, resolved(row.title, { status: row.status }));
      }
      return found;
    }
    case 'discussion':
    case 'discussions': {
      const rows = await db
        .select({ id: discussions.id, title: discussions.title })
        .from(discussions)
        .where(inArray(discussions.id, entityIds));
      for (const row of rows) found.set(row.id, resolved(row.title));
      return found;
    }
    default:
      return found;
  }
}

// ---------------------------------------------------------------------------
// Koleksi CRUD (v1.8.1): buat/edit/hapus koleksi, tambah/hapus item,
// urutan item naik/turun (sort_order, migrasi 0022). Semua mutasi
// privat: /api/collections tidak ada di PUBLIC_GET_PREFIXES
// (lib/mode-guard.ts), jadi mode publik menjawab 404 untuk semuanya,
// termasuk GET. Semua mutasi tercatat activity log.
// ---------------------------------------------------------------------------

type CollectionRow = typeof collections.$inferSelect;
type CollectionItemRow = typeof collectionItems.$inferSelect;

function collectionView(row: CollectionRow, itemCount: number) {
  return { ...row, title: row.name, itemCount };
}

async function findCollection(id: string): Promise<CollectionRow | undefined> {
  const rows = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
  return rows[0];
}

async function orderedItems(collectionId: string): Promise<CollectionItemRow[]> {
  return db
    .select()
    .from(collectionItems)
    .where(eq(collectionItems.collectionId, collectionId))
    .orderBy(asc(collectionItems.sortOrder), asc(collectionItems.createdAt), asc(collectionItems.id));
}

/** Item + entity ter-resolve (kontrak v1.8.0, entity hilang jujur). */
async function resolveItems(rawItems: CollectionItemRow[]) {
  const idsByType = new Map<string, string[]>();
  for (const item of rawItems) {
    const ids = idsByType.get(item.entityType) ?? [];
    ids.push(item.entityId);
    idsByType.set(item.entityType, ids);
  }
  const resolvedByType = new Map<string, Map<string, ResolvedEntity>>();
  for (const [entityType, entityIds] of idsByType) {
    resolvedByType.set(entityType, await resolveEntities(entityType, entityIds));
  }
  return rawItems.map((item) => {
    const entity = resolvedByType.get(item.entityType)?.get(item.entityId);
    if (entity === undefined) {
      return {
        ...item,
        title: `${entityLabelId(item.entityType)} (sudah dihapus)`,
        mediaType: null,
        country: null,
        originCountry: null,
        status: null,
        coverPath: null,
        portraitPath: null,
        missing: true,
      };
    }
    return {
      ...item,
      title:
        entity.title.trim() === ''
          ? `${entityLabelId(item.entityType)} (tanpa judul)`
          : entity.title,
      mediaType: entity.mediaType,
      country: entity.country,
      originCountry: entity.country,
      status: entity.status,
      coverPath: entity.coverPath,
      portraitPath: entity.portraitPath,
      missing: false,
    };
  });
}

async function collectionDetail(id: string) {
  const collection = await findCollection(id);
  if (collection === undefined) return undefined;
  const items = await resolveItems(await orderedItems(id));
  return { ...collectionView(collection, items.length), items };
}

/** Tulis ulang sort_order 0..n-1 mengikuti urutan id yang diberikan. */
function writeSortOrder(itemIds: string[]): void {
  db.transaction((tx) => {
    itemIds.forEach((itemId, index) => {
      tx.update(collectionItems)
        .set({ sortOrder: index })
        .where(eq(collectionItems.id, itemId))
        .run();
    });
  });
}

export function collectionsRoutes(app: FastifyInstance): void {
  app.get('/api/collections', async () => {
    const rows = await db
      .select({
        id: collections.id,
        name: collections.name,
        description: collections.description,
        createdAt: collections.createdAt,
        updatedAt: collections.updatedAt,
        // Kontrak web membaca `itemCount` (sebelumnya API mengirim
        // `itemsCount` sehingga jumlah item selalu tampil 0).
        itemCount: count(collectionItems.id),
      })
      .from(collections)
      .leftJoin(collectionItems, eq(collectionItems.collectionId, collections.id))
      .groupBy(collections.id)
      .orderBy(collections.name);

    // Thumbnail kolase kartu (v1.8.1): cover/portrait item-item
    // pertama (maks 4 yang punya gambar, urutan sort_order).
    const allItems = await db
      .select()
      .from(collectionItems)
      .orderBy(
        asc(collectionItems.collectionId),
        asc(collectionItems.sortOrder),
        asc(collectionItems.createdAt),
      );
    const resolved = await resolveItems(allItems);
    const thumbnailsByCollection = new Map<
      string,
      {
        itemId: string;
        entityType: string;
        entityId: string;
        title: string;
        coverPath: string | null;
        portraitPath: string | null;
        imagePath: string;
      }[]
    >();
    for (const item of resolved) {
      const imagePath = item.coverPath ?? item.portraitPath;
      if (imagePath === null || item.missing) continue;
      const list = thumbnailsByCollection.get(item.collectionId) ?? [];
      if (list.length < 4) {
        list.push({
          itemId: item.id,
          entityType: item.entityType,
          entityId: item.entityId,
          title: item.title,
          coverPath: item.coverPath,
          portraitPath: item.portraitPath,
          imagePath,
        });
        thumbnailsByCollection.set(item.collectionId, list);
      }
    }

    return rows.map((row) => {
      const thumbnails = thumbnailsByCollection.get(row.id) ?? [];
      return {
        ...row,
        title: row.name,
        thumbnails,
        coverPaths: thumbnails.map((thumb) => thumb.imagePath),
      };
    });
  });

  app.get('/api/collections/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = await collectionDetail(id);
    if (detail === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    return detail;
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
      name: (parsed.data.title ?? parsed.data.name ?? '').trim(),
      description: parsed.data.description ?? '',
      createdAt: now,
      updatedAt: now,
    });
    const created = await findCollection(id);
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
    return reply
      .status(201)
      .send({ ...collectionView(created, 0), items: [], thumbnails: [], coverPaths: [] });
  });

  app.patch('/api/collections/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = collectionPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findCollection(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const patch: Partial<CollectionRow> = { updatedAt: Date.now() };
    const nextName = parsed.data.title ?? parsed.data.name;
    if (nextName !== undefined) patch.name = nextName.trim();
    if (parsed.data.description !== undefined) {
      patch.description = parsed.data.description ?? '';
    }
    await db.update(collections).set(patch).where(eq(collections.id, id));
    const updated = await findCollection(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'collection was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'collection',
      entityId: id,
      title: updated.name,
      before: { ...existing },
      after: { ...updated },
    });
    return collectionDetail(id);
  });

  app.delete('/api/collections/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findCollection(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const items = await orderedItems(id);
    db.transaction((tx) => {
      // Cascade eksplisit (FK juga cascade) supaya item tidak yatim
      // di DB lama yang foreign_keys-nya mungkin mati.
      tx.delete(collectionItems).where(eq(collectionItems.collectionId, id)).run();
      tx.delete(collections).where(eq(collections.id, id)).run();
    });
    await logEntityChange({
      action: 'delete',
      entityType: 'collection',
      entityId: id,
      title: existing.name,
      before: { ...existing, itemCount: items.length },
      after: null,
    });
    return { deleted: true, id, title: existing.name, itemCount: items.length };
  });

  app.post('/api/collections/:id/items', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = collectionItemInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const collection = await findCollection(id);
    if (collection === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const entityType = CANONICAL_ENTITY_TYPE[parsed.data.entityType.trim().toLowerCase()];
    if (entityType === undefined) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `entityType '${parsed.data.entityType}' tidak dikenal (pilihan: ${[...new Set(Object.values(CANONICAL_ENTITY_TYPE))].join(', ')})`,
      );
      return;
    }
    const entityId = parsed.data.entityId.trim();
    const found = await resolveEntities(entityType, [entityId]);
    const entity = found.get(entityId);
    if (entity === undefined) {
      sendError(
        reply,
        404,
        'NOT_FOUND',
        `${entityLabelId(entityType)} ${entityId} tidak ditemukan — item tidak ditambahkan`,
      );
      return;
    }
    const existingItems = await orderedItems(id);
    const duplicate = existingItems.some(
      (item) =>
        (CANONICAL_ENTITY_TYPE[item.entityType] ?? item.entityType) === entityType &&
        item.entityId === entityId,
    );
    if (duplicate) {
      sendError(
        reply,
        409,
        'CONFLICT',
        `"${entity.title}" sudah ada di koleksi "${collection.name}"`,
      );
      return;
    }
    const itemId = randomUUID();
    const sortOrder =
      existingItems.length === 0
        ? 0
        : Math.max(...existingItems.map((item) => item.sortOrder)) + 1;
    try {
      await db.insert(collectionItems).values({
        id: itemId,
        collectionId: id,
        entityType,
        entityId,
        sortOrder,
        createdAt: Date.now(),
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `"${entity.title}" sudah ada di koleksi "${collection.name}"`,
        );
        return;
      }
      throw err;
    }
    await db
      .update(collections)
      .set({ updatedAt: Date.now() })
      .where(eq(collections.id, id));
    await logActivity('create', 'collection_item', itemId, {
      actor: 'pengguna',
      title: entity.title,
      collectionId: id,
      collectionTitle: collection.name,
      entityType,
      entityId,
    });
    const detail = await collectionDetail(id);
    const item = detail?.items.find((row) => row.id === itemId);
    // Bentuk utama = item ter-resolve (asumsi web v1.8.1); detail
    // koleksi terbaru ikut di field collection untuk pemanggil lain.
    return reply.status(201).send({ ...item, collection: detail });
  });

  app.delete('/api/collections/:id/items/:itemId', async (request, reply) => {
    const { id, itemId } = request.params as { id: string; itemId: string };
    const collection = await findCollection(id);
    if (collection === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(collectionItems)
      .where(and(eq(collectionItems.id, itemId), eq(collectionItems.collectionId, id)))
      .limit(1);
    const item = rows[0];
    if (item === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection item ${itemId} not found`);
      return;
    }
    const resolved = (await resolveItems([item]))[0];
    await db.delete(collectionItems).where(eq(collectionItems.id, itemId));
    await db
      .update(collections)
      .set({ updatedAt: Date.now() })
      .where(eq(collections.id, id));
    await logActivity('delete', 'collection_item', itemId, {
      actor: 'pengguna',
      title: resolved?.title ?? item.entityId,
      collectionId: id,
      collectionTitle: collection.name,
      entityType: item.entityType,
      entityId: item.entityId,
    });
    return { deleted: true, itemId, collectionId: id, collection: await collectionDetail(id) };
  });

  // Urutan naik/turun satu langkah. sort_order dinormalisasi dulu
  // (data lama bisa seri 0 semua sebelum migrasi 0022 ter-apply di
  // sebagian DB) supaya tukar posisi selalu nyata.
  app.patch('/api/collections/:id/items/:itemId/move', async (request, reply) => {
    const { id, itemId } = request.params as { id: string; itemId: string };
    const parsed = moveItemSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const collection = await findCollection(id);
    if (collection === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const items = await orderedItems(id);
    const index = items.findIndex((item) => item.id === itemId);
    if (index === -1) {
      sendError(reply, 404, 'NOT_FOUND', `collection item ${itemId} not found`);
      return;
    }
    const target = parsed.data.direction === 'up' ? index - 1 : index + 1;
    const ids = items.map((item) => item.id);
    let moved = false;
    if (target >= 0 && target < ids.length) {
      const current = ids[index] as string;
      ids[index] = ids[target] as string;
      ids[target] = current;
      moved = true;
    }
    writeSortOrder(ids);
    if (moved) {
      await logActivity('update', 'collection_item', itemId, {
        actor: 'pengguna',
        title: collection.name,
        collectionId: id,
        direction: parsed.data.direction,
        changes: [{ field: 'sortOrder', old: index, new: target }],
      });
    }
    return { ...(await collectionDetail(id)), moved, itemId, direction: parsed.data.direction };
  });

  // Reorder penuh: itemIds harus persis set item koleksi ini.
  app.patch('/api/collections/:id/items/reorder', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = reorderItemsSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const collection = await findCollection(id);
    if (collection === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `collection ${id} not found`);
      return;
    }
    const items = await orderedItems(id);
    const existingIds = new Set(items.map((item) => item.id));
    const requested = parsed.data.itemIds;
    if (
      requested.length !== existingIds.size ||
      new Set(requested).size !== requested.length ||
      requested.some((itemId) => !existingIds.has(itemId))
    ) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'itemIds harus berisi semua item koleksi ini tepat satu kali',
      );
      return;
    }
    writeSortOrder(requested);
    await logActivity('update', 'collection', id, {
      actor: 'pengguna',
      title: collection.name,
      changes: [{ field: 'itemOrder', old: items.map((i) => i.id), new: requested }],
    });
    return { ...(await collectionDetail(id)), reordered: true };
  });
}
