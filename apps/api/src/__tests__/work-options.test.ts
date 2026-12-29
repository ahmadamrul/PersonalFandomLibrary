import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Dropdown karya terpotong di 100 (P1-9, audit-2): `useWorkOptions`
// dulu minta `listWorks({ limit: 100 })` satu halaman — begitu library
// melewati 100 karya, karya tertua hilang dari semua dropdown.
// Perbaikannya di web (`listAllWorks` mem-paginasi sampai habis), tapi
// perbaikan itu bersandar pada kontrak paginasi API ini: satu request
// tidak pernah mengembalikan >100 baris (cap server), halaman
// berikutnya mengembalikan sisanya, dan tidak ada karya yang hilang
// atau ganda antar-halaman. Tes ini mengunci kontrak itu dengan
// 106 karya (seed 11 + 95 baru).

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('work-options');
  // Seed 11 karya + 95 baru = 106, melewati cap 100/halaman.
  for (let i = 0; i < 95; i++) {
    await createWork(`Karya Paginasi ${String(i + 1).padStart(3, '0')}`);
  }
});

afterAll(async () => {
  await app.close();
});

interface WorksPage {
  items: { id: string; title: string }[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

async function createWork(title: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/works',
    payload: { title, mediaType: 'novel', status: 'planned' },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { id: string }).id;
}

describe('paginasi /api/works melewati 100 karya (P1-9)', () => {
  it('satu request tidak pernah mengembalikan lebih dari 100 karya', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works?limit=200' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as WorksPage;
    // Cap server (pagination.ts): limit diminta 200, dikembalikan 100.
    expect(body.limit).toBe(100);
    expect(body.items.length).toBe(100);
    expect(body.total).toBe(106);
    expect(body.totalPages).toBe(2);
  });

  it('halaman 1 + 2 menutupi semua karya tanpa duplikat', async () => {
    const page1 = (await app.inject({ method: 'GET', url: '/api/works?page=1&limit=100' })).json() as WorksPage;
    const page2 = (await app.inject({ method: 'GET', url: '/api/works?page=2&limit=100' })).json() as WorksPage;
    expect(page1.items.length).toBe(100);
    expect(page2.items.length).toBe(6);
    expect(page2.total).toBe(106);
    const ids = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(106);
    // Karya tertua (seed) ada di halaman 2, bukan hilang.
    expect(ids).toContain('overgeared');
  });
});
