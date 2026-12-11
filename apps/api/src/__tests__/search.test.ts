import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
    expect(body.results.some((r) => r.entityType === 'work' && r.id === 'overgeared')).toBe(true);
    expect(body.results.some((r) => r.entityType === 'character' && r.id === 'grid')).toBe(true);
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
    expect((empty.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');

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

  it('new types from migration 0008 are searchable (universe, location, organization, event, discussion)', async () => {
    const universe = await app.inject({
      method: 'GET',
      url: '/api/search?q=hamel&type=universe&limit=50',
    });
    expect(universe.statusCode).toBe(200);
    const universeBody = universe.json() as SearchBody;
    expect(universeBody.types).toEqual(['universe']);
    expect(
      universeBody.results.some(
        (r) => r.entityType === 'universe' && r.id === 'damn-reincarnation-universe',
      ),
    ).toBe(true);

    const location = await app.inject({
      method: 'GET',
      url: '/api/search?q=satisfy&type=location&limit=50',
    });
    expect(location.statusCode).toBe(200);
    const locationBody = location.json() as SearchBody;
    expect(
      locationBody.results.some((r) => r.entityType === 'location' && r.id === 'satisfy'),
    ).toBe(true);

    const organization = await app.inject({
      method: 'GET',
      url: '/api/search?q=saharan&type=organization&limit=50',
    });
    expect(organization.statusCode).toBe(200);
    const organizationBody = organization.json() as SearchBody;
    expect(
      organizationBody.results.some(
        (r) => r.entityType === 'organization' && r.id === 'kekaisaran-saharan-org',
      ),
    ).toBe(true);

    const event = await app.inject({
      method: 'GET',
      url: '/api/search?q=nikah&type=event&limit=50',
    });
    expect(event.statusCode).toBe(200);
    const eventBody = event.json() as SearchBody;
    expect(
      eventBody.results.some((r) => r.entityType === 'event' && r.id === 'lh-ch-569-nikah-kertas'),
    ).toBe(true);

    const discussion = await app.inject({
      method: 'GET',
      url: '/api/search?q=leo&type=discussion&limit=50',
    });
    expect(discussion.statusCode).toBe(200);
    const discussionBody = discussion.json() as SearchBody;
    expect(discussionBody.total).toBeGreaterThanOrEqual(1);
    expect(discussionBody.results.every((r) => r.entityType === 'discussion')).toBe(true);
  });

  it('FTS5 triggers index new locations and un-index deleted ones', async () => {
    const token = 'zqxwvlocation';
    const created = await app.inject({
      method: 'POST',
      url: '/api/locations',
      payload: {
        name: `Kota ${token}`,
        description: `Daerah ${token} di utara.`,
      },
    });
    expect(created.statusCode).toBe(201);
    const locationId = (created.json() as { id: string }).id;

    const found = await app.inject({
      method: 'GET',
      url: `/api/search?q=${token}&type=location`,
    });
    const foundBody = found.json() as SearchBody;
    expect(foundBody.total).toBe(1);
    expect(foundBody.results[0]?.entityType).toBe('location');
    expect(foundBody.results[0]?.id).toBe(locationId);

    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/locations/${locationId}`,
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

// Public mode (PFL_MODE=public): the search endpoint stays public, but
// the private types (note, theory, discussion) must never leak through
// it. Same env-before-import pattern as auth.test.ts: config is read at
// import time, so the mode is set before the dynamic import, and the
// seeded database is built fresh for this app.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-search-public-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const publicApp = await buildServer();
  await publicApp.ready();
  const { seed } = await import('../db/seed.js');
  seed();
  return publicApp;
}

describe('search: public mode (PFL_MODE=public)', () => {
  let publicApp: FastifyInstance;

  beforeAll(async () => {
    publicApp = await buildPublicApp();
  });

  afterAll(async () => {
    await publicApp.close();
    delete process.env.PFL_MODE;
  });

  it('private types are rejected with 400 (note, theory, discussion)', async () => {
    for (const type of ['note', 'theory', 'discussion']) {
      const res = await publicApp.inject({
        method: 'GET',
        url: `/api/search?q=leo&type=${type}`,
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('no-type search returns only public types', async () => {
    const res = await publicApp.inject({
      method: 'GET',
      url: '/api/search?q=leo&limit=50',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(body.total).toBeGreaterThan(0);
    expect(body.types.sort()).toEqual([
      'character',
      'event',
      'location',
      'organization',
      'universe',
      'wiki',
      'work',
    ]);
    expect(
      body.results.every(
        (r) =>
          r.entityType !== 'note' && r.entityType !== 'theory' && r.entityType !== 'discussion',
      ),
    ).toBe(true);
  });

  it('public types still work (universe in public mode)', async () => {
    const res = await publicApp.inject({
      method: 'GET',
      url: '/api/search?q=hamel&type=universe',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as SearchBody;
    expect(
      body.results.some(
        (r) => r.entityType === 'universe' && r.id === 'damn-reincarnation-universe',
      ),
    ).toBe(true);
  });
});
