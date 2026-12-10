import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;
let storageDir: string;

// Fake JPEG bytes (content is never decoded — only stored and served).
// Kept pure ASCII so app.inject() can round-trip the body as a string.
const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-test');

const JIKAN_MANGA_1 = {
  mal_id: 1,
  url: 'https://myanimelist.net/manga/1/Test_Manga',
  title: 'Test Manga',
  title_english: 'Test Manga EN',
  title_japanese: 'テスト',
  type: 'Manga',
  status: 'Finished',
  chapters: 100,
  volumes: 10,
  score: 8.5,
  synopsis: 'A test manga.',
  images: {
    jpg: {
      image_url: 'https://cdn.myanimelist.net/images/manga/1/1.jpg',
      small_image_url: 'https://cdn.myanimelist.net/images/manga/1/1t.jpg',
      large_image_url: 'https://cdn.myanimelist.net/images/manga/1/1l.jpg',
    },
  },
  authors: [{ name: 'Author A' }],
  genres: [{ name: 'Action' }],
  themes: [{ name: 'School' }],
  demographics: [{ name: 'Shounen' }],
  published: { prop: { from: { day: 1, month: 1, year: 2020 } } },
};

const JIKAN_MANGA_2 = {
  ...JIKAN_MANGA_1,
  mal_id: 2,
  url: 'https://myanimelist.net/manga/2/Other_Manga',
  title: 'Other Manga',
  title_english: null,
  title_japanese: null,
  type: 'Manhwa',
  status: 'Publishing',
  score: 7.25,
  authors: [],
  genres: [{ name: 'Fantasy' }],
  themes: [],
  demographics: [],
};

// Mutable knobs the mock fetch reads, so individual tests can force a
// 429 / 404 without re-stubbing the global.
let jikanSearchStatus = 200;
let lastJikanSearchUrl = '';

function mockFetch(input: unknown): Promise<Response> {
  const url = String(input);
  if (url.includes('api.jikan.moe/v4/manga?')) {
    lastJikanSearchUrl = url;
    if (jikanSearchStatus !== 200) {
      return Promise.resolve(
        new Response(JSON.stringify({}), {
          status: jikanSearchStatus,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({ data: [JIKAN_MANGA_1, JIKAN_MANGA_2] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.includes('api.jikan.moe/v4/manga/1/full')) {
    return Promise.resolve(
      new Response(JSON.stringify({ data: JIKAN_MANGA_1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.includes('api.jikan.moe/v4/manga/2/full')) {
    return Promise.resolve(
      new Response(JSON.stringify({ data: JIKAN_MANGA_2 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.includes('api.jikan.moe/v4/manga/999/full')) {
    return Promise.resolve(
      new Response(JSON.stringify({}), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith('https://cdn.myanimelist.net/')) {
    if (url.includes('404.jpg')) {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }
    return Promise.resolve(
      new Response(FAKE_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    );
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

function multipartFileBody(
  boundary: string,
  fieldName: string,
  filename: string,
  mimeType: string,
  fileBytes: Buffer,
): Buffer {
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, fileBytes, tail]);
}

beforeAll(async () => {
  app = await setupTestServer('import');
  storageDir = process.env.STORAGE_ROOT ?? '';
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  jikanSearchStatus = 200;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('POST /api/import/arsip/preview', () => {
  it('detects a seeded duplicate, a new item, and a title-less item', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/arsip/preview',
      payload: {
        source: 'arsip',
        items: [
          { title: 'Overgeared', type: 'manhwa' },
          {
            title: 'Solo Leveling',
            type: 'manhwa',
            status: 'Sedang dibaca',
            currentChapter: 100,
            genres: ['Action', 'Fantasy'],
            rating: 9,
            ratingScale: 10,
          },
          { type: 'manga' },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: {
        index: number;
        title: string;
        mediaType: string;
        status: string;
        currentChapter: number | null;
        duplicate: boolean;
        existingWorkId?: string;
        errors: string[];
      }[];
      duplicates: number;
      errors: number;
    };
    expect(body.duplicates).toBe(1);
    expect(body.errors).toBe(1);

    const [overgeared, solo, bad] = body.items;
    expect(overgeared?.duplicate).toBe(true);
    expect(overgeared?.existingWorkId).toBe('overgeared');
    expect(solo?.duplicate).toBe(false);
    expect(solo?.mediaType).toBe('manhwa');
    expect(solo?.status).toBe('reading');
    expect(solo?.currentChapter).toBe(100);
    expect(bad?.errors.length).toBeGreaterThan(0);
  });

  it('accepts the same payload as a multipart file upload', async () => {
    const boundary = '----pfl-test-boundary';
    const payload = Buffer.from(
      JSON.stringify({
        source: 'arsip',
        items: [{ title: 'Overgeared', type: 'manhwa' }],
      }),
      'utf8',
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/arsip/preview',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartFileBody(boundary, 'file', 'arsip.json', 'application/json', payload),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { duplicates: number };
    expect(body.duplicates).toBe(1);
  });
});

describe('POST /api/import/arsip', () => {
  it('imports a new work with genres, progress and links; skips duplicates; second run imports 0', async () => {
    const payload = {
      items: [
        {
          title: 'Solo Leveling',
          type: 'manhwa',
          status: 'Sedang dibaca',
          currentChapter: 179,
          genres: ['Action', 'Fantasy'],
          tags: ['Hunter'],
          rating: 9,
          ratingScale: 10,
          coverUrl: 'https://cdn.myanimelist.net/images/manga/4/123.jpg',
          readingLinks: [{ label: 'Komiku', url: 'https://komiku.id/solo-leveling' }],
        },
        { title: 'Overgeared', type: 'manhwa' },
      ],
    };

    const first = await app.inject({
      method: 'POST',
      url: '/api/import/arsip',
      payload,
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as {
      imported: number;
      skipped: { title: string; reason: string }[];
      failed: unknown[];
      coverDownloaded: number;
      coverFailed: unknown[];
    };
    expect(firstBody.imported).toBe(1);
    expect(firstBody.skipped).toHaveLength(1);
    expect(firstBody.skipped[0]?.title).toBe('Overgeared');
    expect(firstBody.failed).toHaveLength(0);
    expect(firstBody.coverDownloaded).toBe(1);
    expect(firstBody.coverFailed).toHaveLength(0);

    // The work itself: slug id, rating 9/10 -> 90, genres, cover path.
    const workRes = await app.inject({
      method: 'GET',
      url: '/api/works/solo-leveling',
    });
    expect(workRes.statusCode).toBe(200);
    const work = workRes.json() as {
      id: string;
      rating: number | null;
      genres: string[];
      tags: string[];
      coverPath: string | null;
    };
    expect(work.id).toBe('solo-leveling');
    expect(work.rating).toBe(90);
    expect(work.genres).toEqual(expect.arrayContaining(['Action', 'Fantasy']));
    expect(work.tags).toContain('Hunter');
    expect(work.coverPath).toMatch(/^covers\//);
    expect(existsSync(join(storageDir, work.coverPath ?? ''))).toBe(true);

    // Reading progress row for the imported work.
    const progressRes = await app.inject({
      method: 'GET',
      url: '/api/progress/work/solo-leveling',
    });
    expect(progressRes.statusCode).toBe(200);
    const progress = progressRes.json() as {
      status: string;
      currentChapter: number | null;
    };
    expect(progress.status).toBe('reading');
    expect(progress.currentChapter).toBe(179);

    // External reference row for the reading link.
    const { db } = await import('../db/index.js');
    const { externalReferences } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const refs = await db
      .select()
      .from(externalReferences)
      .where(eq(externalReferences.entityId, 'solo-leveling'));
    expect(refs).toHaveLength(1);
    expect(refs[0]?.label).toBe('Komiku');
    expect(refs[0]?.url).toBe('https://komiku.id/solo-leveling');

    // Importing the same payload again imports nothing (idempotent).
    const second = await app.inject({
      method: 'POST',
      url: '/api/import/arsip',
      payload,
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as { imported: number; skipped: unknown[] };
    expect(secondBody.imported).toBe(0);
    expect(secondBody.skipped).toHaveLength(2);
  });

  it('still imports the work when the cover 404s or the host is not allowed', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/arsip',
      payload: {
        items: [
          {
            title: 'Broken Cover Novel',
            type: 'novel',
            coverUrl: 'https://cdn.myanimelist.net/images/manga/4/404.jpg',
          },
          {
            title: 'Blocked Host Novel',
            type: 'novel',
            coverUrl: 'https://example.com/cover.jpg',
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      imported: number;
      coverDownloaded: number;
      coverFailed: { title: string; error: string }[];
    };
    expect(body.imported).toBe(2);
    expect(body.coverDownloaded).toBe(0);
    expect(body.coverFailed).toHaveLength(2);
    expect(body.coverFailed.some((entry) => entry.title === 'Broken Cover Novel')).toBe(true);
    expect(
      body.coverFailed.some(
        (entry) => entry.title === 'Blocked Host Novel' && entry.error.includes('not allowed'),
      ),
    ).toBe(true);

    for (const slug of ['broken-cover-novel', 'blocked-host-novel']) {
      const workRes = await app.inject({
        method: 'GET',
        url: `/api/works/${slug}`,
      });
      expect(workRes.statusCode).toBe(200);
      expect((workRes.json() as { coverPath: string | null }).coverPath).toBeNull();
    }
  });
});

describe('POST /api/import/lookup', () => {
  it('maps Jikan manga results (status, score, genres, cover)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/lookup',
      payload: { provider: 'jikan', query: 'Test Manga', limit: 5 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      provider: string;
      results: {
        externalId: string;
        title: string;
        originalTitle?: string;
        mediaType: string;
        mediaTypeHint: string;
        status?: string;
        year?: number;
        author?: string;
        genres: string[];
        coverUrl?: string;
        sourceUrl: string;
        score?: number;
      }[];
    };
    expect(body.provider).toBe('jikan');
    expect(body.results).toHaveLength(2);
    const [first, second] = body.results;
    expect(first?.externalId).toBe('1');
    expect(first?.title).toBe('Test Manga EN');
    expect(first?.originalTitle).toBe('テスト');
    expect(first?.mediaType).toBe('manga');
    expect(first?.mediaTypeHint).toBe('manga');
    expect(first?.status).toBe('completed');
    expect(first?.year).toBe(2020);
    expect(first?.author).toBe('Author A');
    expect(first?.score).toBe(85);
    expect(first?.genres).toEqual(expect.arrayContaining(['Action', 'School', 'Shounen']));
    expect(first?.coverUrl).toBe('https://cdn.myanimelist.net/images/manga/1/1l.jpg');
    expect(second?.mediaType).toBe('manhwa');
    expect(second?.status).toBe('reading');
    expect(second?.score).toBe(73);
  });

  it('forwards a valid Jikan manga type with canonical casing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/lookup',
      payload: { provider: 'jikan', query: 'Test', type: 'manhwa' },
    });
    expect(res.statusCode).toBe(200);
    expect(lastJikanSearchUrl).toContain('type=Manhwa');
  });

  it('drops an unknown Jikan type instead of sending it (Jikan 400s it)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/lookup',
      payload: { provider: 'jikan', query: 'Test', type: 'drama' },
    });
    expect(res.statusCode).toBe(200);
    expect(lastJikanSearchUrl).not.toContain('type=');
  });

  it('answers 429 when Jikan rate-limits', async () => {
    jikanSearchStatus = 429;
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/lookup',
      payload: { provider: 'jikan', query: 'Test Manga' },
    });
    expect(res.statusCode).toBe(429);
    const body = res.json() as { error: { message: string } };
    expect(body.error.message).toMatch(/rate limit/i);
  });

  it('answers 503 for TMDB when no API key is configured', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/lookup',
      payload: { provider: 'tmdb', query: 'Test' },
    });
    expect(res.statusCode).toBe(503);
    const body = res.json() as { error: { message: string } };
    expect(body.error.message).toMatch(/TMDB_API_KEY/);
  });
});

describe('POST /api/import/confirm', () => {
  it('creates the work from a Jikan detail with the cover downloaded; second confirm is 409', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/confirm',
      payload: {
        provider: 'jikan',
        externalId: '1',
        mediaTypeHint: 'manga',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      work: {
        id: string;
        title: string;
        mediaType: string;
        status: string;
        coverPath: string | null;
      };
      coverDownloaded: boolean;
      coverError?: string;
    };
    expect(body.work.title).toBe('Test Manga EN');
    expect(body.work.mediaType).toBe('manga');
    expect(body.work.status).toBe('completed');
    expect(body.coverDownloaded).toBe(true);
    expect(body.work.coverPath).toMatch(/^covers\//);
    expect(existsSync(join(storageDir, body.work.coverPath ?? ''))).toBe(true);

    const again = await app.inject({
      method: 'POST',
      url: '/api/import/confirm',
      payload: {
        provider: 'jikan',
        externalId: '1',
        mediaTypeHint: 'manga',
      },
    });
    expect(again.statusCode).toBe(409);
    const againBody = again.json() as { existingWorkId: string };
    expect(againBody.existingWorkId).toBe(body.work.id);
  });

  it('mediaTypeHint decides the detail endpoint, not overrides.mediaType', async () => {
    // externalId 2 is a manga; overriding its stored type to "anime"
    // must NOT make confirm fetch /anime/2/full (the mock has no such
    // route and would 404). Hint "manga" wins -> /manga/2/full -> 201.
    const res = await app.inject({
      method: 'POST',
      url: '/api/import/confirm',
      payload: {
        provider: 'jikan',
        externalId: '2',
        mediaTypeHint: 'manga',
        overrides: { mediaType: 'anime' },
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { work: { title: string; mediaType: string } };
    expect(body.work.title).toBe('Other Manga');
    expect(body.work.mediaType).toBe('anime');
  });
});

describe('GET /api/covers/:file', () => {
  it('serves an uploaded cover and rejects traversal / missing files', async () => {
    const workRes = await app.inject({
      method: 'GET',
      url: '/api/works/solo-leveling',
    });
    const coverPath = (workRes.json() as { coverPath: string }).coverPath;
    const file = coverPath.replace('covers/', '');

    const res = await app.inject({
      method: 'GET',
      url: `/api/covers/${file}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.body).toBe(FAKE_JPEG.toString('utf8'));

    const missing = await app.inject({
      method: 'GET',
      url: '/api/covers/does-not-exist.jpg',
    });
    expect(missing.statusCode).toBe(404);

    const traversal = await app.inject({
      method: 'GET',
      url: '/api/covers/..%2F..%2Fsecret.txt',
    });
    expect([400, 404]).toContain(traversal.statusCode);
  });

  it('serves cover files with names over the old 100-char param limit (v1.6.6)', async () => {
    // Live 10 Des 2026: 46 covers are <uuid>-<slug>-cover-<ts>.webp,
    // 101–122 chars — Fastify's default maxParamLength (100) answered
    // 414 before the handler, so the Library showed initials.
    const longName = `${'x'.repeat(110)}-cover-1.jpg`; // 122 chars
    const boundaryName = `${'y'.repeat(88)}-cover-1.jpg`; // 100 chars
    expect(longName.length).toBe(122);
    expect(boundaryName.length).toBe(100);
    const coversDir = join(storageDir, 'covers');
    mkdirSync(coversDir, { recursive: true });
    writeFileSync(join(coversDir, longName), FAKE_JPEG);
    writeFileSync(join(coversDir, boundaryName), FAKE_JPEG);

    for (const name of [longName, boundaryName]) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/covers/${name}`,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.body).toBe(FAKE_JPEG.toString('utf8'));
    }
  });
});
