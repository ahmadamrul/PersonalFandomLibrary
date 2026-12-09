import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchArsipCatalog,
  mapArsipSupabaseStatus,
  parseArsipChapterLabel,
} from '../lib/arsip-supabase.js';
import { setupTestServer } from './test-server.js';

// Arsip refresh (v1.6.0) — POST /api/sync/arsip/refresh,
// GET /api/sync/arsip/proposals, apply/reject. Seeded DB (11 works).
// The global fetch is mocked: the "Supabase" is a canned pair of
// PostgREST responses, so no test ever hits the live internet and no
// real service_role key exists anywhere in this file.
//
// Timestamps: the seed runs "now" (Dec 2026), so OLD is older than
// every seeded progress row and T1..T4 are newer. Seed chapters:
// Damn Reincarnation 21 (reading), Overgeared 2059 (completed),
// Legendary Hero 1302 (reading), Eat Run Love no chapter (planned).
const OLD = 1700000000000;
const T1 = 1800000001000;
const T2 = 1800000002000;

const SUPABASE_BASE = 'https://supabase.test';
const SUPABASE_COVER_HOST = 'https://somjcdkiycgcoyuizwzb.supabase.co';

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-test');

const iso = (ms: number): string => new Date(ms).toISOString();

function comicRow(args: {
  id: string;
  title: string;
  coverUrl?: string | null;
  readingStatus?: string;
  updatedAt?: number;
}): Record<string, unknown> {
  return {
    id: args.id,
    title: args.title,
    cover_url: args.coverUrl ?? null,
    reading_status: args.readingStatus ?? 'reading',
    updated_at: iso(args.updatedAt ?? T1),
  };
}

function progressRow(args: {
  comicId: string;
  chapterLabel: string;
  clientUpdatedAt: number;
}): Record<string, unknown> {
  return {
    comic_id: args.comicId,
    chapter_label: args.chapterLabel,
    client_updated_at: iso(args.clientUpdatedAt),
  };
}

// Canned catalog. Expected refresh outcome (see the first test):
// - Damn Reincarnation 32@T1 (PFL 21@seed) -> 'update' (+ cover).
// - Overgeared 2000@T1 (PFL 2059@seed) -> 'conflict' (chapter lower,
//   time newer).
// - Legendary Hero 1400@OLD (PFL 1302@seed) -> 'conflict' (chapter
//   higher, time older).
// - Eat Run Love 5@T1 (PFL no chapter) -> 'update' (+ status reading).
// - Solo Leveling 179@T1 (not in PFL) -> 'add' (+ cover).
// - Komik Aneh, label "Special" (unparseable) -> 'add', no chapter.
// - The First Frost: no progress, same status, no cover -> nothing.
// - Second "Solo Leveling" row -> failures (duplicate title).
// - Empty-title row -> failures (skipped).
const comicsFixture: Record<string, unknown>[] = [
  comicRow({
    id: 'arsip-damn',
    title: 'Damn Reincarnation',
    coverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/damn.jpg`,
  }),
  comicRow({
    id: 'arsip-overgeared',
    title: 'Overgeared',
    coverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/overgeared.jpg`,
    readingStatus: 'completed',
  }),
  comicRow({
    id: 'arsip-legendary',
    title: 'The Legendary Hero is an Academy Honors Student',
    updatedAt: OLD,
  }),
  comicRow({ id: 'arsip-eat', title: 'Eat Run Love' }),
  comicRow({
    id: 'arsip-solo',
    title: 'Solo Leveling',
    coverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/solo.jpg`,
  }),
  comicRow({ id: 'arsip-solo-dup', title: 'Solo Leveling' }),
  comicRow({ id: 'arsip-aneh', title: 'Komik Aneh', coverUrl: 'https://example.com/aneh.jpg' }),
  comicRow({
    id: 'arsip-frost',
    title: 'The First Frost',
    readingStatus: 'completed',
    updatedAt: OLD,
  }),
  comicRow({ id: 'arsip-empty', title: '' }),
];

const progressFixture: Record<string, unknown>[] = [
  progressRow({ comicId: 'arsip-damn', chapterLabel: 'Chapter 32', clientUpdatedAt: T1 }),
  progressRow({ comicId: 'arsip-overgeared', chapterLabel: '2000', clientUpdatedAt: T1 }),
  progressRow({ comicId: 'arsip-legendary', chapterLabel: '1400', clientUpdatedAt: OLD }),
  progressRow({ comicId: 'arsip-eat', chapterLabel: 'Chapter 5', clientUpdatedAt: T1 }),
  progressRow({ comicId: 'arsip-solo', chapterLabel: '179', clientUpdatedAt: T1 }),
  progressRow({ comicId: 'arsip-solo-dup', chapterLabel: '180', clientUpdatedAt: T2 }),
  progressRow({ comicId: 'arsip-aneh', chapterLabel: 'Special', clientUpdatedAt: T1 }),
];

function mockFetch(input: unknown): Promise<Response> {
  const url = String(input);
  if (url.startsWith(`${SUPABASE_BASE}/rest/v1/comics`)) {
    return Promise.resolve(
      new Response(JSON.stringify(comicsFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_BASE}/rest/v1/reading_progresses`)) {
    return Promise.resolve(
      new Response(JSON.stringify(progressFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_COVER_HOST}/storage/`)) {
    return Promise.resolve(
      new Response(FAKE_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    );
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

interface ProposalItem {
  id: string;
  arsipComicId: string;
  workId: string | null;
  title: string;
  kind: 'add' | 'update' | 'conflict';
  oldChapter: number | null;
  newChapter: number | null;
  oldCoverPath: string | null;
  newCoverUrl: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  arsipUpdatedAt: number | null;
  pflUpdatedAt: number | null;
  status: string;
  createdAt: number;
}

let app: FastifyInstance;

beforeAll(async () => {
  process.env.SUPABASE_URL = SUPABASE_BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  app = await setupTestServer('arsip-refresh', { seed: true });
  vi.stubGlobal('fetch', mockFetch);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

async function refresh(): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({ method: 'POST', url: '/api/sync/arsip/refresh' });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

async function listProposals(): Promise<ProposalItem[]> {
  const res = await app.inject({ method: 'GET', url: '/api/sync/arsip/proposals' });
  expect(res.statusCode).toBe(200);
  return (res.json() as { items: ProposalItem[] }).items;
}

async function applyProposal(
  id: string,
  side?: 'arsip' | 'pfl',
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/sync/arsip/proposals/${id}/apply`,
    payload: side === undefined ? {} : { side },
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

async function getProgress(workId: string): Promise<Record<string, unknown>> {
  const res = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
  expect(res.statusCode).toBe(200);
  return res.json() as Record<string, unknown>;
}

describe('POST /api/sync/arsip/refresh', () => {
  it('builds add/update/conflict proposals from the canned catalog', async () => {
    const { status, body } = await refresh();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      checked: 9,
      added: 2,
      updated: 2,
      conflicts: 2,
    });
    expect(body.failures).toEqual([
      { title: '', error: 'missing id or title' },
      { title: 'Solo Leveling', error: 'duplicate title in Arsip catalog — skipped' },
    ]);

    const items = await listProposals();
    expect(items.length).toBe(6);
    const titles = items.map((item) => item.title);
    expect(titles).toEqual([...titles].sort());

    const damn = items.find((item) => item.title === 'Damn Reincarnation');
    expect(damn).toMatchObject({
      kind: 'update',
      oldChapter: 21,
      newChapter: 32,
      oldCoverPath: null,
      newCoverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/damn.jpg`,
      oldStatus: 'reading',
      newStatus: null,
      arsipUpdatedAt: T1,
      status: 'pending',
    });
    expect(typeof damn?.pflUpdatedAt).toBe('number');

    expect(items.find((item) => item.title === 'Overgeared')).toMatchObject({
      kind: 'conflict',
      oldChapter: 2059,
      newChapter: 2000,
    });
    expect(items.find((item) => item.title.startsWith('The Legendary Hero'))).toMatchObject({
      kind: 'conflict',
      oldChapter: 1302,
      newChapter: 1400,
      arsipUpdatedAt: OLD,
    });
    expect(items.find((item) => item.title === 'Eat Run Love')).toMatchObject({
      kind: 'update',
      oldChapter: null,
      newChapter: 5,
      oldStatus: 'planned',
      newStatus: 'reading',
    });
    expect(items.find((item) => item.title === 'Solo Leveling')).toMatchObject({
      kind: 'add',
      workId: null,
      oldChapter: null,
      newChapter: 179,
      newStatus: 'reading',
    });
    expect(items.find((item) => item.title === 'Komik Aneh')).toMatchObject({
      kind: 'add',
      newChapter: null,
      newStatus: 'reading',
    });
    // The First Frost: same status, no chapter, no cover -> no proposal.
    expect(items.find((item) => item.title === 'The First Frost')).toBeUndefined();
  });

  it('a second refresh dedupes: still one pending proposal per comic', async () => {
    const { status, body } = await refresh();
    expect(status).toBe(200);
    expect(body).toMatchObject({ checked: 9, added: 2, updated: 2, conflicts: 2 });
    expect((await listProposals()).length).toBe(6);
  });
});

describe('POST /api/sync/arsip/proposals/:id/apply', () => {
  it('applies an update: chapter moves, cover downloads, history is written', async () => {
    const items = await listProposals();
    const damn = items.find((item) => item.title === 'Damn Reincarnation');
    expect(damn).toBeDefined();

    const { status, body } = await applyProposal(damn?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, workId: 'damn-reincarnation', kind: 'update' });

    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 32,
      updatedAt: T1,
    });
    const work = await app.inject({ method: 'GET', url: '/api/works/damn-reincarnation' });
    expect(work.statusCode).toBe(200);
    expect((work.json() as { coverPath: string | null }).coverPath ?? '').toMatch(/^covers\//);
    const progress = await getProgress('damn-reincarnation');
    const history = await app.inject({
      method: 'GET',
      url: `/api/progress/${String(progress.id)}/history`,
    });
    expect(history.statusCode).toBe(200);
    expect((history.json() as { total: number }).total).toBe(1);

    // Re-apply is a no-op, never a second write.
    const again = await applyProposal(damn?.id ?? '');
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ applied: false, error: 'not pending' });
    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 32,
      updatedAt: T1,
    });
  });

  it("applies a conflict with side 'pfl': nothing changes", async () => {
    const items = await listProposals();
    const overgeared = items.find((item) => item.title === 'Overgeared');
    expect(overgeared).toBeDefined();

    const { status, body } = await applyProposal(overgeared?.id ?? '', 'pfl');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, workId: 'overgeared', kind: 'conflict' });
    expect(await getProgress('overgeared')).toMatchObject({
      currentChapter: 2059,
      status: 'completed',
    });
  });

  it("applies a conflict with side 'arsip': the Arsip values win", async () => {
    const items = await listProposals();
    const legendary = items.find((item) => item.title.startsWith('The Legendary Hero'));
    expect(legendary).toBeDefined();

    const { status, body } = await applyProposal(legendary?.id ?? '', 'arsip');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      applied: true,
      workId: 'legendary-hero-academy-honors-student',
      kind: 'conflict',
    });
    // The user explicitly picked Arsip, so even the older timestamp
    // applies — that is the point of the manual choice.
    expect(
      await getProgress('legendary-hero-academy-honors-student'),
    ).toMatchObject({ currentChapter: 1400, updatedAt: OLD });
  });

  it('applies an add: creates the work + link + progress + cover', async () => {
    const items = await listProposals();
    const solo = items.find((item) => item.title === 'Solo Leveling');
    expect(solo).toBeDefined();

    const { status, body } = await applyProposal(solo?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, workId: 'solo-leveling', kind: 'add' });

    const work = await app.inject({ method: 'GET', url: '/api/works/solo-leveling' });
    expect(work.statusCode).toBe(200);
    expect(work.json()).toMatchObject({
      title: 'Solo Leveling',
      mediaType: 'manga',
      status: 'reading',
    });
    expect((work.json() as { coverPath: string | null }).coverPath ?? '').toMatch(/^covers\//);
    expect(await getProgress('solo-leveling')).toMatchObject({
      currentChapter: 179,
      status: 'reading',
    });

    // The link is stored, so the pull endpoint now reports it.
    const chapters = await app.inject({ method: 'GET', url: '/api/sync/arsip/chapters' });
    expect(chapters.statusCode).toBe(200);
    const rows = chapters.json() as { workId: string; arsipComicId: string | null }[];
    expect(rows.find((row) => row.workId === 'solo-leveling')).toMatchObject({
      arsipComicId: 'arsip-solo',
    });

    const works = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect((works.json() as { total: number }).total).toBe(12);
  });

  it('applies an add even when the cover download fails (coverError, no cover)', async () => {
    const items = await listProposals();
    const aneh = items.find((item) => item.title === 'Komik Aneh');
    expect(aneh).toBeDefined();

    const { status, body } = await applyProposal(aneh?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, kind: 'add' });
    expect(typeof body.coverError).toBe('string');

    const workId = String(body.workId);
    const work = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
    expect(work.statusCode).toBe(200);
    expect(work.json()).toMatchObject({ title: 'Komik Aneh', coverPath: null });
  });

  it('unknown proposal ids are 404', async () => {
    const applied = await applyProposal('no-such-proposal');
    expect(applied.status).toBe(404);
    expect((applied.body as { error: { code: string } }).error.code).toBe('NOT_FOUND');

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/no-such-proposal/reject',
    });
    expect(rejected.statusCode).toBe(404);
    expect((rejected.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
});

describe('POST /api/sync/arsip/proposals/:id/reject', () => {
  it('rejects a pending proposal; re-reject is a no-op', async () => {
    const items = await listProposals();
    const eat = items.find((item) => item.title === 'Eat Run Love');
    expect(eat).toBeDefined();

    const res = await app.inject({
      method: 'POST',
      url: `/api/sync/arsip/proposals/${eat?.id ?? ''}/reject`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ rejected: true, proposalId: eat?.id ?? '' });

    const again = await app.inject({
      method: 'POST',
      url: `/api/sync/arsip/proposals/${eat?.id ?? ''}/reject`,
    });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ rejected: false, error: 'not pending' });

    // A rejected proposal is gone from the pending list; applying it
    // afterwards is also a no-op.
    expect((await listProposals()).find((item) => item.title === 'Eat Run Love')).toBeUndefined();
    const applied = await applyProposal(eat?.id ?? '');
    expect(applied.status).toBe(200);
    expect(applied.body).toEqual({ applied: false, error: 'not pending' });
  });
});

describe('Arsip Supabase lib (direct unit tests, injected fetch)', () => {
  // The lib reads its config at import time, and this file imports it
  // statically (before beforeAll sets the env) — so fetchArsipCatalog
  // tests re-import it fresh after the env is set, the same
  // resetModules pattern the server builders use.
  async function freshFetchArsipCatalog(): Promise<typeof fetchArsipCatalog> {
    vi.resetModules();
    const mod = await import('../lib/arsip-supabase.js');
    return mod.fetchArsipCatalog;
  }
  it('parses chapter labels: "Chapter 21" -> 21, "489.5" -> 489, "Special" -> null', () => {
    expect(parseArsipChapterLabel('Chapter 21')).toBe(21);
    expect(parseArsipChapterLabel('489.5')).toBe(489);
    expect(parseArsipChapterLabel('Chapter 0')).toBe(0);
    expect(parseArsipChapterLabel('Special')).toBeNull();
    expect(parseArsipChapterLabel('')).toBeNull();
    expect(parseArsipChapterLabel(null)).toBeNull();
    expect(parseArsipChapterLabel(12)).toBe(12);
    expect(parseArsipChapterLabel(-1)).toBeNull();
  });

  it('maps Arsip reading_status values to PFL statuses', () => {
    expect(mapArsipSupabaseStatus('wantToRead')).toBe('planned');
    expect(mapArsipSupabaseStatus('reading')).toBe('reading');
    expect(mapArsipSupabaseStatus('completed')).toBe('completed');
    expect(mapArsipSupabaseStatus('dropped')).toBe('dropped');
    expect(mapArsipSupabaseStatus('nonsense')).toBeNull();
    expect(mapArsipSupabaseStatus(null)).toBeNull();
  });

  it('fetchArsipCatalog parses comics + newest progress per comic', async () => {
    const fetchImpl = (async (input: unknown) => {
      const url = String(input);
      if (url.includes('/rest/v1/comics')) {
        return new Response(JSON.stringify(comicsFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/rest/v1/reading_progresses')) {
        return new Response(JSON.stringify(progressFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const freshFetch = await freshFetchArsipCatalog();
    const { comics, skipped } = await freshFetch(fetchImpl);
    // 9 rows minus the empty-title row = 8 comics; the duplicate
    // title stays in the catalog (dedupe happens at refresh time).
    expect(comics.length).toBe(8);
    expect(skipped).toEqual([{ title: '', reason: 'missing id or title' }]);

    const damn = comics.find((comic) => comic.arsipComicId === 'arsip-damn');
    expect(damn).toMatchObject({ title: 'Damn Reincarnation', chapter: 32, updatedAt: T1 });
    const aneh = comics.find((comic) => comic.arsipComicId === 'arsip-aneh');
    expect(aneh).toMatchObject({ title: 'Komik Aneh', chapter: null, updatedAt: T1 });
    const frost = comics.find((comic) => comic.arsipComicId === 'arsip-frost');
    expect(frost).toMatchObject({ title: 'The First Frost', chapter: null, updatedAt: OLD });
  });

  it('fetchArsipCatalog throws UPSTREAM_ERROR when Supabase answers non-OK', async () => {
    const fetchImpl = (async () =>
      new Response('nope', { status: 500 })) as typeof fetch;
    const freshFetch = await freshFetchArsipCatalog();
    await expect(freshFetch(fetchImpl)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
  });
});

// No Supabase config at all: the refresh answers 503 and nothing
// else breaks. Same env-before-import pattern as the public-mode
// builder in arsip-sync.test.ts.
async function buildUnconfiguredApp(): Promise<FastifyInstance> {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.PFL_MODE;
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-arsip-refresh-noconfig-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const unconfiguredApp = await buildServer();
  await unconfiguredApp.ready();
  return unconfiguredApp;
}

describe('without Supabase config', () => {
  let unconfiguredApp: FastifyInstance;

  beforeAll(async () => {
    unconfiguredApp = await buildUnconfiguredApp();
  });

  afterAll(async () => {
    await unconfiguredApp.close();
    process.env.SUPABASE_URL = SUPABASE_BASE;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  });

  it('POST /api/sync/arsip/refresh answers 503 ARSIP_NOT_CONFIGURED', async () => {
    const res = await unconfiguredApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/refresh',
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: {
        code: 'ARSIP_NOT_CONFIGURED',
        message: 'Arsip Supabase belum dikonfigurasi',
      },
    });
  });
});

// Public mode (PFL_MODE=public): /api/sync/* is not a public
// endpoint, so the mode guard 404s the new routes too.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-arsip-refresh-public-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const publicApp = await buildServer();
  await publicApp.ready();
  return publicApp;
}

describe('public mode (PFL_MODE=public)', () => {
  let publicApp: FastifyInstance;

  beforeAll(async () => {
    publicApp = await buildPublicApp();
  });

  afterAll(async () => {
    await publicApp.close();
    delete process.env.PFL_MODE;
  });

  it('404s the refresh + proposal routes while public reads still work', async () => {
    const works = await publicApp.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);

    const refresh = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/refresh',
    });
    expect(refresh.statusCode).toBe(404);
    expect((refresh.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');

    const proposals = await publicApp.inject({
      method: 'GET',
      url: '/api/sync/arsip/proposals',
    });
    expect(proposals.statusCode).toBe(404);

    const apply = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/x/apply',
      payload: {},
    });
    expect(apply.statusCode).toBe(404);

    const reject = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/x/reject',
    });
    expect(reject.statusCode).toBe(404);
  });
});
