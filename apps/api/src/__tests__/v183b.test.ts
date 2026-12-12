import { describe, expect, it } from 'vitest';

// v1.8.3 lanjutan (temuan audit browser live 12 Des 2026):
// tipe baru 'webtoon' (Restart Demon King! manga -> webtoon) +
// isi origin_country komik/novel (dari riset, lalu dari label saat
// ini untuk manga/manhwa/manhua). DB kosong + fixture sendiri,
// tanpa internet.

describe('classifier v1.8.3b (tipe webtoon + origin_country komik/novel)', () => {
  it('Restart manga -> webtoon; origin terisi dari riset/label; idempoten', async () => {
    const { setupTestServer } = await import('./test-server.js');
    const app = await setupTestServer('v183b', { seed: false });
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const NOW = 1800000000000;
    const work = (id: string, title: string, mediaType: string, originCountry?: string) => ({
      id,
      title,
      mediaType,
      status: 'reading',
      ...(originCountry !== undefined ? { originCountry } : {}),
      createdAt: NOW,
      updatedAt: NOW,
    });
    await db
      .insert(schema.works)
      .values([
        work('w-restart', 'Restart Demon King!', 'manga'),
        work('w-nano', 'Nano Machine', 'manga'),
        work('w-manhwa', 'Some Manhwa', 'manhwa'),
        work('w-novel', 'Mystery Novel', 'novel'),
        work('w-filled', 'Filled Manga', 'manga', 'japan'),
        work('w-drama', 'Some Drama', 'drama'),
      ]);
    const {
      bulkApplyComicClassification,
      bulkApplyComicOriginCountries,
      isResearchMediaType,
      summarizeComicResults,
    } = await import('../lib/comic-classification.js');
    const { mediaTypeLabel, isComicMediaType } = await import('../lib/media-types.js');
    expect(mediaTypeLabel('webtoon')).toBe('Webtoon');
    expect(isResearchMediaType('webtoon')).toBe(true);
    expect(isComicMediaType('webtoon')).toBe(true);

    const data = {
      classified: [
        {
          title: 'Restart Demon King!',
          mediaType: 'webtoon',
          evidence: 'WEBTOON Canvas Inggris self-published, tanpa asal JP/KR/CN',
        },
        {
          title: 'Nano Machine',
          mediaType: 'manhwa',
          originCountry: 'Korea',
          evidence: 'MAL Type Manhwa, Naver Webtoon',
          source: 'https://myanimelist.net/manga/147863/Nano_Machine',
        },
      ],
      unclassified: [],
    };
    const results = await bulkApplyComicClassification(data, { runtime: false });
    expect(results.find((r) => r.title === 'Restart Demon King!')).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'webtoon',
    });
    expect(results.find((r) => r.title === 'Nano Machine')).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'manhwa',
    });

    const origin = await bulkApplyComicOriginCountries(data, {});
    expect(origin.applied).toEqual(
      expect.arrayContaining([
        'Nano Machine (south_korea, dari riset)',
        'Some Manhwa (south_korea, dari label saat ini)',
      ]),
    );
    expect(origin.skipped).toEqual(expect.arrayContaining(['Filled Manga (sudah japan)']));
    expect(origin.noCountry).toEqual(
      expect.arrayContaining(['Restart Demon King! (webtoon — tanpa negara asal)']),
    );
    expect(origin.unfilled.map((item) => item.title)).toEqual(['Mystery Novel']);

    const rowOf = async (id: string) =>
      (await db.select().from(schema.works).where(eq(schema.works.id, id)).limit(1))[0];
    expect((await rowOf('w-restart'))?.mediaType).toBe('webtoon');
    expect((await rowOf('w-restart'))?.originCountry).toBeNull();
    expect((await rowOf('w-nano'))?.originCountry).toBe('south_korea');
    expect((await rowOf('w-manhwa'))?.originCountry).toBe('south_korea');
    expect((await rowOf('w-novel'))?.originCountry).toBeNull();
    expect((await rowOf('w-drama'))?.originCountry).toBeNull();

    // API menerima 'webtoon' sebagai mediaType valid (dulu 400).
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Webtoon Baru', mediaType: 'webtoon', status: 'planned' },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { mediaType: string }).mediaType).toBe('webtoon');

    // Run kedua: 0 applied di klasifikasi maupun origin.
    const second = await bulkApplyComicClassification(data, { runtime: false });
    expect(summarizeComicResults(second).applied).toBe(0);
    const secondOrigin = await bulkApplyComicOriginCountries(data, {});
    expect(secondOrigin.applied).toEqual([]);
    expect(secondOrigin.unfilled.map((item) => item.title)).toEqual(['Mystery Novel']);
    await app.close();
  });

  it('dry-run memantulkan tipe pasca-klasifikasi (Restart tanpa negara; drama tidak dobel lapor)', async () => {
    const { setupTestServer } = await import('./test-server.js');
    const app = await setupTestServer('v183b-dry2', { seed: false });
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const NOW = 1800000000000;
    await db.insert(schema.works).values([
      {
        id: 'w-restart',
        title: 'Restart Demon King!',
        mediaType: 'manga',
        status: 'reading',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'w-drama',
        title: 'Sunshine Through the Rain',
        mediaType: 'drama',
        status: 'reading',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);
    const {
      bulkApplyComicClassification,
      bulkApplyComicOriginCountries,
      bulkApplyDramaOriginCountries,
    } = await import('../lib/comic-classification.js');
    const data = {
      classified: [
        {
          title: 'Restart Demon King!',
          mediaType: 'webtoon',
          evidence: 'WEBTOON Canvas Inggris self-published, tanpa asal JP/KR/CN',
        },
      ],
      unclassified: [],
    };
    const results = await bulkApplyComicClassification(data, {
      dryRun: true,
      runtime: false,
    });
    const origin = await bulkApplyComicOriginCountries(data, {
      dryRun: true,
      typeOverrides: new Map(
        results
          .filter((result) => result.workId !== null && result.to !== null)
          .map((result) => [result.workId as string, result.to as string]),
      ),
    });
    expect(origin.noCountry).toEqual(['Restart Demon King! (webtoon — tanpa negara asal)']);
    expect(origin.applied).toEqual([]);
    // Dry-run tidak menulis apa pun ke DB.
    const row = (
      await db.select().from(schema.works).where(eq(schema.works.id, 'w-restart')).limit(1)
    )[0];
    expect(row?.mediaType).toBe('manga');
    expect(row?.originCountry).toBeNull();
    // Drama: dry-run melaporkan diisi, dan tidak dobel sebagai unfilled.
    const drama = await bulkApplyDramaOriginCountries({ dryRun: true });
    expect(drama.applied).toEqual(['Sunshine Through the Rain']);
    expect(drama.unfilled).toEqual([]);
    await app.close();
  });

  it('dry-run origin tidak menulis apa pun', async () => {
    const { setupTestServer } = await import('./test-server.js');
    const app = await setupTestServer('v183b-dry', { seed: false });
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const NOW = 1800000000000;
    await db.insert(schema.works).values([
      {
        id: 'w-manga',
        title: 'Some Manga',
        mediaType: 'manga',
        status: 'reading',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);
    const { bulkApplyComicOriginCountries } = await import('../lib/comic-classification.js');
    const origin = await bulkApplyComicOriginCountries({ classified: [] }, { dryRun: true });
    expect(origin.applied).toEqual(['Some Manga (japan, dari label saat ini)']);
    const row = (
      await db.select().from(schema.works).where(eq(schema.works.id, 'w-manga')).limit(1)
    )[0];
    expect(row?.originCountry).toBeNull();
    await app.close();
  });
});
