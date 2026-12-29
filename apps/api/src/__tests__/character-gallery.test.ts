import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Galeri karakter dari UI (P1-5, audit-2): sebelum ini tidak ada
// endpoint tambah/hapus `character_gallery_images` — 390 baris live
// hanya bisa diubah lewat script/DB — dan tombol "Unggah Foto
// Galeri" menulis ke `attachments` yang TIDAK dihitung gate.
// Endpoint baru di sini menulis ke tabel yang dihitung gate, jadi
// foto dari UI langsung menambah hitungan gate (dibuktikan lewat
// laporan completeness: `character-gallery-short` hilang sesudah
// 3 foto, muncul lagi sesudah satu dihapus).

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-gallery-test');

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('character-gallery');
  // Unduhan di-stub: fail.jpg -> 404, sisanya 200 JPEG.
  vi.stubGlobal('fetch', (async (url: string) =>
    url.includes('fail.jpg')
      ? new Response('not found', { status: 404 })
      : new Response(FAKE_JPEG, {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        })) as typeof fetch);
});

afterAll(async () => {
  await app.close();
});

// 1x1 transparent PNG, built from bytes (no network, no fixture file).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const BOUNDARY = '----pfl-gallery-test-boundary';

function multipartFile(
  fieldname: string,
  filename: string,
  mimeType: string,
  bytes: Buffer,
): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${fieldname}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf8',
    ),
    bytes,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`, 'utf8'),
  ]);
}

interface GalleryRow {
  id: string;
  characterId: string;
  imagePath: string;
  sourceUrl: string | null;
  sourceImageUrl: string | null;
  caption: string | null;
  sortOrder: number;
}

function storagePath(relative: string): string {
  return join(process.env.STORAGE_ROOT as string, relative);
}

async function addGalleryPhotoByUpload(characterId: string): Promise<GalleryRow> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/characters/${characterId}/gallery`,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload: multipartFile('image', 'galeri.png', 'image/png', PNG_1X1),
  });
  expect(res.statusCode).toBe(201);
  return res.json() as GalleryRow;
}

async function galleryCodes(workId: string): Promise<string[]> {
  const res = await app.inject({ method: 'GET', url: `/api/works/${workId}/completeness` });
  expect(res.statusCode).toBe(200);
  const body = res.json() as { missing: { code: string }[] };
  return body.missing.map((issue) => issue.code);
}

describe('GET /api/characters/:id/gallery', () => {
  it('mengembalikan daftar foto galeri karakter', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters/leo-plove/gallery' });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json())).toBe(true);
  });

  it('404 bila karakter tidak ada', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters/nope/gallery' });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/characters/:id/gallery', () => {
  it('upload file menyimpan ke portraits/ dan file ada di disk', async () => {
    const row = await addGalleryPhotoByUpload('leo-plove');
    expect(row.characterId).toBe('leo-plove');
    expect(row.imagePath).toMatch(/^portraits\/[0-9a-f-]+\-galeri\.png$/);
    expect(existsSync(storagePath(row.imagePath))).toBe(true);
    const list = (await app.inject({
      method: 'GET',
      url: '/api/characters/leo-plove/gallery',
    })).json() as GalleryRow[];
    expect(list.some((item) => item.id === row.id)).toBe(true);
  });

  it('URL dari host allowlist diunduh dan sourceImageUrl tercatat', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/gallery',
      headers: { 'content-type': 'application/json' },
      payload: {
        url: 'https://i.namu.wiki/i/leo-galeri.webp',
        sourceUrl: 'https://namu.wiki/w/Leo',
        caption: 'Still resmi',
      },
    });
    expect(res.statusCode).toBe(201);
    const row = res.json() as GalleryRow;
    expect(row.imagePath).toMatch(/^portraits\//);
    expect(row.sourceImageUrl).toBe('https://i.namu.wiki/i/leo-galeri.webp');
    expect(row.sourceUrl).toBe('https://namu.wiki/w/Leo');
    expect(row.caption).toBe('Still resmi');
    expect(existsSync(storagePath(row.imagePath))).toBe(true);
  });

  it('host di luar allowlist ditolak 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/gallery',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://example.com/foto.jpg' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('file bukan gambar ditolak 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/gallery',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartFile('image', 'catatan.txt', 'text/plain', Buffer.from('halo')),
    });
    expect(res.statusCode).toBe(400);
  });

  it('karakter tidak ada -> 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/nope/gallery',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://i.namu.wiki/i/x.webp' },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('galeri dari UI dihitung gate (P1-5)', () => {
  it('tambah 3 foto -> character-gallery-short hilang; hapus 1 -> muncul lagi', async () => {
    const work = (await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Karya Galeri Gate', mediaType: 'novel', status: 'planned' },
    })).json() as { id: string };
    const character = (await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Karakter Galeri Gate', workId: work.id },
    })).json() as { id: string };
    const appearance = await app.inject({
      method: 'POST',
      url: `/api/characters/${character.id}/appearances`,
      payload: { workId: work.id, role: 'main' },
    });
    expect(appearance.statusCode).toBe(201);

    expect(await galleryCodes(work.id)).toContain('character-gallery-short');
    const rows = [];
    for (let i = 0; i < 3; i++) {
      rows.push(await addGalleryPhotoByUpload(character.id));
    }
    expect(await galleryCodes(work.id)).not.toContain('character-gallery-short');

    // Hapus satu foto: baris + file ikut hilang, gate kembali gagal.
    const removed = rows[0] as GalleryRow;
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/characters/${character.id}/gallery/${removed.id}`,
    });
    expect(del.statusCode).toBe(204);
    expect(existsSync(storagePath(removed.imagePath))).toBe(false);
    const list = (await app.inject({
      method: 'GET',
      url: `/api/characters/${character.id}/gallery`,
    })).json() as GalleryRow[];
    expect(list.some((item) => item.id === removed.id)).toBe(false);
    expect(await galleryCodes(work.id)).toContain('character-gallery-short');
  });

  it('hapus foto yang bukan milik karakter -> 404, file karakter lain aman', async () => {
    const row = await addGalleryPhotoByUpload('leo-plove');
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/characters/grid/gallery/${row.id}`,
    });
    expect(res.statusCode).toBe(404);
    expect(existsSync(storagePath(row.imagePath))).toBe(true);
  });
});

describe('GET /api/characters/:id — firstGalleryImagePath (v1.8.17)', () => {
  async function createTestCharacter(name: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name, description: 'karakter tes still' },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  }

  it('detail membawa still pertama galeri; tanpa galeri -> null', async () => {
    const withGallery = await createTestCharacter('Tes Still');
    const first = await addGalleryPhotoByUpload(withGallery);
    const second = await addGalleryPhotoByUpload(withGallery);

    const res = await app.inject({ method: 'GET', url: `/api/characters/${withGallery}` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      firstGalleryImagePath: string | null;
      gallery: { imagePath: string }[];
    };
    // Still pertama = foto yang diunggah pertama (urut sort_order).
    expect(body.firstGalleryImagePath).toBe(first.imagePath);
    expect(body.gallery).toHaveLength(2);
    expect(body.gallery[0]?.imagePath).toBe(first.imagePath);
    expect(body.gallery[1]?.imagePath).toBe(second.imagePath);

    const noGallery = await createTestCharacter('Tes Tanpa Still');
    const empty = await app.inject({ method: 'GET', url: `/api/characters/${noGallery}` });
    expect(empty.statusCode).toBe(200);
    expect((empty.json() as { firstGalleryImagePath: string | null }).firstGalleryImagePath).toBeNull();
  });
});

describe('GET /api/characters — firstGalleryImagePath di list (sinkron Wiki)', () => {
  async function createTestCharacter(name: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name, description: 'karakter tes still list' },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  }

  it('list membawa still pertama untuk karakter ber-galeri, null bila tanpa galeri', async () => {
    const withGallery = await createTestCharacter('Tes List Still');
    const first = await addGalleryPhotoByUpload(withGallery);
    await addGalleryPhotoByUpload(withGallery);
    const noGallery = await createTestCharacter('Tes List Tanpa Still');

    const res = await app.inject({ method: 'GET', url: '/api/characters?limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: { id: string; firstGalleryImagePath: string | null }[];
    };
    const withRow = body.items.find((item) => item.id === withGallery);
    expect(withRow).toBeDefined();
    expect(withRow?.firstGalleryImagePath).toBe(first.imagePath);
    const withoutRow = body.items.find((item) => item.id === noGallery);
    expect(withoutRow).toBeDefined();
    expect(withoutRow?.firstGalleryImagePath).toBeNull();
  });
});
