import { randomUUID } from 'node:crypto';
import { count, eq, inArray } from 'drizzle-orm';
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
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';

const collectionInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});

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
    const rawItems = await db
      .select({
        id: collectionItems.id,
        entityType: collectionItems.entityType,
        entityId: collectionItems.entityId,
        createdAt: collectionItems.createdAt,
      })
      .from(collectionItems)
      .where(eq(collectionItems.collectionId, id))
      .orderBy(collectionItems.createdAt);

    // Resolve entity terkait supaya web menerima judul/cover langsung.
    // Dulu item hanya {id, entityType, entityId} sedangkan web membaca
    // title/mediaType — undefined.replaceAll membuat halaman crash.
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

    const items = rawItems.map((item) => {
      const entity = resolvedByType.get(item.entityType)?.get(item.entityId);
      if (entity === undefined) {
        // Entity sudah dihapus / tipe tak dikenal: tetap tampil dengan
        // fallback jujur dan missing=true supaya web tidak menautkan
        // ke halaman yang salah.
        return {
          ...item,
          title: `${entityLabelId(item.entityType)} (sudah dihapus)`,
          mediaType: null,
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
        status: entity.status,
        coverPath: entity.coverPath,
        portraitPath: entity.portraitPath,
        missing: false,
      };
    });

    return { ...collection, itemCount: items.length, items };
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
    return reply.status(201).send({ ...created, itemCount: 0, items: [] });
  });
}
