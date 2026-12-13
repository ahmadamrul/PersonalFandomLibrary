import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { PersonSocialEntry, PersonSocialResult } from '../lib/person-socials.js';

// Bulk apply media sosial orang (v1.7.4) — lib saja, tanpa endpoint
// dan tanpa internet: orang dicocokkan by nama persis atau
// ternormalisasi, tautan duplikat dilewati, input tidak valid
// dilaporkan tanpa menulis apa pun.

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let bulkApplyPersonSocials: (entries: PersonSocialEntry[]) => Promise<PersonSocialResult[]>;

async function insertPerson(id: string, name: string): Promise<void> {
  const now = Date.now();
  await db.insert((await import('../db/schema.js')).persons).values({
    id,
    tmdbId: null,
    mdlId: null,
    name,
    profilePath: null,
    biography: null,
    createdAt: now,
    updatedAt: now,
  });
}

beforeAll(async () => {
  app = await setupTestServer('person-socials-bulk');
  vi.resetModules();
  db = (await import('../db/index.js')).db;
  bulkApplyPersonSocials = (await import('../lib/person-socials.js')).bulkApplyPersonSocials;
  await insertPerson('person-yang', 'Yang Chao Yue');
  await insertPerson('person-dong', 'Dong Sicheng');
  await insertPerson('person-li-1', 'Li Yuan');
  await insertPerson('person-li-2', 'LiYuan');
});

afterAll(async () => {
  await app.close();
});

describe('bulkApplyPersonSocials', () => {
  it('menyimpan tautan baru + verified, lalu idempotent saat diulang', async () => {
    const entries: PersonSocialEntry[] = [
      {
        person: 'Yang Chao Yue',
        socials: [
          {
            platform: 'instagram',
            handle: '@yang_cyyyyyy_',
            url: 'https://www.instagram.com/yang_cyyyyyy_/',
            verified: true,
          },
        ],
      },
    ];
    const first = await bulkApplyPersonSocials(entries);
    expect(first).toHaveLength(1);
    expect(first[0]?.status).toBe('ok');
    expect(first[0]?.verified).toBe(true);

    const { personSocialLinks } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const rows = await db
      .select()
      .from(personSocialLinks)
      .where(eq(personSocialLinks.personId, 'person-yang'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.verified).toBe(1);
    expect(rows[0]?.handle).toBe('@yang_cyyyyyy_');

    const second = await bulkApplyPersonSocials(entries);
    expect(second[0]?.status).toBe('skipped');
    const rowsAfter = await db
      .select()
      .from(personSocialLinks)
      .where(eq(personSocialLinks.personId, 'person-yang'));
    expect(rowsAfter).toHaveLength(1);
  });

  it('cocok nama ternormalisasi: "Yang Chaoyue" ketemu "Yang Chao Yue"', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Yang Chaoyue',
        socials: [
          {
            platform: 'weibo',
            handle: '@杨超越',
            url: 'https://weibo.com/u/1234567890',
            verified: false,
          },
        ],
      },
    ]);
    expect(results[0]?.status).toBe('ok');
  });

  it('orang tidak dikenal -> not-found dan tidak menulis apa pun', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Tidak Ada Orang',
        socials: [
          {
            platform: 'instagram',
            handle: '@tidakada',
            url: 'https://www.instagram.com/tidakada/',
          },
        ],
      },
    ]);
    expect(results[0]?.status).toBe('not-found');
    expect(results[0]?.error).toBe('person not found');
  });

  it('nama ternormalisasi ambigu -> not-found', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Li Yuan',
        socials: [
          {
            platform: 'instagram',
            handle: '@liyuan',
            url: 'https://www.instagram.com/liyuan/',
          },
        ],
      },
    ]);
    // 'Li Yuan' cocok persis dengan person-li-1, jadi ini harus ok —
    // ambiguitas hanya muncul bila nama persis TIDAK ada.
    expect(results[0]?.status).toBe('ok');

    const ambiguous = await bulkApplyPersonSocials([
      {
        person: 'LI YUAN',
        socials: [
          {
            platform: 'tiktok',
            handle: '@liyuan',
            url: 'https://www.tiktok.com/@liyuan',
          },
        ],
      },
    ]);
    expect(ambiguous[0]?.status).toBe('not-found');
    expect(ambiguous[0]?.error).toBe('ambiguous person name');
  });

  it('platform tidak dikenal, URL tidak valid, dan host tidak cocok -> failed tanpa tulis', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Yang Chao Yue',
        socials: [
          { platform: 'friendster', handle: '@x', url: 'https://friendster.com/x' },
          { platform: 'instagram', handle: '@x', url: 'bukan-url' },
          {
            platform: 'instagram',
            handle: '@x',
            url: 'https://weibo.com/u/1234567890',
          },
        ],
      },
    ]);
    expect(results.map((r) => r.status)).toEqual(['failed', 'failed', 'failed']);
    expect(results[0]?.error).toContain('unknown platform');
    expect(results[1]?.error).toContain('invalid url');
    expect(results[2]?.error).toContain('does not match platform');
  });

  it('cocok lewat alias: "Winwin" + alias "Dong Sicheng" ketemu orang "Dong Sicheng"', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Winwin',
        aliases: ['WINWIN', 'Dong Si Cheng', 'Dong Sicheng'],
        socials: [
          {
            platform: 'instagram',
            handle: '@wwiinn_7',
            url: 'https://www.instagram.com/wwiinn_7/',
            verified: true,
          },
        ],
      },
    ]);
    expect(results[0]?.status).toBe('ok');

    const { personSocialLinks } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const rows = await db
      .select()
      .from(personSocialLinks)
      .where(eq(personSocialLinks.personId, 'person-dong'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.handle).toBe('@wwiinn_7');
  });

  it('alias yang ambigu dilewati, alias berikutnya tetap dicoba', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Tidak Ada Nama Ini',
        aliases: ['LIYUAN', 'Yang Chao Yue'],
        socials: [
          {
            platform: 'xiaohongshu',
            handle: '@yangchaoyue',
            url: 'https://www.xiaohongshu.com/user/profile/abc123',
          },
        ],
      },
    ]);
    // 'LIYUAN' ternormalisasi cocok dengan 2 orang (Li Yuan + LiYuan)
    // -> dilewati; 'Yang Chao Yue' cocok persis -> ok.
    expect(results[0]?.status).toBe('ok');
  });

  it('duplikat dalam satu file: entri kedua skipped', async () => {
    const results = await bulkApplyPersonSocials([
      {
        person: 'Yang Chao Yue',
        socials: [
          {
            platform: 'douyin',
            handle: '@yangchaoyue',
            url: 'https://www.douyin.com/user/abc123',
          },
        ],
      },
      {
        person: 'Yang Chao Yue',
        socials: [
          {
            platform: 'douyin',
            handle: '@yangchaoyue',
            url: 'https://www.douyin.com/user/abc123',
          },
        ],
      },
    ]);
    expect(results.map((r) => r.status)).toEqual(['ok', 'skipped']);
  });
});

// Audit sosmed v1.8.6: link mati Zhang Miao Yi dihapus dari data +
// 4 pemeran Pursuit of Jade (Zhang Linghe, Tian Xiwei, Kong Xue'er,
// Deng Kai) diisi; Cao Yanning tidak ada akun yang bisa diverifikasi,
// jadi sengaja tidak masuk data.
describe('person-socials.json v1.8.6 (audit Pursuit of Jade + Zhang Miao Yi)', () => {
  function loadJson(): PersonSocialEntry[] {
    const raw = readFileSync(new URL('../db/person-socials.json', import.meta.url), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('person-socials.json must contain an array');
    return parsed as PersonSocialEntry[];
  }

  beforeAll(async () => {
    await insertPerson('person-zhanglinghe', 'Zhang Linghe');
    await insertPerson('person-tianxiwei', 'Tian Xiwei');
    await insertPerson('person-kongxueer', "Kong Xue'er");
    await insertPerson('person-dengkai', 'Deng Kai');
    await insertPerson('person-zhangmiaoyi', 'Zhang Miao Yi');
  });

  it('link mati Instagram Zhang Miao Yi @kiimoucom sudah tidak ada di data', () => {
    const entries = loadJson();
    const allUrls = entries.flatMap((e) => e.socials.map((s) => s.url));
    expect(allUrls.some((url) => url.includes('kiimoucom'))).toBe(false);
    const zmy = entries.find((e) => e.person === 'Zhang Miao Yi');
    expect(zmy).toBeDefined();
    expect(zmy?.socials.map((s) => s.platform)).toEqual(['weibo']);
  });

  it('empat pemeran Pursuit of Jade ada di data, masing-masing 2 tautan', () => {
    const entries = loadJson();
    const expected: Record<string, string[]> = {
      'Zhang Linghe': ['@zhanglinghe__1230', '张凌赫z'],
      'Tian Xiwei': ['@vv.tian', '田曦薇'],
      "Kong Xue'er": ['@sherrykong7777', 'THE9-孔雪儿'],
      'Deng Kai': ['@kai9950208', '邓凯-Kai'],
    };
    for (const [person, handles] of Object.entries(expected)) {
      const entry = entries.find((e) => e.person === person);
      expect(entry).toBeDefined();
      expect(entry?.socials.map((s) => s.handle)).toEqual(handles);
      expect(entry?.socials.map((s) => s.platform)).toEqual(['instagram', 'weibo']);
    }
    // Cao Yanning: tidak ada akun yang bisa diverifikasi — jangan ditebak.
    expect(entries.some((e) => e.person === 'Cao Yanning')).toBe(false);
  });

  it('semua tautan di person-socials.json lolos validasi host/platform', async () => {
    const { validatePersonSocialInput } = await import('../lib/person-socials.js');
    const entries = loadJson();
    const invalid = entries.flatMap((e) =>
      e.socials
        .map((s) => ({ person: e.person, error: validatePersonSocialInput(s) }))
        .filter((r) => r.error !== null),
    );
    expect(invalid).toEqual([]);
  });

  it('bulk apply 8 tautan baru -> ok, lalu idempotent saat diulang', async () => {
    const entries = loadJson().filter((e) =>
      ['Zhang Linghe', 'Tian Xiwei', "Kong Xue'er", 'Deng Kai'].includes(e.person),
    );
    expect(entries).toHaveLength(4);
    const first = await bulkApplyPersonSocials(entries);
    expect(first).toHaveLength(8);
    expect(first.map((r) => r.status)).toEqual(Array(8).fill('ok'));
    expect(first.filter((r) => r.verified)).toHaveLength(4);

    const { personSocialLinks } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    for (const personId of [
      'person-zhanglinghe',
      'person-tianxiwei',
      'person-kongxueer',
      'person-dengkai',
    ]) {
      const rows = await db
        .select()
        .from(personSocialLinks)
        .where(eq(personSocialLinks.personId, personId));
      expect(rows).toHaveLength(2);
    }

    const second = await bulkApplyPersonSocials(entries);
    expect(second.map((r) => r.status)).toEqual(Array(8).fill('skipped'));
  });
});
