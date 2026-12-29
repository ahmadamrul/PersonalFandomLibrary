import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// PELY tests. pelyRoutes is wired into routes/index.ts, so the shared
// setupTestServer (temp DB + seed) is all this file needs.

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('pely');
});

afterAll(async () => {
  await app.close();
});

interface ChatReply {
  conversationId: string;
  message: {
    id: string;
    role: string;
    content: string;
    links: { label: string; href: string }[];
    createdAt: number;
  };
  intent: string;
  pendingConfirmation?: { actionId: string; summary: string; danger: boolean };
}

async function chat(
  message: string,
  conversationId?: string,
): Promise<{ status: number; body: ChatReply }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/pely/chat',
    payload: conversationId === undefined ? { message } : { message, conversationId },
  });
  return { status: res.statusCode, body: res.json() as ChatReply };
}

async function confirm(
  conversationId: string,
  actionId: string,
  confirmed: boolean,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/pely/chat/confirm',
    payload: { conversationId, actionId, confirmed },
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

describe('pely: intent detection + search over seed data', () => {
  it('SEARCH_WORK finds the seeded Overgeared work', async () => {
    const { status, body } = await chat('cari novel Overgeared');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Overgeared');
    expect(body.message.links.some((l) => l.href === '/library/overgeared')).toBe(true);
  });

  it('SEARCH_CHARACTER finds the seeded Grid character', async () => {
    const { status, body } = await chat('cari karakter Grid');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_CHARACTER');
    expect(body.message.content).toContain('Grid');
    expect(body.message.links.some((l) => l.href === '/characters/grid')).toBe(true);
  });

  it('SEARCH_THEORY finds the 1312 theory', async () => {
    const { status, body } = await chat('cari teori 1312');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_THEORY');
    expect(body.message.content).toContain('1312');
  });

  it('SEARCH_UNIVERSE finds the Satisfy universe', async () => {
    const { status, body } = await chat('cari universe Satisfy');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_UNIVERSE');
    expect(body.message.content).toContain('Satisfy');
  });

  it('GET_PROGRESS lists what is currently being read', async () => {
    const { status, body } = await chat('lagi baca apa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_PROGRESS');
    expect(body.message.content).toContain('Legendary Hero');
  });

  it('"apa yang lagi gue baca" maps to GET_PROGRESS', async () => {
    const { status, body } = await chat('Apa yang lagi gue baca?');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_PROGRESS');
    expect(body.message.content).toContain('Legendary Hero');
  });

  it('"periksa library gue" maps to FIND_INCOMPLETE_DATA', async () => {
    const { status, body } = await chat('Periksa library gue');
    expect(status).toBe(200);
    expect(body.intent).toBe('FIND_INCOMPLETE_DATA');
    expect(body.message.content).toContain('belum punya cover');
  });

  it('"cari karakter dari Overgeared" lists that work\'s characters', async () => {
    const { status, body } = await chat('Cari karakter dari Overgeared');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_CHARACTER');
    expect(body.message.content).toContain('Grid');
    expect(body.message.links.some((l) => l.href === '/characters/grid')).toBe(true);
  });

  it('GET_LIBRARY_STATS reports real seed counts', async () => {
    const { status, body } = await chat('berapa banyak karya di library');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_LIBRARY_STATS');
    expect(body.message.content).toContain('11 karya');
    expect(body.message.content).toContain('30 karakter');
  });

  it('FIND_INCOMPLETE_DATA lists works without a cover', async () => {
    const { status, body } = await chat('karya tanpa cover');
    expect(status).toBe(200);
    expect(body.intent).toBe('FIND_INCOMPLETE_DATA');
    expect(body.message.content).toContain('belum punya cover');
    expect(body.message.content).toContain('Overgeared');
  });

  it('FIND_DUPLICATES reports no duplicates in the seed', async () => {
    const { status, body } = await chat('ada duplikat nggak');
    expect(status).toBe(200);
    expect(body.intent).toBe('FIND_DUPLICATES');
    expect(body.message.content).toContain('tidak ada duplikat');
  });

  it('empty search says "tidak ada" without inventing data', async () => {
    const { status, body } = await chat('cari novel zzzqqq tidak ada');
    expect(status).toBe(200);
    expect(body.message.content).toContain('tidak ada');
  });

  it('multi-match returns choices instead of guessing one', async () => {
    const { status, body } = await chat('cari karakter a');
    expect(status).toBe(200);
    expect(body.message.content).toContain('beberapa');
    expect(body.message.links.length).toBeGreaterThan(1);
  });

  it('HELP explains what PELY can do', async () => {
    const { status, body } = await chat('bantu dong');
    expect(status).toBe(200);
    expect(body.intent).toBe('HELP');
    expect(body.message.content).toContain('PELY');
  });
});

describe('pely: round 2 — slang, fuzzy, combined filters, FTS5 fallback', () => {
  it('exact user query: "mahwa harem ongoing yang blum gua baca" is a filtered search, not UNKNOWN', async () => {
    const { status, body } = await chat('mahwa harem ongoing yang blum gua baca');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    // Seed data has no work with genre Harem, so the honest answer is
    // "tidak ada" for those filters — never UNKNOWN, never invented.
    expect(body.message.content).toContain('Tidak ada');
    expect(body.message.content).toContain('Harem');
    expect(body.message.content).not.toContain('belum paham');
  });

  it('"cari manhwa harem yg blm tamat" is the same filtered search', async () => {
    const { status, body } = await chat('cari manhwa harem yg blm tamat');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Tidak ada');
    expect(body.message.content).not.toContain('belum paham');
  });

  it('"manhwa fantasi ongoing yang belum selesai" lists the two reading manhwa, not Overgeared', async () => {
    const { status, body } = await chat('manhwa fantasi ongoing yang belum selesai');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Legendary Hero');
    expect(body.message.content).toContain('Damn Reincarnation');
    expect(body.message.content).not.toContain('Overgeared');
  });

  it('"novel fantasi yang lagi gue baca" is a filtered search (honestly empty: no novel media type in seed)', async () => {
    const { status, body } = await chat('novel fantasi yang lagi gue baca');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Tidak ada');
  });

  it('"rekomendasi drama romance yang belum gue tonton" suggests planned dramas, not completed ones', async () => {
    const { status, body } = await chat('rekomendasi drama romance yang belum gue tonton');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Never Ending Summer');
    expect(body.message.content).not.toContain('Sunshine Through the Rain');
  });

  it('"yang belum gue tonton" lists unfinished works only', async () => {
    const { status, body } = await chat('yang belum gue tonton');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Legendary Hero');
    expect(body.message.content).not.toContain('Overgeared');
    expect(body.message.content).not.toContain('Sunshine Through the Rain');
  });

  it('typo "Overgared" still finds Overgeared via fuzzy matching', async () => {
    const { status, body } = await chat('cari manhwa Overgared');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_WORK');
    expect(body.message.content).toContain('Overgeared');
    expect(body.message.links.some((l) => l.href === '/library/overgeared')).toBe(true);
  });

  it('"cari teori tentang harem" still goes to SEARCH_THEORY, not the work filter', async () => {
    const { status, body } = await chat('cari teori tentang harem');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_THEORY');
    expect(body.message.content).toContain('harem');
  });

  it('FTS5 fallback: bare keyword "Grid" returns results instead of UNKNOWN', async () => {
    const { status, body } = await chat('Grid');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_FALLBACK');
    expect(body.message.content).toContain('Yang aku temukan');
    expect(body.message.content).toContain('Grid');
  });

  it('fallback lists a discussion once, not twice (FTS5 + substring used to duplicate it)', async () => {
    // "inzoi" matches no intent, but matches the seeded inZOI discussion
    // in FTS5 (title/content, migration 0008) — the old extra substring
    // pass listed the same discussion a second time.
    const { status, body } = await chat('inzoi');
    expect(status).toBe(200);
    expect(body.intent).toBe('SEARCH_FALLBACK');
    const title = 'Preset inZOI Canvas dari cast favorit';
    expect(body.message.content).toContain(title);
    expect(body.message.content.split(title).length - 1).toBe(1);
    expect(body.message.links.filter((l) => l.label.includes('inZOI')).length).toBe(1);
  });

  it('UNKNOWN only when the keyword is nowhere in the data, with suggested questions', async () => {
    const { status, body } = await chat('asdfqwer zxcv');
    expect(status).toBe(200);
    expect(body.intent).toBe('UNKNOWN');
    expect(body.message.content).toContain('belum paham');
    expect(body.message.content).toContain('manhwa harem');
  });
});

describe('pely: two-step mutations (confirm flow)', () => {
  it('CREATE_NOTE proposes, does not write, then executes on confirm', async () => {
    const before = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=overgeared&limit=100',
    });
    expect((before.json() as { total: number }).total).toBe(0);

    const { status, body } = await chat('tambah catatan buat Overgeared: "Grid itu pandai besi"');
    expect(status).toBe(200);
    expect(body.intent).toBe('CREATE_NOTE');
    expect(body.pendingConfirmation).toBeDefined();
    expect(body.pendingConfirmation?.summary).toContain('menambah catatan');

    // Without confirm nothing changed.
    const mid = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=overgeared&limit=100',
    });
    expect((mid.json() as { total: number }).total).toBe(0);

    const confirmed = await confirm(
      body.conversationId,
      body.pendingConfirmation?.actionId ?? '',
      true,
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('executed');

    const after = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=overgeared&limit=100',
    });
    const afterBody = after.json() as { total: number; items: { title: string }[] };
    expect(afterBody.total).toBe(1);
    expect(afterBody.items[0]?.title).toBe('Grid itu pandai besi');
  });

  it('UPDATE_PROGRESS proposes, does not write, then executes on confirm', async () => {
    const before = await app.inject({
      method: 'GET',
      url: '/api/progress/work/damn-reincarnation',
    });
    expect((before.json() as { currentChapter: number }).currentChapter).toBe(21);

    const { status, body } = await chat('update progress Damn Reincarnation sampai chapter 22');
    expect(status).toBe(200);
    expect(body.intent).toBe('UPDATE_PROGRESS');
    expect(body.pendingConfirmation).toBeDefined();

    const mid = await app.inject({
      method: 'GET',
      url: '/api/progress/work/damn-reincarnation',
    });
    expect((mid.json() as { currentChapter: number }).currentChapter).toBe(21);

    const confirmed = await confirm(
      body.conversationId,
      body.pendingConfirmation?.actionId ?? '',
      true,
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('executed');

    const after = await app.inject({
      method: 'GET',
      url: '/api/progress/work/damn-reincarnation',
    });
    expect((after.json() as { currentChapter: number }).currentChapter).toBe(22);
  });

  it('declining a confirmation cancels without writing', async () => {
    const before = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=overgeared&limit=100',
    });
    const beforeTotal = (before.json() as { total: number }).total;

    const { body } = await chat('tambah catatan buat Overgeared: "catatan yang batal"');
    expect(body.pendingConfirmation).toBeDefined();

    const declined = await confirm(
      body.conversationId,
      body.pendingConfirmation?.actionId ?? '',
      false,
    );
    expect(declined.status).toBe(200);
    expect(declined.body.status).toBe('cancelled');

    const after = await app.inject({
      method: 'GET',
      url: '/api/notes?workId=overgeared&limit=100',
    });
    expect((after.json() as { total: number }).total).toBe(beforeTotal);
  });

  it('confirming a fake actionId returns 404', async () => {
    const { body } = await chat('cari novel Overgeared');
    const res = await confirm(body.conversationId, 'action-yang-tidak-ada', true);
    expect(res.status).toBe(404);
  });

  it('delete requests are refused and nothing is deleted', async () => {
    const { status, body } = await chat('hapus novel Overgeared');
    expect(status).toBe(200);
    expect(body.message.content).toContain('tidak bisa menghapus');

    const works = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect((works.json() as { total: number }).total).toBe(11);
  });
});

describe('pely: conversations + provider', () => {
  it('conversation title comes from the first message; list + detail work', async () => {
    const { body } = await chat('cari novel Overgeared');
    expect(body.conversationId).toBeTruthy();

    const list = await app.inject({ method: 'GET', url: '/api/pely/conversations' });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as {
      conversations: { id: string; title: string }[];
    };
    const found = listBody.conversations.find((c) => c.id === body.conversationId);
    expect(found?.title).toBe('cari novel Overgeared');

    const detail = await app.inject({
      method: 'GET',
      url: `/api/pely/conversations/${body.conversationId}`,
    });
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json() as {
      conversation: { id: string };
      messages: { role: string; content: string }[];
    };
    expect(detailBody.conversation.id).toBe(body.conversationId);
    expect(detailBody.messages.length).toBe(2);
    expect(detailBody.messages[0]?.role).toBe('user');
    expect(detailBody.messages[1]?.role).toBe('pely');
  });

  it('continuing a conversation appends to it', async () => {
    const first = await chat('lagi baca apa');
    const second = await chat('berapa banyak karya di library', first.body.conversationId);
    expect(second.status).toBe(200);
    expect(second.body.conversationId).toBe(first.body.conversationId);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/pely/conversations/${first.body.conversationId}`,
    });
    const detailBody = detail.json() as { messages: unknown[] };
    expect(detailBody.messages.length).toBe(4);
  });

  it('deleting a conversation removes it (messages cascade)', async () => {
    const { body } = await chat('cari teori 1312');
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/pely/conversations/${body.conversationId}`,
    });
    expect(deleted.statusCode).toBe(204);

    const gone = await app.inject({
      method: 'GET',
      url: `/api/pely/conversations/${body.conversationId}`,
    });
    expect(gone.statusCode).toBe(404);
  });

  it('provider is local; other providers are rejected with 400', async () => {
    const current = await app.inject({ method: 'GET', url: '/api/pely/provider' });
    expect(current.statusCode).toBe(200);
    expect(current.json()).toEqual({ provider: 'local', available: true });

    const rejected = await app.inject({
      method: 'PUT',
      url: '/api/pely/provider',
      payload: { provider: 'openai' },
    });
    expect(rejected.statusCode).toBe(400);

    const accepted = await app.inject({
      method: 'PUT',
      url: '/api/pely/provider',
      payload: { provider: 'local' },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ provider: 'local', available: true });
  });
});

describe('pely: relationship questions (GET_RELATIONSHIPS)', () => {
  it('exact user query: "istri grid berapa" answers 6 wives from real relationship rows', async () => {
    const { status, body } = await chat('istri grid berapa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_RELATIONSHIPS');
    // All six partner rows for Grid are wives in the seed data — Irene,
    // Basara, Mercedes, Marie Rose, Yura, Jishuka. Basara is the one the
    // old FTS5 fallback missed.
    expect(body.message.content).toContain('6 istri');
    expect(body.message.content).toContain('Irene');
    expect(body.message.content).toContain('Basara');
    expect(body.message.content).toContain('Mercedes');
    expect(body.message.content).toContain('Marie Rose');
    expect(body.message.content).toContain('Yura');
    expect(body.message.content).toContain('Jishuka');
    expect(body.message.links.some((l) => l.href === '/characters/basara-ella-von-saharan')).toBe(
      true,
    );
  });

  it('"istri leo berapa" answers 0 wives but 2 lovers — never calls them wives', async () => {
    const { status, body } = await chat('istri leo berapa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_RELATIONSHIPS');
    expect(body.message.content).toContain('belum punya istri');
    expect(body.message.content).toContain('Lysinas');
    expect(body.message.content).toContain('Luna Rubinance');
    expect(body.message.content).not.toMatch(/Leo Plove punya \d+ istri/);
  });

  it('"pacar leo siapa" lists the two lovers with links', async () => {
    const { status, body } = await chat('pacar leo siapa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_RELATIONSHIPS');
    expect(body.message.content).toContain('Lysinas');
    expect(body.message.content).toContain('Luna Rubinance');
    expect(body.message.links.some((l) => l.href === '/characters/lysinas')).toBe(true);
  });

  it('"pasangan zheng yu siapa" lists the drama couple', async () => {
    const { status, body } = await chat('pasangan zheng yu siapa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_RELATIONSHIPS');
    expect(body.message.content).toContain('Chen Yanzhou');
  });

  it('relationship question without a known character asks for the name', async () => {
    const { status, body } = await chat('istri zzz siapa');
    expect(status).toBe(200);
    expect(body.intent).toBe('GET_RELATIONSHIPS');
    expect(body.message.content).toContain('nama karakternya');
  });
});

describe('pely: gate + lock Selesai di eksekusi aksi (v1.8.16, P1-1)', () => {
  async function createMinimalDrama(title: string): Promise<string> {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title, mediaType: 'drama', originCountry: 'china', status: 'watching' },
    });
    expect(created.statusCode).toBe(201);
    return (created.json() as { id: string }).id;
  }

  async function workStatus(workId: string): Promise<string> {
    const res = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
    expect(res.statusCode).toBe(200);
    return (res.json() as { status: string }).status;
  }

  it('"tandai selesai" pada karya gagal gate → konfirmasi 422 INCOMPLETE_WORK, state tidak berubah', async () => {
    const workId = await createMinimalDrama('Drama Pely Gate Gagal');
    const { status, body } = await chat('tandai selesai Drama Pely Gate Gagal');
    expect(status).toBe(200);
    expect(body.intent).toBe('UPDATE_WORK_STATUS');
    expect(body.pendingConfirmation).toBeDefined();
    const pending = body.pendingConfirmation as { actionId: string };

    const denied = await confirm(body.conversationId, pending.actionId, true);
    expect(denied.status).toBe(422);
    expect(
      (denied.body as { error: { code: string } }).error.code,
    ).toBe('INCOMPLETE_WORK');
    expect((denied.body as { missing: unknown[] }).missing.length).toBeGreaterThan(0);
    expect(await workStatus(workId)).toBe('watching');

    // Aksi tetap pending (bukan 500, bukan executed): konfirmasi
    // ulang sesudah karya dilengkapi harus tetap bisa jalan.
    const again = await confirm(body.conversationId, pending.actionId, true);
    expect(again.status).toBe(422);
  });

  it('"update chapter Overgeared sampai 2064" pada baris completed → 422 PROGRESS_LOCKED', async () => {
    const { status, body } = await chat('update chapter Overgeared sampai chapter 2064');
    expect(status).toBe(200);
    expect(body.intent).toBe('UPDATE_PROGRESS');
    expect(body.pendingConfirmation).toBeDefined();
    const pending = body.pendingConfirmation as { actionId: string };

    const denied = await confirm(body.conversationId, pending.actionId, true);
    expect(denied.status).toBe(422);
    expect(
      (denied.body as { error: { code: string } }).error.code,
    ).toBe('PROGRESS_LOCKED');

    const progress = await app.inject({ method: 'GET', url: '/api/progress/work/overgeared' });
    expect(progress.statusCode).toBe(200);
    const row = progress.json() as { currentChapter: number; status: string };
    expect(row.currentChapter).toBe(2059);
    expect(row.status).toBe('completed');
  });

  it('"ubah status menjadi lagi baca" (bukan Selesai) tetap jalan lewat PELY', async () => {
    const workId = await createMinimalDrama('Drama Pely Status Biasa');
    const { status, body } = await chat('ubah status Drama Pely Status Biasa menjadi lagi baca');
    expect(status).toBe(200);
    expect(body.intent).toBe('UPDATE_WORK_STATUS');
    expect(body.pendingConfirmation).toBeDefined();
    const pending = body.pendingConfirmation as { actionId: string };

    const done = await confirm(body.conversationId, pending.actionId, true);
    expect(done.status).toBe(200);
    expect(await workStatus(workId)).toBe('reading');
  });
});
