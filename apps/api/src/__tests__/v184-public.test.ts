import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.8.4 — Karakter Favorit di mode publik: isFavorite tidak pernah
// keluar dari API (list + detail), filter ?favorite=true 404, dan
// PATCH tetap 404 lewat guard global. File terpisah karena PFL_MODE
// dibaca saat import server (satu worker per file test).
// v1.8.14 — Kebocoran mode publik (P1-5, P1-6, P1-E1): rating personal,
// judul teori, dan note/markId privat juga tidak boleh keluar.

process.env.PFL_MODE = 'public';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('v184-public');
  // Fixture langsung ke DB (tidak ada endpoint tulis di mode publik):
  // pemeran di karya ber-rating (Sunshine 80), satu mark privat di
  // overgeared, dan satu coverPath fiktif di damn-reincarnation.
  // P1-11: dua path fiktif lagi — portrait karakter (Eugene Lionhart,
  // role main di damn-reincarnation, jadi cek portrait jalan) dan foto
  // pemeran (person-publik-rating, cast di Sunshine drama, jadi cek
  // foto cast jalan). Ketiganya TIDAK BOLEH muncul di respons publik.
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const now = Date.now();
  await db
    .update(schema.characters)
    .set({ portraitPath: 'portraits/SECRET-INTERNAL-PATH-xyz.jpg' })
    .where(eq(schema.characters.id, 'eugene-lionhart'));
  await db.insert(schema.persons).values({
    id: 'person-publik-rating',
    tmdbId: null,
    mdlId: null,
    name: 'Pemeran Rating Uji',
    profilePath: null,
    biography: null,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.workCast).values({
    id: 'cast-publik-rating',
    workId: 'sunshine-through-the-rain',
    personId: 'person-publik-rating',
    characterName: 'Zheng Yu',
    orderIndex: 0,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.workCompletenessMarks).values({
    id: 'mark-publik-1',
    workId: 'overgeared',
    code: 'cover-missing',
    subjectId: null,
    subjectName: null,
    note: 'PRIVATE-NOTE-XYZ sudah dicari di mana-mana',
    createdAt: now,
    updatedAt: now,
  });
  await db
    .update(schema.works)
    .set({ coverPath: 'covers/rahasia-internal.jpg' })
    .where(eq(schema.works.id, 'damn-reincarnation'));
  await db
    .update(schema.persons)
    .set({ profilePath: 'portraits/SECRET-PROFILE-PATH-abc.jpg' })
    .where(eq(schema.persons.id, 'person-publik-rating'));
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

describe('Rating personal — mode publik (P1-5)', () => {
  it('GET /api/works: semua rating null, termasuk karya ber-rating', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; rating: number | null }[] };
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.some((w) => w.id === 'sunshine-through-the-rain')).toBe(true);
    for (const item of body.items) {
      expect(item.rating).toBeNull();
    }
  });

  it('GET /api/works/:id: rating null untuk karya ber-rating', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works/sunshine-through-the-rain' });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { rating: number | null }).rating).toBeNull();
  });

  it('GET /api/works?minRating= diabaikan: karya tanpa rating tetap muncul', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works?minRating=80&limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; rating: number | null }[] };
    // Seed punya 11 karya; kalau filter diterapkan, yang muncul cuma 1.
    expect(body.items.length).toBe(11);
    expect(body.items.some((w) => w.id === 'overgeared')).toBe(true);
    for (const item of body.items) {
      expect(item.rating).toBeNull();
    }
  });

  it('GET /api/works?sort=rating tidak mengurutkan pakai rating', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works?sort=rating&limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; rating: number | null }[] };
    for (const item of body.items) {
      expect(item.rating).toBeNull();
    }
    // Karya ber-rating tertinggi (Sunshine 80) TIDAK boleh jadi pertama
    // karena urutan rating — di publik sort=rating jatuh ke default.
    expect(body.items[0]?.id).not.toBe('sunshine-through-the-rain');
  });

  it('GET /api/persons/:id: filmografi tanpa entri rating PFL', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/persons/person-publik-rating' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      credits: { title: string; ratings: { source: string; value: number; scale: number }[] }[];
    };
    const sunshine = body.credits.find((c) => c.title === 'Sunshine Through the Rain');
    expect(sunshine).toBeDefined();
    expect(sunshine?.ratings.some((r) => r.source === 'PFL')).toBe(false);
  });
});

describe('Judul teori — mode publik (P1-6)', () => {
  it('GET /api/graph?workId= tidak memuat node teori', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/graph?workId=legendary-hero-academy-honors-student&depth=2',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      nodes: { id: string; type: string; label: string }[];
      edges: { type: string }[];
    };
    expect(body.nodes.some((n) => n.type === 'work')).toBe(true);
    expect(body.nodes.some((n) => n.type === 'theory')).toBe(false);
    expect(body.edges.some((e) => e.type === 'about')).toBe(false);
    expect(JSON.stringify(body)).not.toContain('Novel Legendary Hero');
  });

  it('GET /api/graph?universeId= tidak memuat node teori', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/graph?universeId=legendary-hero-universe&depth=2',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { nodes: { type: string }[]; edges: { type: string }[] };
    expect(body.nodes.some((n) => n.type === 'theory')).toBe(false);
    expect(body.edges.some((e) => e.type === 'about')).toBe(false);
  });

  it('GET /api/graph tanpa filter tetap tanpa teori', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/graph?limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { nodes: { type: string }[] };
    expect(body.nodes.some((n) => n.type === 'theory')).toBe(false);
  });
});

describe('Completeness — mode publik (P1-E1)', () => {
  it('accepted[] tanpa markId/note privat', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/works/overgeared/completeness' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      accepted: { code: string; markId?: string; note?: string | null }[];
    };
    expect(body.accepted.some((i) => i.code === 'cover-missing')).toBe(true);
    for (const item of body.accepted) {
      expect('markId' in item).toBe(false);
      expect('note' in item).toBe(false);
    }
    expect(JSON.stringify(body)).not.toContain('PRIVATE-NOTE-XYZ');
    expect(JSON.stringify(body)).not.toContain('mark-publik-1');
  });

  it('missing[] tanpa path storage internal (P1-11: ketiga *-file-missing)', async () => {
    // Regression test permanen dari tes injeksi audit-2 (Area E): scrub
    // publik dulu hanya mengganti cover-file-missing — portrait karakter
    // dan foto pemeran masih membocorkan path `portraits/SECRET-…`.
    const res = await app.inject({
      method: 'GET',
      url: '/api/works/damn-reincarnation/completeness',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { missing: { code: string; message: string }[] };
    const raw = JSON.stringify(body);
    // Tidak ada satu pun path rahasia di respons mana pun.
    expect(raw).not.toContain('SECRET-INTERNAL-PATH-xyz');
    expect(raw).not.toContain('portraits/');
    expect(raw).not.toContain('covers/rahasia-internal.jpg');
    const cover = body.missing.find((i) => i.code === 'cover-file-missing');
    expect(cover).toBeDefined();
    expect(cover?.message).not.toContain('covers/rahasia-internal.jpg');
    expect(cover?.message).toBe('File sampul tidak ditemukan di storage');
    const portrait = body.missing.find(
      (i) => i.code === 'character-portrait-file-missing',
    );
    expect(portrait).toBeDefined();
    expect(portrait?.message).toBe('File portrait karakter tidak ditemukan di storage');
    // Foto pemeran: Sunshine drama — cast check hanya jalan untuk
    // drama/series/movie, jadi probe-nya di karya drama, bukan manhwa.
    const castRes = await app.inject({
      method: 'GET',
      url: '/api/works/sunshine-through-the-rain/completeness',
    });
    expect(castRes.statusCode).toBe(200);
    const castBody = castRes.json() as { missing: { code: string; message: string }[] };
    const castRaw = JSON.stringify(castBody);
    expect(castRaw).not.toContain('SECRET-PROFILE-PATH-abc');
    expect(castRaw).not.toContain('portraits/');
    const photo = castBody.missing.find((i) => i.code === 'cast-photo-file-missing');
    expect(photo).toBeDefined();
    expect(photo?.message).toBe('File foto pemeran tidak ditemukan di storage');
  });
});
