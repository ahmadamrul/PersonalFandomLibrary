import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Arsip chapter sync — POST /api/sync/arsip/chapter,
// GET /api/sync/arsip/chapters. Seeded DB (11 works, 11 progress
// rows), so the "creates a progress row" path first deletes one
// seeded row directly. No internet anywhere in this file.
//
// Timestamps are fixed ms-epoch values newer than the seed time, so
// last-write-wins comparisons are deterministic (T1 < T2 < T3 < T4).
const T1 = 1800000000000;
const T2 = 1800000001000;
const T3 = 1800000002000;
const T4 = 1800000003000;

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('arsip-sync', { seed: true });
});

afterAll(async () => {
  await app.close();
});

async function pushChapter(payload: Record<string, unknown>): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync/arsip/chapter',
    payload,
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

async function getProgress(workId: string): Promise<Record<string, unknown>> {
  const res = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
  expect(res.statusCode).toBe(200);
  return res.json() as Record<string, unknown>;
}

describe('POST /api/sync/arsip/chapter', () => {
  it('push by title creates a progress row when none exists (status reading)', async () => {
    // Eat Run Love is seeded with a progress row; remove it via the
    // public API (no direct DB access from this test — the db module
    // binds to DATABASE_PATH at import time, before setupTestServer
    // points it at the temp DB) so this push exercises the create path.
    const list = await app.inject({
      method: 'GET',
      url: '/api/progress?workId=eat-run-love',
    });
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: { id: string }[] }).items;
    expect(items.length).toBe(1);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/progress/${items[0]?.id ?? ''}`,
    });
    expect(deleted.statusCode).toBe(204);

    const { status, body } = await pushChapter({
      title: 'Eat Run Love',
      currentChapter: 5,
      updatedAt: T1,
    });
    expect(status).toBe(200);
    expect(body).toEqual({
      applied: true,
      workId: 'eat-run-love',
      slug: 'eat-run-love',
      title: 'Eat Run Love',
      currentChapter: 5,
      arsipComicId: null,
    });

    const progress = await getProgress('eat-run-love');
    expect(progress.currentChapter).toBe(5);
    // Work status is 'planned' (watchlist), so a fresh sync row is
    // 'reading', not 'planned'.
    expect(progress.status).toBe('reading');
    expect(progress.updatedAt).toBe(T1);

    // The creation wrote the initial history snapshot (same rule as
    // POST /api/progress).
    const history = await app.inject({
      method: 'GET',
      url: `/api/progress/${String(progress.id)}/history`,
    });
    expect(history.statusCode).toBe(200);
    const historyBody = history.json() as { total: number; items: { chapter: number }[] };
    expect(historyBody.total).toBe(1);
    expect(historyBody.items[0]?.chapter).toBe(5);
  });

  it('push by title stores the link; a later push with the same arsipComicId resolves via the link even with a wrong title', async () => {
    const first = await pushChapter({
      arsipComicId: 'arsip-damn-1',
      title: 'Damn Reincarnation',
      currentChapter: 30,
      updatedAt: T2,
    });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      applied: true,
      workId: 'damn-reincarnation',
      currentChapter: 30,
      arsipComicId: 'arsip-damn-1',
    });

    const second = await pushChapter({
      arsipComicId: 'arsip-damn-1',
      title: 'Judul Yang Salah Sekali',
      currentChapter: 31,
      updatedAt: T3,
    });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({
      applied: true,
      workId: 'damn-reincarnation',
      currentChapter: 31,
      arsipComicId: 'arsip-damn-1',
    });
    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 31,
      updatedAt: T3,
    });
  });

  it('a stale push changes nothing and creates no link', async () => {
    const stale = await pushChapter({
      arsipComicId: 'arsip-damn-1',
      currentChapter: 99,
      updatedAt: T2,
    });
    expect(stale.status).toBe(200);
    expect(stale.body).toEqual({ applied: false, reason: 'stale' });
    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 31,
      updatedAt: T3,
    });

    // A stale push for an unlinked work must not store its link:
    // Eat Run Love is at T1, so this older push is stale, and the
    // 'arsip-eat-1' id must not resolve afterwards.
    const staleUnlinked = await pushChapter({
      arsipComicId: 'arsip-eat-1',
      title: 'Eat Run Love',
      currentChapter: 99,
      updatedAt: 1799999999000,
    });
    expect(staleUnlinked.status).toBe(200);
    expect(staleUnlinked.body).toEqual({ applied: false, reason: 'stale' });
    expect(await getProgress('eat-run-love')).toMatchObject({
      currentChapter: 5,
      updatedAt: T1,
    });
    const unlinked = await pushChapter({
      arsipComicId: 'arsip-eat-1',
      title: 'Salah Total',
      currentChapter: 40,
      updatedAt: T4,
    });
    expect(unlinked.status).toBe(404);
    expect((unlinked.body as { error: { code: string } }).error.code).toBe('NO_MATCH');
  });

  it('a push with a newer timestamp but a LOWER chapter is stale (AND rule)', async () => {
    // Damn Reincarnation is at 31@T3. A push of chapter 20 with a
    // NEWER timestamp (T4) must still be stale: the AND merge rule
    // (v1.6.0) requires the chapter to be higher AND the time newer,
    // so a newer-but-lower chapter never downgrades progress.
    const res = await pushChapter({
      arsipComicId: 'arsip-damn-1',
      title: 'Damn Reincarnation',
      currentChapter: 20,
      updatedAt: T4,
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ applied: false, reason: 'stale' });
    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 31,
      updatedAt: T3,
    });
  });

  it('a push with a different comic id for an already-linked work is 409 CONFLICT', async () => {
    const res = await pushChapter({
      arsipComicId: 'arsip-damn-2',
      title: 'Damn Reincarnation',
      currentChapter: 32,
      updatedAt: T4,
    });
    expect(res.status).toBe(409);
    expect((res.body as { error: { code: string } }).error.code).toBe('CONFLICT');
    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 31,
      updatedAt: T3,
    });
  });

  it('an unknown title is 404 NO_MATCH and creates no work; bad bodies are 400', async () => {
    const unknown = await pushChapter({
      title: 'Komik Yang Tidak Ada Di Library',
      currentChapter: 1,
    });
    expect(unknown.status).toBe(404);
    expect((unknown.body as { error: { code: string } }).error.code).toBe('NO_MATCH');

    const works = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect(works.statusCode).toBe(200);
    expect((works.json() as { total: number }).total).toBe(11);

    for (const payload of [
      {},
      { currentChapter: 1 },
      { title: 'Overgeared', currentChapter: -1 },
      { title: 'Overgeared', currentChapter: 1.5 },
      { title: 'Overgeared' },
    ]) {
      const res = await pushChapter(payload);
      expect(res.status).toBe(400);
      expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('does not touch works.latestChapter (source chapter, not personal progress)', async () => {
    const work = await app.inject({ method: 'GET', url: '/api/works/damn-reincarnation' });
    expect(work.statusCode).toBe(200);
    expect((work.json() as { latestChapter: number | null }).latestChapter).toBeNull();
  });
});

describe('GET /api/sync/arsip/chapters', () => {
  it('returns pushed chapters ordered by title, with the linked comic id or null', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/sync/arsip/chapters' });
    expect(res.statusCode).toBe(200);
    const rows = res.json() as {
      workId: string;
      slug: string;
      title: string;
      arsipComicId: string | null;
      currentChapter: number | null;
      currentEpisode: number | null;
      updatedAt: number;
    }[];
    expect(rows.length).toBe(11);

    const titles = rows.map((row) => row.title);
    expect(titles).toEqual([...titles].sort());

    const damn = rows.find((row) => row.workId === 'damn-reincarnation');
    expect(damn).toMatchObject({
      slug: 'damn-reincarnation',
      title: 'Damn Reincarnation',
      arsipComicId: 'arsip-damn-1',
      currentChapter: 31,
      updatedAt: T3,
    });
    const eatRunLove = rows.find((row) => row.workId === 'eat-run-love');
    expect(eatRunLove).toMatchObject({
      title: 'Eat Run Love',
      arsipComicId: null,
      currentChapter: 5,
      updatedAt: T1,
    });
  });
});

// Public mode (PFL_MODE=public): /api/sync/* is not a public
// endpoint, so the mode guard 404s GET and POST without revealing
// they exist. Same env-before-import pattern as settings.test.ts.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-arsip-sync-public-test-'));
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

  it('404s GET and POST /api/sync/arsip/* while public reads still work', async () => {
    const works = await publicApp.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);

    const get = await publicApp.inject({
      method: 'GET',
      url: '/api/sync/arsip/chapters',
    });
    expect(get.statusCode).toBe(404);
    expect((get.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');

    const post = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/chapter',
      payload: { title: 'Overgeared', currentChapter: 1 },
    });
    expect(post.statusCode).toBe(404);
    expect((post.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
});
