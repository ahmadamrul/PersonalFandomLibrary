import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { CharacterGalleryEntry } from '../lib/character-galleries.js';
import { loadJsonData } from '../lib/json-data.js';

// v1.8.8 — galeri foto karakter (migrasi 0027 + character-galleries.json
// + lib/script apply baru), perbaikan bug filmografi (Dockerfile
// wildcard COPY + hardening loadData + findPerson ambigu-mdlId +
// rekonsiliasi per orang), dan koreksi sampul Sweet Games (v187).
// Semua unduhan di-stub, tidak ada test yang menyentuh internet.

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let isAllowedPortraitHost: (typeof import('../lib/storage.js'))['isAllowedPortraitHost'];

const GALLERY_URL = 'https://image.tmdb.org/t/p/original/yiUZ8Ck86FF3obLztVvSQqeBi0Y.jpg';

const downloadCalls: string[] = [];
const mockDownload = async (url: string) => {
  downloadCalls.push(url);
  if (url.includes('fail')) return { error: 'mock download failed' };
  return { portraitPath: `portraits/mock-${url.split('/').pop()?.split('?')[0]}` };
};

function loadGalleryEntries(): CharacterGalleryEntry[] {
  return JSON.parse(
    readFileSync(new URL('../db/character-galleries.json', import.meta.url), 'utf-8'),
  ) as CharacterGalleryEntry[];
}

async function insertWork(id: string, title: string): Promise<void> {
  const now = Date.now();
  await db.insert(schema.works).values({
    id,
    title,
    mediaType: 'drama',
    status: 'completed',
    createdAt: now,
    updatedAt: now,
  });
}

async function insertCharacter(id: string, name: string, workId: string | null): Promise<void> {
  const now = Date.now();
  await db.insert(schema.characters).values({
    id,
    workId,
    name,
    portraitPath: null,
    createdAt: now,
    updatedAt: now,
  });
}

async function insertPerson(id: string, name: string, mdlId: number | null): Promise<void> {
  const now = Date.now();
  await db.insert(schema.persons).values({
    id,
    name,
    mdlId,
    createdAt: now,
    updatedAt: now,
  });
}

beforeAll(async () => {
  app = await setupTestServer('v188');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  isAllowedPortraitHost = (await import('../lib/storage.js')).isAllowedPortraitHost;
  // 4 karakter Pursuit of Jade tidak ada di seed (masuk lewat
  // work-additions v1.8.4) — sisipkan supaya galeri PoJ bisa diuji.
  await insertWork('v188-w-poj', 'Pursuit of Jade');
  await insertCharacter('v188-changyu', 'Fan Changyu', 'v188-w-poj');
  await insertCharacter('v188-xiezheng', 'Xie Zheng', 'v188-w-poj');
  await insertCharacter('v188-yuqianqian', 'Yu Qianqian', 'v188-w-poj');
  await insertCharacter('v188-qimin', 'Qi Min', 'v188-w-poj');
  // 15 karakter ronde galeri kedua (v1.8.15) juga tidak ada di seed —
  // sisipkan supaya bulk-apply bisa menguji ke-30 entri, bukan cuma
  // 15 yang lama. Pola sama seperti PoJ di atas: karya + karakter.
  await insertWork('v188-w-dafeng', 'Guardians of the Dafeng');
  await insertCharacter('v188-xuqian', "Xu Qi'an", 'v188-w-dafeng');
  await insertCharacter('v188-linan', "Lin'an", 'v188-w-dafeng');
  await insertCharacter('v188-xuxinnian', 'Xu Xinnian', 'v188-w-dafeng');
  await insertCharacter('v188-xupingzhi', 'Xu Pingzhi', 'v188-w-dafeng');
  await insertCharacter('v188-xulingyue', 'Xu Lingyue', 'v188-w-dafeng');
  await insertCharacter('v188-liru', 'Li Ru', 'v188-w-dafeng');
  await insertWork('v188-w-watermelon', 'Twinkling Watermelon');
  await insertCharacter('v188-eungyeol', 'Ha Eun-gyeol', 'v188-w-watermelon');
  await insertCharacter('v188-yichan', 'Ha Yi-chan', 'v188-w-watermelon');
  await insertCharacter('v188-sekyung', 'Choi Se-kyung', 'v188-w-watermelon');
  await insertCharacter('v188-cheongah', 'Yoon Cheong-ah', 'v188-w-watermelon');
  await insertWork('v188-w-passion', 'Be Passionately in Love');
  await insertCharacter('v188-xuzhi', 'Xu Zhi', 'v188-w-passion');
  await insertCharacter('v188-luzhou', 'Chen Lu Zhou', 'v188-w-passion');
  await insertWork('v188-w-grave', 'Love Beyond the Grave');
  await insertCharacter('v188-simu', 'He Simu', 'v188-w-grave');
  await insertWork('v188-w-current', 'Against the Current');
  await insertCharacter('v188-lanxiang', 'Xu Lanxiang', 'v188-w-current');
  await insertCharacter('v188-jinqi', 'Lin Jinqi', 'v188-w-current');
});

afterAll(async () => {
  await app.close();
});

describe('character-galleries.json — data galeri (v1.8.8)', () => {
  // v1.8.15: 30 entri / 88 foto (dulu 15/48) — 15 entri ronde galeri
  // kedua disinkronkan homelab→lokal 29 Des 2026 dan cocok dengan data
  // live; ekspektasi tes diperbarui ke data yang benar, tanpa ubah
  // perilaku. Key art bersama Changyu/Xie Zheng tetap diunduh sekali.
  it('30 karakter, 88 foto; semua URL di host allowlist portrait; tidak ada URL yang ditolak riset', () => {
    const entries = loadGalleryEntries();
    expect(entries).toHaveLength(30);
    const total = entries.reduce((sum, entry) => sum + entry.images.length, 0);
    expect(total).toBe(88);
    const byName = new Map(entries.map((entry) => [entry.character, entry.images.length]));
    expect(byName.get('Fan Changyu')).toBe(7);
    expect(byName.get('Xie Zheng')).toBe(7);
    expect(byName.get('Yu Qianqian')).toBe(1);
    expect(byName.get('Qi Min')).toBe(4);
    expect(byName.get('Grid')).toBe(4);
    expect(byName.get('Leo Plove')).toBe(1);
    // Host harus di PORTRAIT_DOWNLOAD_ALLOWED_HOSTS (storage.ts).
    for (const entry of entries) {
      for (const image of entry.images) {
        expect(isAllowedPortraitHost(new URL(image.imageUrl).hostname)).toBe(true);
        // URL TMDB wajib bentuk image.tmdb.org/t/p/original/...,
        // bukan media.themoviedb.org (host itu me-redirect).
        expect(image.imageUrl).not.toContain('media.themoviedb.org');
      }
    }
    // URL yang DITOLAK riset (fan edit / identitas tak pasti) tidak
    // boleh muncul di file data.
    const allUrls = entries.flatMap((entry) => entry.images.map((image) => image.imageUrl));
    for (const rejected of [
      'YYp2nP_2f.png', // watermark fan edit
      'AB5d0L_2f.png', // lukisan Qin Liangyu, bukan still
      'VX63p0_2f.png', // fan event, baju modern
      'JBr0lo_2f.png', // probable Xie Zheng, belum 100% pasti
      '3oYlEV_2f.png', // identitas tak pasti
      'NdZ1wR_2f.png', // identitas tak pasti
    ]) {
      expect(allUrls.some((url) => url.includes(rejected))).toBe(false);
    }
    // Sampul Sweet Games yang salah (v1.8.7) tidak boleh jadi foto galeri.
    expect(allUrls.some((url) => url.includes('7r3nEj'))).toBe(false);
  });
});

describe('bulkApplyCharacterGalleries — idempoten + dry-run (v1.8.8)', () => {
  it('dry-run tidak menulis; real run 88 applied; rerun 0 applied / semua skipped; URL sama diunduh sekali', async () => {
    const { bulkApplyCharacterGalleries } = await import('../lib/character-galleries.js');
    const entries = loadGalleryEntries();
    downloadCalls.length = 0;

    const dry = await bulkApplyCharacterGalleries(entries, mockDownload, { dryRun: true });
    expect(dry.filter((r) => r.status === 'ok')).toHaveLength(30);
    expect(dry.reduce((sum, r) => sum + r.imagePaths.length, 0)).toBe(88);
    expect(await db.select().from(schema.characterGalleryImages)).toHaveLength(0);

    const first = await bulkApplyCharacterGalleries(entries, mockDownload);
    expect(first.filter((r) => r.status === 'ok')).toHaveLength(30);
    expect(first.reduce((sum, r) => sum + r.imagePaths.length, 0)).toBe(88);
    expect(await db.select().from(schema.characterGalleryImages)).toHaveLength(88);
    // Key art Changyu + Xie Zheng (URL sama) diunduh sekali per jalan.
    expect(downloadCalls.filter((url) => url === GALLERY_URL)).toHaveLength(1);

    const second = await bulkApplyCharacterGalleries(entries, mockDownload);
    expect(second.filter((r) => r.status === 'skipped')).toHaveLength(30);
    expect(second.reduce((sum, r) => sum + r.imagePaths.length, 0)).toBe(0);
    expect(second.reduce((sum, r) => sum + r.skippedCount, 0)).toBe(88);
    expect(await db.select().from(schema.characterGalleryImages)).toHaveLength(88);
  });

  it('karakter tidak ketemu not-found; nama kembar di karya yang sama ambigu; gagal unduh tidak menggagalkan foto lain', async () => {
    const { bulkApplyCharacterGalleries } = await import('../lib/character-galleries.js');
    const missing = await bulkApplyCharacterGalleries(
      [
        {
          character: 'Tidak Ada',
          work: 'Overgeared',
          images: [{ imageUrl: 'https://i.mydramalist.com/x_2f.png' }],
        },
      ],
      mockDownload,
    );
    expect(missing[0]?.status).toBe('not-found');

    // Dua karakter bernama sama di karya yang sama = ambigu.
    await insertWork('v188-w-kembar', 'Karya Kembar');
    await insertCharacter('v188-kembar-1', 'Kembar Test', 'v188-w-kembar');
    await insertCharacter('v188-kembar-2', 'Kembar Test', 'v188-w-kembar');
    const ambiguous = await bulkApplyCharacterGalleries(
      [
        {
          character: 'Kembar Test',
          work: 'Karya Kembar',
          images: [{ imageUrl: 'https://i.mydramalist.com/y_2f.png' }],
        },
      ],
      mockDownload,
    );
    expect(ambiguous[0]?.status).toBe('not-found');
    expect(ambiguous[0]?.error).toMatch(/ambigu/);

    // Satu foto gagal unduh: foto lain tetap tersisip, status failed.
    await insertCharacter('v188-gagal', 'Gagal Foto', 'v188-w-poj');
    const partial = await bulkApplyCharacterGalleries(
      [
        {
          character: 'Gagal Foto',
          work: 'Pursuit of Jade',
          images: [
            { imageUrl: 'https://i.mydramalist.com/ok_2f.png', caption: 'bagus' },
            { imageUrl: 'https://i.mydramalist.com/fail_2f.png', caption: 'rusak' },
          ],
        },
      ],
      mockDownload,
    );
    expect(partial[0]?.status).toBe('failed');
    expect(partial[0]?.imagePaths).toHaveLength(1);
    expect(partial[0]?.error).toMatch(/gagal unduh/);
    const rows = await db
      .select()
      .from(schema.characterGalleryImages)
      .where(eq(schema.characterGalleryImages.characterId, 'v188-gagal'));
    expect(rows).toHaveLength(1);
  });

  it('endpoint detail karakter mengembalikan galeri urut tampil', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/characters/v188-changyu' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { gallery?: { imagePath: string; caption: string | null }[] };
    expect(body.gallery).toHaveLength(7);
    expect(body.gallery?.[0]?.imagePath).toMatch(/^portraits\//);
    expect(body.gallery?.[0]?.caption).toBeTruthy();
  });
});

describe('loadJsonData — gagal ramah saat JSON hilang (v1.8.8)', () => {
  it('file hilang menyebut nama file + Dockerfile, bukan ENOENT mentah', () => {
    expect(() =>
      loadJsonData(new URL('../db/tidak-ada.json', import.meta.url), 'tidak-ada.json'),
    ).toThrow(/tidak-ada\.json tidak ditemukan/);
    expect(() =>
      loadJsonData(new URL('../db/tidak-ada.json', import.meta.url), 'tidak-ada.json'),
    ).toThrow(/Dockerfile/);
  });

  it('JSON tidak valid dilaporkan; file valid terbaca', () => {
    const bad = join(tmpdir(), 'pfl-v188-bad.json');
    writeFileSync(bad, '{ bukan json', 'utf-8');
    expect(() => loadJsonData(new URL(`file://${bad}`), 'bad.json')).toThrow(
      /bukan JSON yang valid/,
    );
    const good = join(tmpdir(), 'pfl-v188-good.json');
    writeFileSync(good, '{"a": 1}', 'utf-8');
    expect(loadJsonData<{ a: number }>(new URL(`file://${good}`), 'good.json')).toEqual({ a: 1 });
  });
});

describe('Dockerfile — semua JSON script wajib tersalin (regresi v1.8.6)', () => {
  it('tiap *.json di src/db yang dirujuk script manapun tercakup COPY wildcard', () => {
    const dockerfile = readFileSync(
      fileURLToPath(new URL('../../../../docker/api.Dockerfile', import.meta.url)),
      'utf-8',
    );
    const scriptsDir = fileURLToPath(new URL('../scripts/', import.meta.url));
    const referenced = new Set<string>();
    for (const file of readdirSync(scriptsDir)) {
      if (!file.endsWith('.ts')) continue;
      const content = readFileSync(join(scriptsDir, file), 'utf-8');
      for (const match of content.matchAll(/db\/([A-Za-z0-9_.\-]+\.json)/g)) {
        const name = match[1];
        if (name !== undefined) referenced.add(name);
      }
    }
    // Jangkar regresi: dua JSON yang pernah ketinggalan di image.
    expect(referenced.has('person-credits.json')).toBe(true);
    expect(referenced.has('character-galleries.json')).toBe(true);
    // Semua JSON yang dirujuk harus benar-benar ada di src/db.
    const dbDir = fileURLToPath(new URL('../db/', import.meta.url));
    const onDisk = new Set(readdirSync(dbDir).filter((file) => file.endsWith('.json')));
    for (const name of referenced) {
      expect(onDisk.has(name)).toBe(true);
    }
    // Dockerfile harus menyalin semuanya: pola wildcard src/db/*.json
    // (v1.8.8) — atau, bila suatu saat kembali ke daftar per file,
    // tiap JSON wajib punya baris COPY-nya sendiri.
    const hasWildcard = /COPY --from=build \/app\/apps\/api\/src\/db\/\*\.json/.test(dockerfile);
    if (hasWildcard) {
      expect(dockerfile).toContain('apps/api/dist/db/');
    } else {
      for (const name of referenced) {
        expect(dockerfile).toContain(name);
      }
    }
    expect(hasWildcard).toBe(true);
  });
});

describe('applyPersonCredits — ambigu-mdlId + rekonsiliasi (v1.8.8)', () => {
  it('mdlId cocok >1 baris = ambigu (bukan ambil yang pertama) — diuji langsung karena persons.mdl_id UNIQUE di DB', async () => {
    const { findPerson } = await import('../lib/person-credits.js');
    const rows = [
      { id: 'p1', name: 'Kembar Mdl', mdlId: 999001 },
      { id: 'p2', name: 'Kembar Mdl Lain', mdlId: 999001 },
    ];
    expect(findPerson(rows, { person: 'Kembar Mdl', mdlId: 999001, credits: [] })).toEqual({
      ambiguous: 'mdlId',
    });
    // Satu baris cocok = ketemu via mdlId; tanpa mdlId cocok by nama.
    expect(
      findPerson(rows.slice(0, 1), { person: 'Kembar Mdl', mdlId: 999001, credits: [] }),
    ).toEqual({ person: rows[0], matchPath: 'mdlId' });
    expect(findPerson(rows, { person: 'Kembar Mdl Lain', credits: [] })).toEqual({
      person: rows[1],
      matchPath: 'name',
    });
    // ...dan lewat applyPersonCredits, mdlId yang cocok ke satu
    // baris tetap jalan normal (bukan not-found).
    const { applyPersonCredits } = await import('../lib/person-credits.js');
    await insertPerson('v188-dup-1', 'Kembar Mdl', 999001);
    const results = await applyPersonCredits({
      persons: [
        {
          person: 'Kembar Mdl',
          mdlId: 999001,
          credits: [{ title: 'Drama Kembar', year: 2024 }],
        },
      ],
    });
    expect(results[0]?.status).toBe('ok');
    expect(results[0]?.matchPath).toBe('mdlId');
  });

  it('rekonsiliasi per orang: diharapkan = cocok + dilewati; rerun matched penuh tanpa applied baru', async () => {
    const { applyPersonCredits, summarizePersonCreditResults } =
      await import('../lib/person-credits.js');
    await insertPerson('v188-rekon', 'Rekon Aktor', 555001);
    const data = {
      persons: [
        {
          person: 'Rekon Aktor',
          mdlId: 555001,
          credits: [
            { title: 'Drama R1', year: 2023 },
            { title: 'Drama R2', year: 2024 },
            { title: 'Drama R3', year: 2025 },
          ],
        },
      ],
    };
    const first = await applyPersonCredits(data, {
      downloadPoster: async () => ({ error: 'skip' }),
    });
    expect(first[0]?.status).toBe('ok');
    expect(first[0]?.expected).toBe(3);
    expect(first[0]?.matched).toBe(3);
    expect(first[0]?.skipped).toBe(0);
    expect(first[0]?.matchPath).toBe('mdlId');
    const summary = summarizePersonCreditResults(first);
    expect(summary.expected).toBe(3);
    expect(summary.matched).toBe(3);
    expect(summary.skippedCredits).toBe(0);

    const second = await applyPersonCredits(data, {
      downloadPoster: async () => ({ error: 'skip' }),
    });
    expect(second[0]?.status).toBe('skipped');
    expect(second[0]?.filled).toHaveLength(0);
    expect(second[0]?.expected).toBe(3);
    expect(second[0]?.matched).toBe(3);
    expect(second[0]?.skipped).toBe(0);
  });

  it('cocok by nama bila tanpa mdlId melaporkan matchPath name', async () => {
    const { applyPersonCredits } = await import('../lib/person-credits.js');
    await insertPerson('v188-nama', 'Aktor Nama Saja', null);
    const results = await applyPersonCredits({
      persons: [
        {
          person: 'Aktor Nama Saja',
          credits: [{ title: 'Drama Nama', year: 2022 }],
        },
      ],
    });
    expect(results[0]?.status).toBe('ok');
    expect(results[0]?.matchPath).toBe('name');
  });
});

describe('fixSweetGamesCover — perbaikan sampul + penerbit v1.8.7 yang salah (v1.8.8)', () => {
  it('dry-run tidak menulis; real menghapus file sampul lama, mengosongkan cover_path, memperbaiki penerbit; rerun already-ok', async () => {
    const { fixSweetGamesCover } = await import('../lib/sweet-games-fix.js');
    const { config } = await import('../config.js');
    const { mkdirSync, writeFileSync, existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const now = Date.now();
    await db.insert(schema.works).values({
      id: 'v188-w-sg',
      title: 'Sweet Games',
      mediaType: 'drama',
      status: 'completed',
      publisher: 'Tencent Video & WeTV',
      coverPath: 'covers/v188-wrong-beach.jpg',
      createdAt: now,
      updatedAt: now,
    });
    const wrongFile = join(config.storageRoot, 'covers', 'v188-wrong-beach.jpg');
    mkdirSync(join(config.storageRoot, 'covers'), { recursive: true });
    writeFileSync(wrongFile, Buffer.from('bukan poster'));

    const dry = await fixSweetGamesCover({ dryRun: true });
    expect(dry.status).toBe('fixed');
    if (dry.status !== 'fixed') throw new Error('unreachable');
    expect(dry.coverCleared).toBe(true);
    expect(dry.publisherFixed).toBe(true);
    expect(existsSync(wrongFile)).toBe(true);
    const stillWrong = await db
      .select({ coverPath: schema.works.coverPath })
      .from(schema.works)
      .where(eq(schema.works.id, 'v188-w-sg'));
    expect(stillWrong[0]?.coverPath).toBe('covers/v188-wrong-beach.jpg');

    const fixed = await fixSweetGamesCover();
    expect(fixed.status).toBe('fixed');
    expect(existsSync(wrongFile)).toBe(false);
    const after = await db
      .select({ coverPath: schema.works.coverPath, publisher: schema.works.publisher })
      .from(schema.works)
      .where(eq(schema.works.id, 'v188-w-sg'));
    expect(after[0]?.coverPath).toBeNull();
    expect(after[0]?.publisher).toBe('Tencent Video, WeTV & iQIYI');

    expect((await fixSweetGamesCover()).status).toBe('already-ok');

    // Sampul yang SUDAH benar (nama file cocok cover-fill.json) +
    // penerbit sudah benar -> already-ok, file TIDAK dihapus.
    // (Regresi: versi pertama script menghapus sampul apa pun yang
    // terisi, jadi rerun sesudah cover-fill akan menghapus poster
    // yang benar.)
    const goodFile = join(config.storageRoot, 'covers', 'v188-good-zvlfjogwyykecja0g3q9sn0l96.jpg');
    writeFileSync(goodFile, Buffer.from('poster benar'));
    await db
      .update(schema.works)
      .set({ coverPath: 'covers/v188-good-zvlfjogwyykecja0g3q9sn0l96.jpg' })
      .where(eq(schema.works.id, 'v188-w-sg'));
    expect((await fixSweetGamesCover()).status).toBe('already-ok');
    expect(existsSync(goodFile)).toBe(true);

    await db.delete(schema.works).where(eq(schema.works.id, 'v188-w-sg'));
    expect((await fixSweetGamesCover()).status).toBe('not-found');
  });
});
