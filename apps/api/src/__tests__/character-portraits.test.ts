import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { CharacterPortraitEntry, PortraitDownloader } from '../lib/character-portraits.js';

// Portrait karakter (v1.7.3) — endpoint POST /api/characters/:id/portrait
// (URL + upload file) dan bulk apply sekali-pakai. Unduhan di-stub,
// jadi tidak ada test yang menyentuh internet. Seed: 30 karakter
// (leo-plove, grid, jishuka, ...).

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-portrait-test');

let app: FastifyInstance;
let bulkApplyPortraits: (
  entries: CharacterPortraitEntry[],
  download: PortraitDownloader,
) => Promise<
  { character: string; status: string; portraitPath: string | null; error: string | null }[]
>;

beforeAll(async () => {
  app = await setupTestServer('character-portraits');
  // Unduhan di-stub per URL: fail.jpg -> 404 (gagal unduh), sisanya 200 JPEG.
  vi.stubGlobal('fetch', (async (url: string) =>
    url.includes('fail.jpg')
      ? new Response('not found', { status: 404 })
      : new Response(FAKE_JPEG, {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        })) as typeof fetch);
  vi.resetModules();
  const mod = await import('../lib/character-portraits.js');
  bulkApplyPortraits = mod.bulkApplyPortraits;
});

afterAll(async () => {
  await app.close();
});

// 1x1 transparent PNG, built from bytes (no network, no fixture file).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const BOUNDARY = '----pfl-portrait-test-boundary';

function multipartBody(
  file: { fieldname: string; filename: string; mimeType: string; bytes: Buffer } | null,
): Buffer {
  const parts: Buffer[] = [];
  if (file !== null) {
    parts.push(
      Buffer.concat([
        Buffer.from(
          `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${file.fieldname}"; filename="${file.filename}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
          'utf8',
        ),
        file.bytes,
        Buffer.from('\r\n', 'utf8'),
      ]),
    );
  }
  parts.push(Buffer.from(`--${BOUNDARY}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

describe('POST /api/characters/:id/portrait (URL)', () => {
  it('downloads from an allowed portrait host and sets portraitPath', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/portrait',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://i.namu.wiki/i/leo-portrait.webp' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { portraitPath: string | null };
    expect(body.portraitPath).toMatch(/^portraits\//);
    // File yang disimpan disajikan kembali lewat /api/portraits/.
    const file = String(body.portraitPath).replace('portraits/', '');
    const served = await app.inject({ method: 'GET', url: `/api/portraits/${file}` });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toContain('image/jpeg');
  });

  it('rejects a host outside the portrait allowlist with 400 and keeps the old portrait', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/portrait',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://example.com/aneh.jpg' },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe('PORTRAIT_HOST_NOT_ALLOWED');
    // Portrait dari test sebelumnya TIDAK berubah.
    const after = await app.inject({ method: 'GET', url: '/api/characters/leo-plove' });
    const afterBody = after.json() as { portraitPath: string | null };
    expect(afterBody.portraitPath).toMatch(/^portraits\//);
  });

  it('returns 502 and keeps the old portrait when the download fails', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/leo-plove/portrait',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://i.namu.wiki/i/fail.jpg' },
    });
    expect(res.statusCode).toBe(502);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe('PORTRAIT_DOWNLOAD_FAILED');
    const after = await app.inject({ method: 'GET', url: '/api/characters/leo-plove' });
    const afterBody = after.json() as { portraitPath: string | null };
    expect(afterBody.portraitPath).toMatch(/^portraits\//);
  });

  it('returns 404 for an unknown character', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/tidak-ada/portrait',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'https://i.namu.wiki/i/x.webp' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 for an invalid URL', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/lysinas/portrait',
      headers: { 'content-type': 'application/json' },
      payload: { url: 'bukan-url' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /api/characters/:id/portrait (file upload)', () => {
  it('stores an uploaded PNG as the portrait', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/lysinas/portrait',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody({
        fieldname: 'portrait',
        filename: 'lysinas.png',
        mimeType: 'image/png',
        bytes: PNG_1X1,
      }),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { portraitPath: string | null };
    expect(body.portraitPath).toMatch(/^portraits\//);
    expect(body.portraitPath).toContain('.png');
  });

  it('rejects a non-image file with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/characters/lysinas/portrait',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody({
        fieldname: 'portrait',
        filename: 'jahat.pdf',
        mimeType: 'application/pdf',
        bytes: Buffer.from('%PDF-1.4', 'utf8'),
      }),
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('bulkApplyPortraits', () => {
  const mockDownload: PortraitDownloader = async (url) => {
    if (url.includes('fail')) return { error: 'mock download failed' };
    return { portraitPath: `portraits/mock-${url.split('/').pop()}` };
  };

  it('applies portraits, skips already-set ones, and reports not-found/failed', async () => {
    // Grid belum punya portrait -> ok.
    const first = await bulkApplyPortraits(
      [
        { character: 'Grid', work: 'Overgeared', imageUrl: 'https://i.namu.wiki/i/grid.jpg' },
        { character: 'Tidak Ada', work: 'Overgeared', imageUrl: 'https://i.namu.wiki/i/x.jpg' },
        { character: 'Jishuka', work: 'Overgeared', imageUrl: 'https://i.namu.wiki/i/fail.jpg' },
      ],
      mockDownload,
    );
    expect(first.map((r) => r.status)).toEqual(['ok', 'not-found', 'failed']);
    expect(first[0]?.portraitPath).toBe('portraits/mock-grid.jpg');
    expect(first[2]?.error).toContain('mock download failed');

    // Jalankan ulang: Grid sudah terisi -> skipped (idempotent), dan
    // portrait-nya tidak berubah.
    const second = await bulkApplyPortraits(
      [{ character: 'Grid', work: 'Overgeared', imageUrl: 'https://i.namu.wiki/i/grid.jpg' }],
      mockDownload,
    );
    expect(second[0]?.status).toBe('skipped');
    expect(second[0]?.portraitPath).toBe('portraits/mock-grid.jpg');

    // Jishuka tetap tanpa portrait setelah gagal.
    const detail = await app.inject({ method: 'GET', url: '/api/characters/jishuka' });
    expect((detail.json() as { portraitPath: string | null }).portraitPath).toBeNull();
  });
});

describe('public mode', () => {
  it('answers 404 for the portrait endpoint (guard global, bukan handler)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pfl-api-portrait-public-test-'));
    process.env.PFL_MODE = 'public';
    process.env.DATABASE_PATH = join(dir, 'test.db');
    process.env.STORAGE_ROOT = join(dir, 'storage');
    process.env.NODE_ENV = 'test';
    vi.resetModules();
    const { buildServer } = await import('../index.js');
    const publicApp = await buildServer();
    await publicApp.ready();
    try {
      const res = await publicApp.inject({
        method: 'POST',
        url: '/api/characters/leo-plove/portrait',
        headers: { 'content-type': 'application/json' },
        payload: { url: 'https://i.namu.wiki/i/x.webp' },
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await publicApp.close();
      delete process.env.PFL_MODE;
    }
  });
});
