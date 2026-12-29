import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { WorkAdditionsData } from '../lib/work-additions.js';

// v1.8.4 — (1) Pursuit of Jade via work-additions (karya baru +
// pemeran + karakter + cast + relasi + catatan + progress + rating
// eksternal + link, idempoten, dry-run), (2) Karakter Favorit
// (kolom is_favorite migrasi 0024, PATCH toggle, filter
// ?favorite=true, privat saja).

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let bulkApplyWorkAdditions: (typeof import('../lib/work-additions.js'))['bulkApplyWorkAdditions'];
let workAdditionsData: WorkAdditionsData;

async function createCharacter(name: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/characters',
    payload: { name, description: 'Karakter uji v1.8.4.' },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { id: string }).id;
}

beforeAll(async () => {
  app = await setupTestServer('v184');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  bulkApplyWorkAdditions = (await import('../lib/work-additions.js')).bulkApplyWorkAdditions;
  workAdditionsData = JSON.parse(
    readFileSync(new URL('../db/work-additions.json', import.meta.url), 'utf-8'),
  ) as WorkAdditionsData;
  // Sejak v1.8.7 file ini juga berisi 4 drama baru — test v1.8.4
  // hanya menguji subset Pursuit of Jade (4 drama baru diuji di
  // v187.test.ts).
  const pojPersons = new Set([
    'Zhang Linghe',
    'Tian Xiwei',
    "Kong Xue'er",
    'Deng Kai',
    'Cao Yanning',
  ]);
  workAdditionsData = {
    works: (workAdditionsData.works ?? []).filter((w) => w.title === 'Pursuit of Jade'),
    persons: (workAdditionsData.persons ?? []).filter((p) => pojPersons.has(p.person)),
    characters: (workAdditionsData.characters ?? []).filter(
      (c) => c.workTitle === 'Pursuit of Jade',
    ),
    cast: (workAdditionsData.cast ?? []).filter((c) => c.workTitle === 'Pursuit of Jade'),
    relationships: (workAdditionsData.relationships ?? []).filter(
      (r) => r.workTitle === 'Pursuit of Jade',
    ),
    notes: (workAdditionsData.notes ?? []).filter((n) => n.workTitle === 'Pursuit of Jade'),
    progress: (workAdditionsData.progress ?? []).filter((p) => p.workTitle === 'Pursuit of Jade'),
    externalRatings: (workAdditionsData.externalRatings ?? []).filter(
      (r) => r.workTitle === 'Pursuit of Jade',
    ),
    externalReferences: (workAdditionsData.externalReferences ?? []).filter(
      (r) => r.workTitle === 'Pursuit of Jade',
    ),
  };
});

afterAll(async () => {
  await app.close();
});

describe('Karakter Favorit — API (v1.8.4)', () => {
  let favId: string;
  let plainId: string;

  it('PATCH isFavorite menandai favorit dan mengembalikannya di detail', async () => {
    favId = await createCharacter('Karakter Favorit Uji');
    plainId = await createCharacter('Karakter Biasa Uji');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${favId}`,
      payload: { isFavorite: true },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { isFavorite: number }).isFavorite).toBe(1);

    const detail = await app.inject({ method: 'GET', url: `/api/characters/${favId}` });
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as { isFavorite: number }).isFavorite).toBe(1);
  });

  it('GET ?favorite=true hanya mengembalikan yang favorit', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters?favorite=true&limit=100' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; isFavorite: number }[]; total: number };
    const ids = body.items.map((item) => item.id);
    expect(ids).toContain(favId);
    expect(ids).not.toContain(plainId);
    expect(body.items.every((item) => item.isFavorite === 1)).toBe(true);
  });

  it('PATCH isFavorite=false menghapus dari favorit', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${favId}`,
      payload: { isFavorite: false },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { isFavorite: number }).isFavorite).toBe(0);

    const list = await app.inject({
      method: 'GET',
      url: '/api/characters?favorite=true&limit=100',
    });
    const ids = (list.json() as { items: { id: string }[] }).items.map((item) => item.id);
    expect(ids).not.toContain(favId);
  });

  it('PATCH isFavorite menolak nilai bukan boolean dan id tidak dikenal', async () => {
    const bad = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${plainId}`,
      payload: { isFavorite: 'ya' },
    });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/characters/tidak-ada',
      payload: { isFavorite: true },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('karakter baru default bukan favorit', async () => {
    const detail = await app.inject({ method: 'GET', url: `/api/characters/${plainId}` });
    expect((detail.json() as { isFavorite: number }).isFavorite).toBe(0);
  });
});

describe('work-additions — Pursuit of Jade (v1.8.4)', () => {
  it('dry-run tidak menulis apa pun', async () => {
    const before = await db.select({ id: schema.works.id }).from(schema.works);
    const results = await bulkApplyWorkAdditions(workAdditionsData, { dryRun: true });
    const applied = results.filter((r) => r.status === 'ok');
    expect(applied.length).toBeGreaterThan(0);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    const after = await db.select({ id: schema.works.id }).from(schema.works);
    expect(after.length).toBe(before.length);
  });

  it('real run membuat karya + pemeran + karakter + cast + relasi + catatan + progress + rating + link', async () => {
    // Tian Xiwei sudah ada di DB (seperti di DB live homelab: hanya
    // nama, tanpa tanggal lahir) — script harus memakai baris itu,
    // bukan membuat duplikat.
    const now = Date.now();
    await db.insert(schema.persons).values({
      id: 'person-tian-xiwei-stub',
      tmdbId: null,
      mdlId: null,
      name: 'Tian Xiwei',
      profilePath: null,
      biography: null,
      birthDate: null,
      birthPlace: null,
      nationality: null,
      occupation: null,
      altNames: null,
      detailImportant: 1,
      createdAt: now,
      updatedAt: now,
    });

    const results = await bulkApplyWorkAdditions(workAdditionsData);
    // v1.8.16: PoJ di JSON minta status 'completed' tapi tidak lolos
    // gate di DB scratch (tanpa cover/portrait/filmografi) — sweep
    // akhir run menolaknya, jadi ada 1 hasil 'failed' gate; sisanya
    // bersih dan karya tetap dibuat (sebagai Rencana).
    const failed = results.filter((r) => r.status === 'not-found' || r.status === 'failed');
    expect(failed.length).toBe(1);
    expect(failed[0]?.error ?? '').toContain('gate');
    const byKind = (kind: string) => results.filter((r) => r.kind === kind && r.status === 'ok');
    expect(byKind('work').length).toBe(1);
    expect(byKind('person').length).toBe(5);
    expect(byKind('character').length).toBe(5);
    expect(byKind('cast').length).toBe(5);
    expect(byKind('relationship').length).toBe(2);
    expect(byKind('note').length).toBe(1);
    expect(byKind('progress').length).toBe(1);
    expect(byKind('externalRating').length).toBe(1);
    expect(byKind('externalReference').length).toBe(3);

    const workRows = await db
      .select()
      .from(schema.works)
      .where(eq(schema.works.title, 'Pursuit of Jade'));
    expect(workRows.length).toBe(1);
    const work = workRows[0] as (typeof workRows)[number];
    expect(work.mediaType).toBe('drama');
    expect(work.originCountry).toBe('china');
    expect(work.status).toBe('planned');
    expect(work.rating).toBe(100);
    expect(work.totalEpisode).toBe(40);
    expect(work.totalSeason).toBe(1);
    expect(work.releaseYear).toBe(2026);
    expect(work.originalTitle).toBe('逐玉');
    expect(work.publisher).toBe('Tencent Video & iQIYI');

    const genreRows = await db
      .select({ name: schema.genres.name })
      .from(schema.workGenres)
      .innerJoin(schema.genres, eq(schema.workGenres.genreId, schema.genres.id))
      .where(eq(schema.workGenres.workId, work.id));
    expect(genreRows.map((row) => row.name).sort()).toEqual([
      'Action & Adventure',
      'Drama',
      'Historical',
      'Romance',
    ]);

    // Tian Xiwei: tetap satu baris, tanggal lahir terisi dari riset.
    const tianRows = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.name, 'Tian Xiwei'));
    expect(tianRows.length).toBe(1);
    expect((tianRows[0] as (typeof tianRows)[number]).birthDate).toBe('1997-10-14');
    expect((tianRows[0] as (typeof tianRows)[number]).birthPlace).toBe(
      'Tongliang, Chongqing, Tiongkok',
    );

    // Zhang Linghe baru, lengkap + mdlId.
    const zhangRows = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.name, 'Zhang Linghe'));
    expect(zhangRows.length).toBe(1);
    expect((zhangRows[0] as (typeof zhangRows)[number]).birthDate).toBe('1997-12-30');
    expect((zhangRows[0] as (typeof zhangRows)[number]).mdlId).toBe(34991);

    // Pemeran pendukung tanpa tanggal lahir terverifikasi: kosong, tidak dikarang.
    const kongRows = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.name, "Kong Xue'er"));
    expect(kongRows.length).toBe(1);
    expect((kongRows[0] as (typeof kongRows)[number]).birthDate).toBeNull();

    // Karakter + appearance + relasi suami.
    const charRows = await db
      .select()
      .from(schema.characters)
      .where(eq(schema.characters.workId, work.id));
    expect(charRows.map((row) => row.name).sort()).toEqual([
      'Fan Changning',
      'Fan Changyu',
      'Qi Min',
      'Xie Zheng',
      'Yu Qianqian',
    ]);
    const appearances = await db
      .select()
      .from(schema.characterAppearances)
      .where(eq(schema.characterAppearances.workId, work.id));
    expect(appearances.length).toBe(5);
    const fanChangyu = charRows.find(
      (row) => row.name === 'Fan Changyu',
    ) as (typeof charRows)[number];
    const xieZheng = charRows.find((row) => row.name === 'Xie Zheng') as (typeof charRows)[number];
    const relRows = await db
      .select()
      .from(schema.characterRelationships)
      .where(eq(schema.characterRelationships.fromId, fanChangyu.id));
    expect(relRows.length).toBe(2);
    const husband = relRows.find((row) => row.toId === xieZheng.id) as (typeof relRows)[number];
    expect(husband.label).toBe('husband');
    expect(husband.type).toBe('partner');

    // Cast: 5 baris, urutan billing TMDB.
    const castRows = await db
      .select()
      .from(schema.workCast)
      .where(eq(schema.workCast.workId, work.id));
    expect(castRows.length).toBe(5);
    expect(
      castRows
        .slice()
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((row) => row.characterName),
    ).toEqual(['Fan Changyu', 'Xie Zheng', 'Yu Qianqian', 'Qi Min', 'Fan Changning']);

    // Catatan rating + progress 40/40 (status Rencana — gate menolak
    // 'completed' dari JSON, lihat atas) + rating MDL 9.1 + 3 link.
    const noteRows = await db.select().from(schema.notes).where(eq(schema.notes.entityId, work.id));
    expect(noteRows.length).toBe(1);
    expect((noteRows[0] as (typeof noteRows)[number]).bodyMarkdown).toContain('chemistry ML-FL');
    const progressRows = await db
      .select()
      .from(schema.readingProgress)
      .where(eq(schema.readingProgress.workId, work.id));
    expect(progressRows.length).toBe(1);
    expect((progressRows[0] as (typeof progressRows)[number]).status).toBe('planned');
    expect((progressRows[0] as (typeof progressRows)[number]).currentEpisode).toBe(40);
    const ratingRows = await db
      .select()
      .from(schema.workExternalRatings)
      .where(eq(schema.workExternalRatings.workId, work.id));
    expect(ratingRows.length).toBe(1);
    expect((ratingRows[0] as (typeof ratingRows)[number]).source).toBe('MyDramaList');
    expect((ratingRows[0] as (typeof ratingRows)[number]).value).toBe(9.1);
    const linkRows = await db
      .select()
      .from(schema.externalReferences)
      .where(eq(schema.externalReferences.entityId, work.id));
    expect(linkRows.length).toBe(3);
  });

  it('run kedua: semua skipped, tidak ada duplikat', async () => {
    const results = await bulkApplyWorkAdditions(workAdditionsData);
    expect(results.filter((r) => r.status === 'ok')).toEqual([]);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    const workRows = await db
      .select()
      .from(schema.works)
      .where(eq(schema.works.title, 'Pursuit of Jade'));
    expect(workRows.length).toBe(1);
  });
});
