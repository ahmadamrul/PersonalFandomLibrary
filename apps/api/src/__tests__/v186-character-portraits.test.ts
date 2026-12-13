import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';
import type { CharacterPortraitEntry } from '../lib/character-portraits.js';

// v1.8.6 — portrait 5 karakter Pursuit of Jade (stills resmi drama,
// bukan foto pemeran): Fan Changyu, Xie Zheng, Yu Qianqian, Qi Min,
// Fan Changning. Semua imageUrl di i.mydramalist.com (host sudah di
// allowlist portrait sejak v1.7.0) dari artikel berita MDL. Bulk apply
// idempoten: yang sudah berfoto dilewati. Unduhan di-stub, tidak ada
// test yang menyentuh internet.

const EXPECTED_NAMES = [
  'Fan Changyu',
  'Xie Zheng',
  'Yu Qianqian',
  'Qi Min',
  'Fan Changning',
] as const;

let app: FastifyInstance;
let db: (typeof import('../db/index.js'))['db'];
let schema: typeof import('../db/schema.js');
let bulkApplyPortraits: (typeof import('../lib/character-portraits.js'))['bulkApplyPortraits'];
let isAllowedPortraitHost: (typeof import('../lib/storage.js'))['isAllowedPortraitHost'];
let portraitEntries: CharacterPortraitEntry[];

const mockDownload = async (url: string) => {
  if (url.includes('fail')) return { error: 'mock download failed' };
  return { portraitPath: `portraits/mock-${url.split('/').pop()}` };
};

async function insertCharacter(id: string, name: string): Promise<void> {
  const now = Date.now();
  await db.insert(schema.characters).values({
    id,
    workId: null,
    name,
    portraitPath: null,
    createdAt: now,
    updatedAt: now,
  });
}

async function characterRow(name: string) {
  const rows = await db.select().from(schema.characters).where(eq(schema.characters.name, name));
  return rows[0] as (typeof rows)[number] | undefined;
}

beforeAll(async () => {
  app = await setupTestServer('v186-character-portraits');
  db = (await import('../db/index.js')).db;
  schema = await import('../db/schema.js');
  bulkApplyPortraits = (await import('../lib/character-portraits.js')).bulkApplyPortraits;
  isAllowedPortraitHost = (await import('../lib/storage.js')).isAllowedPortraitHost;
  const allEntries = JSON.parse(
    readFileSync(new URL('../db/character-portraits.json', import.meta.url), 'utf-8'),
  ) as CharacterPortraitEntry[];
  portraitEntries = allEntries.filter((e) => e.work === 'Pursuit of Jade');

  // Seperti DB live homelab: kelima karakter sudah ada tanpa portrait.
  for (const [i, name] of EXPECTED_NAMES.entries()) {
    await insertCharacter(`char-poj-${i}`, name);
  }
});

afterAll(async () => {
  await app.close();
});

describe('character-portraits — 5 karakter Pursuit of Jade (v1.8.6)', () => {
  it('data JSON berisi tepat 5 entri Pursuit of Jade, nama cocok dengan work-additions', () => {
    expect(portraitEntries.map((e) => e.character).sort()).toEqual([...EXPECTED_NAMES].sort());
    // Nama harus persis sama dengan karakter di work-additions.json
    // (yang di-apply ke DB live di v1.8.4) — bulk apply mencocokkan
    // by nama persis, jadi typo di sini = not-found di homelab.
    const additions = JSON.parse(
      readFileSync(new URL('../db/work-additions.json', import.meta.url), 'utf-8'),
    ) as {
      characters: { name: string; workTitle: string }[];
    };
    const liveNames = new Set(
      additions.characters.filter((c) => c.workTitle === 'Pursuit of Jade').map((c) => c.name),
    );
    for (const entry of portraitEntries) {
      expect(liveNames.has(entry.character)).toBe(true);
    }
  });

  it('setiap entri punya URL gambar + sumber MDL yang valid dan host diizinkan', () => {
    const seen = new Set<string>();
    for (const entry of portraitEntries) {
      expect(entry.character.trim().length).toBeGreaterThan(0);
      expect(entry.work).toBe('Pursuit of Jade');
      expect(entry.imageUrl.startsWith('https://')).toBe(true);
      const host = new URL(entry.imageUrl).hostname;
      expect(isAllowedPortraitHost(host)).toBe(true);
      expect(entry.sourceUrl ?? '').toMatch(/^https:\/\/news\.mydramalist\.com\/article\//);
      expect(seen.has(entry.character)).toBe(false);
      seen.add(entry.character);
    }
  });

  it('bulk apply mengisi portrait kelimanya, lalu skip saat dijalankan ulang', async () => {
    const first = await bulkApplyPortraits(portraitEntries, mockDownload);
    expect(first.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    for (const entry of portraitEntries) {
      const row = await characterRow(entry.character);
      expect(row?.portraitPath).toMatch(/^portraits\/mock-/);
    }

    const second = await bulkApplyPortraits(portraitEntries, mockDownload);
    expect(second.map((r) => r.status)).toEqual([
      'skipped',
      'skipped',
      'skipped',
      'skipped',
      'skipped',
    ]);
    for (const entry of portraitEntries) {
      const row = await characterRow(entry.character);
      expect(row?.portraitPath).toMatch(/^portraits\/mock-/);
    }
  });
});
