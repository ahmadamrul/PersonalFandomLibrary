import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Media sosial orang (v1.7.4) — GET /api/persons/:id/socials
// (read-only, publik), POST /api/persons/:id/socials + DELETE
// /api/persons/:id/socials/:socialId (privat, manual, tanpa fetch
// ke platform mana pun). Tidak ada mock fetch di sini: endpoint
// ini tidak mengambil data dari sumber luar sama sekali.
const PERSON_ID = 'person-socials-1';

describe('person socials (v1.7.4)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await setupTestServer('person-socials');
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.persons).values({
      id: PERSON_ID,
      tmdbId: null,
      mdlId: 20399,
      name: 'Yang Chaoyue',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('migrasi 0018 membuat tabel person_social_links', async () => {
    const { sqlite } = await import('../db/index.js');
    const row = sqlite
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'person_social_links'`,
      )
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('person_social_links');
    const applied = sqlite
      .prepare(`SELECT version FROM _migrations WHERE version = '0018_person_social_links.sql'`)
      .get() as { version: string } | undefined;
    expect(applied?.version).toBe('0018_person_social_links.sql');
  });

  it('GET socials orang kosong -> items []', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ items: [] });
  });

  it('GET socials orang tidak ada -> 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons/no-such-person/socials' });
    expect(res.statusCode).toBe(404);
  });

  it('POST tambah tautan instagram terverifikasi -> 200 + tampil di GET', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: {
        platform: 'instagram',
        handle: '@yang_cyyyyyy_',
        url: 'https://www.instagram.com/yang_cyyyyyy_',
        verified: true,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      id: string;
      platform: string;
      handle: string | null;
      url: string;
      verified: boolean;
    };
    expect(body.platform).toBe('instagram');
    expect(body.handle).toBe('@yang_cyyyyyy_');
    expect(body.url).toBe('https://www.instagram.com/yang_cyyyyyy_');
    expect(body.verified).toBe(true);

    const list = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    const items = (list.json() as { items: unknown[] }).items;
    expect(items).toHaveLength(1);
  });

  it('POST platform di luar daftar -> 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: { platform: 'myspace', url: 'https://myspace.com/x' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST url bukan http(s) -> 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: { platform: 'weibo', url: 'ftp://weibo.com/u/123' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST tanpa url -> 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: { platform: 'weibo' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST orang tidak ada -> 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/persons/no-such-person/socials',
      payload: { platform: 'weibo', url: 'https://weibo.com/u/123' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('POST duplikat (orang, platform, url) -> 409', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: {
        platform: 'instagram',
        handle: '@yang_cyyyyyy_',
        url: 'https://www.instagram.com/yang_cyyyyyy_',
      },
    });
    expect(res.statusCode).toBe(409);
  });

  it('POST url sama di platform lain boleh (bukan duplikat)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/persons/${PERSON_ID}/socials`,
      payload: { platform: 'other', url: 'https://www.instagram.com/yang_cyyyyyy_' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { verified: boolean }).verified).toBe(false);
  });

  it('DELETE hapus tautan -> GET kosong lagi; DELETE ulang -> 404', async () => {
    const list = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    const items = (list.json() as { items: { id: string; platform: string }[] }).items;
    expect(items).toHaveLength(2);
    const other = items.find((item) => item.platform === 'other');
    expect(other).toBeDefined();

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/persons/${PERSON_ID}/socials/${other?.id}`,
    });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ deleted: true });

    const again = await app.inject({
      method: 'DELETE',
      url: `/api/persons/${PERSON_ID}/socials/${other?.id}`,
    });
    expect(again.statusCode).toBe(404);

    const after = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    expect((after.json() as { items: unknown[] }).items).toHaveLength(1);
  });

  it('DELETE tautan milik orang lain -> 404', async () => {
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.persons).values({
      id: 'person-socials-2',
      tmdbId: null,
      mdlId: 15780,
      name: 'Dong Sicheng',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    });
    const list = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    const items = (list.json() as { items: { id: string }[] }).items;
    expect(items).toHaveLength(1);

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/persons/person-socials-2/socials/${items[0]?.id}`,
    });
    expect(res.statusCode).toBe(404);

    // Tautan orang pertama tetap ada.
    const after = await app.inject({ method: 'GET', url: `/api/persons/${PERSON_ID}/socials` });
    expect((after.json() as { items: unknown[] }).items).toHaveLength(1);
  });
});

// Public mode (PFL_MODE=public): GET socials publik (read-only
// wiki), POST/DELETE 404 seperti semua endpoint privat.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-person-socials-public-test-'));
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

describe('person socials — public mode (PFL_MODE=public)', () => {
  let publicApp: FastifyInstance;

  beforeAll(async () => {
    publicApp = await buildPublicApp();
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.persons).values({
      id: 'person-public-socials-1',
      tmdbId: null,
      mdlId: 20399,
      name: 'Yang Chaoyue',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.personSocialLinks).values({
      id: 'social-public-1',
      personId: 'person-public-socials-1',
      platform: 'instagram',
      handle: '@yang_cyyyyyy_',
      url: 'https://www.instagram.com/yang_cyyyyyy_',
      verified: 1,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    await publicApp.close();
    delete process.env.PFL_MODE;
  });

  it('GET socials 200 (data nyata); POST/DELETE 404', async () => {
    const get = await publicApp.inject({
      method: 'GET',
      url: '/api/persons/person-public-socials-1/socials',
    });
    expect(get.statusCode).toBe(200);
    const items = (get.json() as { items: { platform: string; verified: boolean }[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]?.platform).toBe('instagram');
    expect(items[0]?.verified).toBe(true);

    const post = await publicApp.inject({
      method: 'POST',
      url: '/api/persons/person-public-socials-1/socials',
      payload: { platform: 'weibo', url: 'https://weibo.com/u/123' },
    });
    expect(post.statusCode).toBe(404);

    const del = await publicApp.inject({
      method: 'DELETE',
      url: '/api/persons/person-public-socials-1/socials/social-public-1',
    });
    expect(del.statusCode).toBe(404);
  });
});
