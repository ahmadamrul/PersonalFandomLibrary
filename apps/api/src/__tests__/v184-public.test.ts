import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.8.4 — Karakter Favorit di mode publik: isFavorite tidak pernah
// keluar dari API (list + detail), filter ?favorite=true 404, dan
// PATCH tetap 404 lewat guard global. File terpisah karena PFL_MODE
// dibaca saat import server (satu worker per file test).

process.env.PFL_MODE = 'public';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('v184-public');
});

afterAll(async () => {
  await app.close();
});

describe('Karakter Favorit — mode publik (v1.8.4)', () => {
  it('GET list tidak mengirim isFavorite', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters?limit=5' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: Record<string, unknown>[] };
    expect(body.items.length).toBeGreaterThan(0);
    for (const item of body.items) {
      expect('isFavorite' in item).toBe(false);
    }
  });

  it('GET detail tidak mengirim isFavorite', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/characters?limit=1' });
    const id = (list.json() as { items: { id: string }[] }).items[0]?.id;
    expect(id).toBeDefined();
    const res = await app.inject({ method: 'GET', url: `/api/characters/${id as string}` });
    expect(res.statusCode).toBe(200);
    expect('isFavorite' in (res.json() as Record<string, unknown>)).toBe(false);
  });

  it('GET ?favorite=true 404 di mode publik', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters?favorite=true' });
    expect(res.statusCode).toBe(404);
  });

  it('PATCH isFavorite 404 di mode publik (guard global non-GET)', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/characters?limit=1' });
    const id = (list.json() as { items: { id: string }[] }).items[0]?.id;
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${id as string}`,
      payload: { isFavorite: true },
    });
    expect(res.statusCode).toBe(404);
  });
});
