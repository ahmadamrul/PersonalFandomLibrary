import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

/**
 * Galeri + infobox Wiki (v1.8.0): list/detail membawa workCoverPath,
 * GET /api/wiki/:id/gallery mengagregat cover + portrait karakter
 * utama/penting + lampiran gambar (volume terpisah), lampiran
 * entityType 'person' diterima, download ?inline=1 untuk <img>.
 */

let app: FastifyInstance;

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);
const BOUNDARY = '----pfl-wiki-gallery-test-boundary';

function uploadAttachment(entityType: string, entityId: string, filename: string) {
  const payload = Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="entityType"\r\n\r\n${entityType}\r\n` +
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="entityId"\r\n\r\n${entityId}\r\n` +
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
      'utf8',
    ),
    PNG_1X1,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`, 'utf8'),
  ]);
  return app.inject({
    method: 'POST',
    url: '/api/attachments',
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload,
  });
}

beforeAll(async () => {
  app = await setupTestServer('wiki-gallery');
});

afterAll(async () => {
  await app.close();
});

describe('wiki gallery (v1.8.0)', () => {
  it('list wiki membawa workTitle + workCoverPath karya terkait', async () => {
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/works/overgeared',
      payload: { coverPath: 'covers/overgeared-test.jpg' },
    });
    expect(patch.statusCode).toBe(200);

    const res = await app.inject({ method: 'GET', url: '/api/wiki?workId=overgeared' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: { workTitle: string | null; workCoverPath: string | null }[];
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.workTitle).toBeTruthy();
    expect(body.items[0]?.workCoverPath).toBe('covers/overgeared-test.jpg');
  });

  it('GET /api/wiki/:id/gallery: infobox + cover + karakter utama + lampiran volume terpisah', async () => {
    // Karakter utama Overgeared diberi portrait.
    const chars = await app.inject({
      method: 'GET',
      url: '/api/characters?workId=overgeared&limit=100',
    });
    const charItems = (chars.json() as { items: { id: string; name: string; role?: string }[] })
      .items;
    const main = charItems.find((c) => c.role === 'main') ?? charItems[0];
    expect(main).toBeTruthy();
    const portraitPatch = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${main?.id}`,
      payload: { portraitPath: 'portraits/main-test.jpg' },
    });
    expect(portraitPatch.statusCode).toBe(200);

    expect((await uploadAttachment('work', 'overgeared', 'volume-3.png')).statusCode).toBe(201);
    expect((await uploadAttachment('work', 'overgeared', 'fanart.png')).statusCode).toBe(201);

    const list = await app.inject({ method: 'GET', url: '/api/wiki?workId=overgeared' });
    const wikiId = (list.json() as { items: { id: string }[] }).items[0]?.id;
    const res = await app.inject({ method: 'GET', url: `/api/wiki/${wikiId}/gallery` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      work: { title: string; genres: string[]; coverPath: string | null } | null;
      items: { kind: string; caption: string; path: string | null; attachmentId: string | null }[];
      volumeItems: { caption: string }[];
    };
    expect(body.work?.coverPath).toBe('covers/overgeared-test.jpg');
    expect(Array.isArray(body.work?.genres)).toBe(true);
    expect(body.items[0]?.kind).toBe('cover');
    expect(
      body.items.some(
        (item) => item.kind === 'character' && item.path === 'portraits/main-test.jpg',
      ),
    ).toBe(true);
    expect(body.items.some((item) => item.caption === 'fanart')).toBe(true);
    expect(body.volumeItems.map((item) => item.caption)).toContain('volume-3');
    expect(body.items.some((item) => item.caption === 'volume-3')).toBe(false);
  });

  it('gallery halaman tak dikenal 404; halaman tanpa karya work null', async () => {
    const missing = await app.inject({ method: 'GET', url: '/api/wiki/tidak-ada/gallery' });
    expect(missing.statusCode).toBe(404);

    const created = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { title: 'Halaman Bebas Galeri Tes', contentMarkdown: 'isi' },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    const res = await app.inject({ method: 'GET', url: `/api/wiki/${id}/gallery` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ work: null, items: [], volumeItems: [] });
  });

  it('lampiran galeri aktor (entityType person) + download inline gambar', async () => {
    const upload = await uploadAttachment('person', 'person-tes-1', 'aktor-foto.png');
    expect(upload.statusCode).toBe(201);
    const attachment = upload.json() as { id: string; entityType: string };
    expect(attachment.entityType).toBe('person');

    const inline = await app.inject({
      method: 'GET',
      url: `/api/attachments/${attachment.id}/download?inline=1`,
    });
    expect(inline.statusCode).toBe(200);
    expect(inline.headers['content-disposition']).toContain('inline');

    const download = await app.inject({
      method: 'GET',
      url: `/api/attachments/${attachment.id}/download`,
    });
    expect(download.headers['content-disposition']).toContain('attachment');
  });
});
