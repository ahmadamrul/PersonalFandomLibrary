import { describe, expect, it } from 'vitest';

// v1.8.2 — klasifikasi sisa 65 judul: entri riset novel/light_novel
// boleh mengoreksi karya yang selama ini dilabeli manga padahal
// bentuknya novel; tipe riset di luar manga/manhwa/manhua/novel/
// light_novel ditolak. DB kosong + fixture sendiri, tanpa internet.

describe('classifier bulk-apply v1.8.2 (entri riset novel/light_novel)', () => {
  it('novel/light_novel mengoreksi karya manga; anime ditolak; idempoten', async () => {
    const { setupTestServer } = await import('./test-server.js');
    const app = await setupTestServer('v182', { seed: false });
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const NOW = 1800000000000;
    const work = (id: string, title: string, mediaType: string) => ({
      id,
      title,
      mediaType,
      status: 'reading',
      createdAt: NOW,
      updatedAt: NOW,
    });
    await db.insert(schema.works).values([
      work('w-novel', 'City Of Witches', 'manga'),
      work('w-ln', 'i who command a thousand swords am the strongest in the world', 'manga'),
      work('w-drama', 'Drama Satu', 'drama'),
    ]);
    const { bulkApplyComicClassification, summarizeComicResults } = await import(
      '../lib/comic-classification.js'
    );
    const data = {
      classified: [
        {
          title: 'City Of Witches',
          mediaType: 'novel',
          originCountry: 'Korea',
          evidence: 'NovelUpdates Web Novel (KR)',
          source: 'https://www.novelupdates.com/series/city-of-witches/',
        },
        {
          title: 'i who command a thousand swords am the strongest in the world',
          mediaType: 'light_novel',
          originCountry: 'Jepang',
          evidence: 'light novel Hobby Japan',
          source: 'https://www.novelupdates.com/series/i-who-command-a-thousand-swords-am-the-strongest-in-the-world/',
        },
        { title: 'Drama Satu', mediaType: 'anime', evidence: 'bukan urusan classifier' },
        { title: 'Judul Tidak Ada', mediaType: 'novel', evidence: 'riset' },
      ],
      unclassified: [{ title: 'Restart Demon King!', reason: 'Canvas tanpa asal JP/KR/CN' }],
    };
    const dry = await bulkApplyComicClassification(data, { dryRun: true, runtime: false });
    expect(summarizeComicResults(dry).applied).toBe(2);
    const typeOf = async (id: string) =>
      (await db.select().from(schema.works).where(eq(schema.works.id, id)).limit(1))[0]
        ?.mediaType;
    expect(await typeOf('w-novel')).toBe('manga');

    const results = await bulkApplyComicClassification(data, { runtime: false });
    expect(results.find((r) => r.title === 'City Of Witches')).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'novel',
    });
    expect(await typeOf('w-novel')).toBe('novel');
    expect(results.find((r) => r.title === 'i who command a thousand swords am the strongest in the world')).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'light_novel',
    });
    expect(await typeOf('w-ln')).toBe('light_novel');
    // Entri anime ditolak, karya drama tidak disentuh.
    expect(results.find((r) => r.title === 'Drama Satu')?.status).toBe('failed');
    expect(await typeOf('w-drama')).toBe('drama');
    expect(results.find((r) => r.title === 'Judul Tidak Ada')?.status).toBe('not-found');
    expect(results.find((r) => r.title === 'Restart Demon King!')?.status).toBe('unclassified');

    const second = await bulkApplyComicClassification(data, { runtime: false });
    expect(summarizeComicResults(second).applied).toBe(0);
    expect(second.find((r) => r.title === 'City Of Witches')?.status).toBe('skipped');
    await app.close();
  });
});
