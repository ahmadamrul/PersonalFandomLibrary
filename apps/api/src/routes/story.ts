import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  characters,
  eventParticipants,
  events,
  locations,
  organizations,
  universes,
  works,
  type Event,
  type Location,
  type NewEvent,
  type NewEventParticipant,
  type NewLocation,
  type NewOrganization,
  type NewUniverse,
  type Organization,
  type Universe,
} from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Story Knowledge API (Phase 4): universes, locations, organizations,
// events/timeline + event participants.
// ---------------------------------------------------------------------------
// Notes on the Phase 1 schema:
// - universes: id, name, description, work_id (nullable).
// - locations: id, name, description, universe_id (nullable), parent_id
//   (nullable, self-reference for nested places), work_id (nullable).
//   The seed sets universe_id NULL for all locations (it only maps
//   workSlug), so universe-scoped location lists start empty until a
//   user links rows via the API.
// - organizations: id, name, description, parent_id, work_id — plus
//   universe_id added in Phase 4 (migration 0003), same convention as
//   locations. Seed rows keep universe_id NULL.
// - events: id, universe_id, work_id, title, description, date_text
//   (free text, e.g. "Novel ch. 569" — there is no machine date column),
//   sort_order (INTEGER, the chronological key), importance (INTEGER).
//   Timeline order = sort_order ASC, then created_at ASC. The seed maps
//   importance low=1, medium=2, high=3 (0 = unset); the API validates
//   0-3 and documents the same mapping.
// - Universe detail returns SHORT LISTS (id + name/title + the fields
//   needed to render a list) for locations, organizations and events,
//   plus a counts object — not full rows, to keep the payload small.

// --- Universes ------------------------------------------------------------

const universeListQuerySchema = z.object({
  q: z.string().optional(),
  workId: z.string().optional(),
  sort: z.enum(['name', 'newest', 'oldest']).optional(),
});

const universeInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  workId: z.string().nullable().optional(),
});

const universePatchSchema = universeInputSchema.partial();

async function findUniverse(id: string): Promise<Universe | undefined> {
  const rows = await db.select().from(universes).where(eq(universes.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

// --- Locations ------------------------------------------------------------

const locationListQuerySchema = z.object({
  q: z.string().optional(),
  universeId: z.string().optional(),
  workId: z.string().optional(),
  parentId: z.string().optional(),
  sort: z.enum(['name', 'newest', 'oldest']).optional(),
});

const locationInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  universeId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  workId: z.string().nullable().optional(),
});

const locationPatchSchema = locationInputSchema.partial();

async function findLocation(id: string): Promise<Location | undefined> {
  const rows = await db.select().from(locations).where(eq(locations.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

// --- Organizations ----------------------------------------------------------

const organizationListQuerySchema = z.object({
  q: z.string().optional(),
  universeId: z.string().optional(),
  workId: z.string().optional(),
  parentId: z.string().optional(),
  sort: z.enum(['name', 'newest', 'oldest']).optional(),
});

const organizationInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  universeId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  workId: z.string().nullable().optional(),
});

const organizationPatchSchema = organizationInputSchema.partial();

async function findOrganization(id: string): Promise<Organization | undefined> {
  const rows = await db.select().from(organizations).where(eq(organizations.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

// --- Events -----------------------------------------------------------------

const eventListQuerySchema = z.object({
  q: z.string().optional(),
  universeId: z.string().optional(),
  workId: z.string().optional(),
  sort: z.enum(['chronological', 'newest', 'oldest', 'importance']).optional(),
});

const eventInputSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  universeId: z.string().nullable().optional(),
  workId: z.string().nullable().optional(),
  dateText: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
  importance: z.number().int().min(0).max(3).optional(),
  spoilerLevel: z.enum(['none', 'mild', 'major', 'full']).optional(),
  sourceChapter: z.string().nullable().optional(),
  sourceEpisode: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  sourceVerification: z
    .enum(['unverified', 'canon', 'official', 'community', 'personal', 'speculation'])
    .optional(),
});

const eventPatchSchema = eventInputSchema.partial();

const participantInputSchema = z.object({
  characterId: z.string().min(1),
  role: z.string().nullable().optional(),
});

async function findEvent(id: string): Promise<Event | undefined> {
  const rows = await db.select().from(events).where(eq(events.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

interface ParticipantView {
  id: string;
  characterId: string;
  characterName: string;
  role: string | null;
  /** v1.8.0: chip peserta — penting bisa diklik + foto kotak kecil. */
  detailImportant: boolean;
  portraitPath: string | null;
}

async function findParticipants(eventId: string): Promise<ParticipantView[]> {
  const rows = await db
    .select({
      id: eventParticipants.id,
      characterId: eventParticipants.characterId,
      characterName: characters.name,
      role: eventParticipants.role,
      detailImportant: characters.detailImportant,
      portraitPath: characters.portraitPath,
    })
    .from(eventParticipants)
    .innerJoin(characters, eq(eventParticipants.characterId, characters.id))
    .where(eq(eventParticipants.eventId, eventId))
    .orderBy(asc(characters.name));
  return rows.map((row) => ({ ...row, detailImportant: row.detailImportant === 1 }));
}

/** Peserta untuk banyak event sekaligus (list timeline) — satu query. */
async function findParticipantsForEvents(
  eventIds: string[],
): Promise<Map<string, ParticipantView[]>> {
  const byEvent = new Map<string, ParticipantView[]>();
  if (eventIds.length === 0) return byEvent;
  const rows = await db
    .select({
      id: eventParticipants.id,
      eventId: eventParticipants.eventId,
      characterId: eventParticipants.characterId,
      characterName: characters.name,
      role: eventParticipants.role,
      detailImportant: characters.detailImportant,
      portraitPath: characters.portraitPath,
    })
    .from(eventParticipants)
    .innerJoin(characters, eq(eventParticipants.characterId, characters.id))
    .where(inArray(eventParticipants.eventId, eventIds))
    .orderBy(asc(characters.name));
  for (const row of rows) {
    const { eventId, ...participant } = row;
    const list = byEvent.get(eventId) ?? [];
    list.push({ ...participant, detailImportant: row.detailImportant === 1 });
    byEvent.set(eventId, list);
  }
  return byEvent;
}

// --- Agregat ringan untuk kartu organisasi/lokasi/semesta (v1.8.0) ---
// Tanpa ubah skema: nama karya/semesta/induk di-resolve batch, anggota
// organisasi diturunkan dari characters.affiliations (nama organisasi
// yang tercatat di karakter), hitungan anak dari parent_id.

async function titleMap(
  table: typeof works | typeof universes,
  ids: Array<string | null>,
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const rows =
    table === works
      ? await db
          .select({ id: works.id, title: works.title })
          .from(works)
          .where(inArray(works.id, unique))
      : await db
          .select({ id: universes.id, title: universes.name })
          .from(universes)
          .where(inArray(universes.id, unique));
  return new Map(rows.map((row) => [row.id, row.title]));
}

export interface OrganizationMember {
  id: string;
  name: string;
  portraitPath: string | null;
  detailImportant: boolean;
}

function normalizeAffiliation(value: string): string {
  return value.trim().toLowerCase();
}

/** Anggota per organisasi dari affiliations karakter (nama cocok persis,
 *  tidak peka huruf; karya utama karakter harus cocok bila keduanya ada). */
async function organizationMembers(
  orgs: Organization[],
): Promise<Map<string, OrganizationMember[]>> {
  const byOrg = new Map<string, OrganizationMember[]>();
  if (orgs.length === 0) return byOrg;
  const rows = await db
    .select({
      id: characters.id,
      name: characters.name,
      workId: characters.workId,
      portraitPath: characters.portraitPath,
      detailImportant: characters.detailImportant,
      affiliations: characters.affiliations,
    })
    .from(characters)
    .orderBy(asc(characters.name));
  for (const org of orgs) {
    const target = normalizeAffiliation(org.name);
    const members = rows
      .filter(
        (row) =>
          (row.affiliations ?? []).some(
            (affiliation) => normalizeAffiliation(affiliation) === target,
          ) &&
          (!org.workId || !row.workId || row.workId === org.workId),
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        portraitPath: row.portraitPath,
        detailImportant: row.detailImportant === 1,
      }));
    // Penting dulu, lalu nama — kartu menampilkan yang paling relevan.
    members.sort(
      (a, b) =>
        Number(b.detailImportant) - Number(a.detailImportant) ||
        a.name.localeCompare(b.name),
    );
    byOrg.set(org.id, members);
  }
  return byOrg;
}

async function enrichOrganizations(orgs: Organization[]) {
  if (orgs.length === 0) return [];
  const [workTitles, universeNames, membersByOrg, allOrgs] = await Promise.all([
    titleMap(
      works,
      orgs.map((org) => org.workId),
    ),
    titleMap(
      universes,
      orgs.map((org) => org.universeId),
    ),
    organizationMembers(orgs),
    db.select({ id: organizations.id, name: organizations.name, parentId: organizations.parentId }).from(organizations),
  ]);
  const nameById = new Map(allOrgs.map((org) => [org.id, org.name]));
  const childCount = new Map<string, number>();
  for (const org of allOrgs) {
    if (org.parentId) childCount.set(org.parentId, (childCount.get(org.parentId) ?? 0) + 1);
  }
  return orgs.map((org) => {
    const members = membersByOrg.get(org.id) ?? [];
    return {
      ...org,
      workTitle: org.workId ? (workTitles.get(org.workId) ?? null) : null,
      universeName: org.universeId ? (universeNames.get(org.universeId) ?? null) : null,
      parentName: org.parentId ? (nameById.get(org.parentId) ?? null) : null,
      childCount: childCount.get(org.id) ?? 0,
      memberCount: members.length,
      members: members.slice(0, 24),
    };
  });
}

async function enrichLocations(rows: Location[]) {
  if (rows.length === 0) return [];
  const [workTitles, universeNames, allLocations] = await Promise.all([
    titleMap(
      works,
      rows.map((row) => row.workId),
    ),
    titleMap(
      universes,
      rows.map((row) => row.universeId),
    ),
    db.select({ id: locations.id, name: locations.name, parentId: locations.parentId }).from(locations),
  ]);
  const nameById = new Map(allLocations.map((row) => [row.id, row.name]));
  const childCount = new Map<string, number>();
  for (const row of allLocations) {
    if (row.parentId) childCount.set(row.parentId, (childCount.get(row.parentId) ?? 0) + 1);
  }
  return rows.map((row) => ({
    ...row,
    workTitle: row.workId ? (workTitles.get(row.workId) ?? null) : null,
    universeName: row.universeId ? (universeNames.get(row.universeId) ?? null) : null,
    parentName: row.parentId ? (nameById.get(row.parentId) ?? null) : null,
    childCount: childCount.get(row.id) ?? 0,
  }));
}

async function enrichEvents(rows: Event[]) {
  if (rows.length === 0) return [];
  const [workTitles, universeNames, participantsByEvent] = await Promise.all([
    titleMap(
      works,
      rows.map((row) => row.workId),
    ),
    titleMap(
      universes,
      rows.map((row) => row.universeId),
    ),
    findParticipantsForEvents(rows.map((row) => row.id)),
  ]);
  return rows.map((row) => ({
    ...row,
    workTitle: row.workId ? (workTitles.get(row.workId) ?? null) : null,
    universeName: row.universeId ? (universeNames.get(row.universeId) ?? null) : null,
    participants: participantsByEvent.get(row.id) ?? [],
  }));
}

// Chronological timeline order: explicit sort_order first (the seed's
// per-work chapter order), then insertion order as a tiebreak.
function eventOrderBy(sort: string | undefined) {
  if (sort === 'newest') return [desc(events.createdAt)];
  if (sort === 'oldest') return [asc(events.createdAt)];
  if (sort === 'importance') {
    return [desc(events.importance), asc(events.sortOrder), asc(events.createdAt)];
  }
  return [asc(events.sortOrder), asc(events.createdAt)];
}

export function storyRoutes(app: FastifyInstance): void {
  // --- Universes ----------------------------------------------------------

  app.get('/api/universes', async (request, reply) => {
    const parsed = universeListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(universes.name, pattern), like(universes.description, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(universes.workId, workId));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(universes.createdAt)
        : sort === 'name'
          ? asc(universes.name)
          : desc(universes.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(universes).where(where),
      db
        .select()
        .from(universes)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    const [workTitles, locationRows, organizationRows, eventRows] = await Promise.all([
      titleMap(
        works,
        rows.map((row) => row.workId),
      ),
      db.select({ universeId: locations.universeId }).from(locations),
      db.select({ universeId: organizations.universeId }).from(organizations),
      db.select({ universeId: events.universeId }).from(events),
    ]);
    const countByUniverse = (list: Array<{ universeId: string | null }>) => {
      const map = new Map<string, number>();
      for (const row of list) {
        if (row.universeId) map.set(row.universeId, (map.get(row.universeId) ?? 0) + 1);
      }
      return map;
    };
    const locationCounts = countByUniverse(locationRows);
    const organizationCounts = countByUniverse(organizationRows);
    const eventCounts = countByUniverse(eventRows);
    const items = rows.map((row) => ({
      ...row,
      workTitle: row.workId ? (workTitles.get(row.workId) ?? null) : null,
      counts: {
        locations: locationCounts.get(row.id) ?? 0,
        organizations: organizationCounts.get(row.id) ?? 0,
        events: eventCounts.get(row.id) ?? 0,
      },
    }));
    return paginatedResponse(items, totalRows[0]?.value ?? 0, page, limit);
  });

  // Detail: the universe row + short lists of its locations,
  // organizations and events + counts. (Seed rows have universe_id NULL,
  // so these lists are empty for seeded universes until linked via API.)
  app.get('/api/universes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const universe = await findUniverse(id);
    if (universe === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `universe ${id} not found`);
      return;
    }
    const [universeLocations, universeOrganizations, universeEvents] = await Promise.all([
      db
        .select({ id: locations.id, name: locations.name })
        .from(locations)
        .where(eq(locations.universeId, id))
        .orderBy(asc(locations.name)),
      db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(eq(organizations.universeId, id))
        .orderBy(asc(organizations.name)),
      db
        .select({
          id: events.id,
          title: events.title,
          dateText: events.dateText,
          sortOrder: events.sortOrder,
          importance: events.importance,
        })
        .from(events)
        .where(eq(events.universeId, id))
        .orderBy(asc(events.sortOrder), asc(events.createdAt)),
    ]);
    return {
      ...universe,
      locations: universeLocations,
      organizations: universeOrganizations,
      events: universeEvents,
      counts: {
        locations: universeLocations.length,
        organizations: universeOrganizations.length,
        events: universeEvents.length,
      },
    };
  });

  app.post('/api/universes', async (request, reply) => {
    const parsed = universeInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewUniverse = {
      id,
      name: data.name,
      description: data.description ?? '',
      workId: data.workId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(universes).values(values);
    const created = await findUniverse(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'universe was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'universe',
      entityId: id,
      title: created.name,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/universes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = universePatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findUniverse(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `universe ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewUniverse> = { updatedAt: Date.now() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.workId !== undefined) patch.workId = data.workId;
    await db.update(universes).set(patch).where(eq(universes.id, id));
    const updated = await findUniverse(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'universe was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'universe',
      entityId: id,
      title: updated.name,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/universes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findUniverse(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `universe ${id} not found`);
      return;
    }
    await db.delete(universes).where(eq(universes.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'universe',
      entityId: id,
      title: existing.name,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Locations ----------------------------------------------------------

  app.get('/api/locations', async (request, reply) => {
    const parsed = locationListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, universeId, workId, parentId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(locations.name, pattern), like(locations.description, pattern)));
    }
    if (universeId !== undefined) {
      conditions.push(eq(locations.universeId, universeId));
    }
    if (workId !== undefined) conditions.push(eq(locations.workId, workId));
    if (parentId !== undefined) {
      conditions.push(eq(locations.parentId, parentId));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(locations.createdAt)
        : sort === 'name'
          ? asc(locations.name)
          : desc(locations.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(locations).where(where),
      db
        .select()
        .from(locations)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(await enrichLocations(rows), totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/locations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const location = await findLocation(id);
    if (location === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `location ${id} not found`);
      return;
    }
    return (await enrichLocations([location]))[0] ?? location;
  });

  app.post('/api/locations', async (request, reply) => {
    const parsed = locationInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewLocation = {
      id,
      name: data.name,
      description: data.description ?? '',
      universeId: data.universeId ?? null,
      parentId: data.parentId ?? null,
      workId: data.workId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(locations).values(values);
    const created = await findLocation(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'location was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'location',
      entityId: id,
      title: created.name,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/locations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = locationPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findLocation(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `location ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewLocation> = { updatedAt: Date.now() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.universeId !== undefined) patch.universeId = data.universeId;
    if (data.parentId !== undefined) patch.parentId = data.parentId;
    if (data.workId !== undefined) patch.workId = data.workId;
    await db.update(locations).set(patch).where(eq(locations.id, id));
    const updated = await findLocation(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'location was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'location',
      entityId: id,
      title: updated.name,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/locations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findLocation(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `location ${id} not found`);
      return;
    }
    await db.delete(locations).where(eq(locations.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'location',
      entityId: id,
      title: existing.name,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Organizations ------------------------------------------------------

  app.get('/api/organizations', async (request, reply) => {
    const parsed = organizationListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, universeId, workId, parentId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(
        or(like(organizations.name, pattern), like(organizations.description, pattern)),
      );
    }
    if (universeId !== undefined) {
      conditions.push(eq(organizations.universeId, universeId));
    }
    if (workId !== undefined) conditions.push(eq(organizations.workId, workId));
    if (parentId !== undefined) {
      conditions.push(eq(organizations.parentId, parentId));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(organizations.createdAt)
        : sort === 'name'
          ? asc(organizations.name)
          : desc(organizations.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(organizations).where(where),
      db
        .select()
        .from(organizations)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(
      await enrichOrganizations(rows),
      totalRows[0]?.value ?? 0,
      page,
      limit,
    );
  });

  app.get('/api/organizations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const organization = await findOrganization(id);
    if (organization === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `organization ${id} not found`);
      return;
    }
    return (await enrichOrganizations([organization]))[0] ?? organization;
  });

  app.post('/api/organizations', async (request, reply) => {
    const parsed = organizationInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewOrganization = {
      id,
      name: data.name,
      description: data.description ?? '',
      universeId: data.universeId ?? null,
      parentId: data.parentId ?? null,
      workId: data.workId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(organizations).values(values);
    const created = await findOrganization(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'organization was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'organization',
      entityId: id,
      title: created.name,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/organizations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = organizationPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findOrganization(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `organization ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewOrganization> = { updatedAt: Date.now() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.universeId !== undefined) patch.universeId = data.universeId;
    if (data.parentId !== undefined) patch.parentId = data.parentId;
    if (data.workId !== undefined) patch.workId = data.workId;
    await db.update(organizations).set(patch).where(eq(organizations.id, id));
    const updated = await findOrganization(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'organization was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'organization',
      entityId: id,
      title: updated.name,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/organizations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findOrganization(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `organization ${id} not found`);
      return;
    }
    await db.delete(organizations).where(eq(organizations.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'organization',
      entityId: id,
      title: existing.name,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Events / timeline --------------------------------------------------

  app.get('/api/events', async (request, reply) => {
    const parsed = eventListQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, universeId, workId, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          like(events.title, pattern),
          like(events.description, pattern),
          like(events.dateText, pattern),
        ),
      );
    }
    if (universeId !== undefined) {
      conditions.push(eq(events.universeId, universeId));
    }
    if (workId !== undefined) conditions.push(eq(events.workId, workId));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(events).where(where),
      db
        .select()
        .from(events)
        .where(where)
        .orderBy(...eventOrderBy(sort))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(await enrichEvents(rows), totalRows[0]?.value ?? 0, page, limit);
  });

  // Detail: the event row + participants (character id + name + role).
  app.get('/api/events/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const event = await findEvent(id);
    if (event === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `event ${id} not found`);
      return;
    }
    const [enriched] = await enrichEvents([event]);
    return enriched ?? { ...event, participants: await findParticipants(id) };
  });

  app.post('/api/events', async (request, reply) => {
    const parsed = eventInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data = parsed.data;
    const now = Date.now();
    const id = randomUUID();
    const values: NewEvent = {
      id,
      universeId: data.universeId ?? null,
      workId: data.workId ?? null,
      title: data.title,
      description: data.description ?? '',
      dateText: data.dateText ?? null,
      sortOrder: data.sortOrder ?? 0,
      importance: data.importance ?? 0,
      spoilerLevel: data.spoilerLevel ?? 'none',
      sourceChapter: data.sourceChapter ?? null,
      sourceEpisode: data.sourceEpisode ?? null,
      sourceUrl: data.sourceUrl ?? null,
      sourceVerification: data.sourceVerification ?? 'unverified',
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(events).values(values);
    const created = await findEvent(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'event was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'event',
      entityId: id,
      title: created.title,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/events/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = eventPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findEvent(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `event ${id} not found`);
      return;
    }
    const data = parsed.data;
    const patch: Partial<NewEvent> = { updatedAt: Date.now() };
    if (data.title !== undefined) patch.title = data.title;
    if (data.description !== undefined) patch.description = data.description;
    if (data.universeId !== undefined) patch.universeId = data.universeId;
    if (data.workId !== undefined) patch.workId = data.workId;
    if (data.dateText !== undefined) patch.dateText = data.dateText;
    if (data.sortOrder !== undefined) patch.sortOrder = data.sortOrder;
    if (data.importance !== undefined) patch.importance = data.importance;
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
    await db.update(events).set(patch).where(eq(events.id, id));
    const updated = await findEvent(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'event was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'event',
      entityId: id,
      title: updated.title,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/events/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findEvent(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `event ${id} not found`);
      return;
    }
    // Participants reference events ON DELETE CASCADE.
    await db.delete(events).where(eq(events.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'event',
      entityId: id,
      title: existing.title,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Event participants -------------------------------------------------

  app.post('/api/events/:id/participants', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = participantInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const event = await findEvent(id);
    if (event === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `event ${id} not found`);
      return;
    }
    const characterRows = await db
      .select({ id: characters.id, name: characters.name })
      .from(characters)
      .where(eq(characters.id, parsed.data.characterId))
      .limit(1);
    const character = characterRows[0];
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${parsed.data.characterId} not found`);
      return;
    }
    const now = Date.now();
    const values: NewEventParticipant = {
      id: randomUUID(),
      eventId: id,
      characterId: parsed.data.characterId,
      role: parsed.data.role ?? null,
      createdAt: now,
    };
    try {
      await db.insert(eventParticipants).values(values);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `character ${parsed.data.characterId} is already a participant of event ${id}`,
        );
        return;
      }
      throw err;
    }
    return reply.status(201).send({
      id: values.id,
      characterId: character.id,
      characterName: character.name,
      role: values.role,
    });
  });

  app.delete('/api/events/:id/participants/:participantId', async (request, reply) => {
    const { id, participantId } = request.params as {
      id: string;
      participantId: string;
    };
    const event = await findEvent(id);
    if (event === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `event ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(eventParticipants)
      .where(and(eq(eventParticipants.id, participantId), eq(eventParticipants.eventId, id)))
      .limit(1);
    if (rows[0] === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `participant ${participantId} not found for event ${id}`);
      return;
    }
    await db.delete(eventParticipants).where(eq(eventParticipants.id, participantId));
    return reply.status(204).send();
  });
}
