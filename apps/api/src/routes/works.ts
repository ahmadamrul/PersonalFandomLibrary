import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  and,
  asc,
  count,
  desc,
  eq,
  like,
  or,
  sql,
} from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characters,
  genres,
  tags,
  workGenres,
  workTags,
  works,
  type NewWork,
  type Work,
} from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Works CRUD + tags/genres + cover upload
// ---------------------------------------------------------------------------
// Notes on the Phase 1 schema:
// - JSON columns (alt_titles, ...) use mode: 'json', so Drizzle parses
//   them on select: rows already carry real arrays, no manual parsing.
// - Genres are linked per work through work_genres (migration 0002,
//   added in Phase 2 because Phase 1 shipped genres as vocabulary only).

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const ALLOWED_COVER_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const COVER_EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const listQuerySchema = z.object({
  q: z.string().optional(),
  type: z.string().optional(),
  status: z.string().optional(),
  tag: z.string().optional(),
  genre: z.string().optional(),
  minRating: z.coerce.number().int().min(0).max(100).optional(),
  year: z.coerce.number().int().optional(),
  sort: z
    .enum(['newest', 'oldest', 'title', 'rating', 'recent', 'updated'])
    .optional(),
});

const workInputSchema = z.object({
  title: z.string().min(1),
  originalTitle: z.string().nullable().optional(),
  altTitles: z.array(z.string()).optional(),
  description: z.string().optional(),
  mediaType: z.string().min(1),
  status: z.string().min(1),
  releaseYear: z.number().int().nullable().optional(),
  author: z.string().optional(),
  artist: z.string().optional(),
  studio: z.string().optional(),
  publisher: z.string().optional(),
  rating: z.number().int().min(0).max(100).nullable().optional(),
  tags: z.array(z.string().min(1)).optional(),
  genres: z.array(z.string().min(1)).optional(),
});

const workPatchSchema = workInputSchema.partial().extend({
  // Cover removal: PATCH { coverPath: null } clears the cover. POST never
  // accepts a cover path (covers go through POST /:id/cover).
  coverPath: z.string().nullable().optional(),
});

type WorkInput = z.infer<typeof workInputSchema>;

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? randomUUID() : slug;
}

async function findWork(id: string): Promise<Work | undefined> {
  const rows = await db
    .select()
    .from(works)
    .where(eq(works.id, id))
    .limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findWorkTags(workId: string): Promise<string[]> {
  const rows = await db
    .select({ name: tags.name })
    .from(workTags)
    .innerJoin(tags, eq(workTags.tagId, tags.id))
    .where(eq(workTags.workId, workId))
    .orderBy(tags.name);
  return rows.map((row) => row.name);
}

// Upsert vocabulary rows (genres or tags) and return id by name.
function upsertVocabulary(
  tx: Transaction,
  table: typeof genres | typeof tags,
  names: string[],
  now: number,
): Map<string, string> {
  const idByName = new Map<string, string>();
  const unique = [...new Set(names)];
  for (const name of unique) idByName.set(name, slugifyName(name));
  if (unique.length > 0) {
    tx
      .insert(table)
      .values(
        unique.map((name) => ({
          id: idByName.get(name) ?? slugifyName(name),
          name,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing()
      .run();
  }
  return idByName;
}

function replaceWorkTags(
  tx: Transaction,
  workId: string,
  tagNames: string[],
  now: number,
): void {
  tx.delete(workTags).where(eq(workTags.workId, workId)).run();
  if (tagNames.length === 0) return;
  const idByName = upsertVocabulary(tx, tags, tagNames, now);
  tx
    .insert(workTags)
    .values(
      [...new Set(tagNames)].map((name) => ({
        id: randomUUID(),
        workId,
        tagId: idByName.get(name) ?? slugifyName(name),
        createdAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
}

async function findWorkGenres(workId: string): Promise<string[]> {
  const rows = await db
    .select({ name: genres.name })
    .from(workGenres)
    .innerJoin(genres, eq(workGenres.genreId, genres.id))
    .where(eq(workGenres.workId, workId))
    .orderBy(genres.name);
  return rows.map((row) => row.name);
}

function replaceWorkGenres(
  tx: Transaction,
  workId: string,
  genreNames: string[],
  now: number,
): void {
  tx.delete(workGenres).where(eq(workGenres.workId, workId)).run();
  if (genreNames.length === 0) return;
  const idByName = upsertVocabulary(tx, genres, genreNames, now);
  tx
    .insert(workGenres)
    .values(
      [...new Set(genreNames)].map((name) => ({
        id: randomUUID(),
        workId,
        genreId: idByName.get(name) ?? slugifyName(name),
        createdAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
}

// Strip any directory/path tricks and unsafe characters from an uploaded
// file name. Only [a-z0-9._-] survives; the extension is forced from the
// validated MIME type, never from the client-supplied name.
function sanitizeCoverFilename(original: string, mimeType: string): string {
  const ext = COVER_EXTENSION_BY_MIME[mimeType] ?? 'bin';
  const base = original.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.[^.]*$/, '');
  const clean = stem
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return `${clean === '' ? 'cover' : clean}.${ext}`;
}

export function worksRoutes(app: FastifyInstance): void {
  app.get('/api/works', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, type, status, tag, genre, minRating, year, sort } = parsed.data;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(
        or(like(works.title, pattern), like(works.description, pattern)),
      );
    }
    if (type !== undefined) conditions.push(eq(works.mediaType, type));
    if (status !== undefined) conditions.push(eq(works.status, status));
    if (minRating !== undefined) {
      // rating NULL never satisfies >=, so unrated works are excluded.
      conditions.push(sql`${works.rating} >= ${minRating}`);
    }
    if (year !== undefined) conditions.push(eq(works.releaseYear, year));
    if (tag !== undefined) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM work_tags wt
        JOIN tags t ON t.id = wt.tag_id
        WHERE wt.work_id = ${works.id}
          AND (t.name = ${tag} OR t.id = ${tag})
      )`);
    }
    if (genre !== undefined) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM work_genres wg
        JOIN genres g ON g.id = wg.genre_id
        WHERE wg.work_id = ${works.id}
          AND (g.name = ${genre} OR g.id = ${genre})
      )`);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(works.createdAt)
        : sort === 'title'
          ? asc(works.title)
          : sort === 'rating'
            ? desc(works.rating)
            : sort === 'updated'
              ? desc(works.updatedAt)
              : // 'newest' and 'recent' both mean latest created first.
                desc(works.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(works).where(where),
      db
        .select()
        .from(works)
        .where(where)
        .orderBy(orderBy)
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

  app.get('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    return {
      ...work,
      tags: await findWorkTags(id),
      genres: await findWorkGenres(id),
    };
  });

  // Characters of one work, with their role in that work — the data
  // behind the per-work wiki tab (grouped Main / Supporting / NPC).
  // Ordered main first, then supporting, then npc, then by name. A NULL
  // role (legacy row) is reported as 'supporting', the default.
  app.get('/api/works/:id/characters', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const rows = await db
      .select({
        id: characterAppearances.id,
        characterId: characterAppearances.characterId,
        name: characters.name,
        portraitPath: characters.portraitPath,
        role: characterAppearances.role,
        firstAppearance: characterAppearances.firstAppearance,
      })
      .from(characterAppearances)
      .innerJoin(
        characters,
        eq(characterAppearances.characterId, characters.id),
      )
      .where(eq(characterAppearances.workId, id));
    const roleOrder: Record<string, number> = {
      main: 0,
      supporting: 1,
      npc: 2,
    };
    return rows
      .map((row) => ({ ...row, role: row.role ?? 'supporting' }))
      .sort(
        (a, b) =>
          (roleOrder[a.role] ?? 1) - (roleOrder[b.role] ?? 1) ||
          a.name.localeCompare(b.name),
      );
  });

  app.post('/api/works', async (request, reply) => {
    const parsed = workInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: WorkInput = parsed.data;
    const now = Date.now();
    const id = randomUUID();

    db.transaction((tx) => {
      tx
        .insert(works)
        .values({
          id,
          title: data.title,
          originalTitle: data.originalTitle ?? null,
          altTitles: data.altTitles ?? null,
          description: data.description ?? '',
          mediaType: data.mediaType,
          status: data.status,
          releaseYear: data.releaseYear ?? null,
          author: data.author ?? '',
          artist: data.artist ?? '',
          studio: data.studio ?? '',
          publisher: data.publisher ?? '',
          rating: data.rating ?? null,
          coverPath: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      // Link rows must be inserted AFTER the works row exists, otherwise
      // the work_id foreign key fails.
      if (data.genres !== undefined) {
        replaceWorkGenres(tx, id, data.genres, now);
      }
      if (data.tags !== undefined) {
        replaceWorkTags(tx, id, data.tags, now);
      }
    });

    const created = await findWork(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'work was not created');
      return;
    }
    return reply.status(201).send({
      ...created,
      tags: await findWorkTags(id),
      genres: await findWorkGenres(id),
    });
  });

  app.patch('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = workPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findWork(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    const data = parsed.data;
    const now = Date.now();

    const patch: Partial<NewWork> = { updatedAt: now };
    if (data.title !== undefined) patch.title = data.title;
    if (data.originalTitle !== undefined) {
      patch.originalTitle = data.originalTitle;
    }
    if (data.altTitles !== undefined) {
      patch.altTitles = data.altTitles;
    }
    if (data.description !== undefined) patch.description = data.description;
    if (data.mediaType !== undefined) patch.mediaType = data.mediaType;
    if (data.status !== undefined) patch.status = data.status;
    if (data.releaseYear !== undefined) patch.releaseYear = data.releaseYear;
    if (data.author !== undefined) patch.author = data.author;
    if (data.artist !== undefined) patch.artist = data.artist;
    if (data.studio !== undefined) patch.studio = data.studio;
    if (data.publisher !== undefined) patch.publisher = data.publisher;
    if (data.rating !== undefined) patch.rating = data.rating;
    if (data.coverPath !== undefined) patch.coverPath = data.coverPath;

    db.transaction((tx) => {
      if (data.genres !== undefined) {
        replaceWorkGenres(tx, id, data.genres, now);
      }
      tx.update(works).set(patch).where(eq(works.id, id)).run();
      if (data.tags !== undefined) {
        replaceWorkTags(tx, id, data.tags, now);
      }
    });

    const updated = await findWork(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'work was not updated');
      return;
    }
    return { ...updated, tags: await findWorkTags(id), genres: await findWorkGenres(id) };
  });

  app.delete('/api/works/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findWork(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }
    db.transaction((tx) => {
      tx.delete(workTags).where(eq(workTags.workId, id)).run();
      tx.delete(workGenres).where(eq(workGenres.workId, id)).run();
      tx.delete(works).where(eq(works.id, id)).run();
    });
    return reply.status(204).send();
  });

  app.get('/api/tags', async () => {
    const rows = await db
      .select({
        id: tags.id,
        name: tags.name,
        worksCount: count(workTags.id),
      })
      .from(tags)
      .leftJoin(workTags, eq(workTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(tags.name);
    return rows;
  });

  app.get('/api/genres', async () => {
    const rows = await db
      .select({
        id: genres.id,
        name: genres.name,
        worksCount: count(workGenres.id),
      })
      .from(genres)
      .leftJoin(workGenres, eq(workGenres.genreId, genres.id))
      .groupBy(genres.id)
      .orderBy(genres.name);
    return rows;
  });

  app.post('/api/works/:id/cover', async (request, reply) => {
    const { id } = request.params as { id: string };
    const work = await findWork(id);
    if (work === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `work ${id} not found`);
      return;
    }

    let file: Awaited<ReturnType<typeof request.file>>;
    try {
      file = await request.file();
    } catch (err) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'statusCode' in err &&
        typeof err.statusCode === 'number'
          ? err.statusCode
          : 400;
      sendError(
        reply,
        status,
        status === 413 ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        'could not read multipart upload',
      );
      return;
    }
    if (file === undefined) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'cover file is required');
      return;
    }
    if (!ALLOWED_COVER_MIME_TYPES.has(file.mimetype)) {
      sendError(
        reply,
        400,
        'INVALID_FILE_TYPE',
        `cover must be image/jpeg, image/png or image/webp (got ${file.mimetype})`,
      );
      return;
    }

    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch (err) {
      const isTooLarge =
        typeof err === 'object' &&
        err !== null &&
        (('statusCode' in err && err.statusCode === 413) ||
          ('code' in err && err.code === 'FST_REQ_FILE_TOO_LARGE'));
      sendError(
        reply,
        isTooLarge ? 413 : 400,
        isTooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        isTooLarge
          ? `cover exceeds the ${config.maxUploadBytes} byte limit`
          : 'could not read uploaded cover',
      );
      return;
    }
    if (buffer.length > config.maxUploadBytes) {
      sendError(
        reply,
        413,
        'FILE_TOO_LARGE',
        `cover exceeds the ${config.maxUploadBytes} byte limit`,
      );
      return;
    }

    const storedName = `${randomUUID()}-${sanitizeCoverFilename(file.filename, file.mimetype)}`;
    const coversDir = join(config.storageRoot, 'covers');
    const storedPath = resolve(coversDir, storedName);
    // Defense in depth: the sanitized name must stay inside covers/.
    if (!storedPath.startsWith(resolve(coversDir))) {
      sendError(reply, 400, 'INVALID_FILE_NAME', 'unsafe cover file name');
      return;
    }
    mkdirSync(coversDir, { recursive: true });
    writeFileSync(storedPath, buffer);

    const coverPath = `covers/${storedName}`;
    await db
      .update(works)
      .set({ coverPath, updatedAt: Date.now() })
      .where(eq(works.id, id));
    return { coverPath };
  });
}
