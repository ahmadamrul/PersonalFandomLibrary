import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.8.6 — Pemeran Favorit di mode publik: isFavorite tidak pernah
// keluar dari API (list + detail), filter ?favorite=true 404, dan
// PATCH tetap 404 lewat guard global. File terpisah karena PFL_MODE
// dibaca saat import server (satu worker per file test).
// ?occupation= tetap jalan di publik (Pekerjaan = infobox publik).

process.env.PFL_MODE = 'public';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('v186-public');
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const now = Date.now();
  await db.insert(schema.persons).values({
    id: 'person-publik',
    tmdbId: null,
    mdlId: null,
    name: 'Pemeran Publik Uji',
    profilePath: null,
    biography: null,
    birthDate: null,
    birthPlace: null,
    nationality: null,
    occupation: 'Aktris',
    altNames: null,
    detailImportant: 1,
    isFavorite: 1,
    createdAt: now,
    updatedAt: now,
  });
});

afterAll(async () => {
  await app.close();
});

describe('Pemeran Favorit — mode publik (v1.8.6)', () => {
  it('GET /api/persons tidak mengirim isFavorite', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?limit=5' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: Record<string, unknown>[] };
    expect(body.items.length).toBeGreaterThan(0);
    for (const item of body.items) {
      expect('isFavorite' in item).toBe(false);
    }
  });

  it('GET detail tidak mengirim isFavorite', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons/person-publik' });
    expect(res.statusCode).toBe(200);
    expect('isFavorite' in (res.json() as Record<string, unknown>)).toBe(false);
  });

  it('GET ?favorite=true 404 di mode publik', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?favorite=true' });
    expect(res.statusCode).toBe(404);
  });

  it('GET ?occupation=Aktris tetap jalan di mode publik', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?occupation=Aktris' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string }[] };
    expect(body.items.map((item) => item.id)).toEqual(['person-publik']);
  });

  it('PATCH isFavorite 404 di mode publik (guard global non-GET)', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/persons/person-publik',
      payload: { isFavorite: true },
    });
    expect(res.statusCode).toBe(404);
  });
});
