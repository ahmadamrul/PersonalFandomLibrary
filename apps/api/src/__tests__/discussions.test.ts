import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('discussions');
});

afterAll(async () => {
  await app.close();
});

describe('discussions: seed + filters', () => {
  it('seed loaded 8 discussions', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/discussions?limit=100',
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { total: number }).total).toBe(8);
  });

  it('filters by workId and by topic', async () => {
    const frost = await app.inject({
      method: 'GET',
      url: '/api/discussions?workId=the-first-frost&limit=100',
    });
    // The First Frost review + the inZOI Canvas preset discussion.
    expect((frost.json() as { total: number }).total).toBe(2);

    const review = await app.inject({
      method: 'GET',
      url: '/api/discussions?topic=Review&limit=100',
    });
    // Sunshine review + First Frost review.
    expect((review.json() as { total: number }).total).toBe(2);
  });

  it('q searches title, content and topic', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/discussions?q=Grid&limit=100',
    });
    expect((res.json() as { total: number }).total).toBe(1);
  });
});

describe('discussions: CRUD', () => {
  it('POST / PATCH / DELETE a discussion (manual archive entry)', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/discussions',
      payload: {
        title: 'Diskusi Tes — Overgeared tamat?',
        dateText: '8 Des 2026',
        workId: 'overgeared',
        topic: 'Cek chapter',
        content: 'Novel tamat di ch. 2059.',
        conclusions: 'Tamat, ch. 2059.',
        source: 'Chat',
      },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as {
      id: string;
      title: string;
      topic: string;
      workId: string;
    };
    expect(createdBody.title).toContain('Overgeared tamat');
    expect(createdBody.topic).toBe('Cek chapter');
    expect(createdBody.workId).toBe('overgeared');

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/discussions/${createdBody.id}`,
      payload: { conclusions: 'Tamat di ch. 2059, terverifikasi.' },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { conclusions: string }).conclusions).toBe(
      'Tamat di ch. 2059, terverifikasi.',
    );

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/discussions/${createdBody.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/discussions/${createdBody.id}`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('POST without title is 400; unknown workId is 404; missing row is 404', async () => {
    const noTitle = await app.inject({
      method: 'POST',
      url: '/api/discussions',
      payload: { topic: 'Riset web' },
    });
    expect(noTitle.statusCode).toBe(400);

    const unknownWork = await app.inject({
      method: 'POST',
      url: '/api/discussions',
      payload: { title: 'Tes', workId: 'tidak-ada' },
    });
    expect(unknownWork.statusCode).toBe(404);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/discussions/does-not-exist',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/discussions/does-not-exist',
        })
      ).statusCode,
    ).toBe(404);
  });
});
