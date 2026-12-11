import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkLinkHealth, classifyLinkStatus } from '../lib/link-health.js';
import { setupTestServer } from './test-server.js';

// Kesehatan link (v1.7.6): link mati hanya untuk kegagalan JELAS
// (404/410/5xx/DNS/timeout); 403/bot-check = 'unknown' (tidak bisa
// dicek), BUKAN mati — situs ber-Cloudflare seperti Komiku/MangaDex
// bisa menjawab 403 padahal link-nya hidup.
describe('klasifikasi kesehatan link', () => {
  it('2xx/3xx hidup, 404/410/5xx mati, 401/403/429 tidak bisa dicek', () => {
    expect(classifyLinkStatus(200).status).toBe('alive');
    expect(classifyLinkStatus(301).status).toBe('alive');
    expect(classifyLinkStatus(404)).toEqual({ status: 'dead', reason: 'HTTP 404' });
    expect(classifyLinkStatus(410).status).toBe('dead');
    expect(classifyLinkStatus(500).status).toBe('dead');
    expect(classifyLinkStatus(503).status).toBe('dead');
    expect(classifyLinkStatus(403).status).toBe('unknown');
    expect(classifyLinkStatus(401).status).toBe('unknown');
    expect(classifyLinkStatus(429).status).toBe('unknown');
  });

  it('HEAD 200 -> hidup; HEAD 404 -> mati', async () => {
    const alive = await checkLinkHealth(
      'https://example.com/a',
      vi.fn(async () => new Response(null, { status: 200 })),
    );
    expect(alive.status).toBe('alive');

    const dead = await checkLinkHealth(
      'https://example.com/b',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    expect(dead).toEqual({ status: 'dead', reason: 'HTTP 404' });
  });

  it('HEAD 403 lalu GET 403 (bot-check) -> tidak bisa dicek, bukan mati', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 }));
    const health = await checkLinkHealth('https://komiku.org/manga/x/', fetchImpl);
    expect(health.status).toBe('unknown');
    expect(fetchImpl).toHaveBeenCalledTimes(2); // HEAD lalu GET
  });

  it('HEAD 405 (tidak didukung) lalu GET 200 -> hidup', async () => {
    const fetchImpl = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) =>
        new Response(null, { status: init?.method === 'HEAD' ? 405 : 200 }),
    );
    const health = await checkLinkHealth('https://example.com/c', fetchImpl);
    expect(health.status).toBe('alive');
  });

  it('DNS gagal -> mati; timeout -> mati', async () => {
    const dnsError = Object.assign(new Error('getaddrinfo ENOTFOUND example.invalid'), {
      code: 'ENOTFOUND',
    });
    const dns = await checkLinkHealth(
      'https://example.invalid/',
      vi.fn(async () => {
        throw dnsError;
      }),
    );
    expect(dns.status).toBe('dead');
    expect(dns.reason).toContain('DNS');

    const timeout = await checkLinkHealth(
      'https://example.com/slow',
      vi.fn(async () => {
        throw new Error('The operation was aborted');
      }),
    );
    expect(timeout).toEqual({ status: 'dead', reason: 'timeout' });
  });

  it('URL tidak valid -> mati; skema non-http -> tidak bisa dicek', async () => {
    expect((await checkLinkHealth('bukan-url')).status).toBe('dead');
    expect((await checkLinkHealth('ftp://example.com/file')).status).toBe('unknown');
  });
});

// Resolve link watchlist + link Arsip + kesehatan link (v1.7.6):
// karya yang cocok dan sudah tertaut Arsip membawa link baca
// Arsip-nya di hasil resolve, lengkap dengan kesehatan tiap link.
const MANGADEX_ID = 'a1b2c3d4-1234-4abc-8def-0123456789ab';
const ARSIP_COMIC_ID = 'arsip-comic-1';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const mockFetch = vi.fn(async (input: string | URL | Request): Promise<Response> => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes(`api.mangadex.org/manga/${MANGADEX_ID}`)) {
    return jsonResponse({
      data: {
        attributes: { title: { en: 'Judul Resolve' }, status: 'ongoing', lastChapter: '100' },
        relationships: [],
      },
    });
  }
  if (url.includes('/rest/v1/comics')) {
    return jsonResponse([
      { source_url: 'https://komiku.org/manga/judul-resolve/', source_name: 'Komiku' },
    ]);
  }
  if (url.includes('/rest/v1/comic_sources')) {
    return jsonResponse([
      { name: 'MangaDex', url: `https://mangadex.org/title/${MANGADEX_ID}`, deleted_at: null },
      { name: 'Situs Mati', url: 'https://situs-mati.example/judul', deleted_at: null },
    ]);
  }
  if (url.includes('situs-mati.example')) {
    return new Response(null, { status: 404 });
  }
  // Cek kesehatan link lain (HEAD/GET): hidup.
  return new Response(null, { status: 200 });
});

describe('resolve + link Arsip + kesehatan link (v1.7.6)', () => {
  let app: FastifyInstance;
  let workId: string;

  beforeAll(async () => {
    process.env.SUPABASE_URL = 'https://arsip-test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
    try {
      app = await setupTestServer('link-health');
    } finally {
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
    vi.stubGlobal('fetch', mockFetch);

    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Judul Resolve', mediaType: 'manhwa', status: 'reading' },
    });
    expect(created.statusCode).toBe(201);
    workId = (created.json() as { id: string }).id;

    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.arsipSyncLinks).values({
      id: 'link-1',
      arsipComicId: ARSIP_COMIC_ID,
      workId,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  it('POST /api/links/check mengklasifikasikan tiap URL', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/links/check',
      payload: { urls: ['https://example.com/hidup', 'https://situs-mati.example/judul'] },
    });
    expect(res.statusCode).toBe(200);
    const results = (res.json() as { results: { url: string; status: string; reason: string }[] })
      .results;
    expect(results[0]).toMatchObject({ status: 'alive' });
    expect(results[1]).toMatchObject({ status: 'dead', reason: 'HTTP 404' });
  });

  it('resolve membawa link Arsip karya yang cocok + kesehatan link', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/resolve',
      payload: { sourceUrl: `https://mangadex.org/title/${MANGADEX_ID}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      match: { workId: string } | null;
      arsipLinks: { label: string; url: string }[] | null;
      linkHealth: Record<string, { status: string; reason: string }> | null;
    };
    expect(body.match?.workId).toBe(workId);
    expect(body.arsipLinks).toEqual([
      { label: 'Komiku', url: 'https://komiku.org/manga/judul-resolve/' },
      { label: 'MangaDex', url: `https://mangadex.org/title/${MANGADEX_ID}` },
      { label: 'Situs Mati', url: 'https://situs-mati.example/judul' },
    ]);
    expect(body.linkHealth?.[`https://mangadex.org/title/${MANGADEX_ID}`]?.status).toBe('alive');
    expect(body.linkHealth?.['https://situs-mati.example/judul']).toEqual({
      status: 'dead',
      reason: 'HTTP 404',
    });
  });
});
