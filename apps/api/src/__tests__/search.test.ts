import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('search');
});

afterAll(async () => {
  await app.close();
});

interface SearchResult {
  entityType: string;
  id: string;
  title: string;
  snippet: string;
  rank: number;
}

interface SearchBody {
  q: string;
  types: string[];
  total: number;
  results: SearchResult[];
}

describe('search: FTS5 global search', () => {
  it('q=leo hits at least 3 entity types (work, character, note, theory)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=leo&limit=50',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(body.q).toBe('leo');
    expect(body.total).toBeGreaterThan(0);
    const types = new Set(body.results.map((r) => r.entityType));
    expect(types.size).toBeGreaterThanOrEqual(3);
    expect(types.has('work')).toBe(true);
    expect(types.has('character')).toBe(true);
    expect(types.has('theory')).toBe(true);
    // Every result carries the documented shape, ranked best-first.
    for (const result of body.results) {
      expect(typeof result.id).toBe('string');
      expect(typeof result.title).toBe('string');
      expect(result.title.length).toBeGreaterThan(0);
      expect(typeof result.snippet).toBe('string');
      expect(result.snippet.length).toBeGreaterThan(0);
      expect(typeof result.rank).toBe('number');
    }
    const ranks = body.results.map((r) => r.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('q=grid hits works and characters', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=grid&limit=50',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    const types = new Set(body.results.map((r) => r.entityType));
    expect(types.has('work')).toBe(true);
    expect(types.has('character')).toBe(true);
    expect(
      body.results.some(
        (r) => r.entityType === 'work' && r.id === 'overgeared',
      ),
    ).toBe(true);
    expect(
      body.results.some(
        (r) => r.entityType === 'character' && r.id === 'grid',
      ),
    ).toBe(true);
  });

  it('type filter narrows the searched entity types', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=leo&type=theory&limit=50',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(body.types).toEqual(['theory']);
    // Only 2 of the 4 seeded theories mention "Leo" in title/body
    // (the "1312 END" claim and the "3-4 female leads" guess do not).
    expect(body.total).toBe(2);
    expect(body.results.every((r) => r.entityType === 'theory')).toBe(true);
  });

  it('limit is honoured', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=leo&limit=2',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(body.total).toBe(2);
    expect(body.results.length).toBe(2);
  });

  it('empty q is 400 VALIDATION_ERROR; unknown type is 400', async () => {
    const empty = await app.inject({
      method: 'GET',
      url: '/api/search?q=',
    });
    expect(empty.statusCode).toBe(400);
    expect(
      (empty.json() as { error: { code: string } }).error.code,
    ).toBe('VALIDATION_ERROR');

    const missing = await app.inject({
      method: 'GET',
      url: '/api/search',
    });
    expect(missing.statusCode).toBe(400);

    const badType = await app.inject({
      method: 'GET',
      url: '/api/search?q=leo&type=alien',
    });
    expect(badType.statusCode).toBe(400);
  });

  it('no match returns an empty list, not an error', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/search?q=zxqvnmplkj',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(body.total).toBe(0);
    expect(body.results).toEqual([]);
  });

  it('FTS5 triggers index new rows and un-index deleted rows', async () => {
    const token = 'zqxwvtrigger';
    const created = await app.inject({
      method: 'POST',
      url: '/api/notes',
      payload: {
        entityType: 'work',
        entityId: 'overgeared',
        title: `Catatan ${token}`,
        bodyMarkdown: `Isi catatan ${token}.`,
      },
    });
    expect(created.statusCode).toBe(201);
    const noteId = (created.json() as { id: string }).id;

    const found = await app.inject({
      method: 'GET',
      url: `/api/search?q=${token}`,
    });
    const foundBody = found.json() as SearchBody;
    expect(foundBody.total).toBe(1);
    expect(foundBody.results[0]?.entityType).toBe('note');
    expect(foundBody.results[0]?.id).toBe(noteId);

    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/notes/${noteId}`,
        })
      ).statusCode,
    ).toBe(204);

    const gone = await app.inject({
      method: 'GET',
      url: `/api/search?q=${token}`,
    });
    expect((gone.json() as SearchBody).total).toBe(0);
  });
});
