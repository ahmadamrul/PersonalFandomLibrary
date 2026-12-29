import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// v1.7.8 — detail ala Fandom: bulk-apply riset (hanya isi kosong,
// idempoten, konflik label tidak ditimpa), backfill aktor utama saja
// (pendukung ditolak, MDL 403 dilaporkan), parser MDL facts, label
// relationship + CRUD, progress halaman buku, PELY label/bio/halaman.

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let bulkApplyDetailBackfill: (typeof import('../lib/detail-backfill.js'))['bulkApplyDetailBackfill'];
let mdlBlocked = false;

const MDL_PERSON_HTML = `
<html><head>
<meta property="og:title" content="Yang Chao Yue - MyDramaList">
<meta property="og:url" content="https://mydramalist.com/people/20399-yang-chao-yue">
<meta name="description" content="Meta bio pendek.">
</head><body>
<h1>Yang Chao Yue</h1>
<ul>
<li><b>First Name:</b> Chao Yue</li>
<li><b>Family Name:</b> Yang</li>
<li><b>Also Known As:</b> Yang Chaoyue, Beyond</li>
<li><b>Nationality:</b> Chinese</li>
<li><b>Born:</b> July 31, 1998</li>
<li><b>Birthplace:</b> Dafeng, Yancheng, Jiangsu, China</li>
</ul>
<h3>Biography</h3>
<p>Yang Chao Yue adalah aktris dan penyanyi Tiongkok kelahiran Jiangsu.</p>
<p>Ia dikenal lewat Rocket Girls 101 lalu berakting di banyak drama.</p>
</body></html>`;

function mockFetch(input: unknown): Promise<Response> {
  const url = String(input);
  if (url.startsWith('https://mydramalist.com/people/')) {
    if (mdlBlocked) return Promise.resolve(new Response('Forbidden', { status: 403 }));
    return Promise.resolve(
      new Response(MDL_PERSON_HTML, { status: 200, headers: { 'content-type': 'text/html' } }),
    );
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

async function chat(message: string) {
  const res = await app.inject({ method: 'POST', url: '/api/pely/chat', payload: { message } });
  return {
    status: res.statusCode,
    body: res.json() as {
      intent: string;
      conversationId: string;
      message: { content: string; links: { label: string; href: string }[] };
      pendingConfirmation?: { actionId: string; summary: string };
    },
  };
}

beforeAll(async () => {
  delete process.env.TMDB_API_KEY;
  app = await setupTestServer('detail-v178');
  vi.stubGlobal('fetch', mockFetch);
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  bulkApplyDetailBackfill = (await import('../lib/detail-backfill.js')).bulkApplyDetailBackfill;
  const now = Date.now();
  await db.insert(schema.persons).values([
    {
      id: 'person-yang-v178',
      mdlId: 20399,
      tmdbId: null,
      name: 'Yang Chao Yue',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'person-support-v178',
      mdlId: 44112,
      tmdbId: null,
      name: 'Pendukung Kecil',
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'person-user-edited',
      mdlId: null,
      tmdbId: null,
      name: 'Sudah Diedit User',
      profilePath: null,
      biography: 'Bio tulisan user sendiri, jangan ditimpa.',
      birthDate: '1990-01-02',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  await db.insert(schema.workCast).values([
    {
      id: 'cast-yang-v178',
      workId: 'sunshine-through-the-rain',
      personId: 'person-yang-v178',
      characterName: 'Zheng Yu',
      role: 'main',
      orderIndex: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cast-support-v178',
      workId: 'sunshine-through-the-rain',
      personId: 'person-support-v178',
      characterName: 'Tokoh Kecil',
      role: 'support',
      orderIndex: 9,
      createdAt: now,
      updatedAt: now,
    },
  ]);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('bulkApplyDetailBackfill (v1.7.8)', () => {
  it('mengisi field kosong orang/karakter/karya + label, idempoten, tidak menimpa edit user', async () => {
    const data = {
      persons: [
        {
          person: 'Yang Chao Yue',
          aliases: ['Yang Chaoyue'],
          birthDate: '1998-07-31',
          birthPlace: 'Dafeng, Yancheng, Jiangsu',
          nationality: 'Tiongkok',
          occupation: 'Aktris',
          biography: 'Bio riset Yang Chao Yue.',
        },
        {
          person: 'Sudah Diedit User',
          birthDate: '2000-12-31',
          biography: 'Bio riset yang tidak boleh menimpa.',
        },
        { person: 'Orang Tidak Ada', biography: 'x' },
      ],
      characters: [
        {
          name: 'Grid',
          workTitle: 'Overgeared',
          gender: 'Laki-laki',
          status: 'Hidup',
          species: 'Manusia',
          occupationTitle: 'Blacksmith legendaris',
          personality: 'Pekerja keras dan setia pada keluarganya.',
        },
      ],
      relationships: [
        {
          fromName: 'Grid',
          toName: 'Irene',
          workTitle: 'Overgeared',
          type: 'partner',
          label: 'wife',
          description: 'Istri pertama Grid.',
        },
        {
          fromName: 'Leo Plove',
          toName: 'Chelsea Lewellin',
          workTitle: 'The Legendary Hero is an Academy Honors Student',
          type: 'partner',
          label: 'crush_unrequited',
          description: 'Naksir sepihak, bukan pasangan.',
        },
      ],
      works: [
        // Deskripsi seed Overgeared sekarang panjang (v1.7.8) -> proposal, tidak ditimpa.
        { title: 'Overgeared', description: 'Sinopsis proposal yang jauh lebih panjang '.repeat(20) },
        { title: 'Karya Tidak Ada', description: 'x'.repeat(300) },
      ],
    };
    const first = await bulkApplyDetailBackfill(data);
    const byName = new Map(first.map((r) => [r.name, r]));
    expect(byName.get('Yang Chao Yue')?.status).toBe('ok');
    expect(byName.get('Yang Chao Yue')?.filled).toContain('birthDate');
    expect(byName.get('Orang Tidak Ada')?.status).toBe('not-found');
    expect(byName.get('Overgeared')?.status).toBe('skipped');
    expect(byName.get('Karya Tidak Ada')?.status).toBe('not-found');

    const { eq } = await import('drizzle-orm');
    const edited = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.id, 'person-user-edited'));
    expect(edited[0]?.biography).toBe('Bio tulisan user sendiri, jangan ditimpa.');
    expect(edited[0]?.birthDate).toBe('1990-01-02');

    // Label sepihak tidak pernah jadi partner.
    const rels = await db.select().from(schema.characterRelationships);
    const chelsea = rels.find((r) => r.fromId === 'leo-plove' && r.toId === 'chelsea-lewellin');
    expect(chelsea?.label).toBe('crush_unrequited');
    expect(chelsea?.type).toBe('other');
    const irene = rels.find((r) => r.fromId === 'grid' && r.toId === 'irene');
    expect(irene?.label).toBe('wife');
    expect(irene?.type).toBe('partner');

    const second = await bulkApplyDetailBackfill(data);
    expect(second.filter((r) => r.status === 'ok')).toHaveLength(0);
  });

  it('label yang sudah terisi dan berbeda = konflik dilaporkan, tidak ditimpa', async () => {
    const results = await bulkApplyDetailBackfill({
      relationships: [
        {
          fromName: 'Grid',
          toName: 'Irene',
          workTitle: 'Overgeared',
          type: 'other',
          label: 'friend',
        },
      ],
    });
    expect(results[0]?.status).toBe('skipped');
    expect(results[0]?.error).toContain('tidak ditimpa');
    const { and, eq } = await import('drizzle-orm');
    const rows = await db
      .select()
      .from(schema.characterRelationships)
      .where(
        and(
          eq(schema.characterRelationships.fromId, 'grid'),
          eq(schema.characterRelationships.toId, 'irene'),
        ),
      );
    expect(rows[0]?.label).toBe('wife');
  });
});

describe('bulkApplyDetailBackfill nama berkurung (regresi v1.7.9)', () => {
  it('entri "Dong Sicheng" cocok ke DB "Winwin (Dong Si Cheng)" lewat varian kurung', async () => {
    const now = Date.now();
    await db.insert(schema.persons).values([
      {
        id: 'person-winwin-v179',
        mdlId: null,
        tmdbId: null,
        name: 'Winwin (Dong Si Cheng)',
        profilePath: null,
        biography: null,
        createdAt: now,
        updatedAt: now,
      },
      // Dua orang yang sama-sama cocok ke varian "Nama Tes" = ambigu.
      {
        id: 'person-ambigu-a',
        mdlId: null,
        tmdbId: null,
        name: 'Panggung (Nama Tes)',
        profilePath: null,
        biography: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'person-ambigu-b',
        mdlId: null,
        tmdbId: null,
        name: 'Nama Tes',
        profilePath: null,
        biography: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const results = await bulkApplyDetailBackfill({
      persons: [
        {
          person: 'Dong Sicheng',
          aliases: ['WinWin', 'Winwin', 'Dong Si Cheng', '董思成'],
          birthDate: '1997-10-28',
          birthPlace: 'Wenzhou, Zhejiang, Tiongkok',
          biography: 'Bio riset Dong Sicheng.',
        },
        { person: 'Nama Tes', biography: 'Tidak boleh masuk ke siapa pun.' },
      ],
    });
    expect(results[0]?.status).toBe('ok');
    expect(results[0]?.filled).toContain('birthDate');
    expect(results[1]?.status).toBe('not-found');
    expect(results[1]?.error).toContain('ambiguous');

    const { eq } = await import('drizzle-orm');
    const winwin = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.id, 'person-winwin-v179'));
    expect(winwin[0]?.birthDate).toBe('1997-10-28');
    expect(winwin[0]?.biography).toBe('Bio riset Dong Sicheng.');
    expect(winwin[0]?.detailImportant).toBe(1);
    const ambigu = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.id, 'person-ambigu-b'));
    expect(ambigu[0]?.biography).toBeNull();

    // Idempoten: ulangan tidak mengisi apa pun lagi.
    const again = await bulkApplyDetailBackfill({
      persons: [
        {
          person: 'Dong Sicheng',
          aliases: ['Winwin'],
          birthDate: '1997-10-28',
          biography: 'Bio riset Dong Sicheng.',
        },
      ],
    });
    expect(again[0]?.status).toBe('skipped');
  });

  it('personNameVariants memecah kurung, latin, dan CJK', async () => {
    const { personNameVariants } = await import('../lib/person-socials.js');
    const winwin = personNameVariants('Winwin (Dong Si Cheng)');
    expect(winwin).toContain('winwin');
    expect(winwin).toContain('dongsicheng');
    const mdl = personNameVariants('Winwin (WINWIN; nama asli Dong Si Cheng 董思成)');
    expect(mdl).toContain('winwin');
    expect(mdl).toContain('dongsicheng');
    expect(mdl).toContain('董思成');
    expect(personNameVariants('Yang Chao Yue (杨超越)')).toContain('yangchaoyue');
    expect(personNameVariants('Yang Chao Yue (杨超越)')).toContain('杨超越');
  });
});

describe('backfill aktor (v1.7.8)', () => {
  it('pendukung tidak penting ditolak 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/persons/backfill',
      payload: { personId: 'person-support-v178' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('bukan pemeran utama');
  });

  it('MDL 403 dilaporkan sebagai failed dengan alasan, bukan gagal diam-diam', async () => {
    const { eq } = await import('drizzle-orm');
    await db
      .update(schema.persons)
      .set({ biography: null })
      .where(eq(schema.persons.id, 'person-yang-v178'));
    mdlBlocked = true;
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/persons/backfill',
        payload: { personId: 'person-yang-v178' },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        summary: { failed: number };
        results: { status: string; error: string | null }[];
      };
      expect(body.summary.failed).toBe(1);
      expect(body.results[0]?.status).toBe('failed');
      expect(body.results[0]?.error).toContain('MyDramaList');
      expect(body.results[0]?.error).toMatch(/403|Forbidden|blocked/i);
    } finally {
      mdlBlocked = false;
    }
  });

  it('mengisi bio/tanggal lahir dari body MDL hanya field kosong', async () => {
    // Kosongkan lagi hasil bulk-apply supaya backfill punya yang diisi,
    // tapi biarkan nationality tulisan user untuk membuktikan tidak ditimpa.
    const { eq } = await import('drizzle-orm');
    await db
      .update(schema.persons)
      .set({ biography: null, birthDate: null, birthPlace: null, nationality: 'Tiongkok (user)' })
      .where(eq(schema.persons.id, 'person-yang-v178'));
    const res = await app.inject({
      method: 'POST',
      url: '/api/persons/backfill',
      payload: { personId: 'person-yang-v178' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      results: { status: string; filled: string[]; source: string | null }[];
    };
    expect(body.results[0]?.status).toBe('filled');
    expect(body.results[0]?.source).toContain('MyDramaList');
    expect(body.results[0]?.filled).toContain('birthDate');

    const person = await app.inject({ method: 'GET', url: '/api/persons/person-yang-v178' });
    const detail = person.json() as {
      biography: string;
      birthDate: string;
      birthPlace: string;
      nationality: string;
      detailImportant: boolean;
      isMainCast: boolean;
    };
    expect(detail.biography).toContain('Rocket Girls 101');
    expect(detail.birthDate).toBe('1998-07-31');
    expect(detail.birthPlace).toContain('Dafeng');
    expect(detail.nationality).toBe('Tiongkok (user)');
    expect(detail.detailImportant).toBe(true);
    expect(detail.isMainCast).toBe(true);
  });

  it('parser MDL mengambil Born/Birthplace/Nationality/Also Known As + biography body', async () => {
    const { parseMdlPersonPage, parseMdlBornDate } = await import('../lib/mydramalist.js');
    const detail = parseMdlPersonPage(MDL_PERSON_HTML);
    expect(detail.birthDate).toBe('1998-07-31');
    expect(detail.birthPlace).toContain('Dafeng');
    expect(detail.nationality).toBe('Chinese');
    expect(detail.altNames).toContain('Yang Chaoyue');
    expect(detail.biography).toContain('Rocket Girls 101');
    expect(parseMdlBornDate('31 July 1998')).toBe('1998-07-31');
    expect(parseMdlBornDate('tidak tahu')).toBeNull();
  });
});

describe('relationship label + CRUD (v1.7.8)', () => {
  it('detail karakter membawa label Indonesia + grup; pendukung penting tetap klikable', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters/grid' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      gender: string | null;
      relationships: {
        label: string | null;
        displayLabelId: string | null;
        toCharacter: { name: string; detailImportant?: boolean };
      }[];
    };
    const wives = body.relationships.filter((r) => r.label === 'wife');
    expect(wives).toHaveLength(6);
    expect(wives.every((r) => r.displayLabelId === 'Istri')).toBe(true);
    expect(wives.every((r) => r.toCharacter.detailImportant === true)).toBe(true);
  });

  it('POST/PATCH/DELETE relasi: label menentukan type, duplikat 409', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/characters/eugene-lionhart/relationships',
      payload: { toCharacterId: 'sienna-merdein', label: 'lover' },
    });
    // Seed v1.7.8 sudah punya Eugene -> Sienna lover, jadi duplikat.
    expect(created.statusCode).toBe(409);

    const rels = await app.inject({
      method: 'GET',
      url: '/api/characters/eugene-lionhart/relationships',
    });
    const list = rels.json() as { id: string; label: string | null; type: string }[];
    const sienna = list.find((r) => r.label === 'lover');
    expect(sienna?.type).toBe('partner');

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/characters/eugene-lionhart/relationships/${sienna?.id}`,
      payload: { description: 'Kekasih Eugene (diedit tes).' },
    });
    expect(patched.statusCode).toBe(200);
  });

  it('daftar karakter membawa role + detailImportant', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters?limit=100' });
    const body = res.json() as {
      items: { id: string; role?: string; detailImportant?: number }[];
    };
    const leo = body.items.find((c) => c.id === 'leo-plove');
    expect(leo?.role).toBe('main');
    expect(leo?.detailImportant).toBe(1);
  });
});

describe('progress halaman buku (v1.7.8)', () => {
  it('create/patch currentPage + totalPage persen + riwayat halaman', async () => {
    const work = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Buku Tes Halaman', mediaType: 'novel', status: 'reading', totalPage: 400 },
    });
    expect(work.statusCode).toBe(201);
    const workId = (work.json() as { id: string; totalPage: number }).id;
    expect((work.json() as { totalPage: number }).totalPage).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'reading', currentPage: 100, currentVolume: 2 },
    });
    expect(created.statusCode).toBe(201);
    const progressId = (created.json() as { id: string }).id;
    expect((created.json() as { currentPage: number }).currentPage).toBe(100);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progressId}`,
      payload: { currentPage: 200 },
    });
    expect(patched.statusCode).toBe(200);

    const byWork = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
    expect((byWork.json() as { progressPercent: number }).progressPercent).toBe(50);

    const history = await app.inject({
      method: 'GET',
      url: `/api/progress/${progressId}/history?limit=100`,
    });
    const items = (history.json() as { items: { page: number | null }[] }).items;
    expect(items.some((h) => h.page === 200)).toBe(true);
    expect(items.some((h) => h.page === 100)).toBe(true);
  });
});

describe('PELY label + bio (v1.7.8)', () => {
  it('"istri grid berapa" tetap 6, "istri leo berapa" tetap 0 istri 2 pacar', async () => {
    const grid = await chat('istri grid berapa');
    expect(grid.body.message.content).toContain('6 istri');
    const leo = await chat('istri leo berapa');
    expect(leo.body.message.content).toContain('belum punya istri');
    expect(leo.body.message.content).toContain('Lysinas');
    expect(leo.body.message.content).toContain('Luna Rubinance');
  });

  it('"selir grid siapa" jujur nol; "yang naksir leo siapa" menyebut naksir sepihak', async () => {
    const selir = await chat('selir grid siapa');
    expect(selir.body.intent).toBe('GET_RELATIONSHIPS');
    expect(selir.body.message.content).toMatch(/tidak punya selir|belum punya selir|0 selir/i);
    const naksir = await chat('yang naksir leo siapa');
    expect(naksir.body.intent).toBe('GET_RELATIONSHIPS');
    expect(naksir.body.message.content).toContain('Chelsea');
    expect(naksir.body.message.content).not.toMatch(/Leo Plove punya \d+ istri/);
  });

  it('"tanggal lahir yang chao yue kapan" menjawab dari infobox aktor', async () => {
    const res = await chat('tanggal lahir yang chao yue kapan');
    expect(res.body.intent).toBe('GET_PERSON_DETAIL');
    expect(res.body.message.content).toContain('31 Juli 1998');
  });

  it('"bio grid" menjawab deskripsi karakter', async () => {
    const res = await chat('bio grid');
    expect(res.body.intent).toBe('GET_PERSON_DETAIL');
    expect(res.body.message.content).toContain('Grid');
    expect(res.body.message.content.length).toBeGreaterThan(40);
  });
});

describe('wiki ensiklopedia (v1.7.8)', () => {
  it('seed punya 11 halaman wiki karya utama, dashboard menghitungnya', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/wiki?limit=100' });
    expect(list.statusCode).toBe(200);
    const body = list.json() as {
      total: number;
      items: { title: string; spoilerLevel: string; sourceVerification: string }[];
    };
    expect(body.total).toBe(11);
    expect(body.items.some((p) => p.title.startsWith('Overgeared'))).toBe(true);
    expect(body.items.every((p) => p.sourceVerification === 'community')).toBe(true);

    const dash = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect((dash.json() as { wikiPages: number }).wikiPages).toBe(11);
  });

  it('bulk-apply wiki idempoten dan tidak menimpa wiki edit user', async () => {
    const entry = {
      workTitle: 'Overgeared',
      title: 'Overgeared — Wiki',
      contentMarkdown: '# Overgeared\n\nVersi riset yang tidak boleh menimpa.',
      spoilerLevel: 'major',
      sourceVerification: 'community',
    };
    const first = await bulkApplyDetailBackfill({ wikiPages: [entry] });
    expect(first[0]?.kind).toBe('wiki');
    expect(first[0]?.status).toBe('skipped');

    // Karya baru tanpa wiki -> dibuat sekali, ulangan skipped.
    const work = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Karya Wiki Tes', mediaType: 'manhwa', status: 'reading' },
    });
    expect(work.statusCode).toBe(201);
    const created = await bulkApplyDetailBackfill({
      wikiPages: [
        {
          workTitle: 'Karya Wiki Tes',
          title: 'Karya Wiki Tes — Wiki',
          contentMarkdown: '# Karya Wiki Tes\n\nIsi wiki.',
          spoilerLevel: 'mild',
          sourceVerification: 'community',
        },
        { workTitle: 'Karya Tidak Ada', title: 'X — Wiki', contentMarkdown: 'x' },
      ],
    });
    expect(created[0]?.status).toBe('ok');
    expect(created[1]?.status).toBe('not-found');
    const again = await bulkApplyDetailBackfill({
      wikiPages: [
        {
          workTitle: 'Karya Wiki Tes',
          title: 'Karya Wiki Tes — Wiki',
          contentMarkdown: '# Diganti\n\nTidak boleh menimpa.',
        },
      ],
    });
    expect(again[0]?.status).toBe('skipped');
    const list = await app.inject({
      method: 'GET',
      url: `/api/wiki?workId=${(work.json() as { id: string }).id}`,
    });
    const items = (list.json() as { items: { contentMarkdown: string }[] }).items;
    expect(items[0]?.contentMarkdown).toContain('Isi wiki.');
  });
});

describe('status satu sumber kebenaran + rekonsiliasi (v1.7.9)', () => {
  it('PATCH progress status menyinkronkan works.status; simpan posisi saja tidak mengubah status', async () => {
    const progressRes = await app.inject({
      method: 'GET',
      url: '/api/progress/work/sunshine-through-the-rain',
    });
    expect(progressRes.statusCode).toBe(200);
    const progress = progressRes.json() as { id: string; status: string; currentEpisode: number };
    expect(progress.status).toBe('completed');
    expect(progress.currentEpisode).toBe(24);

    // Simpan episode tanpa status (panel setelah fix) -> tetap completed.
    const saveEpisode = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { currentEpisode: 24 },
    });
    expect(saveEpisode.statusCode).toBe(200);
    expect((saveEpisode.json() as { status: string }).status).toBe('completed');

    // Ubah status lewat progress -> works.status ikut.
    const toWatching = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { status: 'watching' },
    });
    expect(toWatching.statusCode).toBe(200);
    const workAfter = await app.inject({
      method: 'GET',
      url: '/api/works/sunshine-through-the-rain',
    });
    expect((workAfter.json() as { status: string }).status).toBe('watching');

    // Sebaliknya: edit karya -> progress ikut. (v1.8.16: karya seed
    // tidak lolos gate, jadi arah ini diuji dengan status biasa —
    // arah ke `completed` lewat PATCH works diuji di
    // completeness.test.ts dengan karya yang lolos gate.)
    const editWork = await app.inject({
      method: 'PATCH',
      url: '/api/works/sunshine-through-the-rain',
      payload: { status: 'reading' },
    });
    expect(editWork.statusCode).toBe(200);
    const progressAfter = await app.inject({
      method: 'GET',
      url: '/api/progress/work/sunshine-through-the-rain',
    });
    expect((progressAfter.json() as { status: string }).status).toBe('reading');
  });

  it('rekonsiliasi: planned Ep. 24/24 + karya completed -> completed; planned belum mencapai total tidak disentuh', async () => {
    const { eq } = await import('drizzle-orm');
    // Simulasikan kerusakan lama: panel default Rencana menimpa.
    await db
      .update(schema.works)
      .set({ status: 'completed', totalEpisode: 24 })
      .where(eq(schema.works.id, 'sunshine-through-the-rain'));
    await db
      .update(schema.readingProgress)
      .set({ status: 'planned', currentEpisode: 24 })
      .where(eq(schema.readingProgress.workId, 'sunshine-through-the-rain'));
    // Planned yang belum mencapai total: jangan disentuh.
    await db
      .update(schema.works)
      .set({ status: 'completed', totalEpisode: 29 })
      .where(eq(schema.works.id, 'never-ending-summer'));
    await db
      .update(schema.readingProgress)
      .set({ status: 'planned', currentEpisode: 3 })
      .where(eq(schema.readingProgress.workId, 'never-ending-summer'));

    const results = await bulkApplyDetailBackfill({});
    const reconciliation = results.find((r) => r.name === 'Rekonsiliasi status progress');
    expect(reconciliation?.status).toBe('ok');
    expect(reconciliation?.filled).toContain('Sunshine Through the Rain');

    const sunshine = await app.inject({
      method: 'GET',
      url: '/api/progress/work/sunshine-through-the-rain',
    });
    expect((sunshine.json() as { status: string }).status).toBe('completed');
    const planned = await app.inject({
      method: 'GET',
      url: '/api/progress/work/never-ending-summer',
    });
    expect((planned.json() as { status: string }).status).toBe('planned');

    // Idempoten.
    const again = await bulkApplyDetailBackfill({});
    expect(again.find((r) => r.name === 'Rekonsiliasi status progress')?.status).toBe('skipped');
  });
});

describe('promosi pendukung penting migrasi 0021 (v1.7.9)', () => {
  it('top-3 billing support + aktor multi-karya + karakter relationship/event dipromosikan; sisanya teks biasa', async () => {
    const now = Date.now();
    const person = (id: string, name: string) => ({
      id,
      mdlId: null,
      tmdbId: null,
      name,
      profilePath: null,
      biography: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.persons).values([
      person('sup-1', 'Support Satu'),
      person('sup-2', 'Support Dua'),
      person('sup-3', 'Support Tiga'),
      person('sup-4', 'Support Empat'),
      person('guest-1', 'Tamu Kecil'),
      person('multi-1', 'Aktor Sering Muncul'),
    ]);
    const cast = (
      id: string,
      workId: string,
      personId: string,
      role: string,
      orderIndex: number,
    ) => ({
      id,
      workId,
      personId,
      characterName: `Tokoh ${personId}`,
      role,
      orderIndex,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.workCast).values([
      cast('cast-sup-1', 'overgeared', 'sup-1', 'support', 0),
      cast('cast-sup-2', 'overgeared', 'sup-2', 'support', 1),
      cast('cast-sup-3', 'overgeared', 'sup-3', 'support', 2),
      cast('cast-sup-4', 'overgeared', 'sup-4', 'support', 3),
      cast('cast-guest-1', 'overgeared', 'guest-1', 'guest', 0),
      cast('cast-multi-a', 'overgeared', 'multi-1', 'support', 99),
      cast('cast-multi-b', 'damn-reincarnation', 'multi-1', 'support', 99),
    ]);
    const character = (id: string, name: string) => ({
      id,
      workId: 'overgeared',
      name,
      description: '',
      personality: '',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.characters).values([
      character('npc-rival', 'Rival Penting'),
      character('npc-event', 'Tokoh Event'),
      character('npc-plain', 'NPC Lewat'),
    ]);
    await db.insert(schema.characterRelationships).values({
      id: 'rel-grid-rival',
      fromId: 'grid',
      toId: 'npc-rival',
      type: 'rival',
      label: 'rival',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.events).values({
      id: 'event-tes-0021',
      workId: 'overgeared',
      title: 'Event Tes',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.eventParticipants).values({
      id: 'event-part-tes-0021',
      eventId: 'event-tes-0021',
      characterId: 'npc-event',
      createdAt: now,
    });

    // Jalankan SQL migrasi 0021 apa adanya terhadap fixture di atas
    // (di DB live migrasi ini jalan sekali saat deploy).
    const { readFileSync } = await import('node:fs');
    const { sqlite } = await import('../db/index.js');
    const sql = readFileSync(
      new URL('../../drizzle/0021_important_supporting.sql', import.meta.url),
      'utf8',
    );
    sqlite.exec(sql);

    const persons = await db.select().from(schema.persons);
    const important = (id: string) => persons.find((p) => p.id === id)?.detailImportant;
    expect(important('sup-1')).toBe(1);
    expect(important('sup-2')).toBe(1);
    expect(important('sup-3')).toBe(1);
    expect(important('sup-4')).toBe(0);
    expect(important('guest-1')).toBe(0);
    expect(important('multi-1')).toBe(1);

    const chars = await db.select().from(schema.characters);
    const charImportant = (id: string) => chars.find((c) => c.id === id)?.detailImportant;
    expect(charImportant('npc-rival')).toBe(1);
    expect(charImportant('npc-event')).toBe(1);
    expect(charImportant('npc-plain')).toBe(0);
  });
});
