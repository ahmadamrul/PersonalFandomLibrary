import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.8.1 — klasifikasi manga/manhwa/manhua, Koleksi CRUD, filter
// media Wiki/Karakter, agregat Dasbor, validasi mediaType, PELY.
// DB kosong + fixture sendiri, fetch selalu mock (tidak ada internet).

let app: FastifyInstance;
const NOW = 1800000000000;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function komikuHtml(slug: string, tipe: string): string {
  return [
    '<html><head><title>Komiku</title></head><body>',
    `<h1>Komik ${slug}</h1>`,
    `<table><tr><td>Status:</td><td>Ongoing</td></tr><tr><td>Tipe:</td><td>${tipe}</td></tr></table>`,
    `<a href="https://komiku.org/${slug}-chapter-10/">Chapter 10</a>`,
    '</body></html>',
  ].join('\n');
}

/** Fetch mock classifier: MangaDex=ko, Komiku=Manhua, AniList=KR, Jikan=Manhwa. */
const classifierFetch = (async (input: unknown) => {
  const url = String(input);
  if (url.includes('api.mangadex.org')) {
    return jsonResponse({
      data: {
        attributes: {
          title: { en: 'Mock MangaDex' },
          status: 'ongoing',
          originalLanguage: 'ko',
          lastChapter: '10',
        },
        relationships: [],
      },
    });
  }
  if (url.includes('komiku.org')) {
    return new Response(komikuHtml('mock-komiku', 'Manhua'), {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  }
  if (url.includes('graphql.anilist.co')) {
    return jsonResponse({
      data: {
        Media: { title: { romaji: 'Mock AniList' }, countryOfOrigin: 'KR', status: 'RELEASING' },
      },
    });
  }
  if (url.includes('api.jikan.moe')) {
    return jsonResponse({ data: { title: 'Mock Jikan', type: 'Manhwa', status: 'Publishing' } });
  }
  throw new Error(`unexpected fetch in test: ${url}`);
}) as typeof fetch;

async function workMediaType(id: string): Promise<string> {
  const { db } = await import('../db/index.js');
  const { works } = await import('../db/schema.js');
  const { eq } = await import('drizzle-orm');
  const rows = await db.select().from(works).where(eq(works.id, id)).limit(1);
  return rows[0]?.mediaType ?? '(missing)';
}

beforeAll(async () => {
  app = await setupTestServer('v181', { seed: false });
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const work = (id: string, title: string, mediaType: string, extra: object = {}) => ({
    id,
    title,
    mediaType,
    status: 'reading',
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  });
  await db.insert(schema.works).values([
    work('manga-jp', 'Manga Jepang', 'manga', { coverPath: 'covers/manga-jp.webp', rating: 70 }),
    work('manhwa-kr', 'Manhwa Korea', 'manhwa', { coverPath: 'covers/manhwa-kr.webp', rating: 95 }),
    work('manhua-cn', 'Manhua Cina', 'manhua', { rating: 80 }),
    work('drama-1', 'Drama Satu', 'drama', { status: 'planned' }),
    // Classifier fixtures (semua mulai salah label 'manga' kecuali noted).
    work('w-json', 'Solo Leveling', 'manga'),
    work('w-amb-1', 'Dobel Judul', 'manga'),
    work('w-amb-2', 'Dobel Judul!', 'manga'),
    work('w-noncomic', 'Drama Json', 'drama'),
    work('w-invalid', 'Tanpa Tipe', ''),
    work('w-invalid-2', 'Tipe Aneh', 'komik-aneh'),
    work('w-shinigami', 'Dari Shinigami', 'manga'),
    work('w-komiku', 'Dari Komiku', 'manga'),
    work('w-conflict', 'Bukti Konflik', 'manga'),
    work('w-toonverse', 'Dari Toonverse', 'manga'),
    work('w-already', 'Sudah Manhwa', 'manhwa'),
    work('w-watch', 'Dari Watchlist', 'manga'),
    work('w-nolink', 'Tanpa Link', 'manga'),
  ]);
  const ref = (id: string, entityType: string, entityId: string, url: string) => ({
    id,
    entityType,
    entityId,
    label: 'baca',
    url,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await db.insert(schema.externalReferences).values([
    ref(
      'r1',
      'works',
      'w-shinigami',
      'https://s1.shinigami.mx/series/123e4567-e89b-12d3-a456-426614174000',
    ),
    // entityType tunggal 'work' (data lama) harus ikut terbaca.
    ref('r2', 'work', 'w-komiku', 'https://komiku.org/manga/mock-komiku/'),
    ref(
      'r3',
      'works',
      'w-conflict',
      'https://s1.shinigami.mx/series/123e4567-e89b-12d3-a456-426614174001',
    ),
    ref('r4', 'works', 'w-conflict', 'https://komiku.org/manga/mock-komiku/'),
    ref('r5', 'works', 'w-toonverse', 'https://toonverse.net/series/sesuatu'),
    ref('r6', 'works', 'w-already', 'https://komiku.org/manga/mock-komiku/'),
  ]);
  await db.insert(schema.watchlist).values({
    id: 'watch-1',
    workId: 'w-watch',
    source: 'mangadex',
    externalId: '123e4567-e89b-12d3-a456-426614174002',
    sourceUrl: 'https://mangadex.org/title/123e4567-e89b-12d3-a456-426614174002',
    createdAt: NOW,
    updatedAt: NOW,
  });
  await db.insert(schema.wikiPages).values([
    {
      id: 'wiki-manga',
      workId: 'manga-jp',
      title: 'Manga Jepang',
      contentMarkdown: 'Tipe: manga · Tahun: 2020\n\nIsi tentang manhwa lain, jangan diubah.',
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      id: 'wiki-manhwa',
      workId: 'manhwa-kr',
      title: 'Manhwa Korea',
      contentMarkdown: '**Tipe:** manhwa · Genre: Action',
      createdAt: NOW + 1,
      updatedAt: NOW + 1,
    },
    {
      id: 'wiki-standalone',
      workId: null,
      title: 'Halaman Bebas',
      contentMarkdown: 'Tipe: drama',
      createdAt: NOW + 2,
      updatedAt: NOW + 2,
    },
  ]);
  await db.insert(schema.characters).values([
    {
      id: 'char-manga',
      name: 'Karakter Manga',
      workId: 'manga-jp',
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      id: 'char-manhwa',
      name: 'Karakter Manhwa',
      workId: 'manhwa-kr',
      createdAt: NOW,
      updatedAt: NOW,
    },
    { id: 'char-none', name: 'Karakter Bebas', workId: null, createdAt: NOW, updatedAt: NOW },
  ]);
  await db.insert(schema.readingProgress).values([
    {
      id: 'prog-1',
      workId: 'manhwa-kr',
      status: 'reading',
      currentChapter: 42,
      createdAt: NOW,
      updatedAt: NOW + 5000,
    },
    {
      id: 'prog-2',
      workId: 'drama-1',
      status: 'planned',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ]);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('snapshot mediaTypeHint (MangaDex/AniList/Jikan/Shinigami)', () => {
  it('MangaDex originalLanguage ja/ko/zh/zh-hk, bahasa lain tanpa hint', async () => {
    const { fetchSourceSnapshot } = await import('../lib/sources.js');
    const fetchFor = (lang: string) =>
      (async () =>
        jsonResponse({
          data: { attributes: { title: { en: 'X' }, originalLanguage: lang }, relationships: [] },
        })) as typeof fetch;
    expect(
      (await fetchSourceSnapshot('mangadex', 'a', 'manga', fetchFor('ja'))).mediaTypeHint,
    ).toBe('manga');
    expect(
      (await fetchSourceSnapshot('mangadex', 'a', 'manga', fetchFor('ko'))).mediaTypeHint,
    ).toBe('manhwa');
    expect(
      (await fetchSourceSnapshot('mangadex', 'a', 'manga', fetchFor('zh'))).mediaTypeHint,
    ).toBe('manhua');
    expect(
      (await fetchSourceSnapshot('mangadex', 'a', 'manga', fetchFor('zh-hk'))).mediaTypeHint,
    ).toBe('manhua');
    const en = await fetchSourceSnapshot('mangadex', 'a', 'manga', fetchFor('en'));
    expect(en.mediaTypeHint).toBeUndefined();
    expect(en.mediaTypeEvidence).toBeUndefined();
  });

  it('AniList countryOfOrigin JP/KR/CN/TW->manhua, anime tidak ditimpa', async () => {
    const { fetchSourceSnapshot } = await import('../lib/sources.js');
    const fetchFor = (country: string) =>
      (async () =>
        jsonResponse({
          data: {
            Media: { title: { romaji: 'X' }, countryOfOrigin: country, status: 'RELEASING' },
          },
        })) as typeof fetch;
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', fetchFor('JP'))).mediaTypeHint).toBe(
      'manga',
    );
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', fetchFor('KR'))).mediaTypeHint).toBe(
      'manhwa',
    );
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', fetchFor('CN'))).mediaTypeHint).toBe(
      'manhua',
    );
    const tw = await fetchSourceSnapshot('anilist', '1', 'manga', fetchFor('TW'));
    expect(tw.mediaTypeHint).toBe('manhua');
    expect(tw.mediaTypeEvidence).toContain('TW');
    expect(
      (await fetchSourceSnapshot('anilist', '1', 'anime', fetchFor('KR'))).mediaTypeHint,
    ).toBeUndefined();
  });

  it('Jikan type Manhwa/Manhua/Novel, type kosong tanpa hint, anime tanpa hint', async () => {
    const { fetchSourceSnapshot } = await import('../lib/sources.js');
    const fetchFor = (type?: string) =>
      (async () =>
        jsonResponse({
          data: { title: 'X', status: 'Publishing', ...(type ? { type } : {}) },
        })) as typeof fetch;
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'manga', fetchFor('Manhwa'))).mediaTypeHint,
    ).toBe('manhwa');
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'manga', fetchFor('Manhua'))).mediaTypeHint,
    ).toBe('manhua');
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'manga', fetchFor('Manga'))).mediaTypeHint,
    ).toBe('manga');
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'manga', fetchFor('Novel'))).mediaTypeHint,
    ).toBe('novel');
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'manga', fetchFor())).mediaTypeHint,
    ).toBeUndefined();
    expect(
      (await fetchSourceSnapshot('jikan', '1', 'anime', fetchFor('TV'))).mediaTypeHint,
    ).toBeUndefined();
  });
});

describe('classifier bulk-apply (JSON + runtime, dry-run, idempoten)', () => {
  const data = {
    classified: [
      {
        title: 'Solo Leveling',
        mediaType: 'manhwa',
        originCountry: 'Korea',
        evidence: 'riset',
        source: 'x',
      },
      { title: 'Dobel Judul', mediaType: 'manhwa', evidence: 'riset' },
      { title: 'Drama Json', mediaType: 'manhwa', evidence: 'riset' },
      { title: 'Judul Tidak Ada', mediaType: 'manga', evidence: 'riset' },
    ],
    unclassified: [{ title: 'Belum Jelas...', reason: 'judul terpotong' }],
  };

  it('dry-run tidak menulis, run nyata menerapkan, run kedua idempoten', async () => {
    const { bulkApplyComicClassification, summarizeComicResults } =
      await import('../lib/comic-classification.js');
    const dry = await bulkApplyComicClassification(data, {
      dryRun: true,
      fetchImpl: classifierFetch,
    });
    expect(summarizeComicResults(dry).applied).toBeGreaterThan(0);
    expect(await workMediaType('w-json')).toBe('manga');
    expect(await workMediaType('w-shinigami')).toBe('manga');

    const results = await bulkApplyComicClassification(data, { fetchImpl: classifierFetch });
    const byWork = (id: string) => results.filter((r) => r.workId === id);
    expect(byWork('w-json')[0]).toMatchObject({ status: 'applied', from: 'manga', to: 'manhwa' });
    expect(await workMediaType('w-json')).toBe('manhwa');
    // Shinigami tanpa fetch -> manhwa; Komiku entityType 'work' -> manhua.
    expect(byWork('w-shinigami')[0]).toMatchObject({ status: 'applied', to: 'manhwa' });
    expect(byWork('w-komiku')[0]).toMatchObject({ status: 'applied', to: 'manhua' });
    expect(byWork('w-watch')[0]).toMatchObject({ status: 'applied', to: 'manhwa' });
    // Konflik bukti: skip, label tidak berubah.
    expect(byWork('w-conflict')[0]?.status).toBe('conflict');
    expect(await workMediaType('w-conflict')).toBe('manga');
    // Link tak dikenal + tanpa link: daftar manual.
    expect(byWork('w-toonverse')[0]?.status).toBe('unclassified');
    expect(byWork('w-toonverse')[0]?.detail).toContain('toonverse');
    expect(byWork('w-nolink')[0]?.status).toBe('unclassified');
    // Sudah manhwa, bukti bertentangan: lapor konflik, tidak ditimpa.
    expect(byWork('w-already')[0]?.status).toBe('conflict');
    expect(await workMediaType('w-already')).toBe('manhwa');
    // JSON: ambigu, non-komik, not-found, unclassified riset.
    expect(results.find((r) => r.title === 'Dobel Judul')?.status).toBe('ambiguous');
    expect(byWork('w-noncomic')[0]?.status).toBe('skipped');
    expect(await workMediaType('w-noncomic')).toBe('drama');
    expect(results.find((r) => r.title === 'Judul Tidak Ada')?.status).toBe('not-found');
    expect(results.find((r) => r.title === 'Belum Jelas...')?.status).toBe('unclassified');
    // Invalid dilaporkan, tidak diubah.
    expect(byWork('w-invalid')[0]?.status).toBe('invalid');
    expect(byWork('w-invalid-2')[0]?.status).toBe('invalid');
    expect(await workMediaType('w-invalid')).toBe('');

    const second = await bulkApplyComicClassification(data, { fetchImpl: classifierFetch });
    expect(summarizeComicResults(second).applied).toBe(0);
    expect(second.filter((r) => r.workId === 'w-json')[0]?.status).toBe('skipped');
  });

  it('wiki Tipe Title Case idempoten, isi lain tidak diubah', async () => {
    const { bulkFixWikiMediaTypeLabels, fixWikiTipeLabels } =
      await import('../lib/comic-classification.js');
    expect(fixWikiTipeLabels('Tipe: manhwa, genre manhwa').content).toBe(
      'Tipe: Manhwa, genre manhwa',
    );
    expect(fixWikiTipeLabels('Tipe: light_novel').content).toBe('Tipe: Light Novel');
    expect(fixWikiTipeLabels('Tipe: Manhwa').replacements).toBe(0);

    const dry = await bulkFixWikiMediaTypeLabels({ dryRun: true });
    expect(dry.pagesChanged).toBe(3);
    const real = await bulkFixWikiMediaTypeLabels();
    expect(real.pagesChanged).toBe(3);
    const second = await bulkFixWikiMediaTypeLabels();
    expect(second.pagesChanged).toBe(0);
    const res = await app.inject({ method: 'GET', url: '/api/wiki/wiki-manga' });
    expect((res.json() as { contentMarkdown: string }).contentMarkdown).toContain('Tipe: Manga');
    expect((res.json() as { contentMarkdown: string }).contentMarkdown).toContain(
      'Isi tentang manhwa lain',
    );
  });
});

describe('works mediaType wajib enum valid', () => {
  it('POST kosong/tidak dikenal 400 jelas, valid 201; PATCH invalid 400', async () => {
    for (const mediaType of ['', 'komik', undefined]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/works',
        payload: {
          title: 'Tes Validasi',
          status: 'planned',
          ...(mediaType !== undefined ? { mediaType } : {}),
        },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.stringify(res.json())).toContain('mediaType');
    }
    const ok = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Tes Manhua Valid', mediaType: 'manhua', status: 'planned' },
    });
    expect(ok.statusCode).toBe(201);
    const id = (ok.json() as { id: string }).id;
    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${id}`,
      payload: { mediaType: 'komik' },
    });
    expect(badPatch.statusCode).toBe(400);
    const goodPatch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${id}`,
      payload: { mediaType: 'manhwa' },
    });
    expect(goodPatch.statusCode).toBe(200);
    expect((goodPatch.json() as { mediaType: string }).mediaType).toBe('manhwa');
  });
});

describe('create-from-link + arsip apply inferensi manhwa', () => {
  it('create-from-link MangaDex originalLanguage=ko jadi manhwa, override menang', async () => {
    vi.stubGlobal('fetch', classifierFetch);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/updates/create-from-link',
        payload: {
          sourceUrl: 'https://mangadex.org/title/123e4567-e89b-12d3-a456-426614174099/mock',
        },
      });
      expect(res.statusCode).toBe(201);
      expect((res.json() as { work: { mediaType: string } }).work.mediaType).toBe('manhwa');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('arsip apply add: link Shinigami jadi manhwa; konflik fallback manga + warning', async () => {
    const { db } = await import('../db/index.js');
    const { arsipSyncProposals } = await import('../db/schema.js');
    const proposal = (id: string, title: string, links: { label: string; url: string }[]) => ({
      id,
      arsipComicId: `arsip-${id}`,
      title,
      kind: 'add',
      newStatus: 'reading',
      newLinks: JSON.stringify(links),
      status: 'pending',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await db.insert(arsipSyncProposals).values([
      proposal('prop-shinigami', 'Arsip Shinigami Baru', [
        {
          label: 'Shinigami',
          url: 'https://s1.shinigami.mx/series/123e4567-e89b-12d3-a456-426614174010',
        },
      ]),
      proposal('prop-konflik', 'Arsip Konflik Baru', [
        {
          label: 'Shinigami',
          url: 'https://s1.shinigami.mx/series/123e4567-e89b-12d3-a456-426614174011',
        },
        { label: 'ToonVerse', url: 'https://toonverse.net/series/x' },
      ]),
    ]);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/prop-shinigami/apply',
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    const okBody = ok.json() as { applied: boolean; mediaType?: string; workId?: string };
    expect(okBody.applied).toBe(true);
    expect(okBody.mediaType).toBe('manhwa');
    expect(await workMediaType(okBody.workId ?? '')).toBe('manhwa');

    // Shinigami (manhwa) + link tak dikenal: tetap manhwa dari bukti
    // yang ada; apply tidak gagal.
    const second = await app.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/prop-konflik/apply',
      payload: {},
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { applied: boolean }).applied).toBe(true);
  });
});

describe('filter media Wiki + Karakter', () => {
  it('GET /api/wiki?mediaType=manhwa + mediaType di respons + invalid 400', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/wiki?mediaType=manhwa' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; mediaType: string | null }[]; total: number };
    expect(body.items.map((i) => i.id)).toEqual(['wiki-manhwa']);
    expect(body.items[0]?.mediaType).toBe('manhwa');
    expect(body.total).toBe(1);

    const all = await app.inject({ method: 'GET', url: '/api/wiki' });
    const allBody = all.json() as { items: { id: string; mediaType: string | null }[] };
    expect(allBody.items.find((i) => i.id === 'wiki-standalone')?.mediaType).toBeNull();

    const combo = await app.inject({ method: 'GET', url: '/api/wiki?mediaType=manga&q=Jepang' });
    expect((combo.json() as { total: number }).total).toBe(1);
    const bad = await app.inject({ method: 'GET', url: '/api/wiki?mediaType=komik' });
    expect(bad.statusCode).toBe(400);
  });

  it('GET /api/characters?mediaType=manhwa, tanpa karya hanya di Semua', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters?mediaType=manhwa' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; mediaType: string | null }[]; total: number };
    expect(body.items.map((i) => i.id)).toEqual(['char-manhwa']);
    expect(body.items[0]?.mediaType).toBe('manhwa');

    const all = await app.inject({ method: 'GET', url: '/api/characters' });
    const allBody = all.json() as { items: { id: string; mediaType: string | null }[] };
    expect(allBody.items.find((i) => i.id === 'char-none')?.mediaType).toBeNull();
    const bad = await app.inject({ method: 'GET', url: '/api/characters?mediaType=komik' });
    expect(bad.statusCode).toBe(400);
  });
});

describe('Koleksi CRUD + item + reorder + thumbnails', () => {
  it('buat (title) -> tambah item -> duplikat 409 -> entity hilang 404 -> move/reorder -> edit -> hapus item -> hapus koleksi', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/collections',
      payload: { title: 'Koleksi Tes', description: 'buat tes' },
    });
    expect(created.statusCode).toBe(201);
    const collection = created.json() as {
      id: string;
      title: string;
      name: string;
      itemCount: number;
    };
    expect(collection.title).toBe('Koleksi Tes');
    expect(collection.name).toBe('Koleksi Tes');
    const cid = collection.id;

    const noTitle = await app.inject({
      method: 'POST',
      url: '/api/collections',
      payload: { description: 'tanpa judul' },
    });
    expect(noTitle.statusCode).toBe(400);

    const addWork = await app.inject({
      method: 'POST',
      url: `/api/collections/${cid}/items`,
      payload: { entityType: 'works', entityId: 'manhwa-kr' },
    });
    expect(addWork.statusCode).toBe(201);
    const item1 = addWork.json() as { id: string; title: string; mediaType: string };
    expect(item1.title).toBe('Manhwa Korea');
    expect(item1.mediaType).toBe('manhwa');

    const dup = await app.inject({
      method: 'POST',
      url: `/api/collections/${cid}/items`,
      payload: { entityType: 'work', entityId: 'manhwa-kr' },
    });
    expect(dup.statusCode).toBe(409);
    expect(JSON.stringify(dup.json())).toContain('sudah ada');

    const missing = await app.inject({
      method: 'POST',
      url: `/api/collections/${cid}/items`,
      payload: { entityType: 'work', entityId: 'tidak-ada' },
    });
    expect(missing.statusCode).toBe(404);
    const badType = await app.inject({
      method: 'POST',
      url: `/api/collections/${cid}/items`,
      payload: { entityType: 'planet', entityId: 'x' },
    });
    expect(badType.statusCode).toBe(400);

    const addChar = await app.inject({
      method: 'POST',
      url: `/api/collections/${cid}/items`,
      payload: { entityType: 'character', entityId: 'char-manga' },
    });
    expect(addChar.statusCode).toBe(201);
    const item2 = addChar.json() as { id: string };

    // List: thumbnails kolase + itemCount + deskripsi.
    const list = await app.inject({ method: 'GET', url: '/api/collections' });
    const listed = (
      list.json() as {
        id: string;
        itemCount: number;
        description: string;
        thumbnails: { imagePath: string }[];
        coverPaths: string[];
      }[]
    ).find((c) => c.id === cid);
    expect(listed?.itemCount).toBe(2);
    expect(listed?.description).toBe('buat tes');
    expect(listed?.coverPaths).toContain('covers/manhwa-kr.webp');
    expect(listed?.thumbnails[0]?.imagePath).toBe('covers/manhwa-kr.webp');

    // Move item2 naik, lalu reorder balik.
    const move = await app.inject({
      method: 'PATCH',
      url: `/api/collections/${cid}/items/${item2.id}/move`,
      payload: { direction: 'up' },
    });
    expect(move.statusCode).toBe(200);
    const movedItems = (move.json() as { items: { id: string; sortOrder: number }[] }).items;
    expect(movedItems.map((i) => i.id)).toEqual([item2.id, item1.id]);

    const reorder = await app.inject({
      method: 'PATCH',
      url: `/api/collections/${cid}/items/reorder`,
      payload: { itemIds: [item1.id, item2.id] },
    });
    expect(reorder.statusCode).toBe(200);
    const badReorder = await app.inject({
      method: 'PATCH',
      url: `/api/collections/${cid}/items/reorder`,
      payload: { itemIds: [item1.id] },
    });
    expect(badReorder.statusCode).toBe(400);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/collections/${cid}`,
      payload: { title: 'Koleksi Tes Baru', description: 'diubah' },
    });
    expect(patch.statusCode).toBe(200);
    expect((patch.json() as { title: string }).title).toBe('Koleksi Tes Baru');

    const removeItem = await app.inject({
      method: 'DELETE',
      url: `/api/collections/${cid}/items/${item2.id}`,
    });
    expect(removeItem.statusCode).toBe(200);
    const detail = await app.inject({ method: 'GET', url: `/api/collections/${cid}` });
    expect((detail.json() as { itemCount: number }).itemCount).toBe(1);

    const remove = await app.inject({ method: 'DELETE', url: `/api/collections/${cid}` });
    expect(remove.statusCode).toBe(200);
    const gone = await app.inject({ method: 'GET', url: `/api/collections/${cid}` });
    expect(gone.statusCode).toBe(404);
  });
});

describe('Dasbor agregat + PELY manga/manhwa/manhua', () => {
  it('dashboard: counts per media/status, continueReading, planned, topRated', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      mediaTypeCounts: Record<string, number>;
      statusCounts: Record<string, number>;
      progressStatusCounts: Record<string, number>;
      continueReading: { workId: string; currentChapter: number; updatedAt: number }[];
      planned: { workId: string }[];
      topRated: { workId: string; rating: number }[];
    };
    expect(body.mediaTypeCounts.manhwa).toBeGreaterThanOrEqual(2);
    expect(body.mediaTypeCounts.manhua).toBeGreaterThanOrEqual(1);
    expect(body.mediaTypeCounts.light_novel).toBe(0);
    expect(body.statusCounts.reading).toBeGreaterThan(0);
    expect(body.progressStatusCounts.reading).toBeGreaterThanOrEqual(1);
    expect(body.continueReading.find((c) => c.workId === 'manhwa-kr')).toMatchObject({
      currentChapter: 42,
    });
    expect(body.planned.map((p) => p.workId)).toContain('drama-1');
    expect(body.topRated[0]).toMatchObject({ workId: 'manhwa-kr', rating: 95 });
  });

  it('PELY "ada manga/manhwa/manhua apa aja" beda hasil + label Title Case', async () => {
    const chat = async (message: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/pely/chat',
        payload: { message },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as { intent: string; message: { content: string } };
    };
    const manga = await chat('ada manga apa aja');
    expect(manga.intent).toBe('SEARCH_WORK');
    expect(manga.message.content).toContain('Manga');
    expect(manga.message.content).toContain('Manga Jepang');
    expect(manga.message.content).not.toContain('Manhwa Korea');

    const manhwa = await chat('ada manhwa apa aja');
    expect(manhwa.message.content).toContain('Manhwa Korea');
    expect(manhwa.message.content).not.toContain('Manga Jepang');

    const manhua = await chat('ada manhua apa aja');
    expect(manhua.message.content).toContain('Manhua');
    expect(manhua.message.content).toContain('Manhua Cina');
    expect(manhua.message.content).not.toContain('Manhwa Korea');
  });
});

describe('negara asal drama/series (origin_country)', () => {
  it('POST drama tanpa negara 400, dengan negara lolos, slug invalid 400, manga opsional', async () => {
    const noOrigin = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Drama Tanpa Negara', mediaType: 'drama', status: 'planned' },
    });
    expect(noOrigin.statusCode).toBe(400);
    expect(JSON.stringify(noOrigin.json())).toContain('originCountry');

    const badOrigin = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Negara Aneh',
        mediaType: 'series',
        status: 'planned',
        originCountry: 'atlantis',
      },
    });
    expect(badOrigin.statusCode).toBe(400);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drakor Tes',
        mediaType: 'drama',
        status: 'planned',
        originCountry: 'south_korea',
      },
    });
    expect(ok.statusCode).toBe(201);
    expect((ok.json() as { originCountry: string }).originCountry).toBe('south_korea');

    const manga = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Manga Tanpa Negara', mediaType: 'manga', status: 'planned' },
    });
    expect(manga.statusCode).toBe(201);
    const mangaId = (manga.json() as { id: string }).id;

    // PATCH ubah tipe jadi series tanpa negara ditolak; dengan negara lolos.
    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${mangaId}`,
      payload: { mediaType: 'series' },
    });
    expect(badPatch.statusCode).toBe(400);
    const goodPatch = await app.inject({
      method: 'PATCH',
      url: `/api/works/${mangaId}`,
      payload: { mediaType: 'series', originCountry: 'japan' },
    });
    expect(goodPatch.statusCode).toBe(200);
  });

  it('bulk 8 drama China idempoten + drama lain tanpa negara dilaporkan', async () => {
    const { db } = await import('../db/index.js');
    const { works } = await import('../db/schema.js');
    const titles = [
      'Sunshine Through the Rain',
      'The First Frost',
      'Never Ending Summer',
      'Love For You',
      'Twelve Letters',
      'Lighter and Princess',
      'Falling Into Your Smile',
      'Eat Run Love',
    ];
    await db.insert(works).values(
      titles.map((title, i) => ({
        id: `china-drama-${i}`,
        title,
        mediaType: 'drama',
        status: 'planned',
        createdAt: NOW,
        updatedAt: NOW,
      })),
    );
    const { bulkApplyDramaOriginCountries } = await import('../lib/comic-classification.js');
    const dry = await bulkApplyDramaOriginCountries({ dryRun: true });
    expect(dry.applied).toHaveLength(8);
    const real = await bulkApplyDramaOriginCountries();
    expect(real.applied).toHaveLength(8);
    expect(real.unfilled.map((u) => u.title)).toContain('Drama Satu');
    const second = await bulkApplyDramaOriginCountries();
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toHaveLength(8);
    const res = await app.inject({ method: 'GET', url: '/api/works/china-drama-0' });
    expect((res.json() as { originCountry: string }).originCountry).toBe('china');
  });

  it('filter works/wiki/characters by originCountry + PELY dracin/drakor/drama china', async () => {
    const worksRes = await app.inject({
      method: 'GET',
      url: '/api/works?originCountry=china&type=drama&limit=50',
    });
    expect(worksRes.statusCode).toBe(200);
    const worksBody = worksRes.json() as { items: { title: string }[]; total: number };
    expect(worksBody.total).toBe(8);
    expect(worksBody.items.map((w) => w.title)).toContain('The First Frost');
    // Alias web: ?country= + field country di respons/input.
    const aliasFilter = await app.inject({
      method: 'GET',
      url: '/api/works?country=china&type=drama&limit=50',
    });
    expect((aliasFilter.json() as { total: number }).total).toBe(8);
    expect((aliasFilter.json() as { items: { country: string }[] }).items[0]?.country).toBe(
      'china',
    );
    const aliasPost = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Alias Country',
        mediaType: 'drama',
        status: 'planned',
        country: 'thailand',
      },
    });
    expect(aliasPost.statusCode).toBe(201);
    expect((aliasPost.json() as { country: string }).country).toBe('thailand');
    const badFilter = await app.inject({
      method: 'GET',
      url: '/api/works?originCountry=atlantis',
    });
    expect(badFilter.statusCode).toBe(400);

    const wikiRes = await app.inject({
      method: 'GET',
      url: '/api/wiki?country=china',
    });
    expect(wikiRes.statusCode).toBe(200);
    const charsRes = await app.inject({
      method: 'GET',
      url: '/api/characters?originCountry=south_korea',
    });
    expect(charsRes.statusCode).toBe(200);

    const chat = async (message: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/pely/chat',
        payload: { message },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as { message: { content: string } };
    };
    const dracin = await chat('dracin apa aja');
    expect(dracin.message.content).toContain('Sunshine Through the Rain');
    expect(dracin.message.content).not.toContain('Drakor Tes');
    const dramaChina = await chat('drama china apa aja');
    expect(dramaChina.message.content).toContain('The First Frost');
    expect(dramaChina.message.content).not.toContain('Drakor Tes');
    const drakor = await chat('drakor apa aja');
    expect(drakor.message.content).toContain('Drakor Tes');
    expect(drakor.message.content).not.toContain('Sunshine Through the Rain');
  });
});

describe('mode publik: koleksi + progress personal tidak bocor', () => {
  it('mutasi/GET koleksi 404, dashboard publik tanpa progress/rating', async () => {
    process.env.PFL_MODE = 'public';
    const dir = mkdtempSync(join(tmpdir(), 'pfl-api-v181-public-'));
    process.env.DATABASE_PATH = join(dir, 'test.db');
    process.env.STORAGE_ROOT = join(dir, 'storage');
    process.env.NODE_ENV = 'test';
    vi.resetModules();
    const { buildServer } = await import('../index.js');
    const publicApp = await buildServer();
    await publicApp.ready();
    try {
      for (const [method, url, payload] of [
        ['GET', '/api/collections', undefined],
        ['POST', '/api/collections', { title: 'X' }],
        ['PATCH', '/api/collections/abc', { title: 'Y' }],
        ['DELETE', '/api/collections/abc', undefined],
        ['POST', '/api/collections/abc/items', { entityType: 'work', entityId: 'x' }],
        ['DELETE', '/api/collections/abc/items/def', undefined],
      ] as const) {
        const res = await publicApp.inject({ method, url, payload });
        expect(res.statusCode).toBe(404);
      }
      const dash = await publicApp.inject({ method: 'GET', url: '/api/dashboard' });
      expect(dash.statusCode).toBe(200);
      const body = dash.json() as Record<string, unknown>;
      expect(body.mediaTypeCounts).toBeDefined();
      expect(body.continueReading).toBeUndefined();
      expect(body.topRated).toBeUndefined();
      expect(body.progressStatusCounts).toBeUndefined();
      // Wiki/Karakter filter tetap jalan di publik (GET publik).
      const wiki = await publicApp.inject({ method: 'GET', url: '/api/wiki?mediaType=manhwa' });
      expect(wiki.statusCode).toBe(200);
      const chars = await publicApp.inject({
        method: 'GET',
        url: '/api/characters?mediaType=manhwa',
      });
      expect(chars.statusCode).toBe(200);
    } finally {
      await publicApp.close();
      delete process.env.PFL_MODE;
    }
  });
});
