import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, max, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characterGalleryImages,
  characterRelationships,
  characters,
  works,
  type Character,
  type NewCharacter,
  type NewCharacterAppearance,
  type NewCharacterGalleryImage,
} from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { findFirstGalleryImages, listCharacterGallery } from '../lib/character-galleries.js';
import {
  deleteEntityAttachmentRows,
  getCharacterDeleteImpact,
  removeStoredFiles,
} from '../lib/delete-impact.js';
import { MEDIA_TYPE_VALUES } from '../lib/media-types.js';
import { ORIGIN_COUNTRY_VALUES } from '../lib/origin-countries.js';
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
import {
  RELATIONSHIP_LABELS,
  inverseLabel,
  isRelationshipLabel,
  relationshipLabelId,
  typeForLabel,
} from '../lib/relationships.js';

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
  // v1.8.1: filter tipe media karya asal (characters.work_id),
  // ?mediaType=manhwa. Karakter tanpa karya hanya tampil di "Semua".
  // By media saja — bukan genre/gender/status (koreksi user).
  mediaType: z
    .enum(MEDIA_TYPE_VALUES, {
      errorMap: () => ({
        message: `mediaType tidak valid (pilihan: ${MEDIA_TYPE_VALUES.join(', ')})`,
      }),
    })
    .optional(),
  originCountry: z
    .enum(ORIGIN_COUNTRY_VALUES, {
      errorMap: () => ({
        message: `originCountry tidak valid (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
      }),
    })
    .optional(),
  country: z
    .enum(ORIGIN_COUNTRY_VALUES, {
      errorMap: () => ({
        message: `country tidak valid (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
      }),
    })
    .optional(),
  sort: z.enum(['name', 'newest', 'oldest']).optional(),
  // v1.8.4: hanya karakter favorit (?favorite=true). Tampilan
  // privat — di mode publik endpoint ini 404 (lihat handler).
  favorite: z.enum(['true', 'false']).optional(),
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
  // Infobox ala Fandom (v1.7.8). String kosong dari form = dikosongkan.
  birthDateText: z.string().max(200).nullable().optional(),
  gender: z.string().max(100).nullable().optional(),
  ageText: z.string().max(200).nullable().optional(),
  status: z.string().max(100).nullable().optional(),
  species: z.string().max(200).nullable().optional(),
  occupationTitle: z.string().max(300).nullable().optional(),
  detailImportant: z.boolean().optional(),
  // Karakter favorit (v1.8.4): toggle cepat sekali klik, bukan
  // bagian form edit — tapi lewat PATCH yang sama seperti
  // detailImportant (pola setCharacterImportance di web).
  isFavorite: z.boolean().optional(),
});

const relationshipInputSchema = z.object({
  toCharacterId: z.string().min(1),
  label: z.enum(RELATIONSHIP_LABELS),
  description: z.string().max(2000).nullable().optional(),
});

const relationshipPatchSchema = z.object({
  label: z.enum(RELATIONSHIP_LABELS).optional(),
  description: z.string().max(2000).nullable().optional(),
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
  /** Label terstruktur tersimpan (peran to terhadap from), v1.7.8. */
  label: string | null;
  /** Label dari sudut pandang karakter yang dibuka (incoming dibalik). */
  displayLabel: string | null;
  displayLabelId: string | null;
  description: string | null;
  direction: 'outgoing' | 'incoming';
  fromCharacter: {
    id: string;
    name: string;
    detailImportant: boolean;
    portraitPath: string | null;
  };
  toCharacter: {
    id: string;
    name: string;
    detailImportant: boolean;
    portraitPath: string | null;
  };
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
    .select({
      id: characters.id,
      name: characters.name,
      detailImportant: characters.detailImportant,
      portraitPath: characters.portraitPath,
    })
    .from(characters)
    .where(inArray(characters.id, ids));
  const byId = new Map(people.map((p) => [p.id, p]));
  const endpoint = (id: string) => ({
    id,
    name: byId.get(id)?.name ?? id,
    detailImportant: byId.get(id)?.detailImportant === 1,
    portraitPath: byId.get(id)?.portraitPath ?? null,
  });

  const views = rows.map((row) => {
    const direction = row.fromId === characterId ? 'outgoing' : 'incoming';
    const storedLabel = isRelationshipLabel(row.label) ? row.label : null;
    const displayLabel =
      storedLabel === null
        ? null
        : direction === 'outgoing'
          ? storedLabel
          : inverseLabel(storedLabel);
    return {
      id: row.id,
      type: row.type,
      label: row.label,
      displayLabel,
      displayLabelId: relationshipLabelId(displayLabel),
      description: row.description,
      direction: direction as 'outgoing' | 'incoming',
      fromCharacter: endpoint(row.fromId),
      toCharacter: endpoint(row.toId),
    };
  });

  // Dedup pasangan resiprokal (v1.8.13): satu relasi mutual disimpan
  // sebagai dua baris (A -> B + B -> A) supaya muncul di halaman
  // kedua karakter — tapi fungsi ini mengembalikan KEDUA arah,
  // sehingga pasangan yang sama tampil dua kali di satu halaman
  // (dua kartu "Suami Jung Yi-hyun" di halaman Yoon Sae-bom).
  // Satu kartu per (karakter lawan, displayLabel): utamakan baris
  // outgoing — deskripsinya ditulis dari sudut pandang karakter
  // yang dibuka. Baris incoming yang tidak berpasangan tetap
  // tampil (relasi searah); label berbeda ke orang yang sama
  // tetap tampil dua-duanya.
  const seen = new Map<string, RelationshipView>();
  for (const view of views) {
    const otherId =
      view.direction === 'outgoing' ? view.toCharacter.id : view.fromCharacter.id;
    const key = `${otherId}|${view.displayLabel ?? view.label ?? ''}`;
    const existing = seen.get(key);
    if (existing === undefined || view.direction === 'outgoing') {
      seen.set(key, view);
    }
  }
  return [...seen.values()];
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

/** Tambah foto galeri lewat URL (unduh) — pola yang sama seperti portrait. */
const galleryAddUrlSchema = z.object({
  url: z.string().min(1),
  sourceUrl: z.string().url().nullable().optional(),
  caption: z.string().max(500).nullable().optional(),
});

/** Favorit tidak pernah keluar dari API publik (data pribadi user). */
function stripFavorite<T extends { isFavorite?: number }>(row: T): Omit<T, 'isFavorite'> {
  const { isFavorite: _isFavorite, ...rest } = row;
  void _isFavorite;
  return rest;
}

export function charactersRoutes(app: FastifyInstance): void {
  app.get('/api/characters', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, mediaType, sort, favorite } = parsed.data;
    const originCountry = parsed.data.originCountry ?? parsed.data.country;
    const { page, limit } = parsePagination(request.query);

    // Favorit itu data pribadi: di mode publik filter ini tidak ada
    // (404, preseden /api/ratings/* di routes/ratings.ts).
    if (favorite === 'true' && config.pflMode === 'public') {
      sendError(reply, 404, 'NOT_FOUND', 'not found');
      return;
    }

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(characters.name, pattern), like(characters.description, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(characters.workId, workId));
    if (mediaType !== undefined) conditions.push(eq(works.mediaType, mediaType));
    if (originCountry !== undefined) {
      conditions.push(eq(works.originCountry, originCountry));
    }
    if (favorite === 'true') conditions.push(eq(characters.isFavorite, 1));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(characters.createdAt)
        : sort === 'name'
          ? asc(characters.name)
          : desc(characters.createdAt);

    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(characters)
        .leftJoin(works, eq(characters.workId, works.id))
        .where(where),
      db
        .select({
          character: characters,
          workMediaType: works.mediaType,
          workTitle: works.title,
          originCountry: works.originCountry,
        })
        .from(characters)
        .leftJoin(works, eq(characters.workId, works.id))
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    // Role terkuat per karakter dari appearances (v1.7.8): UI memakai
    // role + detailImportant untuk memutuskan nama bisa diklik atau
    // cukup teks biasa (pendukung tidak terlalu penting).
    const appearanceRows =
      rows.length === 0
        ? []
        : await db
            .select({
              characterId: characterAppearances.characterId,
              role: characterAppearances.role,
            })
            .from(characterAppearances)
            .where(
              inArray(
                characterAppearances.characterId,
                rows.map((row) => row.character.id),
              ),
            );
    const rank = (role: string | null) => (role === 'main' ? 3 : role === 'npc' ? 1 : 2);
    const roleById = new Map<string, string>();
    for (const appearance of appearanceRows) {
      const current = roleById.get(appearance.characterId);
      if (current === undefined || rank(appearance.role) > rank(current)) {
        roleById.set(appearance.characterId, appearance.role ?? 'supporting');
      }
    }
    // Still pertama galeri — kartu daftar karakter memakai still yang
    // sama dengan Wiki/detail (helper yang sama, SATU query untuk satu
    // halaman, bukan N+1). Stills sudah tampil di publik lewat Wiki,
    // jadi field ini aman di mode publik (hanya favorit yang di-strip).
    const firstGalleryImages = await findFirstGalleryImages(rows.map((row) => row.character.id));
    const items = rows.map((row) => ({
      ...row.character,
      firstGalleryImagePath: firstGalleryImages.get(row.character.id) ?? null,
      role: roleById.get(row.character.id) ?? 'supporting',
      // Tipe media karya asal untuk chip/hitungan web (v1.8.1);
      // null bila karakter tanpa karya.
      mediaType: row.workMediaType,
      workMediaType: row.workMediaType,
      originCountry: row.originCountry,
      country: row.originCountry,
      workTitle: row.workTitle,
    }));
    const isPublic = config.pflMode === 'public';
    return paginatedResponse(
      isPublic ? items.map(stripFavorite) : items,
      totalRows[0]?.value ?? 0,
      page,
      limit,
    );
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
    const [work, relationships, appearances, gallery, firstGalleryImages] = await Promise.all([
      findWorkTitle(character.workId),
      findRelationships(id),
      findAppearances(id),
      // Galeri foto karakter (v1.8.8, tabel character_gallery_images):
      // foto tambahan selain portrait utama — aset lokal, aman publik.
      listCharacterGallery(id),
      // Still pertama (v1.8.18): foto utama halaman detail memakai
      // still galeri bila ada — SATU query yang sama dengan list
      // karakter karya, bukan N+1.
      findFirstGalleryImages([id]),
    ]);
    const detail = {
      ...character,
      work,
      relationships,
      appearances,
      gallery,
      firstGalleryImagePath: firstGalleryImages.get(id) ?? null,
    };
    return config.pflMode === 'public' ? stripFavorite(detail) : detail;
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
      birthDateText: data.birthDateText?.trim() ? data.birthDateText.trim() : null,
      gender: data.gender?.trim() ? data.gender.trim() : null,
      ageText: data.ageText?.trim() ? data.ageText.trim() : null,
      status: data.status?.trim() ? data.status.trim() : null,
      species: data.species?.trim() ? data.species.trim() : null,
      occupationTitle: data.occupationTitle?.trim() ? data.occupationTitle.trim() : null,
      // Karakter yang ditambah manual default penting (bisa diklik);
      // form bisa menandai pendukung tidak terlalu penting.
      detailImportant: data.detailImportant === false ? 0 : 1,
      isFavorite: data.isFavorite === true ? 1 : 0,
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
    const infoboxFields = [
      'birthDateText',
      'gender',
      'ageText',
      'status',
      'species',
      'occupationTitle',
    ] as const;
    for (const field of infoboxFields) {
      const value = data[field];
      if (value !== undefined) {
        patch[field] = value === null || value.trim() === '' ? null : value.trim();
      }
    }
    if (data.detailImportant !== undefined) {
      patch.detailImportant = data.detailImportant ? 1 : 0;
    }
    if (data.isFavorite !== undefined) {
      patch.isFavorite = data.isFavorite ? 1 : 0;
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

  // --- Galeri karakter (P1-5, audit-2) ------------------------------------
  // POST/DELETE /api/characters/:id/gallery — kelola baris
  // character_gallery_images dari UI. Sebelum ini tabel itu hanya bisa
  // diubah lewat script/DB, sementara tombol "Unggah Foto Galeri" di UI
  // menulis ke tabel attachments yang TIDAK dihitung gate — foto tampil
  // di grid tapi gate tetap gagal. Endpoint ini menulis ke tabel yang
  // sama dengan yang dihitung gate (completeness.ts), jadi foto yang
  // ditambah dari UI langsung menambah hitungan gate.
  //
  // Dua cara tambah, mengikuti pola portrait di atas:
  // - Multipart file field "image" — simpan ke storage/portraits/
  //   lewat saveImageBuffer (validasi MIME + ukuran yang sama).
  // - JSON { url, sourceUrl?, caption? } — unduh dari URL (host harus
  //   di allowlist portrait) lewat downloadPortraitToStorage.
  // Hapus baris sekaligus menghapus file-nya dari storage (file yang
  // sudah hilang tidak menggagalkan hapus). Mode publik: guard global
  // sudah menolak semua non-GET dengan 404; GET galeri aman publik
  // (aset lokal, sudah diekspos endpoint detail).
  app.get('/api/characters/:id/gallery', async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    return listCharacterGallery(id);
  });

  app.post('/api/characters/:id/gallery', async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }

    let imagePath: string;
    let sourceUrl: string | null = null;
    let sourceImageUrl: string | null = null;
    let caption: string | null = null;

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
        sendError(reply, 400, 'VALIDATION_ERROR', 'gallery image file is required');
        return;
      }
      if (!ALLOWED_COVER_MIME_TYPES.has(file.mimetype)) {
        sendError(
          reply,
          400,
          'INVALID_FILE_TYPE',
          `gallery image must be image/jpeg, image/png or image/webp (got ${file.mimetype})`,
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
            ? `gallery image exceeds the ${config.maxUploadBytes} byte limit`
            : 'could not read uploaded gallery image',
        );
        return;
      }
      try {
        imagePath = saveImageBuffer(buffer, file.mimetype, file.filename, 'portraits');
      } catch (err) {
        if (err instanceof CoverError) {
          sendError(reply, err.status, err.code, err.message);
          return;
        }
        sendError(reply, 500, 'INTERNAL_ERROR', 'could not save gallery image');
        return;
      }
    } else {
      const parsed = galleryAddUrlSchema.safeParse(request.body);
      if (!parsed.success) {
        sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
        return;
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(parsed.data.url);
      } catch {
        sendError(reply, 400, 'VALIDATION_ERROR', 'gallery image url is not a valid URL');
        return;
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        sendError(reply, 400, 'VALIDATION_ERROR', 'gallery image url must use http(s)');
        return;
      }
      if (!isAllowedPortraitHost(parsedUrl.hostname)) {
        sendError(
          reply,
          400,
          'PORTRAIT_HOST_NOT_ALLOWED',
          `gallery image host not allowed: ${parsedUrl.hostname}`,
        );
        return;
      }
      const downloaded = await downloadPortraitToStorage(parsed.data.url);
      if (!('portraitPath' in downloaded)) {
        sendError(reply, 502, 'PORTRAIT_DOWNLOAD_FAILED', downloaded.error);
        return;
      }
      imagePath = downloaded.portraitPath;
      sourceUrl = parsed.data.sourceUrl ?? null;
      sourceImageUrl = parsed.data.url;
      caption = parsed.data.caption ?? null;
    }

    // Urutan tampil: sesudah foto yang sudah ada.
    const maxSort = await db
      .select({ value: max(characterGalleryImages.sortOrder) })
      .from(characterGalleryImages)
      .where(eq(characterGalleryImages.characterId, id));
    const now = Date.now();
    const values: NewCharacterGalleryImage = {
      id: randomUUID(),
      characterId: id,
      imagePath,
      sourceUrl,
      sourceImageUrl,
      caption,
      sortOrder: (maxSort[0]?.value ?? -1) + 1,
      createdAt: now,
    };
    await db.insert(characterGalleryImages).values(values);
    await logEntityChange({
      action: 'update',
      entityType: 'character',
      entityId: id,
      title: character.name,
      before: { ...character },
      after: { galleryAdded: imagePath },
    });
    return reply.status(201).send(values);
  });

  app.delete('/api/characters/:id/gallery/:imageId', async (request, reply) => {
    const { id, imageId } = request.params as { id: string; imageId: string };
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const rows = await db
      .select()
      .from(characterGalleryImages)
      .where(
        and(
          eq(characterGalleryImages.id, imageId),
          eq(characterGalleryImages.characterId, id),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `gallery image ${imageId} not found`);
      return;
    }
    await db.delete(characterGalleryImages).where(eq(characterGalleryImages.id, imageId));
    // File ikut terhapus; file yang sudah hilang tidak menggagalkan.
    removeStoredFiles([row.imagePath]);
    await logEntityChange({
      action: 'update',
      entityType: 'character',
      entityId: id,
      title: character.name,
      before: { ...character },
      after: { galleryRemoved: row.imagePath },
    });
    return reply.status(204).send();
  });

  // Dampak hapus karakter (P1-6): angka nyata untuk dialog konfirmasi.
  app.get('/api/characters/:id/delete-impact', async (request, reply) => {
    const { id } = request.params as { id: string };
    const impact = await getCharacterDeleteImpact(id);
    if (impact === null) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    return impact;
  });

  app.delete('/api/characters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await findCharacter(id);
    if (existing === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    // Kumpulkan path file SEBELUM baris dihapus: galeri + lampiran +
    // portrait. Relasi/kemunculan/galeri ikut cascade FK saat karakter
    // dihapus; file-file itu harus di-unlink manual supaya tidak jadi
    // yatim di storage (P1-6).
    const galleryRows = await listCharacterGallery(id);
    const attachmentPaths = await deleteEntityAttachmentRows('character', id);
    // Relationships and appearances reference characters ON DELETE CASCADE,
    // so deleting the character removes them too.
    await db.delete(characters).where(eq(characters.id, id));
    removeStoredFiles([
      existing.portraitPath,
      ...galleryRows.map((row) => row.imagePath),
      ...attachmentPaths,
    ]);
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

  // --- Relationships CRUD (v1.7.8) -------------------------------------
  // Tambah/edit/hapus relasi berlabel dari halaman karakter (privat).
  // Label menentukan type lama lewat typeForLabel — naksir sepihak
  // tidak pernah jadi partner. Duplikat pasangan (arah sama) 409.
  app.post('/api/characters/:id/relationships', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = relationshipInputSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const character = await findCharacter(id);
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    if (parsed.data.toCharacterId === id) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'karakter tidak bisa berelasi dengan dirinya');
      return;
    }
    const target = await findCharacter(parsed.data.toCharacterId);
    if (target === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${parsed.data.toCharacterId} not found`);
      return;
    }
    const dup = await db
      .select({ id: characterRelationships.id })
      .from(characterRelationships)
      .where(
        and(
          eq(characterRelationships.fromId, id),
          eq(characterRelationships.toId, parsed.data.toCharacterId),
        ),
      )
      .limit(1);
    if (dup[0] !== undefined) {
      sendError(reply, 409, 'CONFLICT', 'relasi ke karakter ini sudah ada — edit labelnya saja');
      return;
    }
    const now = Date.now();
    const relId = randomUUID();
    await db.insert(characterRelationships).values({
      id: relId,
      fromId: id,
      toId: parsed.data.toCharacterId,
      type: typeForLabel(parsed.data.label),
      label: parsed.data.label,
      description: parsed.data.description?.trim() ? parsed.data.description.trim() : null,
      createdAt: now,
      updatedAt: now,
    });
    await logEntityChange({
      action: 'create',
      entityType: 'character',
      entityId: id,
      title: character.name,
      before: null,
      after: { relationship: `${parsed.data.label} -> ${target.name}` },
    });
    return reply.status(201).send({
      id: relId,
      type: typeForLabel(parsed.data.label),
      label: parsed.data.label,
    });
  });

  app.patch('/api/characters/:id/relationships/:relId', async (request, reply) => {
    const { id, relId } = request.params as { id: string; relId: string };
    const parsed = relationshipPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const rows = await db
      .select()
      .from(characterRelationships)
      .where(eq(characterRelationships.id, relId))
      .limit(1);
    const row = rows[0];
    if (row === undefined || (row.fromId !== id && row.toId !== id)) {
      sendError(reply, 404, 'NOT_FOUND', `relationship ${relId} not found`);
      return;
    }
    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (parsed.data.label !== undefined) {
      // Label yang dikirim UI adalah dari sudut pandang karakter yang
      // dibuka; baris incoming harus disimpan terbalik.
      const stored = row.fromId === id ? parsed.data.label : inverseLabel(parsed.data.label);
      patch['label'] = stored;
      patch['type'] = typeForLabel(stored);
    }
    if (parsed.data.description !== undefined) {
      patch['description'] =
        parsed.data.description === null || parsed.data.description.trim() === ''
          ? null
          : parsed.data.description.trim();
    }
    await db.update(characterRelationships).set(patch).where(eq(characterRelationships.id, relId));
    return { id: relId, updated: true };
  });

  app.delete('/api/characters/:id/relationships/:relId', async (request, reply) => {
    const { id, relId } = request.params as { id: string; relId: string };
    const rows = await db
      .select()
      .from(characterRelationships)
      .where(eq(characterRelationships.id, relId))
      .limit(1);
    const row = rows[0];
    if (row === undefined || (row.fromId !== id && row.toId !== id)) {
      sendError(reply, 404, 'NOT_FOUND', `relationship ${relId} not found`);
      return;
    }
    await db.delete(characterRelationships).where(eq(characterRelationships.id, relId));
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
