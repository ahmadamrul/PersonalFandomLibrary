import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Multi-sumber rating + menu Log (v1.7.6):
// - rating personal bintang 1–5 disimpan ×20 sebagai works.rating
//   0–100, riwayatnya tertulis hanya saat nilai berubah;
// - rating eksternal otomatis (MangaDex/Jikan/AniList) di-fetch
//   lewat refresh, read-only (PATCH/DELETE manual -> 403);
// - rating manual (Netflix dll) boleh tambah/edit/hapus;
// - TMDB tanpa key -> 'unavailable', bukan error;
// - link baca (references) tambah idempoten/hapus;
// - edit karya/karakter tercatat di Activity Log dengan detail
//   field lama -> baru (menu Log).
const MANGADEX_ID = 'f9c33607-9180-4cca-9d3a-7f45756856c9';

let mangadexAverage = 8.61;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const mockFetch = vi.fn(async (input: string | URL | Request): Promise<Response> => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes('api.mangadex.org/statistics/manga/')) {
    return jsonResponse({
      result: 'ok',
      statistics: { [MANGADEX_ID]: { rating: { average: mangadexAverage } } },
    });
  }
  if (url.includes('api.jikan.moe/v4/manga/123')) {
    return jsonResponse({
      data: { title: 'Judul Uji', score: 8.5, status: 'Publishing', chapters: null },
    });
  }
  if (url.includes('graphql.anilist.co')) {
    return jsonResponse({
      data: {
        Media: {
          title: { romaji: 'Judul Uji' },
          status: 'RELEASING',
          chapters: null,
          episodes: null,
          averageScore: 92,
          coverImage: { large: null },
        },
      },
    });
  }
  return jsonResponse({ error: 'unexpected url in test' }, 404);
});

describe('ratings + log (v1.7.6)', () => {
  let app: FastifyInstance;
  let workId: string;
  let dramaId: string;

  beforeAll(async () => {
    delete process.env.TMDB_API_KEY;
    app = await setupTestServer('ratings');
    vi.stubGlobal('fetch', mockFetch);

    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Judul Uji', mediaType: 'manhwa', status: 'reading' },
    });
    expect(created.statusCode).toBe(201);
    workId = (created.json() as { id: string }).id;

    const drama = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Drama Uji', mediaType: 'drama', status: 'watching', originCountry: 'china' },
    });
    dramaId = (drama.json() as { id: string }).id;

    // Sumber tertaut lewat watchlist (jalur refresh rating otomatis).
    for (const [source, externalId] of [
      ['mangadex', MANGADEX_ID],
      ['jikan', '123'],
      ['anilist', '456'],
    ] as const) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/updates/watchlist',
        payload: { workId, source, externalId },
      });
      expect(res.statusCode).toBe(201);
    }
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  it('migrasi 0019 membuat tabel rating + kolom link_health', async () => {
    const { sqlite } = await import('../db/index.js');
    for (const table of ['work_external_ratings', 'rating_history']) {
      const row = sqlite
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
        .get(table) as { name: string } | undefined;
      expect(row?.name).toBe(table);
    }
    const applied = sqlite
      .prepare(`SELECT version FROM _migrations WHERE version = '0019_ratings_log_links.sql'`)
      .get() as { version: string } | undefined;
    expect(applied?.version).toBe('0019_ratings_log_links.sql');
    const columns = sqlite.prepare(`PRAGMA table_info(arsip_sync_proposals)`).all() as {
      name: string;
    }[];
    expect(columns.some((column) => column.name === 'link_health')).toBe(true);
  });

  it('rating personal 4 bintang tersimpan 80 (×20) + riwayat tertulis', async () => {
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { rating: 4 * 20 },
    });
    expect(patch.statusCode).toBe(200);

    const ratings = await app.inject({ method: 'GET', url: `/api/works/${workId}/ratings` });
    expect(ratings.statusCode).toBe(200);
    expect((ratings.json() as { personal: number | null }).personal).toBe(80);

    const history = await app.inject({
      method: 'GET',
      url: `/api/works/${workId}/ratings/history`,
    });
    const items = (
      history.json() as {
        items: { kind: string; oldValue: number | null; newValue: number | null; actor: string }[];
      }
    ).items;
    const personal = items.filter((item) => item.kind === 'personal');
    expect(personal).toHaveLength(1);
    expect(personal[0]).toMatchObject({ oldValue: null, newValue: 80, actor: 'pengguna' });
  });

  it('rating personal nilai sama tidak menulis riwayat baru; hapus menulis riwayat', async () => {
    await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { rating: 80 },
    });
    let history = await app.inject({ method: 'GET', url: `/api/works/${workId}/ratings/history` });
    let personal = (history.json() as { items: { kind: string }[] }).items.filter(
      (item) => item.kind === 'personal',
    );
    expect(personal).toHaveLength(1);

    await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { rating: null },
    });
    history = await app.inject({ method: 'GET', url: `/api/works/${workId}/ratings/history` });
    personal = (
      history.json() as {
        items: { kind: string; oldValue: number | null; newValue: number | null }[];
      }
    ).items.filter((item) => item.kind === 'personal');
    expect(personal).toHaveLength(2);
    expect(personal[0]).toMatchObject({ oldValue: 80, newValue: null });
  });

  it('rating manual Netflix: tambah -> edit -> hapus, semua tercatat', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/works/${dramaId}/ratings/manual`,
      payload: {
        source: 'netflix',
        value: 8.5,
        scale: 10,
        url: 'https://www.netflix.com/title/123',
      },
    });
    expect(created.statusCode).toBe(201);
    const rating = created.json() as { id: string; manual: number; value: number };
    expect(rating.manual).toBe(1);

    // Duplikat sumber+URL -> 409.
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/works/${dramaId}/ratings/manual`,
      payload: {
        source: 'netflix',
        value: 9,
        scale: 10,
        url: 'https://www.netflix.com/title/123',
      },
    });
    expect(duplicate.statusCode).toBe(409);

    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/works/${dramaId}/ratings/manual/${rating.id}`,
      payload: { value: 9 },
    });
    expect(edited.statusCode).toBe(200);
    expect((edited.json() as { value: number }).value).toBe(9);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/works/${dramaId}/ratings/manual/${rating.id}`,
    });
    expect(deleted.statusCode).toBe(200);

    const history = await app.inject({
      method: 'GET',
      url: `/api/works/${dramaId}/ratings/history`,
    });
    const items = (
      history.json() as {
        items: {
          kind: string;
          source: string | null;
          oldValue: number | null;
          newValue: number | null;
        }[];
      }
    ).items.filter((item) => item.source === 'netflix');
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ oldValue: 9, newValue: null });
  });

  it('sumber otomatis tidak boleh diketik manual (400) dan nilai > skala ditolak', async () => {
    const auto = await app.inject({
      method: 'POST',
      url: `/api/works/${dramaId}/ratings/manual`,
      payload: { source: 'tmdb', value: 8, scale: 10, url: 'https://www.themoviedb.org/tv/1' },
    });
    expect(auto.statusCode).toBe(400);

    const overScale = await app.inject({
      method: 'POST',
      url: `/api/works/${dramaId}/ratings/manual`,
      payload: { source: 'wetv', value: 11, scale: 10, url: 'https://wetv.vip/play/1' },
    });
    expect(overScale.statusCode).toBe(400);
  });

  it('refresh rating otomatis: MangaDex/Jikan/AniList terisi, TMDB no-target untuk manhwa', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/ratings/refresh`,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      results: { source: string; status: string; value?: number }[];
      external: { source: string; value: number; scale: number; manual: number }[];
    };
    const bySource = new Map(body.results.map((result) => [result.source, result]));
    expect(bySource.get('mangadex')).toMatchObject({ status: 'updated', value: 8.61 });
    expect(bySource.get('jikan')).toMatchObject({ status: 'updated', value: 8.5 });
    expect(bySource.get('anilist')).toMatchObject({ status: 'updated', value: 92 });
    expect(bySource.get('tmdb')?.status).toBe('no-target');

    const external = new Map(body.external.map((row) => [row.source, row]));
    expect(external.get('mangadex')).toMatchObject({ value: 8.61, scale: 10, manual: 0 });
    expect(external.get('anilist')).toMatchObject({ value: 92, scale: 100, manual: 0 });
  });

  it('refresh nilai sama -> unchanged, tanpa riwayat baru; nilai berubah -> riwayat', async () => {
    const before = await app.inject({
      method: 'GET',
      url: `/api/works/${workId}/ratings/history`,
    });
    const countBefore = (before.json() as { items: unknown[] }).items.length;

    const again = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/ratings/refresh`,
      payload: {},
    });
    const results = (again.json() as { results: { source: string; status: string }[] }).results;
    expect(results.find((r) => r.source === 'mangadex')?.status).toBe('unchanged');

    const afterSame = await app.inject({
      method: 'GET',
      url: `/api/works/${workId}/ratings/history`,
    });
    expect((afterSame.json() as { items: unknown[] }).items.length).toBe(countBefore);

    mangadexAverage = 8.7;
    const changed = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/ratings/refresh`,
      payload: {},
    });
    const changedResults = (changed.json() as { results: { source: string; status: string }[] })
      .results;
    expect(changedResults.find((r) => r.source === 'mangadex')?.status).toBe('updated');

    const afterChange = await app.inject({
      method: 'GET',
      url: `/api/works/${workId}/ratings/history`,
    });
    const items = (
      afterChange.json() as {
        items: {
          source: string | null;
          oldValue: number | null;
          newValue: number | null;
          actor: string;
        }[];
      }
    ).items;
    expect(items.length).toBe(countBefore + 1);
    expect(items[0]).toMatchObject({
      source: 'mangadex',
      oldValue: 8.61,
      newValue: 8.7,
      actor: 'fetch',
    });
    mangadexAverage = 8.61;
  });

  it('rating otomatis read-only: PATCH/DELETE manual -> 403', async () => {
    const ratings = await app.inject({ method: 'GET', url: `/api/works/${workId}/ratings` });
    const auto = (ratings.json() as { external: { id: string; manual: number }[] }).external.find(
      (row) => row.manual === 0,
    );
    expect(auto).toBeDefined();

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/ratings/manual/${auto?.id}`,
      payload: { value: 1 },
    });
    expect(patch.statusCode).toBe(403);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/works/${workId}/ratings/manual/${auto?.id}`,
    });
    expect(del.statusCode).toBe(403);
  });

  it('TMDB drama tanpa key -> unavailable, bukan error', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/works/${dramaId}/ratings/refresh`,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const results = (res.json() as { results: { source: string; status: string }[] }).results;
    expect(results.find((r) => r.source === 'tmdb')?.status).toBe('unavailable');
  });

  it('link baca: tambah idempoten per URL, daftar, hapus', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/references`,
      payload: { label: 'Komiku', url: 'https://komiku.org/manga/judul-uji/' },
    });
    expect(created.statusCode).toBe(201);
    const ref = created.json() as { id: string };

    const again = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/references`,
      payload: { label: 'Komiku', url: 'https://komiku.org/manga/judul-uji/' },
    });
    expect(again.statusCode).toBe(200);
    expect((again.json() as { id: string }).id).toBe(ref.id);

    const list = await app.inject({ method: 'GET', url: `/api/works/${workId}/references` });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(1);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/works/${workId}/references/${ref.id}`,
    });
    expect(deleted.statusCode).toBe(200);

    const after = await app.inject({ method: 'GET', url: `/api/works/${workId}/references` });
    expect((after.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it('edit karya tercatat di Activity Log dengan detail lama -> baru', async () => {
    await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { title: 'Judul Uji Baru' },
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/activity?entityType=work&limit=50',
    });
    expect(res.statusCode).toBe(200);
    const items = (
      res.json() as {
        items: {
          action: string;
          entityId: string | null;
          detail: {
            actor?: string;
            title?: string;
            changes?: { field: string; old: unknown; new: unknown }[];
          } | null;
        }[];
      }
    ).items;
    const edit = items.find(
      (item) =>
        item.action === 'update' &&
        item.entityId === workId &&
        item.detail?.changes?.some((change) => change.field === 'title'),
    );
    expect(edit).toBeDefined();
    expect(edit?.detail?.actor).toBe('pengguna');
    expect(edit?.detail?.title).toBe('Judul Uji Baru');
    const titleChange = edit?.detail?.changes?.find((change) => change.field === 'title');
    expect(titleChange).toMatchObject({ old: 'Judul Uji', new: 'Judul Uji Baru' });
  });

  it('edit karakter tercatat; edit tanpa perubahan tidak menulis log', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Karakter Uji', workId },
    });
    expect(created.statusCode).toBe(201);
    const characterId = (created.json() as { id: string }).id;

    await app.inject({
      method: 'PATCH',
      url: `/api/characters/${characterId}`,
      payload: { name: 'Karakter Uji 2' },
    });
    // Edit no-op: nama sama -> tidak ada entri baru.
    await app.inject({
      method: 'PATCH',
      url: `/api/characters/${characterId}`,
      payload: { name: 'Karakter Uji 2' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/activity?entityType=character&limit=50',
    });
    const items = (
      res.json() as {
        items: {
          action: string;
          entityId: string | null;
          detail: { changes?: { field: string; old: unknown; new: unknown }[] } | null;
        }[];
      }
    ).items.filter((item) => item.entityId === characterId);
    const creates = items.filter((item) => item.action === 'create');
    const updates = items.filter((item) => item.action === 'update');
    expect(creates).toHaveLength(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.detail?.changes).toContainEqual({
      field: 'name',
      old: 'Karakter Uji',
      new: 'Karakter Uji 2',
    });
  });

  it('GET /api/ratings/external mengembalikan semua rating eksternal (v1.8.0)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/ratings/external' });
    expect(res.statusCode).toBe(200);
    const items = (res.json() as { items: { workId: string; source: string }[] }).items;
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => typeof item.workId === 'string')).toBe(true);
  });
});

describe('ratings mode publik (v1.7.6)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.PFL_MODE = 'public';
    try {
      app = await setupTestServer('ratings-public');
    } finally {
      delete process.env.PFL_MODE;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET ratings + references 404 di mode publik', async () => {
    const works = await app.inject({ method: 'GET', url: '/api/works?limit=1' });
    const first = (works.json() as { items: { id: string }[] }).items[0];
    expect(first).toBeDefined();
    const ratings = await app.inject({ method: 'GET', url: `/api/works/${first?.id}/ratings` });
    expect(ratings.statusCode).toBe(404);
    const refs = await app.inject({ method: 'GET', url: `/api/works/${first?.id}/references` });
    expect(refs.statusCode).toBe(404);
    const aggregate = await app.inject({ method: 'GET', url: '/api/ratings/external' });
    expect(aggregate.statusCode).toBe(404);
    const check = await app.inject({
      method: 'POST',
      url: '/api/links/check',
      payload: { urls: ['https://example.com/'] },
    });
    expect(check.statusCode).toBe(404);
  });
});
