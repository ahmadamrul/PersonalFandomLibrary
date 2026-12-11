import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  activityLogs,
  characters,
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
  type ActivityLog,
} from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Activity Log API (Phase 8) — READ-ONLY
// ---------------------------------------------------------------------------
// GET /api/activity lists the append-only activity_logs table, newest
// first, with optional ?entityType=, ?action=, and ?kind= filters +
// pagination. There is deliberately NO write endpoint: rows are written
// only by the server itself (lib/activity.ts, called from the new
// attachment / import routes in Phase 8 — older routes do not log yet,
// see lib/activity.ts). Reading never writes a row.
//
// v1.7.7: filter ?kind= (penambahan/edit/penghapusan) untuk menu Log.
// Sebelumnya halaman /log memfilter jenis di client hanya pada item
// halaman saat ini, sedangkan total/totalPages dari API tidak
// memperhitungkan filter itu — label "Halaman 1 dari 17" tetap tampil
// walau hasil filter kosong, dan entri jenis lain di halaman lain
// tidak pernah kelihatan. Klasifikasi kind di sini WAJIB sama persis
// dengan entryKind() di apps/web/src/pages/Log.tsx (badge jenis di UI
// dihitung dari action yang sama).
const listQuerySchema = z.object({
  entityType: z.string().optional(),
  action: z.string().optional(),
  kind: z.enum(['penambahan', 'edit', 'penghapusan']).optional(),
});

type ActivityKind = z.infer<typeof listQuerySchema>['kind'];

// Penambahan: create / *_add / *.create / import / cast_confirm /
// arsip_refresh_apply dengan detail.kind = 'add'.
// substr(action, -N) = akhiran persis (setara endsWith di web, tanpa
// jebakan wildcard/case LIKE). coalesce menjaga detail NULL tidak
// menghasilkan NULL yang membuat baris hilang dari filter edit.
const penambahanCondition = sql`(
  ${activityLogs.action} in ('create', 'import', 'cast_confirm')
  or substr(${activityLogs.action}, -4) = '_add'
  or substr(${activityLogs.action}, -7) = '.create'
  or (
    ${activityLogs.action} = 'arsip_refresh_apply'
    and coalesce(json_extract(${activityLogs.detail}, '$.kind'), '') = 'add'
  )
)`;

// Penghapusan: delete / *_delete / *.delete.
const penghapusanCondition = sql`(
  ${activityLogs.action} = 'delete'
  or substr(${activityLogs.action}, -7) = '_delete'
  or substr(${activityLogs.action}, -7) = '.delete'
)`;

function kindCondition(kind: NonNullable<ActivityKind>): SQL {
  switch (kind) {
    case 'penambahan':
      return penambahanCondition;
    case 'penghapusan':
      return penghapusanCondition;
    case 'edit':
      // Edit = semua action lain (update, update_apply,
      // arsip_refresh_apply kind selain 'add', action tak dikenal).
      return sql`(not ${penambahanCondition} and not ${penghapusanCondition})`;
  }
}

// ---------------------------------------------------------------------------
// Judul entitas untuk entri lama (v1.7.7)
// ---------------------------------------------------------------------------
// Entri sebelum v1.7.6 (mis. cast_manual_add) tidak menyimpan judul di
// detail, jadi menu Log hanya menampilkan label generik ("Karya").
// Kalau entitasnya masih ada, judulnya di-resolve saat baca dari
// entity_type + entity_id dan dikirim sebagai entityTitle (fallback;
// detail.title tetap yang utama di UI). Detail diff lama memang tidak
// tercatat dan tidak bisa dipulihkan — tidak dikarang di sini.
// Best-effort: kegagalan resolve tidak menggagalkan daftar log.
const TITLE_RESOLVERS: Record<
  string,
  (ids: string[]) => Promise<Array<{ id: string; title: string }>>
> = {
  work: (ids) =>
    db.select({ id: works.id, title: works.title }).from(works).where(inArray(works.id, ids)),
  works: (ids) =>
    db.select({ id: works.id, title: works.title }).from(works).where(inArray(works.id, ids)),
  character: (ids) =>
    db
      .select({ id: characters.id, title: characters.name })
      .from(characters)
      .where(inArray(characters.id, ids)),
  universe: (ids) =>
    db
      .select({ id: universes.id, title: universes.name })
      .from(universes)
      .where(inArray(universes.id, ids)),
  location: (ids) =>
    db
      .select({ id: locations.id, title: locations.name })
      .from(locations)
      .where(inArray(locations.id, ids)),
  organization: (ids) =>
    db
      .select({ id: organizations.id, title: organizations.name })
      .from(organizations)
      .where(inArray(organizations.id, ids)),
  event: (ids) =>
    db.select({ id: events.id, title: events.title }).from(events).where(inArray(events.id, ids)),
  note: (ids) =>
    db.select({ id: notes.id, title: notes.title }).from(notes).where(inArray(notes.id, ids)),
  theory: (ids) =>
    db
      .select({ id: theories.id, title: theories.title })
      .from(theories)
      .where(inArray(theories.id, ids)),
  discussion: (ids) =>
    db
      .select({ id: discussions.id, title: discussions.title })
      .from(discussions)
      .where(inArray(discussions.id, ids)),
  collection: (ids) =>
    db
      .select({ id: collections.id, title: collections.name })
      .from(collections)
      .where(inArray(collections.id, ids)),
  wiki: (ids) =>
    db
      .select({ id: wikiPages.id, title: wikiPages.title })
      .from(wikiPages)
      .where(inArray(wikiPages.id, ids)),
  person: (ids) =>
    db
      .select({ id: persons.id, title: persons.name })
      .from(persons)
      .where(inArray(persons.id, ids)),
  persons: (ids) =>
    db
      .select({ id: persons.id, title: persons.name })
      .from(persons)
      .where(inArray(persons.id, ids)),
};

function detailTitle(row: ActivityLog): string | null {
  const title = row.detail?.title;
  return typeof title === 'string' && title !== '' ? title : null;
}

async function withEntityTitles(
  rows: ActivityLog[],
): Promise<Array<ActivityLog & { entityTitle: string | null }>> {
  const wanted = new Map<string, Set<string>>();
  for (const row of rows) {
    if (detailTitle(row) !== null || !row.entityId) continue;
    if (!(row.entityType in TITLE_RESOLVERS)) continue;
    const ids = wanted.get(row.entityType) ?? new Set<string>();
    ids.add(row.entityId);
    wanted.set(row.entityType, ids);
  }

  const titles = new Map<string, string>();
  await Promise.all(
    [...wanted.entries()].map(async ([entityType, ids]) => {
      try {
        const found = await TITLE_RESOLVERS[entityType]!([...ids]);
        for (const row of found) titles.set(`${entityType}:${row.id}`, row.title);
      } catch (err) {
        console.warn('activity entity title resolve failed', entityType, err);
      }
    }),
  );

  return rows.map((row) => ({
    ...row,
    entityTitle:
      detailTitle(row) === null && row.entityId
        ? (titles.get(`${row.entityType}:${row.entityId}`) ?? null)
        : null,
  }));
}

export function activityRoutes(app: FastifyInstance): void {
  app.get('/api/activity', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { entityType, action, kind } = parsed.data;
    const { page, limit } = parsePagination(request.query);
    const conditions = [];
    if (entityType !== undefined) {
      conditions.push(eq(activityLogs.entityType, entityType));
    }
    if (action !== undefined) {
      conditions.push(eq(activityLogs.action, action));
    }
    if (kind !== undefined) {
      conditions.push(kindCondition(kind));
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
    const items = await withEntityTitles(rows);
    return paginatedResponse(items, totalRows[0]?.value ?? 0, page, limit);
  });
}
