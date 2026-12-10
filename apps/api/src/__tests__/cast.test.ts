import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Cast routes (v1.7.0) — POST /api/works/:id/cast/fetch (preview,
// no DB writes), POST /api/works/:id/cast/confirm (save), GET
// /api/works/:id/cast + GET /api/persons/:id (read-only).
// The global fetch is mocked: MyDramaList search/cast/person pages
// + portrait downloads are canned, so no test hits the live
// internet and no TMDB key exists anywhere in this file.
const WORK_ID = 'sunshine-through-the-rain';

const SEARCH_HTML = `
<html><body>
<div class="search-results">
  <a href="/760711-solar-rain-today">Sunshine through the Rain</a>
  <a href="/722171-first-frost">The First Frost</a>
  <a href="/11111-damn-reincarnation">Damn Reincarnation</a>
</div>
</body></html>
`;

const CAST_HTML = `
<html><body>
<h2>Full Cast &amp; Crew</h2>
<h3>Main Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/abc123_5s.jpg" alt="Yang Chaoyue">
  <a href="/people/20399-yang-chao-yue">Yang Chaoyue</a>
  <div>Zheng Yu</div>
  <div>Main Role</div>
</div>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/def456_5s.jpg" alt="Dong Sicheng">
  <a href="/people/15780-dong-sicheng">Dong Sicheng</a>
  <div>Chen Yanzhou</div>
  <div>Main Role</div>
</div>
<h3>Support Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/ghi789_5s.jpg" alt="Liu Jia Xi">
  <a href="/people/44112-liu-jia-xi">Liu Jia Xi</a>
  <div>Gao Xing [Yan Zhou's cousin]</div>
  <div>Support Role</div>
</div>
<h3>Guest Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/jkl012_5s.jpg" alt="Zhang Han">
  <a href="/people/9921-zhang-han">Zhang Han</a>
  <div>Cheng Xiu Lin [Professor] (Ep. 1-2)</div>
  <div>Guest Role</div>
</div>
<h3>Director</h3>
<div class="crew-entry">
  <a href="/people/555-some-director">Some Director</a>
  <div>Director</div>
</div>
</body></html>
`;

function personHtml(mdlId: number, name: string, creditsRows = ''): string {
  return `
<html><head>
<meta property="og:title" content="${name} - MyDramaList">
<meta property="og:url" content="https://mydramalist.com/people/${mdlId}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}">
<meta property="og:image" content="https://i.mydramalist.com/person${mdlId}_5c.jpg">
<meta name="description" content="${name} is an actor.">
</head><body>
<table>
<tr><th>Year</th><th>Title</th><th>#</th><th>Role</th><th>Rating</th></tr>
${creditsRows}
</table>
</body></html>
`;
}

const YANG_CREDITS = `
<tr>
  <td>2026</td>
  <td><a href="/760711-solar-rain-today">Sunshine through the Rain</a><br>Chinese Drama 2026 24 eps</td>
  <td>24</td>
  <td>Zheng Yu (Main Role)</td>
  <td>9.1</td>
</tr>
<tr>
  <td>2025</td>
  <td><a href="/722171-first-frost">The First Frost</a><br>Chinese Drama 2025 32 eps</td>
  <td>32</td>
  <td>Wen Yifan (Guest Role)</td>
  <td>8.8</td>
</tr>
`;

const PERSON_NAMES: Record<number, string> = {
  20399: 'Yang Chaoyue',
  15780: 'Dong Sicheng',
  44112: 'Liu Jia Xi',
  9921: 'Zhang Han',
};

const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-test');

// Switchable stub behaviour: mdlBlocked simulates the Cloudflare
// 403 from the VM; failPhotoHost makes one portrait host 403.
let mdlBlocked = false;
let failPhotoUrl: string | null = null;

function mockFetch(input: unknown): Promise<Response> {
  const url = String(input);
  if (url.startsWith('https://mydramalist.com/')) {
    if (mdlBlocked) return Promise.resolve(new Response('Forbidden', { status: 403 }));
    if (url.startsWith('https://mydramalist.com/search?q=')) {
      return Promise.resolve(
        new Response(SEARCH_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    }
    if (url.endsWith('/cast')) {
      return Promise.resolve(
        new Response(CAST_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    }
    const personMatch = /\/people\/(\d+)-/.exec(url);
    if (personMatch?.[1] !== undefined) {
      const mdlId = Number.parseInt(personMatch[1], 10);
      if (mdlId === 99999) {
        return Promise.resolve(new Response('nope', { status: 404 }));
      }
      const name = PERSON_NAMES[mdlId] ?? `Person ${mdlId}`;
      const credits = mdlId === 20399 ? YANG_CREDITS : '';
      return Promise.resolve(
        new Response(personHtml(mdlId, name, credits), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    }
    return Promise.resolve(new Response('nope', { status: 404 }));
  }
  if (url.startsWith('https://i.mydramalist.com/')) {
    if (failPhotoUrl !== null && url === failPhotoUrl) {
      return Promise.resolve(new Response('Forbidden', { status: 403 }));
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

let app: FastifyInstance;

beforeAll(async () => {
  delete process.env.TMDB_API_KEY;
  app = await setupTestServer('cast', { seed: true });
  vi.stubGlobal('fetch', mockFetch);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

async function fetchCast(workId: string) {
  return app.inject({ method: 'POST', url: `/api/works/${workId}/cast/fetch`, payload: {} });
}

async function getCast(workId: string) {
  const res = await app.inject({ method: 'GET', url: `/api/works/${workId}/cast` });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    items: {
      personId: string;
      name: string;
      profilePath: string | null;
      characterName: string;
      orderIndex: number;
    }[];
  };
}

describe('POST /api/works/:id/cast/fetch (preview)', () => {
  it('returns an MDL preview via search, and writes nothing to the DB', async () => {
    // Damn Reincarnation has no stored MDL link (only the 8 drama
    // seeds were backfilled), so this fetch must go through search.
    const res = await fetchCast('damn-reincarnation');
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      source: string;
      dramaTitle: string;
      dramaUrl: string;
      matchedVia: string;
      members: {
        sourcePersonId: number;
        personUrl: string;
        name: string;
        character: string;
        role: string;
        order: number;
        photoUrl: string | null;
      }[];
    };
    expect(body.source).toBe('mydramalist');
    expect(body.matchedVia).toBe('search');
    // The preview shows the MDL title it matched, so the user can
    // verify it before confirming.
    expect(body.dramaTitle).toBe('Damn Reincarnation');
    expect(body.dramaUrl).toBe('https://mydramalist.com/11111-damn-reincarnation');
    expect(body.members).toHaveLength(4);
    expect(body.members[0]).toMatchObject({
      sourcePersonId: 20399,
      name: 'Yang Chaoyue',
      character: 'Zheng Yu',
      role: 'main',
      order: 0,
      photoUrl: 'https://i.mydramalist.com/abc123_5s.jpg',
    });
    expect(body.members[3]).toMatchObject({
      name: 'Zhang Han',
      character: 'Cheng Xiu Lin [Professor]',
      role: 'guest',
    });
    // Preview only: no cast rows, no persons.
    expect((await getCast('damn-reincarnation')).items).toEqual([]);
  });

  it('uses a stored MDL link when the work has one (the 8 drama seeds)', async () => {
    const res = await fetchCast(WORK_ID);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { matchedVia: string; dramaUrl: string };
    expect(body.matchedVia).toBe('link');
    expect(body.dramaUrl).toBe('https://mydramalist.com/760711-solar-rain-today');
  });

  it('unknown work -> 404', async () => {
    const res = await fetchCast('no-such-work');
    expect(res.statusCode).toBe(404);
  });

  it('MDL blocked (403) without a TMDB key -> 502 naming both', async () => {
    mdlBlocked = true;
    try {
      const res = await fetchCast(WORK_ID);
      expect(res.statusCode).toBe(502);
      const body = res.json() as { error: { code: string; message: string } };
      expect(body.error.code).toBe('UPSTREAM_ERROR');
      expect(body.error.message).toContain('MyDramaList');
      expect(body.error.message).toContain('TMDB_API_KEY');
    } finally {
      mdlBlocked = false;
    }
  });
});

describe('POST /api/works/:id/cast/confirm', () => {
  it('saves persons + cast + credits and downloads portraits locally', async () => {
    const preview = await fetchCast(WORK_ID);
    expect(preview.statusCode).toBe(200);
    const { members, dramaUrl } = preview.json() as {
      members: Record<string, unknown>[];
      dramaUrl: string;
    };
    const res = await app.inject({
      method: 'POST',
      url: `/api/works/${WORK_ID}/cast/confirm`,
      payload: { source: 'mydramalist', dramaUrl, members },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      saved: number;
      photoFailures: unknown[];
      notes: unknown[];
    };
    expect(body.saved).toBe(4);
    expect(body.photoFailures).toEqual([]);
    expect(body.notes).toEqual([]);

    const cast = await getCast(WORK_ID);
    expect(cast.items).toHaveLength(4);
    expect(cast.items[0]).toMatchObject({
      name: 'Yang Chaoyue',
      characterName: 'Zheng Yu',
      orderIndex: 0,
    });
    // Portraits are local files, never external URLs.
    expect(cast.items[0]?.profilePath).toMatch(/^portraits\//);
    expect(cast.items.every((item) => item.profilePath !== null)).toBe(true);

    // The stored portrait is served back from /api/portraits/.
    const file = String(cast.items[0]?.profilePath).replace('portraits/', '');
    const portrait = await app.inject({ method: 'GET', url: `/api/portraits/${file}` });
    expect(portrait.statusCode).toBe(200);
    expect(portrait.headers['content-type']).toContain('image/jpeg');

    // Person detail: biography + filmography, with library matches.
    const personId = String(cast.items[0]?.personId);
    const personRes = await app.inject({ method: 'GET', url: `/api/persons/${personId}` });
    expect(personRes.statusCode).toBe(200);
    const person = personRes.json() as {
      name: string;
      biography: string | null;
      profilePath: string | null;
      credits: {
        title: string;
        character: string | null;
        year: number | null;
        workId: string | null;
      }[];
    };
    expect(person.name).toBe('Yang Chaoyue');
    expect(person.biography).toContain('Yang Chaoyue is an actor.');
    expect(person.profilePath).toMatch(/^portraits\//);
    expect(person.credits).toHaveLength(2);
    expect(person.credits[0]).toMatchObject({
      title: 'Sunshine through the Rain',
      character: 'Zheng Yu',
      year: 2026,
      workId: 'sunshine-through-the-rain',
    });
    expect(person.credits[1]).toMatchObject({
      title: 'The First Frost',
      character: 'Wen Yifan',
      year: 2025,
      workId: 'the-first-frost',
    });

    // The MDL drama link is stored, so the next fetch uses the link.
    const again = await fetchCast(WORK_ID);
    expect(again.statusCode).toBe(200);
    expect((again.json() as { matchedVia: string }).matchedVia).toBe('link');
  });

  it('a failed photo download does not fail the confirm', async () => {
    failPhotoUrl = 'https://i.mydramalist.com/person77777_5c.jpg';
    try {
      const res = await app.inject({
        method: 'POST',
        url: `/api/works/${WORK_ID}/cast/confirm`,
        payload: {
          source: 'mydramalist',
          dramaUrl: 'https://mydramalist.com/760711-solar-rain-today',
          members: [
            {
              sourcePersonId: 77777,
              personUrl: 'https://mydramalist.com/people/77777-broken-photo',
              name: 'Broken Photo',
              character: 'Someone',
              order: 0,
              photoUrl: 'https://i.mydramalist.com/person77777_5c.jpg',
            },
            {
              sourcePersonId: 99999,
              personUrl: 'https://mydramalist.com/people/99999-ghost',
              name: 'Ghost Person',
              character: 'Nobody',
              order: 1,
              photoUrl: null,
            },
          ],
        },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        saved: number;
        photoFailures: { name: string; reason: string }[];
        notes: string[];
      };
      // Both members are saved (the confirm replaces the cast).
      expect(body.saved).toBe(2);
      // The broken photo is reported, not fatal. The name comes from
      // the MDL person page (authoritative over the preview name).
      expect(body.photoFailures).toHaveLength(1);
      expect(body.photoFailures[0]?.name).toBe('Person 77777');
      expect(body.photoFailures[0]?.reason).toContain('403');
      // The ghost's person page 404s: noted, credits empty, still saved.
      expect(body.notes.some((note) => note.includes('Ghost Person'))).toBe(true);

      const cast = await getCast(WORK_ID);
      const broken = cast.items.find((item) => item.name === 'Person 77777');
      expect(broken).toBeDefined();
      expect(broken?.profilePath).toBeNull();
      const ghost = cast.items.find((item) => item.name === 'Ghost Person');
      expect(ghost).toBeDefined();
      const ghostRes = await app.inject({
        method: 'GET',
        url: `/api/persons/${String(ghost?.personId)}`,
      });
      expect(ghostRes.statusCode).toBe(200);
      expect((ghostRes.json() as { credits: unknown[] }).credits).toEqual([]);
    } finally {
      failPhotoUrl = null;
    }
  });

  it('invalid body -> 400; unknown work -> 404; unknown person -> 404', async () => {
    const bad = await app.inject({
      method: 'POST',
      url: `/api/works/${WORK_ID}/cast/confirm`,
      payload: { source: 'mydramalist', members: [] },
    });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({
      method: 'POST',
      url: '/api/works/no-such-work/cast/confirm',
      payload: {
        source: 'mydramalist',
        members: [
          {
            sourcePersonId: 1,
            personUrl: 'https://mydramalist.com/people/1-x',
            name: 'X',
            character: 'Y',
            order: 0,
          },
        ],
      },
    });
    expect(missing.statusCode).toBe(404);
    const person = await app.inject({ method: 'GET', url: '/api/persons/no-such-person' });
    expect(person.statusCode).toBe(404);
    const portrait = await app.inject({
      method: 'GET',
      url: '/api/portraits/..%2F..%2Fsecret',
    });
    expect(portrait.statusCode).toBe(400);
  });
});

// Public mode (PFL_MODE=public): the cast/person GETs are public
// (read-only wiki), the fetch/confirm POSTs 404 like every private
// endpoint.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-cast-public-test-'));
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
    // One cast row, inserted directly (no write endpoint exists in
    // public mode): proves the GETs serve real data, not just 404s.
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const now = Date.now();
    await db.insert(schema.persons).values({
      id: 'person-public-1',
      tmdbId: null,
      mdlId: 20399,
      name: 'Yang Chaoyue',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.workCast).values({
      id: 'cast-public-1',
      workId: 'sunshine-through-the-rain',
      personId: 'person-public-1',
      characterName: 'Zheng Yu',
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    await publicApp.close();
    delete process.env.PFL_MODE;
  });

  it('GET cast + person work; POST fetch/confirm 404', async () => {
    const cast = await publicApp.inject({
      method: 'GET',
      url: `/api/works/${WORK_ID}/cast`,
    });
    expect(cast.statusCode).toBe(200);
    expect((cast.json() as { items: unknown[] }).items).toHaveLength(1);

    const person = await publicApp.inject({
      method: 'GET',
      url: '/api/persons/person-public-1',
    });
    expect(person.statusCode).toBe(200);
    expect((person.json() as { name: string }).name).toBe('Yang Chaoyue');

    const fetchRes = await publicApp.inject({
      method: 'POST',
      url: `/api/works/${WORK_ID}/cast/fetch`,
      payload: {},
    });
    expect(fetchRes.statusCode).toBe(404);
    const confirmRes = await publicApp.inject({
      method: 'POST',
      url: `/api/works/${WORK_ID}/cast/confirm`,
      payload: { source: 'mydramalist', members: [] },
    });
    expect(confirmRes.statusCode).toBe(404);
  });
});
