import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchArsipCatalog,
  mapArsipSupabaseStatus,
  parseArsipChapterLabel,
  parseArsipRating,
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

const SUPABASE_BASE = 'https://somjcdkiycgcoyuizwzb.supabase.co';
// SUPABASE_BASE is deliberately the REAL Arsip project host, not a
// fake one: cover URLs resolved from the Storage listing are built
// from SUPABASE_URL, and the cover-download allowlist only permits
// *.supabase.co (same as production) — a fake host would make every
// Storage-resolved cover fail its apply download in these tests.
const SUPABASE_COVER_HOST = 'https://somjcdkiycgcoyuizwzb.supabase.co';

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-test');

const iso = (ms: number): string => new Date(ms).toISOString();

function comicRow(args: {
  id: string;
  title: string;
  coverUrl?: string | null;
  readingStatus?: string;
  updatedAt?: number;
  note?: string;
  /** Rating Arsip 0–5 (null = belum dinilai). */
  rating?: number | null;
}): Record<string, unknown> {
  return {
    id: args.id,
    title: args.title,
    cover_url: args.coverUrl ?? null,
    reading_status: args.readingStatus ?? 'reading',
    updated_at: iso(args.updatedAt ?? T1),
    note: args.note ?? null,
    rating: args.rating ?? null,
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
// - Damn Reincarnation 32@T1 (PFL 21@seed) -> 'update' (+ cover,
//   + note -> description, + genre labels, + reading link).
// - Overgeared 2000@T1 (PFL 2059@seed) -> 'conflict' (chapter lower,
//   time newer).
// - Legendary Hero 1400@OLD (PFL 1302@seed) -> 'conflict' (chapter
//   higher, time older).
// - Eat Run Love 5@T1 (PFL no chapter) -> 'update' (+ status reading).
// - Solo Leveling 179@T1 (not in PFL) -> 'add' (+ cover, + note,
//   + genre labels, + 2 reading links).
// - Komik Aneh, label "Special" (unparseable) -> 'add', no chapter.
// - Sunshine Through the Rain: no chapter, same status, OLD time,
//   cover differs -> cover-only 'update' (v1.6.2). v1.6.5: its
//   cover_url is DEAD (404) but a file exists in Storage, so the
//   apply must use the Storage fallback.
// - Never Ending Summer: no chapter, same status, no PFL progress,
//   cover differs -> cover-only 'update' (v1.6.2). v1.6.5: its
//   cover_url is DEAD (404) and there is NO file in Storage, so the
//   apply must fail with the combined error.
// - Komik Rusak (v1.6.5): new 'add'; cover_url DEAD (404), Storage
//   file exists but its download ALSO 404s -> the add still creates
//   the work, with a combined coverError.
// - The First Frost: no progress, same status, no cover -> nothing.
// - Second "Solo Leveling" row -> failures (duplicate title).
// - Empty-title row -> failures (skipped).
const comicsFixture: Record<string, unknown>[] = [
  comicRow({
    id: 'arsip-damn',
    title: 'Damn Reincarnation',
    coverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/damn.jpg`,
    note: 'Reinkarnasi Hamel, pahlawan yang dikhianati.',
    // v1.7.0: rating Arsip 4 -> proposal membawa rating 80 (PFL null).
    rating: 4,
  }),
  comicRow({
    id: 'arsip-overgeared',
    title: 'Overgeared',
    coverUrl: `${SUPABASE_COVER_HOST}/storage/v1/object/public/covers/overgeared.jpg`,
    readingStatus: 'completed',
    // v1.7.0: rating Arsip 0 = tidak ada sinyal — proposal konflik
    // tidak membawa rating sama sekali.
    rating: 0,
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
    note: 'Hunter terlemah jadi terkuat.',
    // v1.7.0: rating Arsip 4.5 -> karya baru dibuat dengan rating 90.
    rating: 4.5,
  }),
  comicRow({ id: 'arsip-solo-dup', title: 'Solo Leveling' }),
  comicRow({ id: 'arsip-aneh', title: 'Komik Aneh', coverUrl: 'https://example.com/aneh.jpg' }),
  comicRow({
    id: 'arsip-frost',
    title: 'The First Frost',
    readingStatus: 'completed',
    updatedAt: OLD,
    // v1.7.0: rating Arsip 5 -> rating-only 'update' (PFL 54 -> 100);
    // chapter/status/cover semua sepakat, hanya rating yang bergerak.
    rating: 5,
  }),
  comicRow({
    id: 'arsip-sunshine',
    title: 'Sunshine Through the Rain',
    // v1.6.5: cover_url MATI (404 di mock di bawah) — cover-nya hanya
    // ada di Storage bucket, jadi apply harus memakai fallback.
    coverUrl: 'https://komikindo.ch/wp-content/uploads/2026/02/sunshine-dead.jpg',
    readingStatus: 'completed',
    updatedAt: OLD,
  }),
  comicRow({
    id: 'arsip-never',
    title: 'Never Ending Summer',
    // v1.6.5: cover_url MATI (404 di mock) dan TIDAK ADA file di
    // Storage — apply harus gagal dengan error gabungan.
    coverUrl: 'https://cdn.toonverse.net/covers/never-dead.jpg',
    readingStatus: 'wantToRead',
    updatedAt: OLD,
  }),
  comicRow({ id: 'arsip-empty', title: '' }),
  comicRow({
    id: 'arsip-rusak',
    title: 'Komik Rusak',
    // v1.6.5: cover_url MATI (404 di mock) DAN file Storage-nya ada
    // tapi download-nya juga 404 (mock mengembalikan 404 untuk URL
    // yang mengandung 'rusak-cover') — apply harus gagal dengan
    // error gabungan "fallback Storage juga gagal".
    coverUrl: 'https://komikindo.ch/wp-content/uploads/2026/02/rusak-dead.jpg',
  }),
];

// Enrichment fixtures (v1.6.2): comic_sources (reading links),
// library_labels + comic_labels (genres). Deliberate traps: a
// 'collection' label (must NOT become a genre), a deleted source,
// a source for a comic that is not in the catalog, and a label id
// that does not exist in library_labels.
const sourcesFixture: Record<string, unknown>[] = [
  {
    id: 'src-damn-1',
    comic_id: 'arsip-damn',
    name: 'Komiku',
    url: 'https://komiku.org/manga/damn-reincarnation/',
  },
  {
    id: 'src-solo-1',
    comic_id: 'arsip-solo',
    name: 'MangaDex',
    url: 'https://mangadex.org/title/solo-leveling',
  },
  { id: 'src-solo-2', comic_id: 'arsip-solo', name: null, url: 'https://example.com/solo' },
  {
    id: 'src-solo-deleted',
    comic_id: 'arsip-solo',
    name: 'Hapus',
    url: 'https://example.com/hapus',
    deleted_at: iso(T1),
  },
  {
    id: 'src-orphan',
    comic_id: 'arsip-tidak-ada',
    name: 'Orphan',
    url: 'https://example.com/orphan',
  },
];

const labelsFixture: Record<string, unknown>[] = [
  { id: 'lbl-action', name: 'Action', normalized_name: 'action', kind: 'genre' },
  { id: 'lbl-fantasy', name: 'Fantasy', normalized_name: 'fantasy', kind: 'genre' },
  { id: 'lbl-fav', name: 'Favorit', normalized_name: 'favorit', kind: 'collection' },
];

const comicLabelsFixture: Record<string, unknown>[] = [
  { comic_id: 'arsip-damn', label_id: 'lbl-action' },
  { comic_id: 'arsip-damn', label_id: 'lbl-fantasy' },
  { comic_id: 'arsip-damn', label_id: 'lbl-fav' },
  { comic_id: 'arsip-solo', label_id: 'lbl-action' },
  { comic_id: 'arsip-solo', label_id: 'lbl-fantasy' },
  { comic_id: 'arsip-solo', label_id: 'lbl-missing' },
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

// Storage listing fixture (v1.6.4): the bucket root holds one user
// folder; only Eat Run Love has a cover file in its folder — the
// other cover-less comics (Legendary Hero, The First Frost, the
// duplicate Solo row) list empty and stay cover-less.
function storageListResponse(prefix: string): Record<string, unknown>[] {
  if (prefix === '') {
    return [
      {
        name: 'user-1',
        id: null,
        updated_at: null,
        created_at: null,
        last_accessed_at: null,
        metadata: null,
      },
    ];
  }
  if (prefix === 'user-1/arsip-eat/') {
    return [
      {
        name: 'eat-run-love-cover-123.webp',
        id: 'file-eat-1',
        updated_at: iso(T1),
        created_at: iso(T1),
        last_accessed_at: null,
        metadata: { size: 1234, mimetype: 'image/webp' },
      },
    ];
  }
  // v1.6.5: Sunshine punya file cover di Storage (dipakai fallback
  // apply saat URL utamanya 404); Rusak juga punya file, tapi
  // download-nya 404 (lihat mockFetch di bawah).
  if (prefix === 'user-1/arsip-sunshine/') {
    return [
      {
        name: 'sunshine-through-the-rain-cover-9.webp',
        id: 'file-sunshine-1',
        updated_at: iso(T1),
        created_at: iso(T1),
        last_accessed_at: null,
        metadata: { size: 2345, mimetype: 'image/webp' },
      },
    ];
  }
  if (prefix === 'user-1/arsip-rusak/') {
    return [
      {
        name: 'rusak-cover.webp',
        id: 'file-rusak-1',
        updated_at: iso(T1),
        created_at: iso(T1),
        last_accessed_at: null,
        metadata: { size: 3456, mimetype: 'image/webp' },
      },
    ];
  }
  return [];
}

function mockFetch(input: unknown, init?: RequestInit): Promise<Response> {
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
  if (url.startsWith(`${SUPABASE_BASE}/rest/v1/comic_sources`)) {
    return Promise.resolve(
      new Response(JSON.stringify(sourcesFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_BASE}/rest/v1/library_labels`)) {
    return Promise.resolve(
      new Response(JSON.stringify(labelsFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_BASE}/rest/v1/comic_labels`)) {
    return Promise.resolve(
      new Response(JSON.stringify(comicLabelsFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_BASE}/storage/v1/object/list/covers`)) {
    const body = JSON.parse(String(init?.body ?? '{}')) as { prefix?: string };
    return Promise.resolve(
      new Response(JSON.stringify(storageListResponse(body.prefix ?? '')), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (url.startsWith(`${SUPABASE_COVER_HOST}/storage/`)) {
    // v1.6.5: file Storage Komik Rusak sudah dihapus di sumbernya —
    // listing menemukannya, tapi download-nya 404.
    if (url.includes('rusak-cover')) {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }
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
  oldDescription: string | null;
  newDescription: string | null;
  oldGenres: string[] | null;
  newGenres: string[] | null;
  oldLinks: { label: string; url: string }[] | null;
  newLinks: { label: string; url: string }[] | null;
  oldRating: number | null;
  newRating: number | null;
  arsipUpdatedAt: number | null;
  pflUpdatedAt: number | null;
  status: string;
  lastError: string | null;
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

async function getWork(workId: string): Promise<Record<string, unknown>> {
  const res = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
  expect(res.statusCode).toBe(200);
  return res.json() as Record<string, unknown>;
}

// External references have no dedicated read endpoint — the export
// carries them, so tests read them from there.
async function getExportRefs(): Promise<
  { entityType: string; entityId: string; label: string; url: string }[]
> {
  const res = await app.inject({ method: 'GET', url: '/api/export' });
  expect(res.statusCode).toBe(200);
  const body = res.json() as {
    data: {
      externalReferences: { entityType: string; entityId: string; label: string; url: string }[];
    };
  };
  return body.data.externalReferences;
}

// Activity log rows (newest first) for one action, via
// GET /api/activity — used to check the fallback flag (v1.6.5).
async function getActivity(
  action: string,
): Promise<{ entityId: string | null; detail: Record<string, unknown> | null }[]> {
  const res = await app.inject({
    method: 'GET',
    url: `/api/activity?action=${action}&entityType=works&limit=100`,
  });
  expect(res.statusCode).toBe(200);
  return (
    res.json() as {
      items: { entityId: string | null; detail: Record<string, unknown> | null }[];
    }
  ).items;
}

describe('POST /api/sync/arsip/refresh', () => {
  it('builds add/update/conflict proposals from the canned catalog', async () => {
    const { status, body } = await refresh();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      checked: 12,
      added: 3,
      updated: 5,
      conflicts: 2,
      // Cover stats (v1.6.4): 7 full URLs (v1.6.5: Sunshine, Never
      // dan Rusak tetap dihitung dari tautan — URL-nya penuh walau
      // mati), 0 relative paths, Eat Run Love resolved from the
      // Storage listing, 3 still cover-less (Legendary Hero,
      // duplicate Solo row, The First Frost).
      coverStats: { fromCoverUrl: 7, fromRelativePath: 0, fromStorageListing: 1, missing: 3 },
    });
    expect(body.failures).toEqual([
      { title: '', error: 'missing id or title' },
      { title: 'Solo Leveling', error: 'duplicate title in Arsip catalog — skipped' },
    ]);

    const items = await listProposals();
    expect(items.length).toBe(10);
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
      newDescription: 'Reinkarnasi Hamel, pahlawan yang dikhianati.',
      newGenres: ['Action', 'Fantasy'],
      newLinks: [{ label: 'Komiku', url: 'https://komiku.org/manga/damn-reincarnation/' }],
      // v1.7.0: rating Arsip 4 menumpang proposal update (PFL null -> 80).
      oldRating: null,
      newRating: 80,
    });
    expect(typeof damn?.pflUpdatedAt).toBe('number');
    expect(typeof damn?.oldDescription).toBe('string');
    expect(damn?.oldDescription?.length).toBeGreaterThan(0);
    expect(damn?.oldGenres).toHaveLength(3);
    expect(damn?.oldGenres).toEqual(expect.arrayContaining(['Action', 'Fantasy', 'Reincarnation']));
    expect(damn?.oldLinks).toEqual([]);

    expect(items.find((item) => item.title === 'Overgeared')).toMatchObject({
      kind: 'conflict',
      oldChapter: 2059,
      newChapter: 2000,
      // v1.7.0: rating Arsip 0 = tidak ada sinyal — tidak dibawa.
      oldRating: null,
      newRating: null,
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
      // Cover resolved from the Storage listing (v1.6.4) — its
      // cover_url was null in the catalog.
      newCoverUrl: `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-eat/eat-run-love-cover-123.webp`,
    });
    expect(items.find((item) => item.title === 'Solo Leveling')).toMatchObject({
      kind: 'add',
      workId: null,
      oldChapter: null,
      newChapter: 179,
      newStatus: 'reading',
      newDescription: 'Hunter terlemah jadi terkuat.',
      newGenres: ['Action', 'Fantasy'],
      // v1.7.0: rating Arsip 4.5 -> karya baru dibuat dengan rating 90.
      oldRating: null,
      newRating: 90,
      newLinks: [
        { label: 'MangaDex', url: 'https://mangadex.org/title/solo-leveling' },
        { label: 'example.com', url: 'https://example.com/solo' },
      ],
    });
    expect(items.find((item) => item.title === 'Komik Aneh')).toMatchObject({
      kind: 'add',
      newChapter: null,
      newStatus: 'reading',
      newDescription: null,
      newGenres: null,
      newLinks: null,
    });
    // Cover-only (v1.6.2): chapter + status agree, only the cover
    // differs — still an 'update' proposal, with no chapter/status.
    // v1.6.5: the cover_url is DEAD (404) — the URL rides along
    // in the proposal; the Storage fallback only runs at apply time.
    expect(items.find((item) => item.title === 'Sunshine Through the Rain')).toMatchObject({
      kind: 'update',
      oldChapter: null,
      newChapter: null,
      oldStatus: 'completed',
      newStatus: null,
      oldCoverPath: null,
      newCoverUrl: 'https://komikindo.ch/wp-content/uploads/2026/02/sunshine-dead.jpg',
      newDescription: null,
      newGenres: null,
      newLinks: null,
    });
    expect(items.find((item) => item.title === 'Never Ending Summer')).toMatchObject({
      kind: 'update',
      oldChapter: null,
      newChapter: null,
      oldStatus: 'planned',
      newStatus: null,
      oldCoverPath: null,
      newCoverUrl: 'https://cdn.toonverse.net/covers/never-dead.jpg',
      newDescription: null,
      newGenres: null,
      newLinks: null,
    });
    // v1.6.5: Komik Rusak — new 'add' with a dead cover URL.
    expect(items.find((item) => item.title === 'Komik Rusak')).toMatchObject({
      kind: 'add',
      workId: null,
      oldChapter: null,
      newChapter: null,
      newStatus: 'reading',
      newCoverUrl: 'https://komikindo.ch/wp-content/uploads/2026/02/rusak-dead.jpg',
      newDescription: null,
      newGenres: null,
      newLinks: null,
    });
    // v1.7.0: The First Frost — rating-only 'update': chapter/status/
    // cover semua sepakat, hanya rating Arsip 5 (PFL 54 -> 100) yang
    // bergerak. Proposal tidak membawa chapter/status/cover.
    expect(items.find((item) => item.title === 'The First Frost')).toMatchObject({
      kind: 'update',
      oldChapter: null,
      newChapter: null,
      oldStatus: 'completed',
      newStatus: null,
      oldCoverPath: null,
      newCoverUrl: null,
      oldRating: 54,
      newRating: 100,
      arsipUpdatedAt: OLD,
    });
  });

  it('a second refresh dedupes: still one pending proposal per comic', async () => {
    const { status, body } = await refresh();
    expect(status).toBe(200);
    expect(body).toMatchObject({ checked: 12, added: 3, updated: 5, conflicts: 2 });
    expect((await listProposals()).length).toBe(10);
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
    // v1.6.5: the primary cover downloaded fine, so the Storage
    // fallback must NOT have run — no flag on the result.
    expect(body.coverFromStorageFallback).toBeUndefined();

    expect(await getProgress('damn-reincarnation')).toMatchObject({
      currentChapter: 32,
      updatedAt: T1,
    });
    const work = await getWork('damn-reincarnation');
    expect((work.coverPath as string | null) ?? '').toMatch(/^covers\//);
    // v1.7.0: rating Arsip 4 ikut ter-apply (PFL null -> 80).
    expect(work.rating).toBe(80);
    // Full data (v1.6.2): description + genres replaced, reading
    // link added — the same note/genres/links the proposal carried.
    expect(work.description).toBe('Reinkarnasi Hamel, pahlawan yang dikhianati.');
    expect(work.genres).toEqual(['Action', 'Fantasy']);
    expect(
      (await getExportRefs()).filter(
        (ref) => ref.entityType === 'works' && ref.entityId === 'damn-reincarnation',
      ),
    ).toEqual([
      expect.objectContaining({
        label: 'Komiku',
        url: 'https://komiku.org/manga/damn-reincarnation/',
      }),
    ]);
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
    expect(await getProgress('legendary-hero-academy-honors-student')).toMatchObject({
      currentChapter: 1400,
      updatedAt: OLD,
    });
  });

  it('applies an add: creates the work + link + progress + cover', async () => {
    const items = await listProposals();
    const solo = items.find((item) => item.title === 'Solo Leveling');
    expect(solo).toBeDefined();

    const { status, body } = await applyProposal(solo?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, workId: 'solo-leveling', kind: 'add' });

    const work = await getWork('solo-leveling');
    expect(work).toMatchObject({
      title: 'Solo Leveling',
      mediaType: 'manga',
      status: 'reading',
      // v1.7.0: rating Arsip 4.5 -> karya baru dibuat dengan rating 90.
      rating: 90,
    });
    expect((work.coverPath as string | null) ?? '').toMatch(/^covers\//);
    // Full data (v1.6.2): the Arsip note, genre labels, and reading
    // links are stored with the new work.
    expect(work.description).toBe('Hunter terlemah jadi terkuat.');
    expect(work.genres).toEqual(['Action', 'Fantasy']);
    expect(
      (await getExportRefs())
        .filter((ref) => ref.entityType === 'works' && ref.entityId === 'solo-leveling')
        .map((ref) => ({ label: ref.label, url: ref.url })),
    ).toEqual([
      { label: 'MangaDex', url: 'https://mangadex.org/title/solo-leveling' },
      { label: 'example.com', url: 'https://example.com/solo' },
    ]);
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
    // v1.6.5: the primary URL failed AND the Storage bucket has no
    // file for this comic — the combined error must say both.
    expect(body.coverError as string).toContain('cover host not allowed');
    expect(body.coverError as string).toContain('tidak ada file cover di Storage');

    const workId = String(body.workId);
    const work = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
    expect(work.statusCode).toBe(200);
    expect(work.json()).toMatchObject({ title: 'Komik Aneh', coverPath: null });
  });

  it('applies an add whose Storage fallback download also fails (combined coverError)', async () => {
    const items = await listProposals();
    const rusak = items.find((item) => item.title === 'Komik Rusak');
    expect(rusak).toBeDefined();

    const { status, body } = await applyProposal(rusak?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: true, kind: 'add' });
    expect(typeof body.coverError).toBe('string');
    // v1.6.5: primary 404, Storage file found, but its download
    // 404s too — the error must name the fallback attempt.
    expect(body.coverError as string).toContain('cover download failed with status 404');
    expect(body.coverError as string).toContain('fallback Storage juga gagal');

    const workId = String(body.workId);
    const work = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
    expect(work.statusCode).toBe(200);
    expect(work.json()).toMatchObject({ title: 'Komik Rusak', coverPath: null });
  });

  it('update dengan newStatus completed pada karya gagal gate → applied:false, status tidak berubah (v1.8.16, P1-2)', async () => {
    // Proposal dibuat langsung (bukan dari refresh — katalog canned
    // tidak punya update completed untuk karya gagal gate).
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.arsipSyncProposals).values({
      id: 'proposal-gate-test',
      arsipComicId: 'arsip-gate-test',
      workId: 'eat-run-love',
      title: 'Eat Run Love',
      kind: 'update',
      oldChapter: null,
      newChapter: null,
      oldCoverPath: null,
      newCoverUrl: null,
      oldStatus: 'planned',
      newStatus: 'completed',
      newDescription: null,
      oldDescription: null,
      newGenres: null,
      oldGenres: null,
      newLinks: null,
      oldLinks: null,
      lastError: null,
      linkHealth: null,
      oldRating: null,
      newRating: null,
      arsipUpdatedAt: null,
      pflUpdatedAt: null,
      status: 'pending',
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const { status, body } = await applyProposal('proposal-gate-test');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: false });
    expect(String(body.error ?? '')).toContain('gate');

    // Karya tetap Rencana; proposal tetap pending (bisa diterapkan
    // lagi sesudah karya dilengkapi).
    expect(await getWork('eat-run-love')).toMatchObject({ status: 'planned' });
    const items = await listProposals();
    expect(items.find((item) => item.id === 'proposal-gate-test')).toMatchObject({
      status: 'pending',
    });

    // Bersihkan proposal buatan tes ini supaya tes berikut di file
    // ini (reject, apply-all) tetap menghitung proposal canned saja.
    const { eq } = await import('drizzle-orm');
    await db.delete(schema.arsipSyncProposals).where(eq(schema.arsipSyncProposals.id, 'proposal-gate-test'));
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

describe('cover-only proposals (v1.6.2)', () => {
  it('applies a cover-only update: only the cover changes', async () => {
    const items = await listProposals();
    const sunshine = items.find((item) => item.title === 'Sunshine Through the Rain');
    expect(sunshine).toBeDefined();

    const beforeWork = await getWork('sunshine-through-the-rain');
    const beforeProgress = await getProgress('sunshine-through-the-rain');

    const { status, body } = await applyProposal(sunshine?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      applied: true,
      workId: 'sunshine-through-the-rain',
      kind: 'update',
    });
    // v1.6.5: the primary cover URL 404s, but a file exists in
    // Storage — the apply must have used the fallback, and the
    // activity log must record it.
    expect(body.coverFromStorageFallback).toBe(true);
    const logRows = await getActivity('arsip_refresh_apply');
    const sunshineLog = logRows.find(
      (row) =>
        (row.detail as { title?: string } | null)?.title === 'Sunshine Through the Rain' &&
        row.entityId === 'sunshine-through-the-rain',
    );
    expect(sunshineLog?.detail).toMatchObject({ coverFromStorageFallback: true });

    const afterWork = await getWork('sunshine-through-the-rain');
    expect((afterWork.coverPath as string | null) ?? '').toMatch(/^covers\//);
    // Nothing else moved: same description, same genres, same
    // progress (completed, no chapter).
    expect(afterWork.description).toBe(beforeWork.description);
    expect(afterWork.genres).toEqual(beforeWork.genres);
    expect(await getProgress('sunshine-through-the-rain')).toMatchObject({
      status: beforeProgress.status,
      currentChapter: beforeProgress.currentChapter ?? null,
    });
  });
});

describe('rating proposals (v1.7.0)', () => {
  it('applies a rating-only update: only works.rating moves (54 -> 100)', async () => {
    const items = await listProposals();
    const frost = items.find((item) => item.title === 'The First Frost');
    expect(frost).toBeDefined();

    const beforeWork = await getWork('the-first-frost');
    expect(beforeWork.rating).toBe(54);

    const { status, body } = await applyProposal(frost?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      applied: true,
      workId: 'the-first-frost',
      kind: 'update',
    });

    const afterWork = await getWork('the-first-frost');
    expect(afterWork.rating).toBe(100);
    // Nothing else moved: same cover, same description, same genres.
    expect(afterWork.coverPath).toBe(beforeWork.coverPath);
    expect(afterWork.description).toBe(beforeWork.description);
    expect(afterWork.genres).toEqual(beforeWork.genres);
  });
});

describe('POST /api/sync/arsip/proposals/apply-all (v1.6.2)', () => {
  it('applies all pending, skips conflicts, reports cover failures as failed', async () => {
    // A fresh refresh rebuilds what is still open: Overgeared is a
    // conflict again, Eat Run Love an update (it is a seed work, so
    // never an 'add'), Komik Aneh + Komik Rusak + Never Ending
    // Summer cover-only updates (their covers still fail). Damn /
    // Legendary / Solo / Sunshine produce nothing now — their PFL
    // data already matches Arsip.
    const { status, body } = await refresh();
    expect(status).toBe(200);
    expect(body).toMatchObject({ checked: 12, added: 0, updated: 4, conflicts: 1 });

    const res = await app.inject({ method: 'POST', url: '/api/sync/arsip/proposals/apply-all' });
    expect(res.statusCode).toBe(200);
    const summary = res.json() as {
      applied: number;
      failed: { id: string; title: string; error: string }[];
      skipped: number;
      total: number;
    };
    expect(summary).toMatchObject({ applied: 1, skipped: 1, total: 5 });
    expect(summary.failed).toHaveLength(3);
    expect(summary.failed.map((f) => f.title).sort()).toEqual([
      'Komik Aneh',
      'Komik Rusak',
      'Never Ending Summer',
    ]);
    // v1.6.5: Never's primary URL 404s and Storage has no file —
    // the combined error must say both.
    const neverFailed = summary.failed.find((f) => f.title === 'Never Ending Summer');
    expect(neverFailed?.error).toContain('cover download failed with status 404');
    expect(neverFailed?.error).toContain('tidak ada file cover di Storage');
    const rusakFailed = summary.failed.find((f) => f.title === 'Komik Rusak');
    expect(rusakFailed?.error).toContain('fallback Storage juga gagal');

    // Only the conflicts + the failed covers are still pending.
    const remaining = await listProposals();
    expect(remaining.map((item) => item.title).sort()).toEqual([
      'Komik Aneh',
      'Komik Rusak',
      'Never Ending Summer',
      'Overgeared',
    ]);
    // The applied one stuck: Eat Run Love is at chapter 5 now.
    // Never Ending Summer still has no cover (both attempts failed).
    expect(await getProgress('eat-run-love')).toMatchObject({
      currentChapter: 5,
      status: 'reading',
    });
    const never = await getWork('never-ending-summer');
    expect(never.coverPath).toBeNull();
  });

  it('a second apply-all retries only what is left (conflict still skipped)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/arsip/proposals/apply-all' });
    expect(res.statusCode).toBe(200);
    const summary = res.json() as {
      applied: number;
      failed: { id: string; title: string; error: string }[];
      skipped: number;
      total: number;
    };
    expect(summary).toMatchObject({ applied: 0, skipped: 1, total: 4 });
    expect(summary.failed).toHaveLength(3);
    expect(summary.failed.map((f) => f.title).sort()).toEqual([
      'Komik Aneh',
      'Komik Rusak',
      'Never Ending Summer',
    ]);
  });
});

describe('apply errors persist on the proposal (v1.6.3)', () => {
  it('a failed apply-all leaves last_error on the failed proposal', async () => {
    // State left by the apply-all describe above: Komik Aneh failed
    // (its cover lives on example.com, not allowlisted), Overgeared
    // is still a pending conflict. The error must survive on the
    // card — before v1.6.3 it only lived in the result banner, which
    // vanished on reload.
    const items = await listProposals();
    const aneh = items.find((item) => item.title === 'Komik Aneh');
    expect(aneh).toBeDefined();
    expect(aneh?.lastError).toContain('cover host not allowed');
    expect(aneh?.lastError).toContain('example.com');
    const overgeared = items.find((item) => item.title === 'Overgeared');
    expect(overgeared).toBeDefined();
    expect(overgeared?.lastError).toBeNull();
  });

  it('a failed single apply also stores last_error', async () => {
    const items = await listProposals();
    const aneh = items.find((item) => item.title === 'Komik Aneh');
    const { status, body } = await applyProposal(aneh?.id ?? '');
    expect(status).toBe(200);
    expect(body).toMatchObject({ applied: false });
    const after = await listProposals();
    const again = after.find((item) => item.title === 'Komik Aneh');
    expect(again).toBeDefined();
    expect(again?.lastError).toContain('cover host not allowed');
  });

  it('refresh rebuilds the proposal and clears last_error', async () => {
    const { status } = await refresh();
    expect(status).toBe(200);
    // Komik Aneh is rebuilt as a fresh cover-only update row (the
    // old pending row is dropped by the refresh), so it starts with
    // a clean last_error — the stale failure does not stick around.
    const items = await listProposals();
    const aneh = items.find((item) => item.title === 'Komik Aneh');
    expect(aneh).toBeDefined();
    expect(aneh?.lastError).toBeNull();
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

  it('parses Arsip ratings 0–5 -> PFL 0–100 (v1.7.0); 0/empty/invalid -> null', () => {
    expect(parseArsipRating(4)).toBe(80);
    expect(parseArsipRating(4.5)).toBe(90);
    expect(parseArsipRating(5)).toBe(100);
    expect(parseArsipRating('4')).toBe(80);
    expect(parseArsipRating(0)).toBeNull();
    expect(parseArsipRating('0')).toBeNull();
    expect(parseArsipRating(null)).toBeNull();
    expect(parseArsipRating('')).toBeNull();
    expect(parseArsipRating('nonsense')).toBeNull();
    expect(parseArsipRating(-1)).toBeNull();
    // Di atas 5 di-clamp, bukan ditolak — data Arsip yang aneh tidak
    // boleh menggagalkan refresh.
    expect(parseArsipRating(6)).toBe(100);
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
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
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
      if (url.includes('/rest/v1/comic_sources')) {
        return new Response(JSON.stringify(sourcesFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/rest/v1/library_labels')) {
        return new Response(JSON.stringify(labelsFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/rest/v1/comic_labels')) {
        return new Response(JSON.stringify(comicLabelsFixture), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/storage/v1/object/list/covers')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { prefix?: string };
        return new Response(JSON.stringify(storageListResponse(body.prefix ?? '')), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const freshFetch = await freshFetchArsipCatalog();
    const { comics, skipped, coverStats } = await freshFetch(fetchImpl);
    // 12 rows minus the empty-title row = 11 comics; the duplicate
    // title stays in the catalog (dedupe happens at refresh time).
    expect(comics.length).toBe(11);
    expect(skipped).toEqual([{ title: '', reason: 'missing id or title' }]);
    // Cover stats (v1.6.4): 7 full URLs (v1.6.5 adds Komik Rusak),
    // 0 relative paths, Eat Run Love from the Storage listing,
    // 3 still cover-less.
    expect(coverStats).toEqual({
      fromCoverUrl: 7,
      fromRelativePath: 0,
      fromStorageListing: 1,
      missing: 3,
    });
    const eat = comics.find((comic) => comic.arsipComicId === 'arsip-eat');
    expect(eat?.coverUrl).toBe(
      `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-eat/eat-run-love-cover-123.webp`,
    );

    const damn = comics.find((comic) => comic.arsipComicId === 'arsip-damn');
    expect(damn).toMatchObject({
      title: 'Damn Reincarnation',
      chapter: 32,
      updatedAt: T1,
      description: 'Reinkarnasi Hamel, pahlawan yang dikhianati.',
      genres: ['Action', 'Fantasy'],
      links: [{ label: 'Komiku', url: 'https://komiku.org/manga/damn-reincarnation/' }],
      // v1.7.0: rating Arsip 4 -> 80.
      rating: 80,
    });
    // The 'collection' label Favorit is NOT a genre, and the deleted
    // source + orphan source never surface.
    const solo = comics.find((comic) => comic.arsipComicId === 'arsip-solo');
    expect(solo).toMatchObject({
      title: 'Solo Leveling',
      chapter: 179,
      description: 'Hunter terlemah jadi terkuat.',
      genres: ['Action', 'Fantasy'],
      links: [
        { label: 'MangaDex', url: 'https://mangadex.org/title/solo-leveling' },
        { label: 'example.com', url: 'https://example.com/solo' },
      ],
      // v1.7.0: rating Arsip 4.5 -> 90.
      rating: 90,
    });
    const aneh = comics.find((comic) => comic.arsipComicId === 'arsip-aneh');
    expect(aneh).toMatchObject({
      title: 'Komik Aneh',
      chapter: null,
      updatedAt: T1,
      description: null,
      genres: [],
      links: [],
    });
    const frost = comics.find((comic) => comic.arsipComicId === 'arsip-frost');
    expect(frost).toMatchObject({
      title: 'The First Frost',
      chapter: null,
      updatedAt: OLD,
      // v1.7.0: rating Arsip 5 -> 100.
      rating: 100,
    });
    const overgeared = comics.find((comic) => comic.arsipComicId === 'arsip-overgeared');
    // v1.7.0: rating Arsip 0 = tidak ada sinyal -> null.
    expect(overgeared?.rating).toBeNull();
  });

  it('fetchArsipCatalog throws UPSTREAM_ERROR when Supabase answers non-OK', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 500 })) as typeof fetch;
    const freshFetch = await freshFetchArsipCatalog();
    await expect(freshFetch(fetchImpl)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
  });

  describe('cover resolution (v1.6.4)', () => {
    // Minimal catalog: one comic row, empty progress + enrichment.
    // The stub answers PostgREST with empty lists and the Storage
    // list from a per-test map: a `null` entry means the list fails
    // (500), a missing prefix means an empty folder.
    function makeFetchImpl(options: {
      coverUrl?: string | null;
      storageByPrefix?: Record<string, unknown[] | null>;
    }): typeof fetch {
      const comics = [
        {
          id: 'arsip-cover-test',
          title: 'Cover Test',
          cover_url: options.coverUrl ?? null,
          reading_status: 'reading',
          updated_at: iso(T1),
          note: null,
        },
      ];
      return (async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/rest/v1/comics')) {
          return new Response(JSON.stringify(comics), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/rest/v1/')) {
          return new Response('[]', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/storage/v1/object/list/covers')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as { prefix?: string };
          const data = options.storageByPrefix?.[body.prefix ?? ''];
          if (data === null) {
            return new Response('boom', { status: 500 });
          }
          return new Response(JSON.stringify(data ?? []), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }) as typeof fetch;
    }

    const storageFile = (name: string, mimetype = 'image/webp') => ({
      name,
      id: 'file-1',
      updated_at: iso(T1),
      created_at: iso(T1),
      last_accessed_at: null,
      metadata: { size: 100, mimetype },
    });
    const storageFolder = (name: string) => ({
      name,
      id: null,
      updated_at: null,
      created_at: null,
      last_accessed_at: null,
      metadata: null,
    });

    it('keeps a full cover_url as-is', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics, coverStats } = await freshFetch(
        makeFetchImpl({ coverUrl: 'https://example.com/cover.jpg' }),
      );
      expect(comics[0]?.coverUrl).toBe('https://example.com/cover.jpg');
      expect(coverStats).toEqual({
        fromCoverUrl: 1,
        fromRelativePath: 0,
        fromStorageListing: 0,
        missing: 0,
      });
    });

    it('rebuilds a storage-relative path into a public URL', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics, coverStats } = await freshFetch(
        makeFetchImpl({ coverUrl: 'covers/user-1/arsip-cover-test/my-cover-1.webp' }),
      );
      expect(comics[0]?.coverUrl).toBe(
        `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-cover-test/my-cover-1.webp`,
      );
      expect(coverStats).toEqual({
        fromCoverUrl: 0,
        fromRelativePath: 1,
        fromStorageListing: 0,
        missing: 0,
      });
    });

    it('rebuilds a bare <user>/<comic>/file path too', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics, coverStats } = await freshFetch(
        makeFetchImpl({ coverUrl: 'user-1/arsip-cover-test/my-cover-1.webp' }),
      );
      expect(comics[0]?.coverUrl).toBe(
        `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-cover-test/my-cover-1.webp`,
      );
      expect(coverStats).toEqual({
        fromCoverUrl: 0,
        fromRelativePath: 1,
        fromStorageListing: 0,
        missing: 0,
      });
    });

    it('resolves an empty cover_url from the Storage listing', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics, coverStats } = await freshFetch(
        makeFetchImpl({
          storageByPrefix: {
            '': [storageFolder('user-1')],
            'user-1/arsip-cover-test/': [storageFile('my-cover-1.webp')],
          },
        }),
      );
      expect(comics[0]?.coverUrl).toBe(
        `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-cover-test/my-cover-1.webp`,
      );
      expect(coverStats).toEqual({
        fromCoverUrl: 0,
        fromRelativePath: 0,
        fromStorageListing: 1,
        missing: 0,
      });
    });

    it('prefers a "cover" file over other images in the folder', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics } = await freshFetch(
        makeFetchImpl({
          storageByPrefix: {
            '': [storageFolder('user-1')],
            'user-1/arsip-cover-test/': [
              storageFile('avatar.png', 'image/png'),
              storageFile('my-cover-2.webp'),
            ],
          },
        }),
      );
      expect(comics[0]?.coverUrl).toBe(
        `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-cover-test/my-cover-2.webp`,
      );
    });

    it('a failed Storage list leaves the cover null and never fails the refresh', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const { comics, coverStats } = await freshFetch(
        makeFetchImpl({ storageByPrefix: { '': null } }),
      );
      expect(comics[0]?.coverUrl).toBeNull();
      expect(coverStats).toEqual({
        fromCoverUrl: 0,
        fromRelativePath: 0,
        fromStorageListing: 0,
        missing: 1,
      });
    });

    it('rejects traversal paths and a bare "covers/" value', async () => {
      const freshFetch = await freshFetchArsipCatalog();
      const traversal = await freshFetch(makeFetchImpl({ coverUrl: 'covers/../../etc/passwd' }));
      expect(traversal.comics[0]?.coverUrl).toBeNull();
      expect(traversal.coverStats.missing).toBe(1);
      const bare = await freshFetch(makeFetchImpl({ coverUrl: 'covers/' }));
      expect(bare.comics[0]?.coverUrl).toBeNull();
      expect(bare.coverStats.missing).toBe(1);
    });
  });

  describe('Storage fallback lookup (v1.6.5)', () => {
    // Only the Storage list endpoint matters here; anything else
    // is a 404. A `null` entry means that list fails (500).
    function makeListFetch(storageByPrefix: Record<string, unknown[] | null>): typeof fetch {
      return (async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/storage/v1/object/list/covers')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as { prefix?: string };
          const data = storageByPrefix[body.prefix ?? ''];
          if (data === null) {
            return new Response('boom', { status: 500 });
          }
          return new Response(JSON.stringify(data ?? []), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }) as typeof fetch;
    }

    const lookupFile = (name: string, mimetype = 'image/webp') => ({
      name,
      id: 'file-1',
      updated_at: iso(T1),
      created_at: iso(T1),
      last_accessed_at: null,
      metadata: { size: 100, mimetype },
    });
    const lookupFolder = (name: string) => ({
      name,
      id: null,
      updated_at: null,
      created_at: null,
      last_accessed_at: null,
      metadata: null,
    });

    async function freshLookup() {
      vi.resetModules();
      const mod = await import('../lib/arsip-supabase.js');
      return mod.resolveCoverFromStorageForComic;
    }

    it('finds the comic cover file in the bucket', async () => {
      const lookup = await freshLookup();
      const result = await lookup(
        'arsip-sunshine',
        makeListFetch({
          '': [lookupFolder('user-1')],
          'user-1/arsip-sunshine/': [lookupFile('sunshine-through-the-rain-cover-9.webp')],
        }),
      );
      expect(result).toEqual({
        status: 'found',
        url: `${SUPABASE_BASE}/storage/v1/object/public/covers/user-1/arsip-sunshine/sunshine-through-the-rain-cover-9.webp`,
      });
    });

    it('returns not-found when the comic has no folder or no file', async () => {
      const lookup = await freshLookup();
      const emptyRoot = makeListFetch({ '': [lookupFolder('user-1')] });
      expect(await lookup('arsip-never', emptyRoot)).toEqual({ status: 'not-found' });
      expect(
        await lookup(
          'arsip-sunshine',
          makeListFetch({
            '': [lookupFolder('user-1')],
            'user-1/arsip-sunshine/': [],
          }),
        ),
      ).toEqual({ status: 'not-found' });
    });

    it('returns not-found when the list itself fails', async () => {
      const lookup = await freshLookup();
      const result = await lookup('arsip-sunshine', makeListFetch({ '': null }));
      expect(result).toEqual({ status: 'not-found' });
    });

    it('returns not-configured when the Supabase env is missing', async () => {
      const savedUrl = process.env.SUPABASE_URL;
      const savedKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      try {
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_SERVICE_ROLE_KEY;
        const lookup = await freshLookup();
        const result = await lookup('arsip-sunshine', makeListFetch({}));
        expect(result).toEqual({ status: 'not-configured' });
      } finally {
        if (savedUrl !== undefined) process.env.SUPABASE_URL = savedUrl;
        if (savedKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = savedKey;
      }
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

    const applyAll = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/apply-all',
    });
    expect(applyAll.statusCode).toBe(404);

    const reject = await publicApp.inject({
      method: 'POST',
      url: '/api/sync/arsip/proposals/x/reject',
    });
    expect(reject.statusCode).toBe(404);
  });
});
