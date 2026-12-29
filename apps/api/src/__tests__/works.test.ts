import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let app: FastifyInstance;
let storageDir: string;

// 1x1 transparent PNG, built from bytes (no network, no fixture file).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function multipartBody(
  boundary: string,
  filename: string,
  mimeType: string,
  fileBytes: Buffer,
): Buffer {
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="cover"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, fileBytes, tail]);
}

beforeAll(async () => {
  // Point the database AND the upload storage at fresh temp dirs BEFORE
  // importing the server: both modules read their config at import time.
  // Dynamic import + resetModules keeps this isolated from other files.
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-works-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  storageDir = join(dir, 'storage');
  process.env.STORAGE_ROOT = storageDir;
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  app = await buildServer();
  await app.ready();
  const { seed } = await import('../db/seed.js');
  seed();
});

afterAll(async () => {
  await app.close();
});

describe('works', () => {
  it('seed loaded the legacy works', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(11);
    expect(body.items.some((item) => item.id === 'overgeared')).toBe(true);
  });

  it('seed links locations/events to their work universe', async () => {
    // Derived from universes.workSlug, not invented: every seeded
    // location/event whose work has a universe must carry that universe.
    const universe = await app.inject({
      method: 'GET',
      url: '/api/universes/overgeared-universe',
    });
    expect(universe.statusCode).toBe(200);
    const detail = universe.json() as {
      locations: { id: string }[];
      events: { id: string }[];
    };
    expect(detail.locations.map((loc) => loc.id).sort()).toEqual(['kekaisaran-saharan', 'satisfy']);
    expect(detail.events.length).toBe(6);
  });

  it('POST /api/works creates a work (201 + id)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Test Work — Phase 2',
        mediaType: 'novel',
        status: 'planned',
        description: 'Created by the works test.',
        tags: ['test-tag'],
        genres: ['Fantasy'],
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      id: string;
      title: string;
      tags: string[];
      genres: string[];
    };
    expect(typeof body.id).toBe('string');
    expect(body.id.length).toBeGreaterThan(0);
    expect(body.title).toBe('Test Work — Phase 2');
    expect(body.tags).toContain('test-tag');
    expect(body.genres).toContain('Fantasy');
  });

  it('GET /api/works filters by q and type', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?q=Overgeared&type=manhwa',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; mediaType: string }[];
    };
    expect(body.total).toBe(1);
    expect(body.items[0]?.id).toBe('overgeared');
    expect(body.items[0]?.mediaType).toBe('manhwa');
  });

  it('GET /api/works/:id returns the work, unknown id is 404', async () => {
    const ok = await app.inject({
      method: 'GET',
      url: '/api/works/overgeared',
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { id: string; title: string };
    expect(body.id).toBe('overgeared');
    expect(body.title).toBe('Overgeared');

    const missing = await app.inject({
      method: 'GET',
      url: '/api/works/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
    const errBody = missing.json() as {
      error: { code: string; message: string };
    };
    expect(errBody.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/works/:id/characters groups the wiki cast by role', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works/overgeared/characters',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      characterId: string;
      name: string;
      role: string;
    }[];
    // 7 seeded Overgeared characters: Grid main, the six wives supporting.
    expect(body.length).toBe(7);
    expect(body[0]).toEqual(expect.objectContaining({ characterId: 'grid', role: 'main' }));
    expect(body.filter((row) => row.role === 'main').map((row) => row.characterId)).toEqual([
      'grid',
    ]);
    expect(
      body
        .filter((row) => row.role === 'supporting')
        .map((row) => row.characterId)
        .sort(),
    ).toEqual(['basara-ella-von-saharan', 'irene', 'jishuka', 'marie-rose', 'mercedes', 'yura']);
    // Main first, then supporting by name.
    expect(body.map((row) => row.role)).toEqual([
      'main',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
    ]);
  });

  it('GET /api/works/:id/characters lists both drama leads as main', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works/the-first-frost/characters',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { characterId: string; role: string }[];
    expect(body.map((row) => [row.characterId, row.role]).sort()).toEqual([
      ['sang-yan', 'main'],
      ['wen-yifan', 'main'],
    ]);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/works/does-not-exist/characters',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('GET /api/works/:id/characters mengembalikan still galeri pertama tiap karakter', async () => {
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    // Grid: dua still — sortOrder terkecil menang walau created_at-nya
    // lebih baru (urut galeri: sort_order dulu, baru created_at).
    await db.insert(schema.characterGalleryImages).values([
      {
        id: randomUUID(),
        characterId: 'grid',
        imagePath: 'portraits/grid-still-b.png',
        sourceUrl: null,
        sourceImageUrl: null,
        caption: null,
        sortOrder: 1,
        createdAt: now - 1000,
      },
      {
        id: randomUUID(),
        characterId: 'grid',
        imagePath: 'portraits/grid-still-a.png',
        sourceUrl: null,
        sourceImageUrl: null,
        caption: null,
        sortOrder: 0,
        createdAt: now,
      },
      {
        id: randomUUID(),
        characterId: 'irene',
        imagePath: 'portraits/irene-still.png',
        sourceUrl: null,
        sourceImageUrl: null,
        caption: null,
        sortOrder: 0,
        createdAt: now,
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/works/overgeared/characters',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      characterId: string;
      name: string;
      role: string;
      portraitPath: string | null;
      firstGalleryImagePath: string | null;
      firstAppearance: string | null;
    }[];
    // Respons lama tidak rusak: 7 karakter, urutan main → supporting
    // by nama, field lama tetap ada.
    expect(body.length).toBe(7);
    expect(body[0]?.characterId).toBe('grid');
    expect(body.map((row) => row.role)).toEqual([
      'main',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
      'supporting',
    ]);
    const byId = new Map(body.map((row) => [row.characterId, row]));
    expect(byId.get('grid')?.firstGalleryImagePath).toBe('portraits/grid-still-a.png');
    expect(byId.get('irene')?.firstGalleryImagePath).toBe('portraits/irene-still.png');
    // Karakter tanpa galeri: null, bukan error.
    expect(byId.get('jishuka')?.firstGalleryImagePath).toBeNull();
    expect(byId.get('marie-rose')?.firstGalleryImagePath).toBeNull();
  });

  it('PATCH /api/works/:id updates title and updated_at', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/works/overgeared',
      payload: { title: 'Overgeared (patched)' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { title: string };
    expect(body.title).toBe('Overgeared (patched)');

    // Restore the seeded title so other tests see the original data.
    const restore = await app.inject({
      method: 'PATCH',
      url: '/api/works/overgeared',
      payload: { title: 'Overgeared' },
    });
    expect(restore.statusCode).toBe(200);
  });

  it('DELETE /api/works/:id removes the work, then GET is 404', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Work To Delete',
        mediaType: 'novel',
        status: 'planned',
      },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/works/${id}`,
    });
    expect(deleted.statusCode).toBe(204);

    const gone = await app.inject({ method: 'GET', url: `/api/works/${id}` });
    expect(gone.statusCode).toBe(404);

    const again = await app.inject({
      method: 'DELETE',
      url: `/api/works/${id}`,
    });
    expect(again.statusCode).toBe(404);
  });

  it('POST /api/works/:id/cover stores a small png', async () => {
    const boundary = '----pfl-test-boundary';
    const res = await app.inject({
      method: 'POST',
      url: '/api/works/overgeared/cover',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartBody(boundary, 'cover.png', 'image/png', PNG_1X1),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { coverPath: string };
    expect(body.coverPath).toMatch(/^covers\/[0-9a-f-]+\-cover\.png$/);

    const work = await app.inject({
      method: 'GET',
      url: '/api/works/overgeared',
    });
    const workBody = work.json() as { coverPath: string | null };
    expect(workBody.coverPath).toBe(body.coverPath);
  });

  it('POST /api/works/:id/cover rejects a non-image file', async () => {
    const boundary = '----pfl-test-boundary';
    const res = await app.inject({
      method: 'POST',
      url: '/api/works/overgeared/cover',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartBody(boundary, 'evil.txt', 'text/plain', Buffer.from('hello', 'utf8')),
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_FILE_TYPE');
  });

  it('GET /api/tags and /api/genres list names with work counts', async () => {
    const tagsRes = await app.inject({ method: 'GET', url: '/api/tags' });
    expect(tagsRes.statusCode).toBe(200);
    const tagsBody = tagsRes.json() as {
      name: string;
      worksCount: number;
    }[];
    const novel = tagsBody.find((tag) => tag.name === 'novel');
    expect(novel).toBeDefined();
    expect(novel?.worksCount).toBeGreaterThan(0);

    const genresRes = await app.inject({ method: 'GET', url: '/api/genres' });
    expect(genresRes.statusCode).toBe(200);
    const genresBody = genresRes.json() as {
      name: string;
      worksCount: number;
    }[];
    const fantasy = genresBody.find((genre) => genre.name === 'Fantasy');
    expect(fantasy).toBeDefined();
    // Seeded works carry real genre links now (migration 0002).
    expect(fantasy?.worksCount).toBeGreaterThan(0);
  });

  it('GET /api/works?genre= narrows to works with that genre', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?genre=Fantasy&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; title: string }[];
    };
    expect(body.total).toBeGreaterThan(0);
    expect(body.items.some((work) => work.id === 'legendary-hero-academy-honors-student')).toBe(
      true,
    );
    expect(body.items.some((work) => work.id === 'sunshine-through-the-rain')).toBe(false);
  });

  it('collections: list, create, detail with items', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/collections' });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as {
      id: string;
      itemCount: number;
    }[];
    expect(listBody.length).toBe(4);
    const seeded = listBody.find((c) => c.id === 'istri-pasangan-grid');
    expect(seeded?.itemCount).toBe(6);

    const created = await app.inject({
      method: 'POST',
      url: '/api/collections',
      payload: { name: 'Koleksi Tes', description: 'dari test' },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as { id: string; items: unknown[] };
    expect(createdBody.items).toEqual([]);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/collections/${createdBody.id}`,
    });
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json() as { name: string; items: unknown[] };
    expect(detailBody.name).toBe('Koleksi Tes');
    expect(detailBody.items).toEqual([]);
  });

  it('GET /api/dashboard lists recently added works', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      works: number;
      recentlyAdded: { id: string; title: string; mediaType: string }[];
    };
    expect(body.works).toBeGreaterThanOrEqual(11);
    expect(body.recentlyAdded.length).toBeLessThanOrEqual(5);
    expect(body.recentlyAdded.length).toBeGreaterThan(0);
  });
});

describe('works: filters and sort', () => {
  it('GET /api/works?minRating= filters by rating, unrated excluded', async () => {
    // Seed ratings (x10): Sunshine 80, First Frost 54, the rest null.
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?minRating=70&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; rating: number | null }[];
    };
    expect(body.total).toBe(1);
    expect(body.items[0]?.id).toBe('sunshine-through-the-rain');
    expect(body.items[0]?.rating).toBe(80);
  });

  it('GET /api/works?year= filters by release year', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?year=2026&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(3);
    expect(body.items.map((item) => item.id).sort()).toEqual([
      'love-for-you',
      'never-ending-summer',
      'sunshine-through-the-rain',
    ]);
  });

  it('GET /api/works?sort=recent|updated|rating orders rows', async () => {
    const byRating = await app.inject({
      method: 'GET',
      url: '/api/works?sort=rating&limit=100',
    });
    const ratingBody = byRating.json() as {
      items: { id: string; rating: number | null }[];
    };
    expect(ratingBody.items[0]?.id).toBe('sunshine-through-the-rain');

    const recent = await app.inject({
      method: 'GET',
      url: '/api/works?sort=recent&limit=100',
    });
    expect(recent.statusCode).toBe(200);

    const updated = await app.inject({
      method: 'GET',
      url: '/api/works?sort=updated&limit=100',
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as { total: number }).total).toBeGreaterThanOrEqual(11);
  });

  it('GET /api/works rejects an invalid sort value', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?sort=random',
    });
    expect(res.statusCode).toBe(400);
  });

  it('PATCH /api/works/:id with coverPath null clears the cover', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Work Tes Cover', mediaType: 'novel', status: 'planned' },
    });
    const workId = (created.json() as { id: string }).id;
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { coverPath: null },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { coverPath: string | null }).coverPath).toBeNull();
  });
});

describe('works: multi-type filter', () => {
  it('GET /api/works?type=manhwa,drama returns both types with a correct total', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?type=manhwa,drama&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; mediaType: string }[];
    };
    // Seed: 3 manhwa + 8 drama = 11 (the works created by earlier tests
    // in this file are novels, so they do not change this count).
    expect(body.total).toBe(11);
    expect(body.items.length).toBe(11);
    expect(
      body.items.every((item) => item.mediaType === 'manhwa' || item.mediaType === 'drama'),
    ).toBe(true);
    expect(body.items.some((item) => item.id === 'overgeared')).toBe(true);
    expect(body.items.some((item) => item.id === 'the-first-frost')).toBe(true);
  });

  it('GET /api/works?type=manga,manhwa combines an empty type with a real one', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?type=manga,manhwa&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { mediaType: string }[];
    };
    expect(body.total).toBe(3);
    expect(body.items.every((item) => item.mediaType === 'manhwa')).toBe(true);
  });

  it('single type still works, duplicates are de-duplicated', async () => {
    const single = await app.inject({
      method: 'GET',
      url: '/api/works?type=manhwa&limit=100',
    });
    expect((single.json() as { total: number }).total).toBe(3);

    const dup = await app.inject({
      method: 'GET',
      url: '/api/works?type=manhwa,manhwa&limit=100',
    });
    expect((dup.json() as { total: number }).total).toBe(3);
  });

  it('unknown media type is 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/works?type=manhwa,bogus',
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('works: total counts (migration 0009)', () => {
  it('POST accepts totals and GET returns them, null when unknown', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Work Total Tes',
        mediaType: 'novel',
        status: 'reading',
        totalChapter: 100,
        totalVolume: 10,
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as {
      id: string;
      totalChapter: number | null;
      totalEpisode: number | null;
      totalVolume: number | null;
      totalSeason: number | null;
    };
    expect(body.totalChapter).toBe(100);
    expect(body.totalVolume).toBe(10);
    expect(body.totalEpisode).toBeNull();
    expect(body.totalSeason).toBeNull();

    // Seeded works have no totals: NULL, not a guessed number.
    const seeded = await app.inject({
      method: 'GET',
      url: '/api/works/overgeared',
    });
    const seededBody = seeded.json() as {
      totalChapter: number | null;
      totalEpisode: number | null;
      totalVolume: number | null;
      totalSeason: number | null;
    };
    expect(seededBody.totalChapter).toBeNull();
    expect(seededBody.totalEpisode).toBeNull();
    expect(seededBody.totalVolume).toBeNull();
    expect(seededBody.totalSeason).toBeNull();

    // PATCH can set and clear totals.
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${body.id}`,
      payload: { totalEpisode: 12, totalChapter: null },
    });
    expect(patched.statusCode).toBe(200);
    const patchedBody = patched.json() as {
      totalChapter: number | null;
      totalEpisode: number | null;
    };
    expect(patchedBody.totalEpisode).toBe(12);
    expect(patchedBody.totalChapter).toBeNull();

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/works/${body.id}`,
    });
    expect((fetched.json() as { totalEpisode: number | null }).totalEpisode).toBe(12);
  });

  it('negative totals are rejected on POST and PATCH', async () => {
    const badPost = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Work Total Negatif',
        mediaType: 'novel',
        status: 'planned',
        totalChapter: -1,
      },
    });
    expect(badPost.statusCode).toBe(400);

    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/works/overgeared',
      payload: { totalSeason: -3 },
    });
    expect(badPatch.statusCode).toBe(400);
  });
});
