import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Regresi crash /collections/watchlist-dracin (v1.8.0): detail koleksi
// dulu hanya mengembalikan {id, entityType, entityId} sedangkan web
// membaca title/mediaType -> undefined.replaceAll -> halaman blank.
// Sekarang API me-resolve entity terkait, entity hilang tetap tampil
// dengan fallback jujur + missing=true, dan list memakai itemCount
// (bukan itemsCount) sesuai yang dibaca web.
interface CollectionItemBody {
  id: string;
  entityType: string;
  entityId: string;
  title: string;
  mediaType: string | null;
  status: string | null;
  coverPath: string | null;
  portraitPath: string | null;
  missing: boolean;
}

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('collections', { seed: false });
  const { db } = await import('../db/index.js');
  const { characters, collectionItems, collections, works } = await import(
    '../db/schema.js'
  );

  const now = Date.now();
  await db.insert(works).values([
    {
      id: 'never-ending-summer',
      title: 'Never Ending Summer',
      mediaType: 'drama',
      status: 'planned',
      coverPath: 'covers/never-ending-summer.webp',
      createdAt: now,
      updatedAt: now,
    },
    {
      // Judul kosong di DB: harus jadi fallback "(tanpa judul)",
      // bukan string kosong / crash di web.
      id: 'work-tanpa-judul',
      title: '',
      mediaType: 'novel',
      status: 'reading',
      coverPath: null,
      createdAt: now,
      updatedAt: now,
    },
  ]);
  await db.insert(characters).values({
    id: 'irene',
    name: 'Irene',
    status: 'Hidup',
    portraitPath: 'portraits/irene.webp',
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(collections).values({
    id: 'watchlist-dracin',
    name: 'Watchlist dracin',
    description: 'Rencana nonton berikutnya.',
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(collectionItems).values([
    {
      id: 'item-work',
      collectionId: 'watchlist-dracin',
      entityType: 'work',
      entityId: 'never-ending-summer',
      createdAt: now,
    },
    {
      id: 'item-character',
      collectionId: 'watchlist-dracin',
      entityType: 'character',
      entityId: 'irene',
      createdAt: now + 1,
    },
    {
      id: 'item-tanpa-judul',
      collectionId: 'watchlist-dracin',
      entityType: 'work',
      entityId: 'work-tanpa-judul',
      createdAt: now + 2,
    },
    {
      // Entity sudah dihapus: tidak ada baris works dengan id ini.
      id: 'item-hilang',
      collectionId: 'watchlist-dracin',
      entityType: 'work',
      entityId: 'karya-yang-sudah-dihapus',
      createdAt: now + 3,
    },
    {
      // entityType tak dikenal sama sekali.
      id: 'item-asing',
      collectionId: 'watchlist-dracin',
      entityType: 'sesuatu_yang_asing',
      entityId: 'entah-apa',
      createdAt: now + 4,
    },
  ]);
});

afterAll(async () => {
  await app.close();
});

describe('collections: kontrak item ter-resolve (v1.8.0)', () => {
  it('list memakai itemCount sesuai yang dibaca web', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/collections' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{
      id: string;
      itemCount: number;
      itemsCount?: number;
    }>;
    const watchlist = body.find((c) => c.id === 'watchlist-dracin');
    expect(watchlist?.itemCount).toBe(5);
    expect(watchlist?.itemsCount).toBeUndefined();
  });

  it('detail me-resolve karya: title, mediaType, status, coverPath', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/collections/watchlist-dracin',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      itemCount: number;
      items: CollectionItemBody[];
    };
    expect(body.itemCount).toBe(5);
    expect(body.items).toHaveLength(5);

    const work = body.items.find((item) => item.id === 'item-work');
    expect(work).toMatchObject({
      entityType: 'work',
      entityId: 'never-ending-summer',
      title: 'Never Ending Summer',
      mediaType: 'drama',
      status: 'planned',
      coverPath: 'covers/never-ending-summer.webp',
      missing: false,
    });
  });

  it('detail me-resolve karakter: nama + portrait, mediaType null', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/collections/watchlist-dracin',
    });
    const body = res.json() as { items: CollectionItemBody[] };
    const character = body.items.find((item) => item.id === 'item-character');
    expect(character).toMatchObject({
      entityType: 'character',
      entityId: 'irene',
      title: 'Irene',
      mediaType: null,
      status: 'Hidup',
      portraitPath: 'portraits/irene.webp',
      missing: false,
    });
  });

  it('entity hilang / tipe asing / judul kosong: fallback jujur, tidak crash', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/collections/watchlist-dracin',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: CollectionItemBody[] };

    const hilang = body.items.find((item) => item.id === 'item-hilang');
    expect(hilang).toMatchObject({
      title: 'Karya (sudah dihapus)',
      mediaType: null,
      status: null,
      coverPath: null,
      missing: true,
    });

    const asing = body.items.find((item) => item.id === 'item-asing');
    expect(asing?.title).toBe('sesuatu yang asing (sudah dihapus)');
    expect(asing?.missing).toBe(true);

    const tanpaJudul = body.items.find((item) => item.id === 'item-tanpa-judul');
    expect(tanpaJudul?.title).toBe('Karya (tanpa judul)');
    expect(tanpaJudul?.missing).toBe(false);

    // Tidak ada item yang title-nya kosong/undefined — inilah yang
    // dulu membuat web crash saat membaca labelnya.
    for (const item of body.items) {
      expect(typeof item.title).toBe('string');
      expect(item.title.length).toBeGreaterThan(0);
    }
  });
});
