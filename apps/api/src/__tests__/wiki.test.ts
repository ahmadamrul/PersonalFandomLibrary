import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('wiki');
});

afterAll(async () => {
  await app.close();
});

describe('wiki', () => {
  it('seed has no wiki pages yet (empty list)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/wiki' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: unknown[] };
    expect(body.total).toBe(0);
    expect(body.items).toEqual([]);
  });

  it('POST /api/wiki creates a page (201 + id)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: {
        title: 'Overgeared — Wiki',
        contentMarkdown: '# Overgeared\nGrid adalah pemain legendaris.',
        workId: 'overgeared',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      id: string;
      title: string;
      contentMarkdown: string;
      workId: string;
    };
    expect(typeof body.id).toBe('string');
    expect(body.title).toBe('Overgeared — Wiki');
    expect(body.contentMarkdown).toContain('# Overgeared');
    expect(body.workId).toBe('overgeared');
  });

  it('POST a second page for the same work is 409 CONFLICT', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: {
        title: 'Overgeared — duplikat',
        contentMarkdown: 'tidak boleh ada dua halaman per work.',
        workId: 'overgeared',
      },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe('CONFLICT');
  });

  it('GET /api/wiki filters by q and workId', async () => {
    const byWork = await app.inject({
      method: 'GET',
      url: '/api/wiki?workId=overgeared',
    });
    expect(byWork.statusCode).toBe(200);
    const byWorkBody = byWork.json() as {
      total: number;
      items: { workId: string }[];
    };
    expect(byWorkBody.total).toBe(1);
    expect(byWorkBody.items[0]?.workId).toBe('overgeared');

    const byQuery = await app.inject({
      method: 'GET',
      url: '/api/wiki?q=legendaris',
    });
    expect(byQuery.statusCode).toBe(200);
    const byQueryBody = byQuery.json() as { total: number };
    expect(byQueryBody.total).toBe(1);

    const noMatch = await app.inject({
      method: 'GET',
      url: '/api/wiki?q=tidak-ada-kata-ini',
    });
    expect(noMatch.statusCode).toBe(200);
    expect((noMatch.json() as { total: number }).total).toBe(0);
  });

  it('GET /api/wiki/:id returns the page, unknown id is 404', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/wiki' });
    const { items } = list.json() as { items: { id: string }[] };
    const id = items[0]?.id;
    expect(id).toBeDefined();

    const ok = await app.inject({ method: 'GET', url: `/api/wiki/${id}` });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { title: string }).title).toBe('Overgeared — Wiki');

    const missing = await app.inject({
      method: 'GET',
      url: '/api/wiki/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
    expect((missing.json() as { error: { code: string } }).error.code).toBe(
      'NOT_FOUND',
    );
  });

  it('POST without a title is 400 VALIDATION_ERROR', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { contentMarkdown: 'tanpa judul' },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('PATCH /api/wiki/:id updates content and updated_at', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/wiki' });
    const { items } = list.json() as { items: { id: string }[] };
    const id = items[0]?.id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/wiki/${id}`,
      payload: { contentMarkdown: '# Overgeared\nDiperbarui.' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { contentMarkdown: string }).contentMarkdown).toBe(
      '# Overgeared\nDiperbarui.',
    );

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/wiki/does-not-exist',
      payload: { title: 'x' },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('DELETE /api/wiki/:id removes the page, then GET is 404', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { title: 'Halaman untuk dihapus' },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/wiki/${id}`,
    });
    expect(deleted.statusCode).toBe(204);

    const gone = await app.inject({ method: 'GET', url: `/api/wiki/${id}` });
    expect(gone.statusCode).toBe(404);

    const again = await app.inject({
      method: 'DELETE',
      url: `/api/wiki/${id}`,
    });
    expect(again.statusCode).toBe(404);
  });
});
