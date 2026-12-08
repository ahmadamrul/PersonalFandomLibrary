import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// insightsRoutes is NOT wired into routes/index.ts yet (the coordinator
// owns that file), so the test registers it on a second Fastify instance
// that shares the same seeded temp database.
let app: FastifyInstance;
let insightsApp: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('insights');
  const Fastify = (await import('fastify')).default;
  const { insightsRoutes } = await import('../routes/insights.js');
  insightsApp = Fastify();
  insightsRoutes(insightsApp);
  await insightsApp.ready();
});

afterAll(async () => {
  await insightsApp.close();
  await app.close();
});

interface InsightsBody {
  counts: Record<string, number>;
  items: Record<
    string,
    { id: string; label: string; href: string; duplicateOf?: { id: string; label: string } }[]
  >;
}

describe('insights', () => {
  it('GET /api/insights returns real seed counts', async () => {
    const res = await insightsApp.inject({ method: 'GET', url: '/api/insights' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as InsightsBody;
    // Seed: 11 works, none has a cover; all have a description and an
    // author or a release year; all 11 works are tracked.
    expect(body.counts.worksWithoutCover).toBe(11);
    expect(body.counts.worksMissingDescription).toBe(0);
    expect(body.counts.worksMissingMetadata).toBe(0);
    expect(body.counts.worksWithoutProgress).toBe(0);
    // Seed: 30 characters, 26 appear in a relationship, 4 do not.
    expect(body.counts.charactersWithoutRelationships).toBe(4);
    // Seed: 4 theories, all open/unconfirmed.
    expect(body.counts.unresolvedTheories).toBe(4);
    // Seed titles are all distinct once normalized.
    expect(body.counts.potentialDuplicates).toBe(0);
    expect(body.items.potentialDuplicates).toEqual([]);
  });

  it('items carry id + label + in-app href, max 5 per category', async () => {
    const res = await insightsApp.inject({ method: 'GET', url: '/api/insights' });
    const body = res.json() as InsightsBody;
    for (const [key, items] of Object.entries(body.items)) {
      expect(items.length).toBeLessThanOrEqual(5);
      for (const item of items) {
        expect(typeof item.id).toBe('string');
        expect(typeof item.label).toBe('string');
        expect(item.href.startsWith('/')).toBe(true);
      }
      // Counts and example lists agree on emptiness.
      if (body.counts[key] === 0) expect(items).toEqual([]);
      if (body.counts[key] !== undefined && body.counts[key] > 0) {
        expect(items.length).toBeGreaterThan(0);
      }
    }
    expect(body.items.worksWithoutCover?.[0]?.href).toMatch(/^\/library\//);
    expect(body.items.charactersWithoutRelationships?.[0]?.href).toMatch(
      /^\/characters\//,
    );
    expect(body.items.unresolvedTheories?.[0]?.href).toMatch(/^\/theories\//);
  });

  it('potentialDuplicates finds a near-identical title', async () => {
    // "Overgeared!" normalizes to the same key as "Overgeared".
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Overgeared!', mediaType: 'manhwa', status: 'completed' },
    });
    expect(created.statusCode).toBe(201);
    const res = await insightsApp.inject({ method: 'GET', url: '/api/insights' });
    const body = res.json() as InsightsBody;
    expect(body.counts.potentialDuplicates).toBe(1);
    const item = body.items.potentialDuplicates?.[0];
    expect(item).toBeDefined();
    expect(item?.label).toBe('Overgeared');
    expect(item?.duplicateOf?.label).toBe('Overgeared!');
    expect(item?.duplicateOf?.id).toBe(
      (created.json() as { id: string }).id,
    );
  });

  it('counts move when a work gains a progress row', async () => {
    const baseline = (await insightsApp.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsBody;
    const work = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Work Baru Tanpa Progress', mediaType: 'novel', status: 'planned' },
    });
    const workId = (work.json() as { id: string }).id;
    const before = (await insightsApp.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsBody;
    expect(before.counts.worksWithoutProgress).toBe(
      (baseline.counts.worksWithoutProgress ?? 0) + 1,
    );

    const progress = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'reading', currentChapter: 1 },
    });
    expect(progress.statusCode).toBe(201);
    const after = (await insightsApp.inject({ method: 'GET', url: '/api/insights' })).json() as InsightsBody;
    expect(after.counts.worksWithoutProgress).toBe(
      baseline.counts.worksWithoutProgress ?? 0,
    );
  });
});
