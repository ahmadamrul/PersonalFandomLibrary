import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('graph');
});

afterAll(async () => {
  await app.close();
});

interface GraphNode {
  id: string;
  type: string;
  label: string;
  workId?: string;
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  type: string;
  label?: string;
}

interface GraphBody {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

describe('graph', () => {
  it('GET /api/graph without filter returns works + characters + universes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/graph' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GraphBody;
    expect(body.nodes.length).toBeLessThanOrEqual(100);
    const ids = new Set(body.nodes.map((n) => n.id));
    // 11 works + 30 characters + 4 universes = 45 nodes, under the
    // default limit of 100.
    expect(body.nodes.length).toBe(45);
    expect(ids.has('work:overgeared')).toBe(true);
    expect(ids.has('character:grid')).toBe(true);
    expect(ids.has('universe:overgeared-universe')).toBe(true);
    // No locations/events/theories unfiltered (kept out on purpose).
    expect(body.nodes.some((n) => n.type === 'location')).toBe(false);
    expect(body.nodes.some((n) => n.type === 'theory')).toBe(false);
    // Every edge touches a node that exists.
    for (const edge of body.edges) {
      expect(ids.has(edge.from)).toBe(true);
      expect(ids.has(edge.to)).toBe(true);
    }
    // Character relationships from the seed are edges: Leo <-> Lysinas.
    const rel = body.edges.find(
      (e) =>
        e.from === 'character:leo-plove' && e.to === 'character:lysinas',
    );
    expect(rel).toBeDefined();
    expect(rel?.type).toBe('partner');
    // Character -> work belongs_to edge.
    expect(
      body.edges.some(
        (e) =>
          e.from === 'character:grid' &&
          e.to === 'work:overgeared' &&
          e.type === 'belongs_to',
      ),
    ).toBe(true);
    // Work -> universe edge.
    expect(
      body.edges.some(
        (e) =>
          e.from === 'work:overgeared' &&
          e.to === 'universe:overgeared-universe' &&
          e.type === 'in_universe',
      ),
    ).toBe(true);
  });

  it('GET /api/graph?workId=overgeared returns the work and its neighbours', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/graph?workId=overgeared',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GraphBody;
    const ids = new Set(body.nodes.map((n) => n.id));
    expect(ids.has('work:overgeared')).toBe(true);
    expect(ids.has('character:grid')).toBe(true);
    expect(ids.has('universe:overgeared-universe')).toBe(true);
    // Work-scoped locations from the seed.
    expect(ids.has('location:satisfy')).toBe(true);
    expect(ids.has('location:kekaisaran-saharan')).toBe(true);
    expect(ids.has('organization:kekaisaran-saharan-org')).toBe(true);
    // Nothing from another work leaks in at depth 1.
    expect(ids.has('character:leo-plove')).toBe(false);
    expect(ids.has('work:legendary-hero-academy-honors-student')).toBe(false);
  });

  it('GET /api/graph?universeId=… depth 2 reaches the work characters', async () => {
    const depth1 = await app.inject({
      method: 'GET',
      url: '/api/graph?universeId=overgeared-universe&depth=1',
    });
    expect(depth1.statusCode).toBe(200);
    const body1 = depth1.json() as GraphBody;
    const ids1 = new Set(body1.nodes.map((n) => n.id));
    expect(ids1.has('universe:overgeared-universe')).toBe(true);
    expect(ids1.has('work:overgeared')).toBe(true);
    // Depth 1 from a universe has no characters (no events in this
    // universe, characters hang off the work).
    expect(ids1.has('character:grid')).toBe(false);

    const depth2 = await app.inject({
      method: 'GET',
      url: '/api/graph?universeId=overgeared-universe&depth=2',
    });
    expect(depth2.statusCode).toBe(200);
    const body2 = depth2.json() as GraphBody;
    const ids2 = new Set(body2.nodes.map((n) => n.id));
    expect(body2.nodes.length).toBeGreaterThan(body1.nodes.length);
    expect(ids2.has('character:grid')).toBe(true);
  });

  it('GET /api/graph validates workId/universeId/depth/limit', async () => {
    const unknownWork = await app.inject({
      method: 'GET',
      url: '/api/graph?workId=does-not-exist',
    });
    expect(unknownWork.statusCode).toBe(404);

    const unknownUniverse = await app.inject({
      method: 'GET',
      url: '/api/graph?universeId=does-not-exist',
    });
    expect(unknownUniverse.statusCode).toBe(404);

    for (const bad of [
      '/api/graph?depth=0',
      '/api/graph?depth=3',
      '/api/graph?depth=abc',
      '/api/graph?limit=0',
      '/api/graph?limit=301',
      '/api/graph?limit=abc',
    ]) {
      const res = await app.inject({ method: 'GET', url: bad });
      expect(res.statusCode).toBe(400);
    }
    // Boundary values are accepted.
    for (const ok of ['/api/graph?depth=2', '/api/graph?limit=1', '/api/graph?limit=300']) {
      const res = await app.inject({ method: 'GET', url: ok });
      expect(res.statusCode).toBe(200);
    }
    const limited = await app.inject({
      method: 'GET',
      url: '/api/graph?limit=5',
    });
    const limitedBody = limited.json() as GraphBody;
    expect(limitedBody.nodes.length).toBe(5);
  });

  it('GET /api/graph/character/:id returns the ego-graph', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/graph/character/grid',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GraphBody;
    const ids = new Set(body.nodes.map((n) => n.id));
    expect(ids.has('character:grid')).toBe(true);
    expect(ids.has('work:overgeared')).toBe(true);
    // Grid's relationships are two-way rows in the seed (partners such
    // as Irene); at least one counterpart character must be present.
    const counterparts = body.nodes.filter((n) => n.type === 'character');
    expect(counterparts.length).toBeGreaterThan(1);
    expect(
      body.edges.some(
        (e) => e.from === 'character:grid' || e.to === 'character:grid',
      ),
    ).toBe(true);
    // Every edge touches a node that exists.
    for (const edge of body.edges) {
      expect(ids.has(edge.from)).toBe(true);
      expect(ids.has(edge.to)).toBe(true);
    }

    const missing = await app.inject({
      method: 'GET',
      url: '/api/graph/character/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
  });
});
