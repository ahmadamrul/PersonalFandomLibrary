import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { CoverFillEntry } from '../lib/cover-fill.js';
import type { PersonPhotoEntry } from '../lib/person-photos.js';

// v1.8.5 — (1) Foto 5 pemeran Pursuit of Jade via person-photos
// (cocok by mdlId lalu varian nama, skip bila sudah berfoto, isi
// mdlId yang kosong, idempoten, dry-run), (2) sampul Pursuit of
// Jade via cover-fill (TMDB w500, cadangan MDL, idempoten,
// dry-run). Unduhan di-stub, tidak ada test yang menyentuh internet.

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let bulkApplyPersonPhotos: (typeof import('../lib/person-photos.js'))['bulkApplyPersonPhotos'];
let bulkApplyCoverFill: (typeof import('../lib/cover-fill.js'))['bulkApplyCoverFill'];
let personPhotoEntries: PersonPhotoEntry[];
let coverFillEntries: CoverFillEntry[];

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

async function insertWork(id: string, title: string): Promise<void> {
  const now = Date.now();
  await db.insert(schema.works).values({
    id,
    title,
    originalTitle: null,
    altTitles: null,
    description: 'Karya uji v1.8.5.',
    mediaType: 'drama',
    originCountry: 'china',
    status: 'completed',
    releaseYear: 2026,
    author: '',
    artist: '',
    studio: '',
    publisher: '',
    rating: null,
    coverPath: null,
    totalChapter: null,
    totalEpisode: 40,
    totalVolume: null,
    totalSeason: 1,
    totalPage: null,
    latestChapter: null,
    latestEpisode: null,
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
  app = await setupTestServer('v185');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  bulkApplyPersonPhotos = (await import('../lib/person-photos.js')).bulkApplyPersonPhotos;
  bulkApplyCoverFill = (await import('../lib/cover-fill.js')).bulkApplyCoverFill;
  personPhotoEntries = (
    JSON.parse(
      readFileSync(new URL('../db/person-photos.json', import.meta.url), 'utf-8'),
    ) as PersonPhotoEntry[]
  ).filter((e) =>
    // Sejak v1.8.7 file ini juga berisi 28 foto baru — test v1.8.5
    // hanya menguji 5 foto Pursuit of Jade (foto baru diuji di
    // v187.test.ts).
    ['Zhang Linghe', 'Tian Xiwei', "Kong Xue'er", 'Deng Kai', 'Cao Yanning'].includes(e.person),
  );
  coverFillEntries = (
    JSON.parse(
      readFileSync(new URL('../db/cover-fill.json', import.meta.url), 'utf-8'),
    ) as CoverFillEntry[]
  ).filter((e) => e.work === 'Pursuit of Jade');

  // Seperti DB live homelab: Tian Xiwei sudah ada tanpa mdlId dan
  // tanpa foto; Zhang Linghe sudah lengkap + sudah berfoto (harus
  // di-skip, fotonya tidak ditimpa); sisanya ada tanpa mdlId/foto.
  await insertPerson('person-zhang-stub', 'Zhang Linghe', 34991, 'portraits/existing-zhang.jpg');
  await insertPerson('person-tian-stub', 'Tian Xiwei', null, null);
  await insertPerson('person-kong-stub', "Kong Xue'er", null, null);
  await insertPerson('person-deng-stub', 'Deng Kai', null, null);
  await insertPerson('person-cao-stub', 'Cao Yanning', null, null);
  await insertWork('work-pursuit-of-jade-stub', 'Pursuit of Jade');
});

afterAll(async () => {
  await app.close();
});

describe('person-photos — foto 5 pemeran Pursuit of Jade (v1.8.5)', () => {
  it('data JSON berisi 5 entri dengan mdlId terverifikasi', () => {
    expect(personPhotoEntries.length).toBe(5);
    const byName = new Map(personPhotoEntries.map((e) => [e.person, e]));
    expect(byName.get('Zhang Linghe')?.mdlId).toBe(34991);
    expect(byName.get('Tian Xiwei')?.mdlId).toBe(28627);
    expect(byName.get("Kong Xue'er")?.mdlId).toBe(40759);
    expect(byName.get('Deng Kai')?.mdlId).toBe(20380);
    expect(byName.get('Cao Yanning')?.mdlId).toBe(161188);
    for (const entry of personPhotoEntries) {
      expect(entry.imageUrl).toMatch(/^https:\/\/i\.mydramalist\.com\//);
    }
  });

  it('dry-run tidak menulis apa pun', async () => {
    const results = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload, {
      dryRun: true,
    });
    expect(results.filter((r) => r.status === 'ok').length).toBe(4);
    expect(results.filter((r) => r.status === 'skipped').length).toBe(1);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    // Tian Xiwei tetap tanpa mdlId + foto setelah dry-run.
    const tian = await personRow('Tian Xiwei');
    expect(tian?.mdlId).toBeNull();
    expect(tian?.profilePath).toBeNull();
  });

  it('real run mengisi 4 foto + 4 mdlId, Zhang Linghe di-skip', async () => {
    const results = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    expect(results.filter((r) => r.status === 'ok').length).toBe(4);
    expect(results.filter((r) => r.status === 'skipped').length).toBe(1);
    expect(results.filter((r) => r.mdlIdFilled).length).toBe(4);

    const tian = await personRow('Tian Xiwei');
    expect(tian?.mdlId).toBe(28627);
    expect(tian?.profilePath).toBe('portraits/mock-eYv4Vd_5c.jpg');
    const kong = await personRow("Kong Xue'er");
    expect(kong?.mdlId).toBe(40759);
    expect(kong?.profilePath).toMatch(/^portraits\/mock-/);
    const deng = await personRow('Deng Kai');
    expect(deng?.mdlId).toBe(20380);
    expect(deng?.profilePath).toMatch(/^portraits\/mock-/);
    const cao = await personRow('Cao Yanning');
    expect(cao?.mdlId).toBe(161188);
    expect(cao?.profilePath).toMatch(/^portraits\/mock-/);
    // Zhang: foto lama tidak ditimpa, mdlId tetap.
    const zhang = await personRow('Zhang Linghe');
    expect(zhang?.profilePath).toBe('portraits/existing-zhang.jpg');
    expect(zhang?.mdlId).toBe(34991);
  });

  it('run kedua: semua skipped, tidak ada yang berubah', async () => {
    const results = await bulkApplyPersonPhotos(personPhotoEntries, mockPersonDownload);
    expect(results.filter((r) => r.status === 'ok')).toEqual([]);
    expect(results.filter((r) => r.status === 'skipped').length).toBe(5);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
  });

  it('not-found dan gagal unduh dilaporkan, foto lama tetap', async () => {
    await insertPerson('person-gagal-stub', 'Orang Gagal', null, null);
    const results = await bulkApplyPersonPhotos(
      [
        { person: 'Tidak Ada', imageUrl: 'https://i.mydramalist.com/x.jpg' },
        { person: 'Orang Gagal', imageUrl: 'https://i.mydramalist.com/fail.jpg' },
      ],
      mockPersonDownload,
    );
    expect(results.map((r) => r.status)).toEqual(['not-found', 'failed']);
    expect(results[1]?.error).toContain('mock download failed');
    const gagal = await personRow('Orang Gagal');
    expect(gagal?.profilePath).toBeNull();
  });
});

describe('cover-fill — sampul Pursuit of Jade (v1.8.5)', () => {
  it('data JSON: TMDB w500 hash terverifikasi + cadangan MDL', () => {
    expect(coverFillEntries.length).toBe(1);
    expect(coverFillEntries[0]?.work).toBe('Pursuit of Jade');
    expect(coverFillEntries[0]?.coverUrl).toBe(
      'https://image.tmdb.org/t/p/w500/g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg',
    );
    expect(coverFillEntries[0]?.fallbackCoverUrl).toBe('https://i.mydramalist.com/g03XPW_1t.jpg');
  });

  it('dry-run tidak menulis apa pun', async () => {
    const results = await bulkApplyCoverFill(coverFillEntries, mockCoverDownload, {
      dryRun: true,
    });
    expect(results.filter((r) => r.status === 'ok').length).toBe(1);
    const work = await workRow('Pursuit of Jade');
    expect(work?.coverPath).toBeNull();
  });

  it('real run mengisi sampul dari TMDB', async () => {
    const results = await bulkApplyCoverFill(coverFillEntries, mockCoverDownload);
    expect(results.filter((r) => r.status === 'not-found' || r.status === 'failed')).toEqual([]);
    expect(results[0]?.status).toBe('ok');
    expect(results[0]?.coverUsedUrl).toBe(coverFillEntries[0]?.coverUrl);
    const work = await workRow('Pursuit of Jade');
    expect(work?.coverPath).toBe('covers/mock-g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg');
  });

  it('run kedua: skipped, sampul tidak berubah', async () => {
    const results = await bulkApplyCoverFill(coverFillEntries, mockCoverDownload);
    expect(results[0]?.status).toBe('skipped');
    const work = await workRow('Pursuit of Jade');
    expect(work?.coverPath).toBe('covers/mock-g2CSCJuWm7IcpuRjxySQvZcJYnp.jpg');
  });

  it('utama gagal -> memakai cadangan MDL; karya tak dikenal -> not-found', async () => {
    await insertWork('work-cadangan-stub', 'Karya Cadangan');
    const results = await bulkApplyCoverFill(
      [
        {
          work: 'Karya Cadangan',
          coverUrl: 'https://image.tmdb.org/t/p/w500/fail.jpg',
          fallbackCoverUrl: 'https://i.mydramalist.com/cadangan.jpg',
        },
        { work: 'Tidak Ada', coverUrl: 'https://image.tmdb.org/t/p/w500/x.jpg' },
      ],
      mockCoverDownload,
    );
    expect(results.map((r) => r.status)).toEqual(['ok', 'not-found']);
    expect(results[0]?.coverUsedUrl).toBe('https://i.mydramalist.com/cadangan.jpg');
    const work = await workRow('Karya Cadangan');
    expect(work?.coverPath).toBe('covers/mock-cadangan.jpg');
  });
});
