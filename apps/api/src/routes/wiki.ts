import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  attachments,
  characterAppearances,
  characters,
  genres,
  persons,
  wikiPages,
  workCast,
  workGenres,
  works,
  type NewWikiPage,
  type WikiPage,
} from '../db/schema.js';
import { logEntityChange } from '../lib/activity.js';
import { MEDIA_TYPE_VALUES } from '../lib/media-types.js';
import { ORIGIN_COUNTRY_VALUES } from '../lib/origin-countries.js';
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
  // v1.8.1: filter tipe media karya terkait (?mediaType=manhwa).
  // Halaman tanpa karya tidak masuk chip spesifik, hanya "Semua".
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
  // Alias web v1.8.1: ?country=china.
  country: z
    .enum(ORIGIN_COUNTRY_VALUES, {
      errorMap: () => ({
        message: `country tidak valid (pilihan: ${ORIGIN_COUNTRY_VALUES.join(', ')})`,
      }),
    })
    .optional(),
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

/**
 * Halaman wiki + judul/cover karya terkait (v1.8.0): kartu daftar Wiki
 * menampilkan thumbnail cover karya, jadi list & detail meng-embed
 * `workTitle` + `workCoverPath` lewat LEFT JOIN works (halaman tanpa
 * karya → keduanya NULL). Path dikembalikan mentah seperti kontrak
 * cover lain ("covers/<file>"); web me-resolve-nya lewat lib/covers.
 */
export type WikiPageWithWork = WikiPage & {
  workTitle: string | null;
  workCoverPath: string | null;
  /** Tipe media karya terkait (chip/filter web); null tanpa karya. */
  mediaType: string | null;
  workMediaType: string | null;
  originCountry: string | null;
  country: string | null;
};

async function findWikiPageWithWork(id: string): Promise<WikiPageWithWork | undefined> {
  const rows = await db
    .select({
      page: wikiPages,
      workTitle: works.title,
      workCoverPath: works.coverPath,
      workMediaType: works.mediaType,
      originCountry: works.originCountry,
    })
    .from(wikiPages)
    .leftJoin(works, eq(wikiPages.workId, works.id))
    .where(eq(wikiPages.id, id))
    .limit(1);
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    ...row.page,
    workTitle: row.workTitle,
    workCoverPath: row.workCoverPath,
    mediaType: row.workMediaType,
    workMediaType: row.workMediaType,
    originCountry: row.originCountry,
    country: row.originCountry,
  };
}

export function wikiRoutes(app: FastifyInstance): void {
  app.get('/api/wiki', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { q, workId, mediaType, sort } = parsed.data;
    const originCountry = parsed.data.originCountry ?? parsed.data.country;
    const { page, limit } = parsePagination(request.query);

    const conditions = [];
    if (q !== undefined && q !== '') {
      const pattern = `%${q}%`;
      conditions.push(or(like(wikiPages.title, pattern), like(wikiPages.contentMarkdown, pattern)));
    }
    if (workId !== undefined) conditions.push(eq(wikiPages.workId, workId));
    if (mediaType !== undefined) conditions.push(eq(works.mediaType, mediaType));
    if (originCountry !== undefined) {
      conditions.push(eq(works.originCountry, originCountry));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const orderBy =
      sort === 'oldest'
        ? asc(wikiPages.createdAt)
        : sort === 'title'
          ? asc(wikiPages.title)
          : desc(wikiPages.createdAt);

    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(wikiPages)
        .leftJoin(works, eq(wikiPages.workId, works.id))
        .where(where),
      db
        .select({
          page: wikiPages,
          workTitle: works.title,
          workCoverPath: works.coverPath,
          workMediaType: works.mediaType,
          originCountry: works.originCountry,
        })
        .from(wikiPages)
        .leftJoin(works, eq(wikiPages.workId, works.id))
        .where(where)
        .orderBy(orderBy)
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

    const items: WikiPageWithWork[] = rows.map((row) => ({
      ...row.page,
      workTitle: row.workTitle,
      workCoverPath: row.workCoverPath,
      mediaType: row.workMediaType,
      workMediaType: row.workMediaType,
      originCountry: row.originCountry,
      country: row.originCountry,
    }));
    return paginatedResponse(items, totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/wiki/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const page = await findWikiPageWithWork(id);
    if (page === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `wiki page ${id} not found`);
      return;
    }
    return page;
  });

  /**
   * Galeri + infobox karya satu halaman wiki (v1.8.0, ala Fandom).
   *
   * Agregat baca-saja dari aset LOKAL yang sudah ada — tidak ada
   * hotlink: cover karya, portrait karakter utama/penting karya itu,
   * foto cast utama/penting, dan (mode privat saja) lampiran gambar
   * karya. Lampiran adalah data privat (endpoint /api/attachments
   * tidak publik di mode-guard), jadi di mode publik lampiran TIDAK
   * ikut dikembalikan; cover/portrait memang sudah publik.
   * Rating personal juga hanya dikirim di mode privat, sama seperti
   * infobox WorkDetail menyembunyikannya di build publik.
   *
   * Volume: hanya total yang memang tercatat di works + lampiran
   * gambar bernama volume (mis. "volume-3.jpg") di mode privat.
   * Daftar volume tidak pernah dikarang dari total.
   */
  app.get('/api/wiki/:id/gallery', async (request, reply) => {
    const { id } = request.params as { id: string };
    const page = await findWikiPage(id);
    if (page === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `wiki page ${id} not found`);
      return;
    }
    if (page.workId === null) {
      return { work: null, items: [], volumeItems: [] };
    }
    const workId = page.workId;
    const isPublic = config.pflMode === 'public';

    const workRows = await db.select().from(works).where(eq(works.id, workId)).limit(1);
    const work = workRows[0];
    if (work === undefined) {
      return { work: null, items: [], volumeItems: [] };
    }

    const [genreRows, appearanceRows, ownCharacterRows, castRows, attachmentRows] =
      await Promise.all([
        db
          .select({ name: genres.name })
          .from(workGenres)
          .innerJoin(genres, eq(workGenres.genreId, genres.id))
          .where(eq(workGenres.workId, workId))
          .orderBy(asc(genres.name)),
        db
          .select({
            id: characters.id,
            name: characters.name,
            portraitPath: characters.portraitPath,
            detailImportant: characters.detailImportant,
            role: characterAppearances.role,
          })
          .from(characterAppearances)
          .innerJoin(characters, eq(characterAppearances.characterId, characters.id))
          .where(eq(characterAppearances.workId, workId)),
        db
          .select({
            id: characters.id,
            name: characters.name,
            portraitPath: characters.portraitPath,
            detailImportant: characters.detailImportant,
          })
          .from(characters)
          .where(eq(characters.workId, workId)),
        db
          .select({
            personId: persons.id,
            name: persons.name,
            profilePath: persons.profilePath,
            detailImportant: persons.detailImportant,
            characterName: workCast.characterName,
            role: workCast.role,
            orderIndex: workCast.orderIndex,
          })
          .from(workCast)
          .innerJoin(persons, eq(workCast.personId, persons.id))
          .where(eq(workCast.workId, workId))
          .orderBy(asc(workCast.orderIndex)),
        isPublic
          ? Promise.resolve([])
          : db
              .select()
              .from(attachments)
              .where(and(eq(attachments.entityType, 'work'), eq(attachments.entityId, workId)))
              .orderBy(asc(attachments.createdAt)),
      ]);

    type GalleryItem = {
      id: string;
      kind: 'cover' | 'character' | 'cast' | 'attachment';
      caption: string;
      subcaption: string | null;
      /** Path mentah cover/portrait ("covers/…" / "portraits/…"). */
      path: string | null;
      attachmentId: string | null;
      href: string | null;
    };
    const items: GalleryItem[] = [];
    const volumeItems: GalleryItem[] = [];

    if (work.coverPath) {
      items.push({
        id: `cover-${work.id}`,
        kind: 'cover',
        caption: `Cover ${work.title}`,
        subcaption: null,
        path: work.coverPath,
        attachmentId: null,
        href: `/library/${work.id}`,
      });
    }

    // Karakter utama (role main) atau ditandai penting, yang punya
    // portrait. Union appearances + characters.work_id, dedupe per id;
    // role main menang atas supporting.
    const characterById = new Map<
      string,
      { name: string; portraitPath: string | null; important: boolean; main: boolean }
    >();
    for (const row of appearanceRows) {
      characterById.set(row.id, {
        name: row.name,
        portraitPath: row.portraitPath,
        important: row.detailImportant === 1,
        main: row.role === 'main',
      });
    }
    for (const row of ownCharacterRows) {
      const existing = characterById.get(row.id);
      if (existing === undefined) {
        characterById.set(row.id, {
          name: row.name,
          portraitPath: row.portraitPath,
          important: row.detailImportant === 1,
          main: false,
        });
      } else if (row.detailImportant === 1) {
        existing.important = true;
      }
    }
    const galleryCharacters = [...characterById.entries()]
      .filter(([, c]) => c.portraitPath && (c.main || c.important))
      .sort((a, b) => Number(b[1].main) - Number(a[1].main) || a[1].name.localeCompare(b[1].name));
    for (const [characterId, character] of galleryCharacters) {
      items.push({
        id: `character-${characterId}`,
        kind: 'character',
        caption: character.name,
        subcaption: 'Karakter',
        path: character.portraitPath,
        attachmentId: null,
        href: `/characters/${characterId}`,
      });
    }

    const seenPersons = new Set<string>();
    for (const member of castRows) {
      if (!member.profilePath) continue;
      if (member.role !== 'main' && member.detailImportant !== 1) continue;
      if (seenPersons.has(member.personId)) continue;
      seenPersons.add(member.personId);
      items.push({
        id: `cast-${member.personId}`,
        kind: 'cast',
        caption: member.name,
        subcaption: member.characterName ? `sebagai ${member.characterName}` : 'Pemeran',
        path: member.profilePath,
        attachmentId: null,
        href: `/persons/${member.personId}`,
      });
    }

    for (const attachment of attachmentRows) {
      if (!attachment.mimeType.startsWith('image/')) continue;
      const item: GalleryItem = {
        id: `attachment-${attachment.id}`,
        kind: 'attachment',
        caption: attachment.fileName.replace(/\.[^.]*$/, ''),
        subcaption: null,
        path: null,
        attachmentId: attachment.id,
        href: null,
      };
      if (/\bvol(ume)?[\s._-]*\d+/i.test(attachment.fileName)) {
        volumeItems.push(item);
      } else {
        items.push(item);
      }
    }

    return {
      work: {
        id: work.id,
        title: work.title,
        originalTitle: work.originalTitle,
        mediaType: work.mediaType,
        originCountry: work.originCountry,
        country: work.originCountry,
        status: work.status,
        releaseYear: work.releaseYear,
        author: work.author,
        artist: work.artist,
        studio: work.studio,
        publisher: work.publisher,
        // Rating personal: privat saja.
        rating: isPublic ? null : work.rating,
        coverPath: work.coverPath,
        genres: genreRows.map((row) => row.name),
        totalChapter: work.totalChapter,
        totalEpisode: work.totalEpisode,
        totalVolume: work.totalVolume,
        totalSeason: work.totalSeason,
        totalPage: work.totalPage,
      },
      items,
      volumeItems,
    };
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
