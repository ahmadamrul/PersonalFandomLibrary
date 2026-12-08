import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('theories');
});

afterAll(async () => {
  await app.close();
});

describe('theories', () => {
  it('seed loaded 4 theories: 3 unconfirmed, 1 open, 0 confirmed', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/theories?limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { status: string }[];
    };
    expect(body.total).toBe(4);
    // Seeded statuses are left untouched by the API.
    expect(body.items.filter((t) => t.status === 'unconfirmed').length).toBe(
      3,
    );
    expect(body.items.filter((t) => t.status === 'open').length).toBe(1);
    expect(body.items.filter((t) => t.status === 'confirmed').length).toBe(0);
  });

  it('GET /api/theories filters confirmed vs speculation (unconfirmed/open)', async () => {
    const confirmed = await app.inject({
      method: 'GET',
      url: '/api/theories?status=confirmed',
    });
    expect((confirmed.json() as { total: number }).total).toBe(0);

    const unconfirmed = await app.inject({
      method: 'GET',
      url: '/api/theories?status=unconfirmed',
    });
    expect((unconfirmed.json() as { total: number }).total).toBe(3);

    const open = await app.inject({
      method: 'GET',
      url: '/api/theories?status=open',
    });
    expect((open.json() as { total: number }).total).toBe(1);
  });

  it('GET /api/theories?status=bogus is 400 VALIDATION_ERROR', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/theories?status=bogus',
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('GET /api/theories filters by workId and q', async () => {
    const byWork = await app.inject({
      method: 'GET',
      url: '/api/theories?workId=legendary-hero-academy-honors-student&limit=100',
    });
    expect((byWork.json() as { total: number }).total).toBe(4);

    const byQuery = await app.inject({
      method: 'GET',
      url: '/api/theories?q=1312',
    });
    expect((byQuery.json() as { total: number }).total).toBe(1);
  });

  it('POST a confirmed theory, then ?status=confirmed finds it', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/theories',
      payload: {
        title: 'Teori Terkonfirmasi Tes',
        body: 'Sudah terbukti di chapter terbaru.',
        workId: 'overgeared',
        status: 'confirmed',
        evidence: 'Chapter X halaman Y.',
      },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string; status: string };
    expect((created.json() as { status: string }).status).toBe('confirmed');

    const filtered = await app.inject({
      method: 'GET',
      url: '/api/theories?status=confirmed',
    });
    const filteredBody = filtered.json() as {
      total: number;
      items: { id: string }[];
    };
    expect(filteredBody.total).toBe(1);
    expect(filteredBody.items[0]?.id).toBe(id);

    // Clean up: delete it so the seeded counts stay intact for other tests.
    expect(
      (await app.inject({ method: 'DELETE', url: `/api/theories/${id}` }))
        .statusCode,
    ).toBe(204);
  });

  it('POST defaults to status open; PATCH can change status explicitly', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/theories',
      payload: { title: 'Teori Default Tes', workId: 'overgeared' },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { status: string }).status).toBe('open');
    const { id } = created.json() as { id: string };

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/theories/${id}`,
      payload: { status: 'refuted', counterarguments: 'Terbantahkan.' },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { status: string }).status).toBe('refuted');

    const gone = await app.inject({
      method: 'DELETE',
      url: `/api/theories/${id}`,
    });
    expect(gone.statusCode).toBe(204);
    const check = await app.inject({
      method: 'GET',
      url: `/api/theories/${id}`,
    });
    expect(check.statusCode).toBe(404);
  });

  it('GET /api/theories/:id unknown id is 404; POST without title is 400', async () => {
    const missing = await app.inject({
      method: 'GET',
      url: '/api/theories/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);

    const noTitle = await app.inject({
      method: 'POST',
      url: '/api/theories',
      payload: { body: 'tanpa judul' },
    });
    expect(noTitle.statusCode).toBe(400);
  });
});
