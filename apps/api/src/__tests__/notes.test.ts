import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('notes');
});

afterAll(async () => {
  await app.close();
});

describe('notes: seed + filters', () => {
  it('seed loaded 6 notes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/notes?limit=100',
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { total: number }).total).toBe(6);
  });

  it('q searches title and body', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/notes?q=Douban&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number };
    // "Douban" appears in the Sunshine and First Frost review notes.
    expect(body.total).toBe(2);
  });

  it('filters by entityType and by workId', async () => {
    const works = await app.inject({
      method: 'GET',
      url: '/api/notes?entityType=work&limit=100',
    });
    expect((works.json() as { total: number }).total).toBe(5);

    const characters = await app.inject({
      method: 'GET',
      url: '/api/notes?entityType=character&limit=100',
    });
    expect((characters.json() as { total: number }).total).toBe(1);

    // workId maps to entityType='work' + entityId=<workId>: Legendary
    // Hero has 2 notes, both on the work itself.
    const lh = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=legendary-hero-academy-honors-student&limit=100',
    });
    expect((lh.json() as { total: number }).total).toBe(2);
  });

  it('sort=title orders alphabetically', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/notes?sort=title&limit=100',
    });
    const body = res.json() as { items: { title: string }[] };
    const titles = body.items.map((item) => item.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
  });
});

describe('notes: CRUD', () => {
  it('POST / PATCH / DELETE a note', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/notes',
      payload: {
        entityType: 'work',
        entityId: 'overgeared',
        title: 'Catatan Tes Grid',
        bodyMarkdown: '# Grid\nBlacksmith legendaris.',
        tags: ['tes'],
      },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as {
      id: string;
      title: string;
      bodyMarkdown: string;
      tags: string[];
      createdAt: number;
      updatedAt: number;
    };
    expect(createdBody.title).toBe('Catatan Tes Grid');
    expect(createdBody.tags).toEqual(['tes']);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/notes/${createdBody.id}`,
    });
    expect(fetched.statusCode).toBe(200);
    expect((fetched.json() as { title: string }).title).toBe(
      'Catatan Tes Grid',
    );

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/notes/${createdBody.id}`,
      payload: { title: 'Catatan Tes Grid (diubah)' },
    });
    expect(patched.statusCode).toBe(200);
    const patchedBody = patched.json() as {
      title: string;
      updatedAt: number;
    };
    expect(patchedBody.title).toBe('Catatan Tes Grid (diubah)');
    expect(patchedBody.updatedAt).toBeGreaterThanOrEqual(
      createdBody.updatedAt,
    );

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/notes/${createdBody.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/notes/${createdBody.id}`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('POST without title is 400; GET/PATCH/DELETE of a missing note is 404', async () => {
    const noTitle = await app.inject({
      method: 'POST',
      url: '/api/notes',
      payload: { entityType: 'work', entityId: 'overgeared' },
    });
    expect(noTitle.statusCode).toBe(400);

    expect(
      (await app.inject({ method: 'GET', url: '/api/notes/does-not-exist' }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/notes/does-not-exist',
          payload: { title: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/notes/does-not-exist',
        })
      ).statusCode,
    ).toBe(404);
  });
});
