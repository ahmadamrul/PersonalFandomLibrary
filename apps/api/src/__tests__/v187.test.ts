import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { WorkAdditionsData } from '../lib/work-additions.js';
import type { CoverFillEntry } from '../lib/cover-fill.js';
import type { PersonPhotoEntry } from '../lib/person-photos.js';
import type { PersonSocialEntry } from '../lib/person-socials.js';

// v1.8.7 — 4 drama China baru via work-additions (Sweet Games,
// The Early Spring, A Journey to Love, The Double): karya baru +
// pemeran + karakter + cast + relasi + progress Rencana + rating
// eksternal MDL/TMDB + link, idempoten, dry-run. Foto 27+1 pemeran
// via person-photos, sampul 4 karya via cover-fill, sosmed 10
// pemeran baru via person-socials. Plus pengaman nama kembar:
// entri bermdlId yang namanya cocok ke baris ber-mdlId lain
// (aktor Chen Kang 95011 vs aktor lain bernama Chen Kang; aktor
// Wang Yi Zhe 19296 vs aktris Wang Yizhe) ditolak, bukan digabung
// ke orang yang salah. Unduhan di-stub, tidak ada test yang
// menyentuh internet.

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let bulkApplyWorkAdditions: (typeof import('../lib/work-additions.js'))['bulkApplyWorkAdditions'];
let bulkApplyPersonPhotos: (typeof import('../lib/person-photos.js'))['bulkApplyPersonPhotos'];
let bulkApplyCoverFill: (typeof import('../lib/cover-fill.js'))['bulkApplyCoverFill'];
let bulkApplyPersonSocials: (typeof import('../lib/person-socials.js'))['bulkApplyPersonSocials'];
let validatePersonSocialInput: (typeof import('../lib/person-socials.js'))['validatePersonSocialInput'];
let workAdditionsData: WorkAdditionsData;
let personPhotoEntries: PersonPhotoEntry[];
let coverFillEntries: CoverFillEntry[];
let personSocialEntries: PersonSocialEntry[];

const NEW_TITLES = ['Sweet Games', 'The Early Spring', 'A Journey to Love', 'The Double'];
const NEW_PERSONS = [
  'He Hong Shan',
  'Winwin',
  'Leng Ji Yuan',
  'Tan Xiao Fan',
  'Jin Zi Xuan',
  'Chen Kang',
  'Hu Bao Sen',
  'Jing Bo Ran',
  'Sun Qian',
  'Liu Xiao Bei',
  'Qi Tian Qing',
  'Zhang Ye Zi',
  'Cristy Guo',
  'Peng Yang',
  'Liu Shi Shi',
  'Liu Yu Ning',
  'Alen Fang',
  'He Lan Dou',
  'Chang Hua Sen',
  'Chen You Wei',
  'Wang Yi Zhe',
  'Wu Jinyan',
  'Wang Xingyue',
  'Liang Yongqi',
  'Li Meng',
  'Joe Chen',
  'Yang Chaoyue',
  'Chen Xinhai',
];
const NEW_SOCIAL_PERSONS = [
  'He Hong Shan',
  'Jing Bo Ran',
  'Liu Shi Shi',
  'Liu Yu Ning',
  'Wang Yi Zhe',
  'Wu Jinyan',
  'Wang Xingyue',
  'Liang Yongqi',
  'Li Meng',
  'Joe Chen',
];

const mockPersonDownload = async (url: string) => {
  if (url.includes('fail')) return { error: 'mock download failed' };
  return { portraitPath: `portraits/mock-${url.split('/').pop()}` };
};

const mockCoverDownload = async (url: string) => {
  if (url.includes('fail')) return { error: 'mock download failed' };
  return { coverPath: `covers/mock-${url.split('/').pop()}` };
};

async function insertPerson(
  id: string,
  name: string,
  mdlId: number | null,
  profilePath: string | null,
): Promise<void> {
  const now = Date.now();
  await db.insert(schema.persons).values({
    id,
    tmdbId: null,
    mdlId,
    name,
    profilePath,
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
}

async function personRow(name: string) {
  const rows = await db.select().from(schema.persons).where(eq(schema.persons.name, name));
  return rows[0] as (typeof rows)[number] | undefined;
}

async function workRow(title: string) {
  const rows = await db.select().from(schema.works).where(eq(schema.works.title, title));
  return rows[0] as (typeof rows)[number] | undefined;
}

beforeAll(async () => {
  app = await setupTestServer('v187');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  bulkApplyWorkAdditions = (await import('../lib/work-additions.js')).bulkApplyWorkAdditions;
  bulkApplyPersonPhotos = (await import('../lib/person-photos.js')).bulkApplyPersonPhotos;
  bulkApplyCoverFill = (await import('../lib/cover-fill.js')).bulkApplyCoverFill;
  bulkApplyPersonSocials = (await import('../lib/person-socials.js')).bulkApplyPersonSocials;
  validatePersonSocialInput = (await import('../lib/person-socials.js')).validatePersonSocialInput;
  workAdditionsData = JSON.parse(
    readFileSync(new URL('../db/work-additions.json', import.meta.url), 'utf-8'),
  ) as WorkAdditionsData;
  personPhotoEntries = JSON.parse(
    readFileSync(new URL('../db/person-photos.json', import.meta.url), 'utf-8'),
  ) as PersonPhotoEntry[];
  coverFillEntries = JSON.parse(
    readFileSync(new URL('../db/cover-fill.json', import.meta.url), 'utf-8'),
  ) as CoverFillEntry[];
  personSocialEntries = JSON.parse(
    readFileSync(new URL('../db/person-socials.json', import.meta.url), 'utf-8'),
  ) as PersonSocialEntry[];

  // Seperti DB live homelab: Winwin sudah ada sebagai
  // "Winwin (Dong Si Cheng)" tanpa mdlId/tanggal lahir, dan Yang
  // Chaoyue sudah ada sebagai "Yang Chao Yue" tanpa mdlId — script
  // harus memakai baris itu, bukan membuat duplikat.
  await insertPerson('person-winwin-stub', 'Winwin (Dong Si Cheng)', null, null);
  await insertPerson('person-yang-stub', 'Yang Chao Yue', null, null);
});

afterAll(async () => {
  await app.close();
});

describe('work-additions — data JSON 4 drama baru (v1.8.7)', () => {
  it('4 karya baru: drama China, tamat, episode/season terisi, rating pribadi kosong', () => {
    const works = (workAdditionsData.works ?? []).filter((w) => NEW_TITLES.includes(w.title));
    expect(works.length).toBe(4);
    for (const work of works) {
      expect(work.mediaType).toBe('drama');
      expect(work.originCountry).toBe('china');
      expect(work.status).toBe('completed');
      expect(work.totalSeason).toBe(1);
      // Rating pribadi user kosong — jangan diisi.
      expect(work.rating ?? null).toBeNull();
      expect(work.description.length).toBeGreaterThan(180);
    }
    const byTitle = new Map(works.map((w) => [w.title, w]));
    expect(byTitle.get('Sweet Games')?.totalEpisode).toBe(24);
    expect(byTitle.get('Sweet Games')?.originalTitle).toBe('25小时恋爱');
    expect(byTitle.get('The Early Spring')?.totalEpisode).toBe(24);
    expect(byTitle.get('The Early Spring')?.originalTitle).toBe('早春晴朗');
    expect(byTitle.get('The Early Spring')?.author).toBe('Gu Niang Bie Ku');
    expect(byTitle.get('A Journey to Love')?.totalEpisode).toBe(40);
    expect(byTitle.get('A Journey to Love')?.originalTitle).toBe('一念关山');
    expect(byTitle.get('A Journey to Love')?.studio).toBe('Linmon Pictures');
    expect(byTitle.get('The Double')?.totalEpisode).toBe(40);
    expect(byTitle.get('The Double')?.originalTitle).toBe('墨雨云间');
    expect(byTitle.get('The Double')?.author).toBe('Qian Shan Cha Ke');
  });

  it('28 pemeran baru + 2 yang sudah ada: mdlId + tanggal lahir ISO, yang belum ketemu dikosongkan', () => {
    const persons = (workAdditionsData.persons ?? []).filter((p) => NEW_PERSONS.includes(p.person));
    expect(persons.length).toBe(28);
    const byName = new Map(persons.map((p) => [p.person, p]));
    expect(byName.get('He Hong Shan')?.mdlId).toBe(7761);
    expect(byName.get('He Hong Shan')?.birthDate).toBe('1987-04-10');
    expect(byName.get('Winwin')?.mdlId).toBe(16163);
    expect(byName.get('Winwin')?.birthDate).toBe('1997-10-28');
    expect(byName.get('Winwin')?.birthPlace).toBe('Wenzhou, Tiongkok');
    expect(byName.get('Jing Bo Ran')?.birthDate).toBe('1989-04-19');
    expect(byName.get('Sun Qian')?.birthDate).toBe('1997-04-18');
    expect(byName.get('Liu Yu Ning')?.birthDate).toBe('1990-01-08');
    expect(byName.get('He Lan Dou')?.birthDate).toBe('1999-10-16');
    expect(byName.get('Chang Hua Sen')?.birthDate).toBe('1997-09-06');
    expect(byName.get('Chen You Wei')?.birthDate).toBe('1998-07-07');
    expect(byName.get('Wang Yi Zhe')?.mdlId).toBe(19296);
    expect(byName.get('Wang Yi Zhe')?.birthDate).toBe('1994-05-14');
    expect(byName.get('Wang Xingyue')?.birthDate).toBe('2002-03-05');
    expect(byName.get('Chen Kang')?.mdlId).toBe(95011);
    expect(byName.get('Yang Chaoyue')?.mdlId).toBe(20399);
    expect(byName.get('Yang Chaoyue')?.birthDate).toBe('1998-07-31');
    // mdlId belum ketemu: dikosongkan, bukan dikarang.
    expect(byName.get('Liu Xiao Bei')?.mdlId ?? null).toBeNull();
    expect(byName.get('Qi Tian Qing')?.mdlId ?? null).toBeNull();
    expect(byName.get('Zhang Ye Zi')?.mdlId ?? null).toBeNull();
    // Tahun lahir Qi Tian Qing belum pasti: tanggal lahir dikosongkan.
    expect(byName.get('Qi Tian Qing')?.birthDate ?? null).toBeNull();
    for (const person of persons) {
      if (person.birthDate !== undefined && person.birthDate !== null) {
        expect(person.birthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
    const mdlIds = persons
      .map((p) => p.mdlId)
      .filter((id): id is number => id !== null && id !== undefined);
    expect(new Set(mdlIds).size).toBe(mdlIds.length);
  });

  it('28 karakter + 28 cast: FL/ML main, Jiang Li The Double peran guest', () => {
    const characters = (workAdditionsData.characters ?? []).filter((c) =>
      NEW_TITLES.includes(c.workTitle),
    );
    expect(characters.length).toBe(28);
    const mains = characters.filter((c) => c.role === 'main');
    expect(mains.length).toBe(8);
    expect(characters.filter((c) => c.detailImportant).length).toBe(28);
    const cast = (workAdditionsData.cast ?? []).filter((c) => NEW_TITLES.includes(c.workTitle));
    expect(cast.length).toBe(28);
    expect(cast.filter((c) => c.role === 'main').length).toBe(8);
    const guest = cast.find((c) => c.workTitle === 'The Double' && c.characterName === 'Jiang Li');
    expect(guest?.person).toBe('Yang Chaoyue');
    expect(guest?.role).toBe('guest');
    // Cast membawa mdlId (v1.8.7) kecuali 3 pemeran tanpa mdlId.
    expect(cast.filter((c) => c.mdlId !== undefined && c.mdlId !== null).length).toBe(25);
    // FL + ML wajib ada di tiap drama.
    for (const title of NEW_TITLES) {
      expect(cast.filter((c) => c.workTitle === title && c.role === 'main').length).toBe(2);
    }
  });

  it('4 relasi FL-ML label lover, 4 progress Rencana episode 0, 8 rating + 8 link', () => {
    const rels = (workAdditionsData.relationships ?? []).filter((r) =>
      NEW_TITLES.includes(r.workTitle),
    );
    expect(rels.length).toBe(4);
    expect(rels.every((r) => r.label === 'lover')).toBe(true);
    const progress = (workAdditionsData.progress ?? []).filter((p) =>
      NEW_TITLES.includes(p.workTitle),
    );
    expect(progress.length).toBe(4);
    expect(progress.every((p) => p.status === 'planned' && p.currentEpisode === 0)).toBe(true);
    const ratings = (workAdditionsData.externalRatings ?? []).filter((r) =>
      NEW_TITLES.includes(r.workTitle),
    );
    expect(ratings.length).toBe(8);
    for (const title of NEW_TITLES) {
      const sources = ratings
        .filter((r) => r.workTitle === title)
        .map((r) => r.source)
        .sort();
      expect(sources).toEqual(['MyDramaList', 'TMDB']);
    }
    const byTitleSource = new Map(ratings.map((r) => [`${r.workTitle}|${r.source}`, r.value]));
    expect(byTitleSource.get('Sweet Games|MyDramaList')).toBe(7.6);
    expect(byTitleSource.get('Sweet Games|TMDB')).toBe(6.8);
    expect(byTitleSource.get('The Early Spring|MyDramaList')).toBe(8.5);
    expect(byTitleSource.get('A Journey to Love|MyDramaList')).toBe(8.7);
    expect(byTitleSource.get('The Double|MyDramaList')).toBe(8.8);
    expect(byTitleSource.get('The Double|TMDB')).toBe(8.2);
    const refs = (workAdditionsData.externalReferences ?? []).filter((r) =>
      NEW_TITLES.includes(r.workTitle),
    );
    expect(refs.length).toBe(8);
    // URL MDL A Journey to Love tanpa slug (fetch MDL 500 saat
    // verifikasi) — pakai ID polos, bukan slug karangan.
    expect(
      refs.find((r) => r.workTitle === 'A Journey to Love' && r.label === 'MyDramaList')?.url,
    ).toBe('https://mydramalist.com/731967');
  });
});

describe('work-additions — apply 4 drama baru (v1.8.7)', () => {
  it('dry-run tidak menulis apa pun', async () => {
    const before = await db.select({ id: schema.works.id }).from(schema.works);
    const results = await bulkApplyWorkAdditions(workAdditionsData, { dryRun: true });
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    expect(results.filter((r) => r.status === 'ok').length).toBeGreaterThan(0);
    const after = await db.select({ id: schema.works.id }).from(schema.works);
    expect(after.length).toBe(before.length);
  });

  it('real run membuat 4 karya + 28 pemeran + 28 karakter + 28 cast + 4 relasi + 4 progress', async () => {
    const results = await bulkApplyWorkAdditions(workAdditionsData);
    // v1.8.16: ke-5 karya JSON minta status 'completed' tapi tidak
    // lolos gate (tanpa cover di JSON) — sweep akhir run menolaknya,
    // jadi ada 5 hasil 'failed' gate; sisanya bersih.
    const failed = results.filter((r) => r.status === 'failed' || r.status === 'not-found');
    expect(failed.length).toBe(5);
    for (const item of failed) expect(item.error ?? '').toContain('gate');
    const byKind = (kind: string) => results.filter((r) => r.kind === kind && r.status === 'ok');
    expect(byKind('work').length).toBe(5);
    expect(byKind('person').length).toBe(33);
    expect(byKind('character').length).toBe(33);
    expect(byKind('cast').length).toBe(33);
    expect(byKind('relationship').length).toBe(6);
    expect(byKind('note').length).toBe(1);
    expect(byKind('progress').length).toBe(5);
    expect(byKind('externalRating').length).toBe(9);
    expect(byKind('externalReference').length).toBe(11);

    for (const title of NEW_TITLES) {
      const work = await workRow(title);
      expect(work).toBeDefined();
      expect(work?.rating).toBeNull();
      expect(work?.mediaType).toBe('drama');
      expect(work?.originCountry).toBe('china');
      const progressRows = await db
        .select()
        .from(schema.readingProgress)
        .where(eq(schema.readingProgress.workId, work?.id ?? ''));
      expect(progressRows.length).toBe(1);
      // C-BARU-1: progress ikut works.status — dulu 'planned' di sini
      // sementara works-nya 'completed' (divergen); bulk-apply kini
      // menyelaraskan keduanya. v1.8.16: karena gate menolak status
      // 'completed' dari JSON (tanpa cover), keduanya 'planned'.
      expect(progressRows[0]?.status).toBe('planned');
      expect(progressRows[0]?.currentEpisode).toBe(0);
    }

    // Winwin + Yang Chaoyue: tetap satu baris, tidak duplikat.
    const winwinRows = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.name, 'Winwin (Dong Si Cheng)'));
    expect(winwinRows.length).toBe(1);
    expect(winwinRows[0]?.mdlId).toBe(16163);
    expect(winwinRows[0]?.birthDate).toBe('1997-10-28');
    const yangRows = await db
      .select()
      .from(schema.persons)
      .where(eq(schema.persons.name, 'Yang Chao Yue'));
    expect(yangRows.length).toBe(1);
    expect(yangRows[0]?.mdlId).toBe(20399);
    expect(yangRows[0]?.birthDate).toBe('1998-07-31');

    // Nama kembar: mdlId yang benar.
    expect((await personRow('Chen Kang'))?.mdlId).toBe(95011);
    expect((await personRow('Chen Kang'))?.birthDate).toBe('1998-10-14');
    expect((await personRow('Wang Yi Zhe'))?.mdlId).toBe(19296);
    expect((await personRow('Wang Yi Zhe'))?.birthDate).toBe('1994-05-14');
    // Yang belum ketemu tetap kosong.
    expect((await personRow('Qi Tian Qing'))?.birthDate).toBeNull();
    expect((await personRow('Liu Xiao Bei'))?.mdlId).toBeNull();
  });

  it('run kedua: semua skipped (idempoten)', async () => {
    const results = await bulkApplyWorkAdditions(workAdditionsData);
    expect(results.filter((r) => r.status === 'ok')).toEqual([]);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
  });

  it('pengaman nama kembar: mdlId beda tidak digabung ke orang yang salah', async () => {
    // Chen Kang yang benar sudah ada (mdlId 95011). Entri dengan
    // mdlId lain + nama sama harus ditolak, bukan menimpa barisnya.
    const results = await bulkApplyWorkAdditions({
      persons: [
        {
          person: 'Chen Kang',
          mdlId: 999999,
          birthDate: '2000-01-01',
          occupation: 'Aktor',
        },
      ],
    });
    expect(results[0]?.status).toBe('not-found');
    expect((await personRow('Chen Kang'))?.mdlId).toBe(95011);
    expect((await personRow('Chen Kang'))?.birthDate).toBe('1998-10-14');
  });
});

describe('person-photos + cover-fill — foto 28 pemeran + 4 sampul (v1.8.7)', () => {
  it('data JSON: 28 foto baru dari MDL, 4 sampul (2 MDL + 2 TMDB w500)', () => {
    const photos = personPhotoEntries.filter((e) => NEW_PERSONS.includes(e.person));
    expect(photos.length).toBe(28);
    for (const entry of photos) {
      expect(entry.imageUrl).toMatch(/^https:\/\/i\.mydramalist\.com\//);
    }
    const covers = coverFillEntries.filter((e) => NEW_TITLES.includes(e.work));
    expect(covers.length).toBe(4);
    const byWork = new Map(covers.map((e) => [e.work, e]));
    // v1.8.8: sampul Sweet Games v1.8.7 SALAH — 7r3nEj_1f.jpg ternyata
    // foto wanita di pantai saat matahari terbenam, BUKAN poster
    // drama (dicek visual 13 Des 2026). Poster resmi TMDB w500 jadi
    // utama, MDL QJnp66_4f (poster resmi penuh 900x1600) cadangan.
    expect(byWork.get('Sweet Games')?.coverUrl).toBe(
      'https://image.tmdb.org/t/p/w500/ZvlfjoGWYyKECjA0G3q9sN0L96.jpg',
    );
    expect(byWork.get('Sweet Games')?.fallbackCoverUrl).toBe(
      'https://i.mydramalist.com/QJnp66_4f.jpg',
    );
    expect(byWork.get('The Early Spring')?.coverUrl).toBe(
      'https://image.tmdb.org/t/p/w500/lGFngmJWMO4HTPcI0sUGKBAFqMe.jpg',
    );
    expect(byWork.get('A Journey to Love')?.coverUrl).toBe(
      'https://i.mydramalist.com/kAYwVw_1f.jpg',
    );
    expect(byWork.get('The Double')?.coverUrl).toBe(
      'https://image.tmdb.org/t/p/w500/u4zFeoSUlqp18yPbzppi5oZRlgH.jpg',
    );
  });

  it('dry-run foto: 28 ok, 5 Pursuit of Jade not-found (orangnya tidak ada di DB uji)', async () => {
    const results = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload, {
      dryRun: true,
    });
    const mine = results.filter((r) => NEW_PERSONS.includes(r.person));
    expect(mine.filter((r) => r.status === 'ok').length).toBe(28);
    expect(mine.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
  });

  it('real run foto mengisi 28 foto; run kedua semua skipped', async () => {
    const results = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload);
    const mine = results.filter((r) => NEW_PERSONS.includes(r.person));
    expect(mine.filter((r) => r.status === 'ok').length).toBe(28);
    expect(mine.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    expect((await personRow('Chen Kang'))?.profilePath).toMatch(/^portraits\/mock-/);
    expect((await personRow('Wang Yi Zhe'))?.profilePath).toMatch(/^portraits\/mock-/);
    const rerun = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload);
    const mineRerun = rerun.filter((r) => NEW_PERSONS.includes(r.person));
    expect(mineRerun.filter((r) => r.status === 'ok')).toEqual([]);
    expect(mineRerun.filter((r) => r.status === 'skipped').length).toBe(28);
  });

  it('pengaman foto nama kembar: mdlId beda tidak menempel ke orang yang salah', async () => {
    const before = (await personRow('Chen Kang'))?.profilePath;
    const results = await bulkApplyPersonPhotos(
      [{ person: 'Chen Kang', mdlId: 999999, imageUrl: 'https://i.mydramalist.com/salah.jpg' }],
      mockPersonDownload,
    );
    expect(results[0]?.status).toBe('not-found');
    expect((await personRow('Chen Kang'))?.profilePath).toBe(before);
  });

  it('sampul: 4 ok dari URL utama; run kedua skipped', async () => {
    const results = await bulkApplyCoverFill(coverFillEntries, mockCoverDownload);
    const mine = results.filter((r) => NEW_TITLES.includes(r.work));
    expect(mine.filter((r) => r.status === 'ok').length).toBe(4);
    expect(mine.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    expect((await workRow('The Double'))?.coverPath).toBe(
      'covers/mock-u4zFeoSUlqp18yPbzppi5oZRlgH.jpg',
    );
    const rerun = await bulkApplyCoverFill(coverFillEntries, mockCoverDownload);
    const mineRerun = rerun.filter((r) => NEW_TITLES.includes(r.work));
    expect(mineRerun.filter((r) => r.status === 'skipped').length).toBe(4);
  });
});

describe('person-socials — 10 pemeran baru (v1.8.7)', () => {
  it('data JSON: 10 entri baru, semua URL lolos validasi, tanpa duplikat Winwin/Yang Chaoyue', () => {
    const mine = personSocialEntries.filter((e) => NEW_SOCIAL_PERSONS.includes(e.person));
    expect(mine.length).toBe(10);
    expect(personSocialEntries.filter((e) => e.person === 'Winwin (Dong Si Cheng)').length).toBe(1);
    expect(personSocialEntries.filter((e) => e.person === 'Yang Chao Yue').length).toBe(1);
    for (const entry of mine) {
      for (const social of entry.socials) {
        expect(validatePersonSocialInput(social)).toBeNull();
      }
    }
    // Douyin/Xiaohongshu hanya bila ada user ID — display name saja
    // tidak cukup untuk membuat URL, jadi tidak ada entri douyin/
    // xiaohongshu baru di rilis ini.
    expect(
      mine
        .flatMap((e) => e.socials)
        .filter((s) => s.platform === 'douyin' || s.platform === 'xiaohongshu'),
    ).toEqual([]);
    // Sosmed yang konflik/tidak ketemu dikosongkan: Sun Qian tidak
    // punya entri, begitu pula 15 pendukung tanpa sosmed terverifikasi.
    expect(personSocialEntries.find((e) => e.person === 'Sun Qian')).toBeUndefined();
  });

  it('apply: sosmed 10 pemeran baru + 3 v1.8.6 ok, tanpa failed', async () => {
    const results = await bulkApplyPersonSocials(personSocialEntries);
    expect(results.filter((r) => r.status === 'failed')).toEqual([]);
    const mine = results.filter((r) => NEW_SOCIAL_PERSONS.includes(r.person));
    expect(mine.length).toBe(15);
    expect(mine.every((r) => r.status === 'ok')).toBe(true);
    const v186 = results.filter((r) =>
      ['Deng Kai', "Kong Xue'er", 'Tian Xiwei'].includes(r.person),
    );
    expect(v186.length).toBeGreaterThan(0);
    expect(v186.every((r) => r.status === 'ok')).toBe(true);
  });
});
