import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fetchSourceSnapshot, SourceError } from '../lib/sources.js';
import {
  canonicalFilmographyTitle,
  matchWork,
  matchWorkExactFilmography,
  normalizeTitle,
  parseSourceUrl,
} from '../lib/resolve.js';
import { setupTestServer } from './test-server.js';

// "Pembaruan" v1 — watchlist + proposals. The global fetch is mocked
// (same pattern as import.test.ts): no test ever hits the live
// internet — Jikan is not reachable from this VM. The mock answers
// MangaDex + MangaDex cover downloads; Jikan / AniList mapping is
// covered by direct fetchSourceSnapshot unit tests with an injected
// fetch impl at the bottom of this file.

let app: FastifyInstance;

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-test');

interface WatchlistItem {
  id: string;
  workId: string;
  workTitle: string;
  source: string;
  externalId: string;
  sourceUrl: string | null;
  createdAt: number;
}

interface ProposalItem {
  id: string;
  workId: string;
  workTitle: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  source: string;
  sourceUrl: string | null;
  status: string;
  isEnding: boolean;
  detectedAt: number;
}

// Komiku title-page fixture, mimicking the structure observed live
// 9 Dec 2026 (fairy-tail): info table with a Status row, a
// "Daftar Chapter" table newest first, chapter links
// /<slug>-chapter-<n>/, and the same bulk date 25/08/2020 on every
// row (dates are untrustworthy and are never parsed). `heading` is
// the "Komik <Judul>" page heading when present.
function komikuHtml(args: {
  slug: string;
  statusRow: string;
  chapters: number[];
  heading?: string;
}): string {
  const rows = args.chapters
    .map(
      (n) =>
        `<tr><td><a href="https://komiku.org/${args.slug}-chapter-${n}/">Chapter ${n}</a></td><td>25/08/2020</td></tr>`,
    )
    .join('\n');
  return [
    '<html><head><title>Komiku</title></head><body>',
    args.heading ?? '',
    `<table class="inftable">${args.statusRow}</table>`,
    '<h2>Daftar Chapter</h2>',
    '<table><tr><th>Chapter</th><th>Tanggal Rilis</th></tr>',
    rows,
    '</table></body></html>',
  ].join('\n');
}

// Fairy Tail title page with a "Komik Fairy Tail" heading, a Tipe
// row, Status End, and a decimal chapter (489.5).
function komikuFairyTailHtml(): string {
  return komikuHtml({
    slug: 'fairy-tail',
    statusRow: '<tr><td>Status:</td><td>End</td></tr><tr><td>Tipe:</td><td>Manga</td></tr>',
    chapters: [545, 544, 489.5, 489, 1],
    heading: '<h1>Komik Fairy Tail</h1>',
  });
}

// Solo Leveling title page: Tipe Manga, Status Ongoing.
function komikuSoloLevelingHtml(): string {
  return komikuHtml({
    slug: 'solo-leveling',
    statusRow: '<tr><td>Status:</td><td>Ongoing</td></tr><tr><td>Tipe:</td><td>Manga</td></tr>',
    chapters: [10, 9],
    heading: '<h1>Komik Solo Leveling</h1>',
  });
}

function mockJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

// Mutable knobs the mock fetch reads.
let mangadexStatus = 'completed';
let mangadexLastChapter: string | null = '250';
let mangadexCover = false;
let mangadexThrowFor: string | null = null;
let coverDownloadFails = false;

function mockFetch(input: unknown): Promise<Response> {
  const url = String(input);
  if (url.startsWith('https://api.mangadex.org/manga/')) {
    if (mangadexThrowFor !== null && url.includes(mangadexThrowFor)) {
      return Promise.reject(new Error('mangadex down'));
    }
    const id = url.split('/manga/')[1]?.split('?')[0] ?? '';
    const relationships = mangadexCover
      ? [{ id: 'cover-1', type: 'cover_art', attributes: { fileName: 'cover.jpg' } }]
      : [];
    return Promise.resolve(
      new Response(
        JSON.stringify({
          data: {
            id,
            attributes: { status: mangadexStatus, lastChapter: mangadexLastChapter },
            relationships,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
  }
  if (url.startsWith('https://uploads.mangadex.org/covers/')) {
    if (coverDownloadFails) {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }
    return Promise.resolve(
      new Response(FAKE_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    );
  }
  if (url.startsWith('https://api.shinigami.io/v1/manga/detail/')) {
    const id = url.split('/manga/detail/')[1] ?? '';
    if (id === '6db525c6-ef1e-4292-b169-dc4b6ade7484') {
      // Gukbap fixture, live 9 Dec 2026.
      return Promise.resolve(
        mockJsonResponse({
          retcode: 0,
          data: {
            manga_id: id,
            title: 'Surviving On The Northern Front With Gukbap',
            status: 1,
            latest_chapter_number: 6,
            total_chapters: 6,
            cover_image_url:
              'https://cdn.shinigami.gg/thumbnail/cover/banner_1796223061895_6qyr9j.jpg',
          },
        }),
      );
    }
    return Promise.resolve(new Response('upstream error', { status: 500 }));
  }
  if (url.startsWith('https://cdn.shinigami.gg/')) {
    return Promise.resolve(
      new Response(FAKE_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    );
  }
  if (url.startsWith('https://api.jikan.moe/v4/manga/1')) {
    return Promise.resolve(
      mockJsonResponse({
        data: {
          mal_id: 1,
          title: 'Berserk',
          status: 'Finished',
          chapters: 100,
          images: { jpg: { large_image_url: 'https://cdn.myanimelist.net/images/manga/1/1.jpg' } },
        },
      }),
    );
  }
  if (url.startsWith('https://komiku.org/manga/')) {
    if (url.includes('/blocked-manga/')) {
      // Cloudflare block, as seen from this VM (HTTP 403).
      return Promise.resolve(new Response('Attention Required!', { status: 403 }));
    }
    if (url.includes('/fairy-tail/')) {
      return Promise.resolve(
        new Response(komikuFairyTailHtml(), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    }
    if (url.includes('/solo-leveling/')) {
      return Promise.resolve(
        new Response(komikuSoloLevelingHtml(), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    }
    return Promise.resolve(new Response('not found', { status: 404 }));
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

beforeAll(async () => {
  app = await setupTestServer('updates');
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  mangadexStatus = 'completed';
  mangadexLastChapter = '250';
  mangadexCover = false;
  mangadexThrowFor = null;
  coverDownloadFails = false;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

async function createWork(
  title: string,
  mediaType = 'manhwa',
  status = 'reading',
): Promise<{ id: string; title: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/works',
    payload: { title, mediaType, status },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json() as { id: string; title: string };
  return { id: body.id, title: body.title };
}

async function addWatch(
  workId: string,
  source = 'mangadex',
  externalId = 'ok-manga',
): Promise<WatchlistItem> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/updates/watchlist',
    payload: { workId, source, externalId },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as WatchlistItem;
}

async function getProposals(status?: string): Promise<ProposalItem[]> {
  const query = status === undefined ? '' : `?status=${status}`;
  const res = await app.inject({ method: 'GET', url: `/api/updates/proposals${query}` });
  expect(res.statusCode).toBe(200);
  return (res.json() as { items: ProposalItem[] }).items;
}

async function check(
  workId?: string,
): Promise<{ checked: number; proposalsCreated: number; failures: unknown[] }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/updates/check',
    payload: workId === undefined ? {} : { workId },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    checked: number;
    proposalsCreated: number;
    failures: unknown[];
  };
}

describe('watchlist CRUD', () => {
  it('creates, lists, rejects a duplicate (409), and deletes', async () => {
    const work = await createWork('Watchlist Test Work');
    const created = await addWatch(work.id, 'mangadex', 'watch-1');
    expect(created.workId).toBe(work.id);
    expect(created.workTitle).toBe('Watchlist Test Work');
    expect(created.source).toBe('mangadex');
    expect(created.externalId).toBe('watch-1');

    const list = await app.inject({ method: 'GET', url: '/api/updates/watchlist' });
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: WatchlistItem[] }).items;
    expect(items.some((entry) => entry.id === created.id)).toBe(true);

    // Same (work, source) twice → 409; a different source is fine.
    const dup = await app.inject({
      method: 'POST',
      url: '/api/updates/watchlist',
      payload: { workId: work.id, source: 'mangadex', externalId: 'watch-2' },
    });
    expect(dup.statusCode).toBe(409);
    expect((dup.json() as { error: { code: string } }).error.code).toBe('CONFLICT');

    const otherSource = await app.inject({
      method: 'POST',
      url: '/api/updates/watchlist',
      payload: { workId: work.id, source: 'jikan', externalId: '123' },
    });
    expect(otherSource.statusCode).toBe(201);

    const gone = await app.inject({
      method: 'DELETE',
      url: `/api/updates/watchlist/${created.id}`,
    });
    expect(gone.statusCode).toBe(204);
    const goneAgain = await app.inject({
      method: 'DELETE',
      url: `/api/updates/watchlist/${created.id}`,
    });
    expect(goneAgain.statusCode).toBe(404);
  });

  it('rejects bad input (400) and an unknown work (404)', async () => {
    const badSource = await app.inject({
      method: 'POST',
      url: '/api/updates/watchlist',
      payload: { workId: 'whatever', source: 'myanimelist', externalId: '1' },
    });
    expect(badSource.statusCode).toBe(400);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/updates/watchlist',
      payload: { workId: 'no-such-work', source: 'mangadex', externalId: '1' },
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe('POST /api/updates/check', () => {
  it('creates chapter + status proposals from a MangaDex snapshot, status completed is ending', async () => {
    const work = await createWork('Check Creates Proposals');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    const result = await check(work.id);
    expect(result.checked).toBe(1);
    expect(result.proposalsCreated).toBe(2);
    expect(result.failures).toEqual([]);

    const proposals = (await getProposals()).filter((p) => p.workId === work.id);
    expect(proposals).toHaveLength(2);
    const chapter = proposals.find((p) => p.field === 'latest_chapter');
    expect(chapter?.newValue).toBe('250');
    expect(chapter?.oldValue).toBeNull();
    expect(chapter?.isEnding).toBe(false);
    const status = proposals.find((p) => p.field === 'status');
    expect(status?.oldValue).toBe('reading');
    expect(status?.newValue).toBe('completed');
    expect(status?.isEnding).toBe(true);
  });

  it('dedupes: checking twice does not create duplicate proposals', async () => {
    const work = await createWork('Check Dedupe Work');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    const first = await check(work.id);
    expect(first.proposalsCreated).toBe(2);
    const second = await check(work.id);
    expect(second.checked).toBe(1);
    expect(second.proposalsCreated).toBe(0);
    const proposals = (await getProposals()).filter((p) => p.workId === work.id);
    expect(proposals).toHaveLength(2);
  });

  it('a dead source lands in failures, not a crash, and the check continues', async () => {
    const dead = await createWork('Check Dead Source Work');
    const ok = await createWork('Check Alive Source Work');
    await addWatch(dead.id, 'mangadex', 'dead-manga');
    await addWatch(ok.id, 'mangadex', 'ok-manga');
    mangadexThrowFor = 'dead-manga';
    const result = await check();
    expect(result.checked).toBeGreaterThanOrEqual(2);
    // Other rows from earlier tests are checked too (one of them is a
    // Jikan row the mock answers 404 to), so filter to this test's rows.
    const failures = result.failures as {
      workId: string;
      workTitle: string;
      source: string;
      error: string;
    }[];
    const deadFailures = failures.filter((f) => f.workId === dead.id);
    expect(deadFailures).toHaveLength(1);
    const failure = deadFailures[0];
    expect(failure).toBeDefined();
    expect(failure?.source).toBe('mangadex');
    expect(failure?.error).toContain('mangadex');
    expect(failures.some((f) => f.workId === ok.id)).toBe(false);
    // The live row still got its proposals.
    const proposals = (await getProposals()).filter((p) => p.workId === ok.id);
    expect(proposals.length).toBeGreaterThan(0);
    const deadProposals = (await getProposals()).filter((p) => p.workId === dead.id);
    expect(deadProposals).toHaveLength(0);
  });

  it('check never applies anything: the work row is untouched', async () => {
    const work = await createWork('Check Does Not Apply Work');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    await check(work.id);
    const res = await app.inject({ method: 'GET', url: `/api/works/${work.id}` });
    const body = res.json() as { status: string; latestChapter: number | null };
    expect(body.status).toBe('reading');
    expect(body.latestChapter).toBeNull();
  });

  it('404s for an unknown workId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/check',
      payload: { workId: 'no-such-work' },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/updates/apply and /api/updates/reject', () => {
  it('applies a proposal (work updated + activity logged) and re-apply is idempotent', async () => {
    const work = await createWork('Apply Work');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    await check(work.id);
    const proposals = (await getProposals()).filter((p) => p.workId === work.id);
    const chapter = proposals.find((p) => p.field === 'latest_chapter');
    expect(chapter).toBeDefined();

    const applied = await app.inject({
      method: 'POST',
      url: '/api/updates/apply',
      payload: { proposalIds: [chapter?.id] },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json()).toEqual({ results: [{ id: chapter?.id, applied: true }] });

    const updated = await app.inject({ method: 'GET', url: `/api/works/${work.id}` });
    expect((updated.json() as { latestChapter: number }).latestChapter).toBe(250);

    const activity = await app.inject({
      method: 'GET',
      url: '/api/activity?action=update_apply&entityType=works',
    });
    expect(activity.statusCode).toBe(200);
    const rows = (
      activity.json() as {
        items: {
          detail: { proposalId?: string; oldValue?: string | null; newValue?: string } | null;
        }[];
      }
    ).items;
    const logged = rows.find((row) => row.detail?.proposalId === chapter?.id);
    expect(logged).toBeDefined();
    expect(logged?.detail?.oldValue).toBeNull();
    expect(logged?.detail?.newValue).toBe('250');

    // Re-apply: not pending any more, no double write.
    const again = await app.inject({
      method: 'POST',
      url: '/api/updates/apply',
      payload: { proposalIds: [chapter?.id] },
    });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({
      results: [{ id: chapter?.id, applied: false, error: 'not pending' }],
    });
    const activityAgain = await app.inject({
      method: 'GET',
      url: '/api/activity?action=update_apply&entityType=works',
    });
    const rowsAgain = (
      activityAgain.json() as {
        items: { detail: { proposalId?: string } | null }[];
      }
    ).items;
    expect(rowsAgain.filter((row) => row.detail?.proposalId === chapter?.id)).toHaveLength(1);
  });

  it('rejects a proposal and only pending ones can be rejected', async () => {
    const work = await createWork('Reject Work');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    await check(work.id);
    const proposals = (await getProposals()).filter((p) => p.workId === work.id);
    const status = proposals.find((p) => p.field === 'status');
    expect(status).toBeDefined();

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/updates/reject',
      payload: { proposalIds: [status?.id] },
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json()).toEqual({ results: [{ id: status?.id, rejected: true }] });

    const rejectedList = await getProposals('rejected');
    expect(rejectedList.some((p) => p.id === status?.id)).toBe(true);
    // Default list is pending only.
    expect((await getProposals()).some((p) => p.id === status?.id)).toBe(false);

    const again = await app.inject({
      method: 'POST',
      url: '/api/updates/reject',
      payload: { proposalIds: [status?.id] },
    });
    expect(again.json()).toEqual({
      results: [{ id: status?.id, rejected: false, error: 'not pending' }],
    });
  });

  it('proposals filter: applied and all', async () => {
    const applied = await getProposals('applied');
    expect(applied.length).toBeGreaterThan(0);
    const all = await getProposals('all');
    expect(all.length).toBeGreaterThanOrEqual(applied.length);
    const bad = await app.inject({
      method: 'GET',
      url: '/api/updates/proposals?status=bogus',
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe('cover proposals', () => {
  it('check does NOT download the cover; a failed download stays pending, a retry applies', async () => {
    mangadexCover = true;
    const work = await createWork('Cover Proposal Work');
    await addWatch(work.id, 'mangadex', 'ok-manga');
    await check(work.id);
    const proposals = (await getProposals()).filter((p) => p.workId === work.id);
    const cover = proposals.find((p) => p.field === 'cover');
    expect(cover).toBeDefined();
    expect(cover?.newValue).toBe('https://uploads.mangadex.org/covers/ok-manga/cover.jpg');

    // Still no cover on the work — check downloads nothing.
    const before = await app.inject({ method: 'GET', url: `/api/works/${work.id}` });
    expect((before.json() as { coverPath: string | null }).coverPath).toBeNull();

    // Download fails → applied:false, still pending.
    coverDownloadFails = true;
    const failed = await app.inject({
      method: 'POST',
      url: '/api/updates/apply',
      payload: { proposalIds: [cover?.id] },
    });
    expect(failed.statusCode).toBe(200);
    const failedResult = (failed.json() as { results: { applied: boolean; error?: string }[] })
      .results[0];
    expect(failedResult?.applied).toBe(false);
    expect(failedResult?.error).toBeDefined();
    expect((await getProposals()).some((p) => p.id === cover?.id)).toBe(true);

    // Retry with the download working → applied, cover stored locally.
    coverDownloadFails = false;
    const ok = await app.inject({
      method: 'POST',
      url: '/api/updates/apply',
      payload: { proposalIds: [cover?.id] },
    });
    expect((ok.json() as { results: { applied: boolean }[] }).results[0]?.applied).toBe(true);
    const after = await app.inject({ method: 'GET', url: `/api/works/${work.id}` });
    const coverPath = (after.json() as { coverPath: string | null }).coverPath;
    expect(coverPath?.startsWith('covers/')).toBe(true);
  });
});

describe('GET /api/updates/pending-count', () => {
  it('matches the pending proposals list', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/updates/pending-count' });
    expect(res.statusCode).toBe(200);
    const count = (res.json() as { count: number }).count;
    const pending = await getProposals();
    expect(count).toBe(pending.length);
  });
});

describe('source snapshot mapping (direct lib tests, injected fetch)', () => {
  function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  // (komikuHtml fixture helper lives at module scope so the mock
  // fetch above can serve the same pages.)

  it('MangaDex: numeric lastChapter kept, "Oneshot" skipped, hiatus maps to reading', async () => {
    const fetchImpl = (async () =>
      jsonResponse({
        data: {
          attributes: { status: 'hiatus', lastChapter: 'Oneshot' },
          relationships: [],
        },
      })) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('mangadex', 'abc', 'manga', fetchImpl);
    expect(snapshot).toEqual({ status: 'reading' });
    expect(snapshot.latestChapter).toBeUndefined();
  });

  it('Jikan: manga Finished + chapters, anime Currently Airing + episodes', async () => {
    const mangaFetch = (async () =>
      jsonResponse({
        data: {
          status: 'Finished',
          chapters: 100,
          images: { jpg: { large_image_url: 'https://cdn.myanimelist.net/img.jpg' } },
        },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('jikan', '1', 'manhwa', mangaFetch)).toEqual({
      status: 'completed',
      totalChapter: 100,
      coverUrl: 'https://cdn.myanimelist.net/img.jpg',
    });

    const animeFetch = (async () =>
      jsonResponse({ data: { status: 'Currently Airing', episodes: 12 } })) as typeof fetch;
    expect(await fetchSourceSnapshot('jikan', '2', 'anime', animeFetch)).toEqual({
      status: 'reading',
      totalEpisode: 12,
    });
  });

  it('AniList: HIATUS maps to reading, CANCELLED to planned', async () => {
    const hiatusFetch = (async () =>
      jsonResponse({
        data: {
          Media: {
            status: 'HIATUS',
            chapters: 50,
            episodes: null,
            coverImage: { large: 'https://s4.anilist.co/cover.jpg' },
          },
        },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('anilist', '1', 'manga', hiatusFetch)).toEqual({
      status: 'reading',
      totalChapter: 50,
      coverUrl: 'https://s4.anilist.co/cover.jpg',
    });

    const cancelledFetch = (async () =>
      jsonResponse({
        data: { Media: { status: 'CANCELLED', chapters: null, episodes: null } },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('anilist', '1', 'anime', cancelledFetch)).toEqual({
      status: 'planned',
    });
  });

  it('Shinigami: detail success (Gukbap fixture, live 9 Dec 2026) — no chapter list call', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      calls.push(String(input));
      return jsonResponse({
        retcode: 0,
        data: {
          manga_id: '6db525c6-ef1e-4292-b169-dc4b6ade7484',
          title: 'Surviving On The Northern Front With Gukbap',
          status: 1,
          latest_chapter_number: 6,
          total_chapters: 6,
          cover_image_url:
            'https://cdn.shinigami.gg/thumbnail/cover/banner_1796223061895_6qyr9j.jpg',
        },
      });
    }) as typeof fetch;
    const snapshot = await fetchSourceSnapshot(
      'shinigami',
      '6db525c6-ef1e-4292-b169-dc4b6ade7484',
      'manhwa',
      fetchImpl,
    );
    expect(snapshot).toEqual({
      title: 'Surviving On The Northern Front With Gukbap',
      status: 'reading',
      latestChapter: 6,
      totalChapter: 6,
      coverUrl: 'https://cdn.shinigami.gg/thumbnail/cover/banner_1796223061895_6qyr9j.jpg',
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Shinigami (katalog manhwa)',
    });
    // Detail already gave a valid chapter — the chapter list is not fetched.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/manga/detail/6db525c6-ef1e-4292-b169-dc4b6ade7484');
  });

  it('Shinigami: status 2 maps to completed, status 3 maps to reading', async () => {
    const detailFetch = (status: number, latest: number) =>
      (async () =>
        jsonResponse({
          retcode: 0,
          data: { status, latest_chapter_number: latest, total_chapters: latest },
        })) as typeof fetch;
    // The Greatest Estate Developer, live 9 Dec 2026: status 2, latest 222.
    expect(
      await fetchSourceSnapshot(
        'shinigami',
        '6193d77a-1470-4365-9663-33027409325f',
        'manhwa',
        detailFetch(2, 222),
      ),
    ).toEqual({
      status: 'completed',
      latestChapter: 222,
      totalChapter: 222,
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Shinigami (katalog manhwa)',
    });
    // Mercenary Enrollment, live 9 Dec 2026: status 3, latest 280.
    expect(
      await fetchSourceSnapshot(
        'shinigami',
        'b80f7a1a-d572-417b-a5e0-9ac6097bf0be',
        'manhwa',
        detailFetch(3, 280),
      ),
    ).toEqual({
      status: 'reading',
      latestChapter: 280,
      totalChapter: 280,
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Shinigami (katalog manhwa)',
    });
  });

  it('Shinigami: retcode != 0 and HTTP errors throw SourceError', async () => {
    const badRetcode = (async () =>
      jsonResponse({ retcode: 1, message: 'not found', data: null })) as typeof fetch;
    await expect(
      fetchSourceSnapshot('shinigami', 'no-such-uuid', 'manhwa', badRetcode),
    ).rejects.toThrow(SourceError);
    await expect(
      fetchSourceSnapshot('shinigami', 'no-such-uuid', 'manhwa', badRetcode),
    ).rejects.toThrow(/shinigami/);

    const httpError = (async () => new Response('oops', { status: 500 })) as typeof fetch;
    await expect(fetchSourceSnapshot('shinigami', 'x', 'manhwa', httpError)).rejects.toThrow(
      /shinigami/,
    );
  });

  it('Shinigami: decimal latest chapter falls back to a cursor-paged chapter list', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/manga/detail/')) {
        // Eternally Regressing Knight style: decimal latest chapter.
        return jsonResponse({
          retcode: 0,
          data: { status: 1, latest_chapter_number: 112.3, total_chapters: 113 },
        });
      }
      if (url.includes('cursor=c1')) {
        return jsonResponse({
          retcode: 0,
          meta: { has_next: false, limit: 12 },
          data: [{ chapter_number: 12 }, { chapter_number: 7 }],
        });
      }
      return jsonResponse({
        retcode: 0,
        meta: { has_next: true, limit: 12, next_cursor: 'c1' },
        data: [{ chapter_number: 5 }, { chapter_number: 3.5 }, { chapter_number: 3 }],
      });
    }) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('shinigami', 'some-uuid', 'manhwa', fetchImpl);
    // Decimal 112.3 skipped; max integer across both pages is 12
    // (the 3.5 in page 1 is skipped too, never guessed).
    expect(snapshot).toEqual({
      status: 'reading',
      latestChapter: 12,
      totalChapter: 113,
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Shinigami (katalog manhwa)',
    });
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain('/chapter/some-uuid/list');
    expect(calls[1]).not.toContain('cursor=');
    expect(calls[2]).toContain('cursor=c1');
  });

  it('Shinigami: decimal latest chapter with an empty chapter list leaves it absent', async () => {
    const fetchImpl = (async (input: unknown) => {
      const url = String(input);
      if (url.includes('/manga/detail/')) {
        return jsonResponse({
          retcode: 0,
          data: { status: 1, latest_chapter_number: 112.3, total_chapters: 113 },
        });
      }
      return jsonResponse({ retcode: 0, meta: { has_next: false, limit: 12 }, data: [] });
    }) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('shinigami', 'some-uuid', 'manhwa', fetchImpl);
    expect(snapshot).toEqual({
      status: 'reading',
      totalChapter: 113,
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Shinigami (katalog manhwa)',
    });
    expect(snapshot.latestChapter).toBeUndefined();
  });

  it('Komiku: Fairy Tail fixture (live structure, 9 Dec 2026) — max chapter 545, End -> completed, no cover', async () => {
    // Fixture mimicking the observed title page: info table with
    // Status, "Daftar Chapter" table newest first, chapter links
    // like /fairy-tail-chapter-545/, a decimal chapter (489.5), and
    // the untrustworthy bulk date 25/08/2020 on every row.
    const html = komikuHtml({
      slug: 'fairy-tail',
      statusRow: '<tr><td>Status:</td><td>End</td></tr>',
      chapters: [545, 544, 489.5, 489, 1],
    });
    const calls: { url: string; init: unknown }[] = [];
    const fetchImpl = (async (input: unknown, init?: unknown) => {
      calls.push({ url: String(input), init });
      return new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', fetchImpl);
    expect(snapshot).toEqual({ latestChapter: 545, totalChapter: 545, status: 'completed' });
    expect(snapshot.coverUrl).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://komiku.org/manga/fairy-tail/');
    const headers = (calls[0]?.init as { headers?: Record<string, string> } | undefined)?.headers;
    expect(headers?.Accept).toBe('text/html');
    expect(headers?.['User-Agent']).toContain('Mozilla');
  });

  it('Komiku: Ongoing status via the fallback "Status:" text pattern, and unknown status stays absent', async () => {
    // Fallback markup: no <td>Status:</td><td>…</td> cell layout.
    const ongoingHtml = komikuHtml({
      slug: 'fake-ongoing',
      statusRow: '<div class="info"><span>Status:</span> <b>Ongoing</b></div>',
      chapters: [12, 11],
    });
    const ongoingFetch = (async () =>
      new Response(ongoingHtml, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('komiku', 'fake-ongoing', 'manga', ongoingFetch)).toEqual({
      latestChapter: 12,
      totalChapter: 12,
      status: 'reading',
    });

    // A status value Komiku reports that PFL does not map is left
    // out of the snapshot, never guessed.
    const unknownHtml = komikuHtml({
      slug: 'fake-unknown',
      statusRow: '<tr><td>Status:</td><td>Hiatus</td></tr>',
      chapters: [10, 9],
    });
    const unknownFetch = (async () =>
      new Response(unknownHtml, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    const unknown = await fetchSourceSnapshot('komiku', 'fake-unknown', 'manga', unknownFetch);
    expect(unknown).toEqual({ latestChapter: 10, totalChapter: 10 });
    expect(unknown.status).toBeUndefined();
  });

  it('Komiku: a decimal chapter can be the max (12.5 > 12)', async () => {
    const html = komikuHtml({
      slug: 'fake-decimal',
      statusRow: '<tr><td>Status:</td><td>End</td></tr>',
      chapters: [12, 12.5],
    });
    const fetchImpl = (async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('komiku', 'fake-decimal', 'manga', fetchImpl)).toEqual({
      latestChapter: 12.5,
      totalChapter: 12.5,
      status: 'completed',
    });
  });

  it('Komiku: HTTP 403 and a Cloudflare challenge body both throw SourceError', async () => {
    const blockedFetch = (async () =>
      new Response('Attention Required!', { status: 403 })) as typeof fetch;
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', blockedFetch),
    ).rejects.toThrow(SourceError);
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', blockedFetch),
    ).rejects.toThrow(/komiku/);

    const challengeFetch = (async () =>
      new Response(
        '<html><head><title>Just a moment...</title></head><body>cf-challenge</body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      )) as typeof fetch;
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', challengeFetch),
    ).rejects.toThrow(SourceError);
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', challengeFetch),
    ).rejects.toThrow(/komiku/);
  });

  it('Komiku: a page with no chapter links throws SourceError', async () => {
    const noChapterFetch = (async () =>
      new Response(
        '<html><body><table><tr><td>Status:</td><td>End</td></tr></table></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      )) as typeof fetch;
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', noChapterFetch),
    ).rejects.toThrow(SourceError);
    await expect(
      fetchSourceSnapshot('komiku', 'fairy-tail', 'manga', noChapterFetch),
    ).rejects.toThrow(/komiku/);
  });

  it('an HTTP error throws SourceError naming the source', async () => {
    const failingFetch = (async () => new Response('oops', { status: 500 })) as typeof fetch;
    await expect(fetchSourceSnapshot('jikan', '1', 'manga', failingFetch)).rejects.toThrow(
      SourceError,
    );
    await expect(fetchSourceSnapshot('jikan', '1', 'manga', failingFetch)).rejects.toThrow(/jikan/);
  });
});

describe('source snapshot titles (link-only flow)', () => {
  it('MangaDex: title prefers "en", falls back to the first language', async () => {
    const enFirst = (async () =>
      mockJsonResponse({
        data: {
          attributes: {
            title: { ja: '日本語タイトル', en: 'English Title' },
            status: 'ongoing',
            lastChapter: '10',
          },
          relationships: [],
        },
      })) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('mangadex', 'abc', 'manga', enFirst);
    expect(snapshot.title).toBe('English Title');

    const onlyJa = (async () =>
      mockJsonResponse({
        data: {
          attributes: { title: { ja: '日本語タイトル' }, status: 'ongoing' },
          relationships: [],
        },
      })) as typeof fetch;
    expect((await fetchSourceSnapshot('mangadex', 'abc', 'manga', onlyJa)).title).toBe(
      '日本語タイトル',
    );
  });

  it('Jikan: title comes from item.title', async () => {
    const fetchImpl = (async () =>
      mockJsonResponse({
        data: { title: 'Berserk', status: 'Finished', chapters: 100 },
      })) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('jikan', '1', 'manga', fetchImpl);
    expect(snapshot.title).toBe('Berserk');
    expect(snapshot.status).toBe('completed');
    expect(snapshot.totalChapter).toBe(100);
  });

  it('AniList: title prefers romaji, then english, then native', async () => {
    const allTitles = (async () =>
      mockJsonResponse({
        data: {
          Media: {
            title: { romaji: 'Romaji Title', english: 'English Title', native: 'ネイティブ' },
            status: 'FINISHED',
          },
        },
      })) as typeof fetch;
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', allTitles)).title).toBe(
      'Romaji Title',
    );

    const noRomaji = (async () =>
      mockJsonResponse({
        data: {
          Media: {
            title: { romaji: null, english: 'English Title', native: 'ネイティブ' },
            status: 'FINISHED',
          },
        },
      })) as typeof fetch;
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', noRomaji)).title).toBe(
      'English Title',
    );

    const onlyNative = (async () =>
      mockJsonResponse({
        data: {
          Media: {
            title: { romaji: null, english: null, native: 'ネイティブ' },
            status: 'FINISHED',
          },
        },
      })) as typeof fetch;
    expect((await fetchSourceSnapshot('anilist', '1', 'manga', onlyNative)).title).toBe(
      'ネイティブ',
    );
  });

  it('Komiku: title from the "Komik <Judul>" heading, Tipe gives mediaTypeHint', async () => {
    const html = komikuHtml({
      slug: 'fake-manhwa',
      statusRow: '<tr><td>Status:</td><td>Ongoing</td></tr><tr><td>Tipe:</td><td>Manhwa</td></tr>',
      chapters: [12, 11],
      heading: '<h1>Komik Fake Manhwa Title</h1>',
    });
    const fetchImpl = (async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    expect(await fetchSourceSnapshot('komiku', 'fake-manhwa', 'manga', fetchImpl)).toEqual({
      latestChapter: 12,
      totalChapter: 12,
      status: 'reading',
      title: 'Fake Manhwa Title',
      mediaTypeHint: 'manhwa',
      mediaTypeEvidence: 'Komiku Tipe: Manhwa',
    });
  });

  it('Komiku: title from the <title> tag fallback, no Tipe row leaves the hint absent', async () => {
    const html = [
      '<html><head><title>Komik Solo Leveling - Komiku</title></head><body>',
      '<table class="inftable"><tr><td>Status:</td><td>Ongoing</td></tr></table>',
      '<table><tr><td><a href="https://komiku.org/solo-leveling-chapter-10/">Chapter 10</a></td></tr></table>',
      '</body></html>',
    ].join('\n');
    const fetchImpl = (async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    const snapshot = await fetchSourceSnapshot('komiku', 'solo-leveling', 'manga', fetchImpl);
    expect(snapshot.title).toBe('Solo Leveling');
    expect(snapshot.mediaTypeHint).toBeUndefined();
    expect(snapshot.latestChapter).toBe(10);
  });
});

describe('lib/resolve: parseSourceUrl, normalizeTitle, matchWork', () => {
  it('parseSourceUrl recognizes every source link shape', () => {
    expect(
      parseSourceUrl('https://mangadex.org/title/123e4567-e89b-12d3-a456-426614174000'),
    ).toEqual({ source: 'mangadex', externalId: '123e4567-e89b-12d3-a456-426614174000' });
    expect(parseSourceUrl('https://myanimelist.net/manga/1/Berserk')).toEqual({
      source: 'jikan',
      externalId: '1',
      kind: 'manga',
    });
    expect(parseSourceUrl('https://myanimelist.net/anime/21/One_Piece')).toEqual({
      source: 'jikan',
      externalId: '21',
      kind: 'anime',
    });
    expect(parseSourceUrl('https://anilist.co/anime/21')).toEqual({
      source: 'anilist',
      externalId: '21',
      kind: 'anime',
    });
    expect(
      parseSourceUrl('https://s1.shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484'),
    ).toEqual({
      source: 'shinigami',
      externalId: '6db525c6-ef1e-4292-b169-dc4b6ade7484',
    });
    expect(parseSourceUrl('https://komiku.org/manga/fairy-tail/')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
    expect(parseSourceUrl('https://komiku.org/fairy-tail-chapter-545/')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
  });

  it('parseSourceUrl returns null for unknown links', () => {
    expect(parseSourceUrl('https://example.com/foo')).toBeNull();
    expect(parseSourceUrl('https://mangadex.org/title/not-a-uuid')).toBeNull();
    expect(parseSourceUrl('https://myanimelist.net/manga/abc')).toBeNull();
    expect(parseSourceUrl('https://komiku.org/')).toBeNull();
    expect(parseSourceUrl('not a url')).toBeNull();
    expect(parseSourceUrl('')).toBeNull();
  });

  it('normalizeTitle lowercases, drops punctuation, collapses spaces', () => {
    expect(normalizeTitle('  FAIRY   TAIL! ')).toBe('fairy tail');
    expect(normalizeTitle("L'Attaque des Titans")).toBe('l attaque des titans');
    expect(normalizeTitle('One-Piece:  Episode 1')).toBe('one piece episode 1');
  });

  it('matchWork: exact 100, contains 85, token share, below 60 is null', () => {
    const works = [
      { id: 'a', title: 'Fairy Tail' },
      { id: 'b', title: 'Fairy Tail Zero' },
      { id: 'c', title: 'One Piece' },
    ];
    expect(matchWork('Fairy Tail', works)).toEqual({
      workId: 'a',
      title: 'Fairy Tail',
      score: 100,
    });
    // Case / punctuation differences still normalize to an exact match.
    expect(matchWork('FAIRY TAIL!', works)).toEqual({
      workId: 'a',
      title: 'Fairy Tail',
      score: 100,
    });
    // One title contains the other.
    expect(matchWork('Fairy Tail', [{ id: 'b', title: 'Fairy Tail Zero' }])).toEqual({
      workId: 'b',
      title: 'Fairy Tail Zero',
      score: 85,
    });
    // Token share: 2 of 3 tokens match -> 67.
    expect(matchWork('The Legendary Hero', [{ id: 'x', title: 'The Legendary Mage' }])).toEqual({
      workId: 'x',
      title: 'The Legendary Mage',
      score: 67,
    });
    // No shared tokens -> null.
    expect(matchWork('Naruto', works)).toBeNull();
    expect(matchWork('', works)).toBeNull();
    // Best score wins.
    expect(
      matchWork('Fairy Tail', [
        { id: 'b', title: 'Fairy Tail Zero' },
        { id: 'a', title: 'Fairy Tail' },
      ]),
    ).toEqual({ workId: 'a', title: 'Fairy Tail', score: 100 });
  });

  it('canonicalFilmographyTitle maps & to and and drops every the token', () => {
    expect(canonicalFilmographyTitle('Legend of the Female General')).toBe(
      'legend of female general',
    );
    expect(canonicalFilmographyTitle('Lighter & Princess')).toBe('lighter and princess');
    expect(canonicalFilmographyTitle('The First Frost')).toBe('first frost');
    expect(canonicalFilmographyTitle('W')).toBe('w');
    // normalizeTitle itself is untouched: still keeps the article.
    expect(normalizeTitle('Legend of the Female General')).toBe('legend of the female general');
  });

  it('matchWorkExactFilmography (v1.8.14): only canonical-exact links, never a guess', () => {
    const works = [
      { id: 'tl', title: 'Twelve Letters' },
      { id: 'h', title: 'Happiness' },
      { id: 'lofg', title: 'Legend of Female General' },
      { id: 'lap', title: 'Lighter and Princess' },
      { id: 'ff', title: 'The First Frost' },
      { id: 'vwdl', title: 'The Villain Wants To Live' },
      { id: 'fis', title: 'Falling Into Your Smile' },
    ];
    // Regresi bug 28 Des 2026: kredit satu huruf "W" pernah menaut
    // ke Twelve Letters (skor 85: "w" di dalam "tWelve").
    expect(matchWorkExactFilmography('W', works)).toBeNull();
    expect(matchWorkExactFilmography('Twelve', works)).toBeNull();
    expect(matchWorkExactFilmography('Live', works)).toBeNull();
    expect(matchWorkExactFilmography('Her', works)).toBeNull();
    expect(matchWorkExactFilmography('The First Shot', works)).toBeNull();
    // Edisi karya yang sama tetap tidak ter-link (tautan seperti itu
    // milik work_cast, bukan tebakan judul).
    expect(matchWorkExactFilmography('The First Frost: Main CP Edition', works)).toBeNull();
    expect(matchWorkExactFilmography('Falling into Your Smile (Movie)', works)).toBeNull();
    // Exact polos tetap ter-link.
    expect(matchWorkExactFilmography('Happiness', works)).toEqual({
      workId: 'h',
      title: 'Happiness',
      score: 100,
    });
    expect(matchWorkExactFilmography('TWELVE LETTERS!', works)).toEqual({
      workId: 'tl',
      title: 'Twelve Letters',
      score: 100,
    });
    // Varian sejati tetap ter-link lewat kanonikalisasi.
    expect(
      matchWorkExactFilmography('Legend of the Female General', works),
    ).toEqual({ workId: 'lofg', title: 'Legend of Female General', score: 100 });
    expect(matchWorkExactFilmography('Lighter & Princess', works)).toEqual({
      workId: 'lap',
      title: 'Lighter and Princess',
      score: 100,
    });
    expect(matchWorkExactFilmography('', works)).toBeNull();
    // matchWork global TIDAK berubah: cabang contains-85 tetap hidup
    // untuk alur resolve link yang dikonfirmasi manusia.
    expect(matchWork('W', works)).toEqual({
      workId: 'tl',
      title: 'Twelve Letters',
      score: 85,
    });
  });
});

interface ResolveResponse {
  source: string;
  externalId: string;
  title: string;
  status?: string;
  latestChapter?: number;
  latestEpisode?: number;
  totalChapter?: number;
  totalEpisode?: number;
  coverUrl?: string;
  mediaType: string;
  match: { workId: string; title: string; score: number } | null;
  /** Set on a partial resolve: snapshot fetch failed, match found. */
  snapshotError?: string;
}

interface CreatedFromLinkResponse {
  work: {
    id: string;
    title: string;
    mediaType: string;
    status: string;
    coverPath: string | null;
    latestChapter: number | null;
    latestEpisode: number | null;
    totalChapter: number | null;
    totalEpisode: number | null;
  };
  watchlist: WatchlistItem;
  coverError?: string;
}

const GUKBAP_UUID = '6db525c6-ef1e-4292-b169-dc4b6ade7484';
const GUKBAP_LINK = `https://s1.shinigami.mx/series/${GUKBAP_UUID}`;
const FAIRY_TAIL_LINK = 'https://komiku.org/manga/fairy-tail/';
const BERSERK_LINK = 'https://myanimelist.net/manga/1/Berserk';
const SOLO_LEVELING_LINK = 'https://komiku.org/manga/solo-leveling/';

async function resolveLink(sourceUrl: string): Promise<{ status: number; body: unknown }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/updates/resolve',
    payload: { sourceUrl },
  });
  return { status: res.statusCode, body: res.json() as unknown };
}

describe('link-only endpoints: POST /api/updates/resolve and /api/updates/create-from-link', () => {
  // NOTE: these tests share one DB and run in order — the create
  // test must run before any work titled like its source exists,
  // and the match tests run after the works they match exist.
  let gukbapWorkId: string;
  let damnWorkId: string;

  it('resolve: Shinigami link, no match yet', async () => {
    const { status, body } = await resolveLink(GUKBAP_LINK);
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.source).toBe('shinigami');
    expect(resolved.externalId).toBe(GUKBAP_UUID);
    expect(resolved.title).toBe('Surviving On The Northern Front With Gukbap');
    expect(resolved.status).toBe('reading');
    expect(resolved.latestChapter).toBe(6);
    expect(resolved.totalChapter).toBe(6);
    expect(resolved.coverUrl).toContain('cdn.shinigami.gg');
    expect(resolved.mediaType).toBe('manhwa');
    expect(resolved.match).toBeNull();
  });

  it('resolve: Komiku link (Fairy Tail, incl. decimal chapter 489.5)', async () => {
    const { status, body } = await resolveLink(FAIRY_TAIL_LINK);
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.source).toBe('komiku');
    expect(resolved.externalId).toBe('fairy-tail');
    expect(resolved.title).toBe('Fairy Tail');
    expect(resolved.status).toBe('completed');
    expect(resolved.latestChapter).toBe(545);
    expect(resolved.totalChapter).toBe(545);
    expect(resolved.coverUrl).toBeUndefined();
    expect(resolved.mediaType).toBe('manga');
    expect(resolved.match).toBeNull();
  });

  it('resolve: Jikan link (Berserk)', async () => {
    const { status, body } = await resolveLink(BERSERK_LINK);
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.source).toBe('jikan');
    expect(resolved.externalId).toBe('1');
    expect(resolved.title).toBe('Berserk');
    expect(resolved.status).toBe('completed');
    expect(resolved.totalChapter).toBe(100);
    expect(resolved.coverUrl).toContain('cdn.myanimelist.net');
    expect(resolved.mediaType).toBe('manga');
    expect(resolved.match).toBeNull();
  });

  it('resolve: unrecognized link and bad body are 400', async () => {
    const unknown = await resolveLink('https://example.com/some-title');
    expect(unknown.status).toBe(400);
    expect((unknown.body as { error: { code: string; message: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );
    expect((unknown.body as { error: { message: string } }).error.message).toContain(
      'unrecognized source link',
    );

    const badBody = await app.inject({
      method: 'POST',
      url: '/api/updates/resolve',
      payload: { sourceUrl: 'not a url' },
    });
    expect(badBody.statusCode).toBe(400);
  });

  it('resolve: a dead source is a clear 502, per source', async () => {
    const deadShinigami = await resolveLink(
      'https://s1.shinigami.mx/series/dead0000-0000-4000-8000-000000000000',
    );
    expect(deadShinigami.status).toBe(502);
    expect((deadShinigami.body as { error: { code: string; message: string } }).error.code).toBe(
      'UPSTREAM_ERROR',
    );
    expect((deadShinigami.body as { error: { message: string } }).error.message).toContain(
      'shinigami',
    );

    // Komiku from this VM is Cloudflare-blocked (403) — a per-source
    // error, not a crash.
    const blockedKomiku = await resolveLink('https://komiku.org/manga/blocked-manga/');
    expect(blockedKomiku.status).toBe(502);
    expect((blockedKomiku.body as { error: { message: string } }).error.message).toContain(
      'komiku',
    );
  });

  it('create-from-link: Shinigami Gukbap succeeds (201, work + watchlist, cover downloaded)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/create-from-link',
      payload: { sourceUrl: GUKBAP_LINK },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json() as CreatedFromLinkResponse;
    expect(created.work.title).toBe('Surviving On The Northern Front With Gukbap');
    expect(created.work.mediaType).toBe('manhwa');
    expect(created.work.status).toBe('reading');
    expect(created.work.latestChapter).toBe(6);
    expect(created.work.totalChapter).toBe(6);
    expect(created.work.coverPath?.startsWith('covers/')).toBe(true);
    expect(created.coverError).toBeUndefined();
    expect(created.watchlist.workId).toBe(created.work.id);
    expect(created.watchlist.source).toBe('shinigami');
    expect(created.watchlist.externalId).toBe(GUKBAP_UUID);
    expect(created.watchlist.sourceUrl).toBe(GUKBAP_LINK);
    gukbapWorkId = created.work.id;

    // The work row itself persisted with the snapshot values.
    const fetched = await app.inject({
      method: 'GET',
      url: `/api/works/${created.work.id}`,
    });
    expect(fetched.statusCode).toBe(200);
    const workBody = fetched.json() as { title: string; mediaType: string; latestChapter: number };
    expect(workBody.title).toBe('Surviving On The Northern Front With Gukbap');
    expect(workBody.mediaType).toBe('manhwa');
    expect(workBody.latestChapter).toBe(6);
  });

  it('create-from-link: the same link again is a 409 duplicate', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/create-from-link',
      payload: { sourceUrl: GUKBAP_LINK },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json() as {
      error: { code: string; message: string };
      existingWorkId: string;
    };
    expect(body.error.code).toBe('CONFLICT');
    expect(body.existingWorkId).toBe(gukbapWorkId);
  });

  it('resolve: exact title match scores 100', async () => {
    const { status, body } = await resolveLink(GUKBAP_LINK);
    expect(status).toBe(200);
    expect((body as ResolveResponse).match).toEqual({
      workId: gukbapWorkId,
      title: 'Surviving On The Northern Front With Gukbap',
      score: 100,
    });
  });

  it('resolve: case/punctuation differences still match at 100', async () => {
    await createWork('BERSERK!');
    const { status, body } = await resolveLink(BERSERK_LINK);
    expect(status).toBe(200);
    const match = (body as ResolveResponse).match;
    expect(match?.title).toBe('BERSERK!');
    expect(match?.score).toBe(100);
  });

  it('resolve: a containing title scores 85', async () => {
    await createWork('Fairy Tail Zero');
    const { status, body } = await resolveLink(FAIRY_TAIL_LINK);
    expect(status).toBe(200);
    const match = (body as ResolveResponse).match;
    expect(match?.title).toBe('Fairy Tail Zero');
    expect(match?.score).toBe(85);
  });

  it('resolve: an unrelated title matches nothing', async () => {
    await createWork('One Piece');
    const { status, body } = await resolveLink(SOLO_LEVELING_LINK);
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.title).toBe('Solo Leveling');
    expect(resolved.status).toBe('reading');
    expect(resolved.latestChapter).toBe(10);
    expect(resolved.match).toBeNull();
  });

  it('resolve: MangaDex fetch fails but the URL slug matches a work → 200 partial with match + snapshotError (v1.6.6)', async () => {
    // Live 10 Des 2026: api.mangadex.org unreachable from the homelab
    // — the pasted Damn Reincarnation link failed the fetch and the
    // Karya dropdown stayed empty even though the link identifies it.
    // (The work is one of the 11 seed works — do NOT create a second
    // copy; the seed id is its slug.)
    const seeded = await app.inject({
      method: 'GET',
      url: '/api/works/damn-reincarnation',
    });
    expect(seeded.statusCode).toBe(200);
    damnWorkId = (seeded.json() as { id: string }).id;
    const uuid = '6e769716-df1e-4d66-89cc-32f3b46e17dc';
    mangadexThrowFor = uuid;
    const { status, body } = await resolveLink(
      `https://mangadex.org/title/${uuid}/damn-reincarnation`,
    );
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.source).toBe('mangadex');
    expect(resolved.externalId).toBe(uuid);
    expect(resolved.title).toBe('Damn Reincarnation');
    expect(resolved.mediaType).toBe('manga');
    expect(resolved.match).toEqual({
      workId: damnWorkId,
      title: 'Damn Reincarnation',
      score: 100,
    });
    expect(resolved.snapshotError).toContain('mangadex');
  });

  it('resolve: fetch fails and nothing matches → still a 502', async () => {
    const uuid = '00000000-0000-4000-8000-000000000000';
    mangadexThrowFor = uuid;
    const { status, body } = await resolveLink(
      `https://mangadex.org/title/${uuid}/some-unknown-title`,
    );
    expect(status).toBe(502);
    expect((body as { error: { code: string; message: string } }).error.code).toBe(
      'UPSTREAM_ERROR',
    );
  });

  it('resolve: fetch fails but a stored external reference matches → 200 partial (v1.6.6)', async () => {
    const work = await createWork('Ref Match Work');
    const uuid = '11111111-2222-4333-8444-555555555555';
    const { db } = await import('../db/index.js');
    const { externalReferences } = await import('../db/schema.js');
    await db.insert(externalReferences).values({
      id: randomUUID(),
      entityType: 'work',
      entityId: work.id,
      label: 'MangaDex',
      url: `https://mangadex.org/title/${uuid}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    mangadexThrowFor = uuid;
    // No slug in this link — only the stored reference can match it.
    const { status, body } = await resolveLink(`https://mangadex.org/title/${uuid}`);
    expect(status).toBe(200);
    const resolved = body as ResolveResponse;
    expect(resolved.match).toEqual({
      workId: work.id,
      title: 'Ref Match Work',
      score: 100,
    });
    expect(resolved.snapshotError).toContain('mangadex');
  });

  it('create-from-link: fetch fails but the work already exists → 409, not 502 (v1.6.6)', async () => {
    const uuid = '6e769716-df1e-4d66-89cc-32f3b46e17dc';
    mangadexThrowFor = uuid;
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/create-from-link',
      payload: { sourceUrl: `https://mangadex.org/title/${uuid}/damn-reincarnation` },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json() as {
      error: { code: string; message: string };
      existingWorkId: string;
    };
    expect(body.error.code).toBe('CONFLICT');
    expect(body.existingWorkId).toBe(damnWorkId);
  });

  it('create-from-link: mediaType override wins over the source hint, unknown link is 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/updates/create-from-link',
      payload: { sourceUrl: SOLO_LEVELING_LINK, mediaType: 'manhwa' },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json() as CreatedFromLinkResponse;
    // Fixture Tipe is Manga; the body override wins.
    expect(created.work.mediaType).toBe('manhwa');
    expect(created.work.title).toBe('Solo Leveling');
    expect(created.work.status).toBe('reading');
    expect(created.work.latestChapter).toBe(10);
    expect(created.watchlist.source).toBe('komiku');
    expect(created.watchlist.externalId).toBe('solo-leveling');

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/updates/create-from-link',
      payload: { sourceUrl: 'https://example.com/nope' },
    });
    expect(unknown.statusCode).toBe(400);
  });
});

// Public mode (PFL_MODE=public): /api/updates is not a public endpoint,
// so the mode guard 404s it without revealing it exists. Same
// env-before-import pattern as search.test.ts / auth.test.ts.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-updates-public-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const publicApp = await buildServer();
  await publicApp.ready();
  const { seed } = await import('../db/seed.js');
  seed();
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

  it('404s every /api/updates endpoint while public reads still work', async () => {
    const works = await publicApp.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);

    for (const req of [
      { method: 'GET', url: '/api/updates/watchlist' },
      { method: 'GET', url: '/api/updates/proposals' },
      { method: 'GET', url: '/api/updates/pending-count' },
      {
        method: 'POST',
        url: '/api/updates/check',
        payload: {},
      },
      {
        method: 'POST',
        url: '/api/updates/resolve',
        payload: { sourceUrl: 'https://komiku.org/manga/fairy-tail/' },
      },
      {
        method: 'POST',
        url: '/api/updates/create-from-link',
        payload: { sourceUrl: 'https://komiku.org/manga/fairy-tail/' },
      },
    ] as const) {
      const res = await publicApp.inject(req);
      expect(res.statusCode).toBe(404);
      expect((res.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    }
  });
});
