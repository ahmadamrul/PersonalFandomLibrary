import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('backup');
});

afterAll(async () => {
  await app.close();
});

interface ExportData {
  [table: string]: ({ id: string } & Record<string, unknown>)[];
}

interface ExportBody {
  version: number;
  exportedAt: string;
  data: ExportData;
}

describe('export / import / backup', () => {
  it('GET /api/export returns versioned JSON with every content table', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/export' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(String(res.headers['content-disposition'])).toContain('.json');
    const body = res.json() as ExportBody;
    expect(body.version).toBe(1);
    expect(typeof body.exportedAt).toBe('string');
    const d = body.data;
    // Exact seed counts (no invented data — the seed file is the source).
    expect(d.works?.length).toBe(11);
    expect(d.characters?.length).toBe(30);
    expect(d.characterRelationships?.length).toBe(32);
    expect(d.universes?.length).toBe(4);
    expect(d.locations?.length).toBe(4);
    expect(d.organizations?.length).toBe(2);
    expect(d.events?.length).toBe(18);
    expect(d.eventParticipants?.length).toBe(31);
    expect(d.theories?.length).toBe(4);
    expect(d.notes?.length).toBe(6);
    expect(d.discussions?.length).toBe(8);
    expect(d.readingProgress?.length).toBe(11);
    expect(d.collections?.length).toBe(4);
    expect(d.collectionItems?.length).toBe(25);
    // v1.7.0: migrasi 0016 backfill 16 external reference (8 drama
    // seed × TMDB + MyDramaList) di atas 12 yang sudah ada di seed.
    expect(d.externalReferences?.length).toBe(28);
    expect(d.genres?.length).toBe(7);
    expect(d.tags?.length).toBe(8);
    expect(d.workTags?.length).toBeGreaterThan(0);
    expect(d.workGenres?.length).toBeGreaterThan(0);
    expect(d.wikiPages?.length).toBe(11);
    // Migrasi 0007 backfill satu appearance per karakter seed (7 main,
    // 23 supporting) — bukan lagi kosong.
    expect(d.characterAppearances?.length).toBe(30);
    expect(d.characterAppearances?.filter((a) => a.role === 'main').length).toBe(7);
    expect(d.characterAppearances?.filter((a) => a.role === 'supporting').length).toBe(23);
    expect(d.attachments?.length).toBe(0);
    // activity_logs is deliberately NOT exported.
    expect('activityLogs' in d).toBe(false);
    expect(d.works?.some((w) => w.id === 'overgeared')).toBe(true);
  });

  it('export -> fresh DB -> import roundtrip restores the same counts', async () => {
    const exported = await app.inject({ method: 'GET', url: '/api/export' });
    expect(exported.statusCode).toBe(200);
    const payload = exported.json() as ExportBody;

    const fresh = await setupTestServer('backup-import', { seed: false });
    try {
      const empty = await fresh.inject({ method: 'GET', url: '/api/works?limit=100' });
      expect((empty.json() as { total: number }).total).toBe(0);

      const imported = await fresh.inject({
        method: 'POST',
        url: '/api/import',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify(payload),
      });
      expect(imported.statusCode).toBe(200);
      const result = imported.json() as {
        imported: Record<string, number>;
        skipped: Record<string, number>;
      };
      expect(result.imported.works).toBe(11);
      expect(result.imported.characters).toBe(30);
      expect(result.imported.characterRelationships).toBe(32);
      expect(result.imported.events).toBe(18);
      expect(result.imported.collections).toBe(4);
      expect(result.skipped.works).toBe(0);

      const works = await fresh.inject({ method: 'GET', url: '/api/works?limit=100' });
      expect((works.json() as { total: number }).total).toBe(11);
      const characters = await fresh.inject({
        method: 'GET',
        url: '/api/characters?limit=100',
      });
      expect((characters.json() as { total: number }).total).toBe(30);
      const universes = await fresh.inject({
        method: 'GET',
        url: '/api/universes?limit=100',
      });
      expect((universes.json() as { total: number }).total).toBe(4);

      // Importing the same file again is idempotent: everything skips.
      const again = await fresh.inject({
        method: 'POST',
        url: '/api/import',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify(payload),
      });
      expect(again.statusCode).toBe(200);
      const againResult = again.json() as {
        imported: Record<string, number>;
        skipped: Record<string, number>;
      };
      expect(againResult.imported.works).toBe(0);
      expect(againResult.skipped.works).toBe(11);
      expect(againResult.skipped.characters).toBe(30);
      const worksAfter = await fresh.inject({ method: 'GET', url: '/api/works?limit=100' });
      expect((worksAfter.json() as { total: number }).total).toBe(11);

      // The import wrote an activity log row.
      const activity = await fresh.inject({
        method: 'GET',
        url: '/api/activity?action=import',
      });
      expect(activity.statusCode).toBe(200);
      expect((activity.json() as { total: number }).total).toBeGreaterThanOrEqual(1);
    } finally {
      await fresh.close();
    }
  });

  it('POST /api/import rejects bad data with 400 and imports nothing', async () => {
    const badCases: unknown[] = [
      { version: 2, data: {} },
      { version: 1, data: { works: 'not-an-array' } },
      { version: 1, data: { works: [{ title: 'no id' }] } },
      { version: 1, data: { works: [{ id: '' }] } },
      { version: 1, data: { unknownTable: [] } },
      // Dangling foreign key: the referenced work does not exist.
      {
        version: 1,
        data: {
          characters: [
            {
              id: 'ghost-char',
              workId: 'no-such-work',
              name: 'Ghost',
              description: '',
              personality: '',
            },
          ],
        },
      },
      // Missing a NOT NULL column (works.title).
      { version: 1, data: { works: [{ id: 'no-title', mediaType: 'novel', status: 'ongoing' }] } },
    ];
    for (const bad of badCases) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/import',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify(bad),
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
    // Nothing leaked in: the failed imports were fully rolled back.
    const works = await app.inject({ method: 'GET', url: '/api/works?limit=100' });
    expect((works.json() as { total: number }).total).toBe(11);
    const ghost = await app.inject({ method: 'GET', url: '/api/characters/ghost-char' });
    expect(ghost.statusCode).toBe(404);
  });

  it('GET /api/backup returns a valid SQLite file', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/backup' });
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-disposition'])).toMatch(
      /attachment; filename="pfl-backup-\d{8}\.db"/,
    );
    const bytes = (res as unknown as { rawPayload: Buffer }).rawPayload;
    expect(bytes.length).toBeGreaterThan(0);
    // SQLite files start with the magic header.
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\0');

    const dir = mkdtempSync(join(tmpdir(), 'pfl-backup-check-'));
    const path = join(dir, 'check.db');
    writeFileSync(path, bytes);
    const check = new DatabaseSync(path, { readOnly: true });
    try {
      const tables = check
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'works'")
        .get() as { name: string } | undefined;
      expect(tables?.name).toBe('works');
      const count = check.prepare('SELECT COUNT(*) AS n FROM works').get() as { n: number };
      expect(count.n).toBe(11);
      const chars = check.prepare('SELECT COUNT(*) AS n FROM characters').get() as { n: number };
      expect(chars.n).toBe(30);
    } finally {
      check.close();
    }
  });

  it('GET /api/activity lists log rows newest-first (read-only)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/activity' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      page: number;
      limit: number;
      items: { action: string; createdAt: number }[];
    };
    expect(body.page).toBe(1);
    expect(body.total).toBeGreaterThanOrEqual(0);
    // Newest first.
    for (let i = 1; i < body.items.length; i++) {
      expect(body.items[i - 1]?.createdAt ?? 0).toBeGreaterThanOrEqual(
        body.items[i]?.createdAt ?? 0,
      );
    }
    const filtered = await app.inject({
      method: 'GET',
      url: '/api/activity?entityType=does-not-exist',
    });
    expect((filtered.json() as { total: number }).total).toBe(0);
  });
});
