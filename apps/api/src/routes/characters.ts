import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characterRelationships,
  characters,
  works,
  type Character,
  type NewCharacter,
  type NewCharacterAppearance,
} from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { formatZodError, isUniqueConstraintError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';
import {
  ALLOWED_COVER_MIME_TYPES,
  CoverError,
  downloadPortraitToStorage,
  isAllowedPortraitHost,
  saveImageBuffer,
} from '../lib/storage.js';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Characters API (Phase 3)
// ---------------------------------------------------------------------------
// Relationship vocabulary (character_relationships.type):
// - The schema comment lists: family | friend | enemy | rival | mentor |
//   student | partner | other.
// - The seed (seed-data.json) only uses three of them: family, partner,
//   other. Input accepts any non-empty string (no new vocabulary is
//   invented here), but clients should prefer the vocabulary above so
//   filters stay meaningful.
// - Relationships are directed rows (from_id -> to_id). The detail and
//   /relationships endpoints return BOTH directions for a character, with
//   `direction` marking which side the requested character is on.
// - character_appearances is a real table (character_id + work_id, UNIQUE
//   per pair). The seed fills one row per character in its primary work,
//   with the role from seed-data.json (migration 0007 backfills the same
//   rows for older databases). Appearances are therefore managed through
//   POST/DELETE below; the detail endpoint lists them with the work
//   title attached. Role vocabulary: 'main' | 'supporting' | 'npc',
//   default 'supporting'; a NULL role read from the DB is reported as
//   'supporting'.

const listQuerySchema = z.object({
  q: z.string().optional(),
  workId: z.string().optional(),
  sort: z.enum(['name', 'newest', 'oldest']).optional(),
});

const characterInputSchema = z.object({
  name: z.string().min(1),
  workId: z.string().nullable().optional(),
  altNames: z.array(z.string()).optional(),
  portraitPath: z.string().nullable().optional(),
  description: z.string().optional(),
  personality: z.string().optional(),
  abilities: z.array(z.string()).optional(),
  affiliations: z.array(z.string()).optional(),
  firstAppearance: z.string().nullable().optional(),
});

const characterPatchSchema = characterInputSchema.partial();

const appearanceInputSchema = z.object({
  workId: z.string().min(1),
  role: z.enum(['main', 'supporting', 'npc']).nullable().optional(),
  firstAppearance: z.string().nullable().optional(),
});

type CharacterInput = z.infer<typeof characterInputSchema>;

async function findCharacter(id: string): Promise<Character | undefined> {
  const rows = await db.select().from(characters).where(eq(characters.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function findWorkTitle(workId: string | null): Promise<{ id: string; title: string } | null> {
  if (workId === null) return null;
  const rows = await db
    .select({ id: works.id, title: works.title })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : row;
}

interface RelationshipView {
  id: string;
  type: string;
  description: string | null;
  direction: 'outgoing' | 'incoming';
  fromCharacter: { id: string; name: string };
  toCharacter: { id: string; name: string };
}

// Relationships for one character, both directions, with both endpoint
// names attached (one lookup for all involved characters, no N+1).
async function findRelationships(characterId: string): Promise<RelationshipView[]> {
  const rows = await db
    .select()
    .from(characterRelationships)
    .where(
      or(
        eq(characterRelationships.fromId, characterId),
        eq(characterRelationships.toId, characterId),
      ),
    )
    .orderBy(asc(characterRelationships.type), asc(characterRelationships.toId));

  if (rows.length === 0) return [];

  const ids = [...new Set(rows.flatMap((row) => [row.fromId, row.toId]))];
  const people = await db
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(inArray(characters.id, ids));
  const nameById = new Map(people.map((p) => [p.id, p.name]));

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    description: row.description,
    direction: row.fromId === characterId ? 'outgoing' : 'incoming',
    fromCharacter: {
      id: row.fromId,
      name: nameById.get(row.fromId) ?? row.fromId,
    },
    toCharacter: {
      id: row.toId,
      name: nameById.get(row.toId) ?? row.toId,
    },
  }));
}

interface AppearanceView {
  id: string;
  workId: string;
  workTitle: string | null;
  role: string;
  firstAppearance: string | null;
}

// Appearances for one character, with the work title joined in. A NULL
// role (legacy row) is reported as 'supporting', the default.
async function findAppearances(characterId: string): Promise<AppearanceView[]> {
  const rows = await db
    .select({
      id: characterAppearances.id,
      workId: characterAppearances.workId,
      workTitle: works.title,
      role: characterAppearances.role,
      firstAppearance: characterAppearances.firstAppearance,
    })
    .from(characterAppearances)
    .leftJoin(works, eq(characterAppearances.workId, works.id))
    .where(eq(characterAppearances.characterId, characterId))
    .orderBy(asc(works.title));
  return rows.map((row) => ({ ...row, role: row.role ?? 'supporting' }));
}

const portraitUrlSchema = z.object({
  url: z.string().min(1),
});

export function charactersRoutes(app: FastifyInstance): void {
  app.get('/api/characters', async (request, reply) => {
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
      conditions.push(or(like(characters.name, pattern), like(characters.description, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(characters.workId, workId));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(characters.createdAt)
        : sort === 'name'
          ? asc(characters.name)
          : desc(characters.createdAt);

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(characters).where(where),
      db
        .select()
        .from(characters)
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    return paginatedResponse(rows, totalRows[0]?.value ?? 0, page, limit);
  });

  // Detail: the character row + its primary work + relationships (both
  // directions) + appearances (works it shows up in). `work` is the
  // primary work_id link; `appearances` is the per-work list.
  app.get('/api/characters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const [work, relationships, appearances] = await Promise.all([
      findWorkTitle(character.workId),
      findRelationships(id),
      findAppearances(id),
    ]);
    return { ...character, work, relationships, appearances };
  });

  app.get('/api/characters/:id/relationships', async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    return findRelationships(id);
  });

  app.post('/api/characters', async (request, reply) => {
    const parsed = characterInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const data: CharacterInput = parsed.data;
    const now = Date.now();
    const id = randomUUID();

    const values: NewCharacter = {
      id,
      workId: data.workId ?? null,
      name: data.name,
      altNames: data.altNames ?? null,
      portraitPath: data.portraitPath ?? null,
      description: data.description ?? '',
      personality: data.personality ?? '',
      abilities: data.abilities ?? null,
      affiliations: data.affiliations ?? null,
      firstAppearance: data.firstAppearance ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(characters).values(values);

    const created = await findCharacter(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'character was not created');
      return;
    }
    await logEntityChange({
      action: 'create',
      entityType: 'character',
      entityId: id,
      title: created.name,
      before: null,
      after: { ...created },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/characters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = characterPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const existing = await findCharacter(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const data = parsed.data;
    const now = Date.now();

    const patch: Partial<NewCharacter> = { updatedAt: now };
    if (data.name !== undefined) patch.name = data.name;
    if (data.workId !== undefined) patch.workId = data.workId;
    if (data.altNames !== undefined) patch.altNames = data.altNames;
    if (data.portraitPath !== undefined) {
      patch.portraitPath = data.portraitPath;
    }
    if (data.description !== undefined) patch.description = data.description;
    if (data.personality !== undefined) patch.personality = data.personality;
    if (data.abilities !== undefined) patch.abilities = data.abilities;
    if (data.affiliations !== undefined) {
      patch.affiliations = data.affiliations;
    }
    if (data.firstAppearance !== undefined) {
      patch.firstAppearance = data.firstAppearance;
    }

    await db.update(characters).set(patch).where(eq(characters.id, id));

    const updated = await findCharacter(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'character was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'character',
      entityId: id,
      title: updated.name,
      before: { ...existing },
      after: { ...updated },
    });
    return updated;
  });

  // --- Portrait (v1.7.3) -------------------------------------------------
  // POST /api/characters/:id/portrait — pasang foto karakter.
  // Dua cara, mengikuti pola Ganti Cover karya:
  // - JSON { url } — unduh dari URL (host harus di allowlist portrait)
  //   ke storage/portraits/ lewat downloadPortraitToStorage.
  // - Multipart file field "portrait" — simpan langsung seperti cover.
  // Gagal unduh / host tidak diizinkan / file tidak valid -> error dan
  // portrait yang sudah ada TIDAK diubah. Mode publik: guard global
  // sudah menolak semua non-GET dengan 404; mode privat: butuh sesi.
  app.post('/api/characters/:id/portrait', async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }

    let portraitPath: string;

    if (typeof request.isMultipart === 'function' && request.isMultipart()) {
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
        sendError(reply, 400, 'VALIDATION_ERROR', 'portrait file is required');
        return;
      }
      if (!ALLOWED_COVER_MIME_TYPES.has(file.mimetype)) {
        sendError(
          reply,
          400,
          'INVALID_FILE_TYPE',
          `portrait must be image/jpeg, image/png or image/webp (got ${file.mimetype})`,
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
            ? `portrait exceeds the ${config.maxUploadBytes} byte limit`
            : 'could not read uploaded portrait',
        );
        return;
      }
      try {
        portraitPath = saveImageBuffer(buffer, file.mimetype, file.filename, 'portraits');
      } catch (err) {
        if (err instanceof CoverError) {
          sendError(reply, err.status, err.code, err.message);
          return;
        }
        sendError(reply, 500, 'INTERNAL_ERROR', 'could not save portrait');
        return;
      }
    } else {
      const parsed = portraitUrlSchema.safeParse(request.body);
      if (!parsed.success) {
        sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
        return;
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(parsed.data.url);
      } catch {
        sendError(reply, 400, 'VALIDATION_ERROR', 'portrait url is not a valid URL');
        return;
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        sendError(reply, 400, 'VALIDATION_ERROR', 'portrait url must use http(s)');
        return;
      }
      if (!isAllowedPortraitHost(parsedUrl.hostname)) {
        sendError(
          reply,
          400,
          'PORTRAIT_HOST_NOT_ALLOWED',
          `portrait host not allowed: ${parsedUrl.hostname}`,
        );
        return;
      }
      const downloaded = await downloadPortraitToStorage(parsed.data.url);
      if (!('portraitPath' in downloaded)) {
        sendError(reply, 502, 'PORTRAIT_DOWNLOAD_FAILED', downloaded.error);
        return;
      }
      portraitPath = downloaded.portraitPath;
    }

    await db
      .update(characters)
      .set({ portraitPath, updatedAt: Date.now() })
      .where(eq(characters.id, id));

    const updated = await findCharacter(id);
    if (updated === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'character was not updated');
      return;
    }
    await logEntityChange({
      action: 'update',
      entityType: 'character',
      entityId: id,
      title: updated.name,
      before: { ...character },
      after: { ...updated },
    });
    return updated;
  });

  app.delete('/api/characters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findCharacter(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    // Relationships and appearances reference characters ON DELETE CASCADE,
    // so deleting the character removes them too.
    await db.delete(characters).where(eq(characters.id, id));
    await logEntityChange({
      action: 'delete',
      entityType: 'character',
      entityId: id,
      title: existing.name,
      before: { ...existing },
      after: null,
    });
    return reply.status(204).send();
  });

  // --- Appearances (character_appearances) -------------------------------
  // The seed leaves this table empty, so appearances are created here
  // (one row per character+work pair; duplicates are 409).

  app.post('/api/characters/:id/appearances', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = appearanceInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const work = await findWorkTitle(parsed.data.workId);
    if (work === null) {
      sendError(reply, 404, 'NOT_FOUND', `work ${parsed.data.workId} not found`);
      return;
    }
    const now = Date.now();
    const values: NewCharacterAppearance = {
      id: randomUUID(),
      characterId: id,
      workId: parsed.data.workId,
      // Omitted / null role becomes the default, never NULL.
      role: parsed.data.role ?? 'supporting',
      firstAppearance: parsed.data.firstAppearance ?? null,
      createdAt: now,
    };
    try {
      await db.insert(characterAppearances).values(values);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        sendError(
          reply,
          409,
          'CONFLICT',
          `character ${id} already appears in work ${parsed.data.workId}`,
        );
        return;
      }
      throw err;
    }
    return reply.status(201).send({
      id: values.id,
      workId: values.workId,
      workTitle: work.title,
      role: values.role,
      firstAppearance: values.firstAppearance,
    });
  });

  app.delete('/api/characters/:id/appearances/:appearanceId', async (request, reply) => {
    const { id, appearanceId } = request.params as {
      id: string;
      appearanceId: string;
    };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(characterAppearances)
      .where(
        and(eq(characterAppearances.id, appearanceId), eq(characterAppearances.characterId, id)),
      )
      .limit(1);
    if (rows[0] === undefined) {
      sendError(
        reply,
        404,
        'NOT_FOUND',
        `appearance ${appearanceId} not found for character ${id}`,
      );
      return;
    }
    await db.delete(characterAppearances).where(eq(characterAppearances.id, appearanceId));
    return reply.status(204).send();
  });
}
