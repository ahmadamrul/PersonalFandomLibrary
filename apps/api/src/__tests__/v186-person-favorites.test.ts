import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.8.6 — Pemeran Favorit (kolom is_favorite migrasi 0025, PATCH
// toggle, GET /api/persons list + filter ?favorite=true +
// ?occupation=Aktris|Aktor, privat saja; pola v1.8.4 karakter).

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let sqlite: (typeof import('../db/index.js'))['sqlite'];

async function createPerson(values: {
  id: string;
  name: string;
  occupation?: string | null;
  isFavorite?: number;
}): Promise<void> {
  const now = Date.now();
  await db.insert(schema.persons).values({
    id: values.id,
    tmdbId: null,
    mdlId: null,
    name: values.name,
    profilePath: null,
    biography: null,
    birthDate: null,
    birthPlace: null,
    nationality: null,
    occupation: values.occupation ?? null,
    altNames: null,
    detailImportant: 1,
    isFavorite: values.isFavorite ?? 0,
    createdAt: now,
    updatedAt: now,
  });
}

beforeAll(async () => {
  app = await setupTestServer('v186');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  sqlite = (await import('../db/index.js')).sqlite;
  await createPerson({
    id: 'person-aktris-fav',
    name: 'Aktris Favorit Uji',
    occupation: 'Aktris',
    isFavorite: 1,
  });
  await createPerson({
    id: 'person-aktor-fav',
    name: 'Aktor Favorit Uji',
    occupation: 'Aktor',
    isFavorite: 1,
  });
  await createPerson({ id: 'person-mdl-fav', name: 'Pemeran MDL Favorit Uji', isFavorite: 1 });
  await createPerson({ id: 'person-biasa', name: 'Pemeran Biasa Uji', occupation: 'Aktor' });
});

afterAll(async () => {
  await app.close();
});

describe('Pemeran Favorit — API (v1.8.6)', () => {
  it('migrasi 0025 ter-apply: kolom is_favorite ada + tercatat di _migrations', async () => {
    const versions = sqlite.prepare('SELECT version FROM _migrations').all() as {
      version: string;
    }[];
    expect(versions.map((row) => row.version)).toContain('0025_persons_is_favorite.sql');
    const columns = sqlite.prepare('PRAGMA table_info(persons)').all() as {
      name: string;
    }[];
    expect(columns.map((column) => column.name)).toContain('is_favorite');
  });

  it('PATCH isFavorite menandai favorit dan mengembalikannya di detail', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/persons/person-biasa',
      payload: { isFavorite: true },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { isFavorite: number }).isFavorite).toBe(1);

    const detail = await app.inject({ method: 'GET', url: '/api/persons/person-biasa' });
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as { isFavorite: number }).isFavorite).toBe(1);
  });

  it('GET /api/persons list mengembalikan semua pemeran + isFavorite', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: { id: string; isFavorite: number }[];
      total: number;
      page: number;
      totalPages: number;
    };
    expect(body.total).toBe(4);
    expect(body.items.map((item) => item.id).sort()).toEqual([
      'person-aktor-fav',
      'person-aktris-fav',
      'person-biasa',
      'person-mdl-fav',
    ]);
    expect(body.items.every((item) => 'isFavorite' in item)).toBe(true);
  });

  it('GET ?favorite=true hanya mengembalikan yang favorit', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?favorite=true&limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; isFavorite: number }[]; total: number };
    const ids = body.items.map((item) => item.id);
    expect(ids).toContain('person-aktris-fav');
    expect(ids).toContain('person-aktor-fav');
    expect(ids).toContain('person-mdl-fav');
    expect(ids).toContain('person-biasa');
    expect(body.items.every((item) => item.isFavorite === 1)).toBe(true);
  });

  it('GET ?favorite=true&occupation=Aktris hanya aktris favorit', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/persons?favorite=true&occupation=Aktris&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; occupation: string | null }[] };
    expect(body.items.map((item) => item.id)).toEqual(['person-aktris-fav']);
    expect(body.items.every((item) => item.occupation === 'Aktris')).toBe(true);
  });

  it('GET ?favorite=true&occupation=Aktor hanya aktor favorit (MDL tanpa Pekerjaan tidak ikut)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/persons?favorite=true&occupation=Aktor&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string }[] };
    // person-biasa sudah jadi favorit di tes PATCH sebelumnya.
    expect(body.items.map((item) => item.id).sort()).toEqual(['person-aktor-fav', 'person-biasa']);
  });

  it('GET ?q= mencari nama + paginasi standar', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons?q=Aktris&limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string }[]; total: number };
    expect(body.items.map((item) => item.id)).toEqual(['person-aktris-fav']);
    expect(body.total).toBe(1);

    const page = await app.inject({ method: 'GET', url: '/api/persons?limit=2&page=2' });
    const pageBody = page.json() as {
      items: unknown[];
      total: number;
      page: number;
      totalPages: number;
    };
    expect(pageBody.page).toBe(2);
    expect(pageBody.total).toBe(4);
    expect(pageBody.totalPages).toBe(2);
    expect(pageBody.items.length).toBe(2);
  });

  it('PATCH isFavorite=false menghapus dari favorit', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/persons/person-biasa',
      payload: { isFavorite: false },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { isFavorite: number }).isFavorite).toBe(0);

    const list = await app.inject({
      method: 'GET',
      url: '/api/persons?favorite=true&limit=100',
    });
    const ids = (list.json() as { items: { id: string }[] }).items.map((item) => item.id);
    expect(ids).not.toContain('person-biasa');
  });

  it('PATCH isFavorite menolak nilai bukan boolean dan id tidak dikenal', async () => {
    const bad = await app.inject({
      method: 'PATCH',
      url: '/api/persons/person-aktris-fav',
      payload: { isFavorite: 'ya' },
    });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/persons/tidak-ada',
      payload: { isFavorite: true },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('pemeran baru default bukan favorit', async () => {
    await createPerson({ id: 'person-baru', name: 'Pemeran Baru Uji' });
    const detail = await app.inject({ method: 'GET', url: '/api/persons/person-baru' });
    expect((detail.json() as { isFavorite: number }).isFavorite).toBe(0);
  });

  it('PATCH field lain tetap jalan (tidak rusak oleh isFavorite)', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/persons/person-mdl-fav',
      payload: { occupation: 'Aktris', nationality: 'Tiongkok' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      occupation: string | null;
      nationality: string | null;
      isFavorite: number;
    };
    expect(body.occupation).toBe('Aktris');
    expect(body.nationality).toBe('Tiongkok');
    expect(body.isFavorite).toBe(1);
  });
});
