import { describe, expect, it } from 'vitest';

// v1.8.3 — audit penuh: 2 judul terlewat ditambahkan (Nano Machine,
// One Piece) + bukti 6 judul lemah v1.8.2 diperkuat (tipe tidak
// berubah: Sovereign manga, Giantess/Gods' Gambit/Juvenile Prison/
// Day Walker manhwa, Great Villain Senior Brother manhua).
// DB kosong + fixture sendiri, tanpa internet.

describe('classifier bulk-apply v1.8.3 (audit penuh: judul terlewat)', () => {
  it('Nano Machine + One Piece diterapkan dari manga; idempoten', async () => {
    const { setupTestServer } = await import('./test-server.js');
    const app = await setupTestServer('v183', { seed: false });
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
    await db
      .insert(schema.works)
      .values([
        work('w-nano', 'Nano Machine', 'manga'),
        work('w-op', 'One Piece', 'manga'),
        work('w-sovereign', 'Sovereign of a Hundred Blades: Heir to the Ultimate Style', 'manga'),
        work('w-gambit', "Gods' Gambit", 'manga'),
      ]);
    const { bulkApplyComicClassification, summarizeComicResults } =
      await import('../lib/comic-classification.js');
    const data = {
      classified: [
        {
          title: 'Nano Machine',
          mediaType: 'manhwa',
          originCountry: 'Korea',
          evidence: 'MAL Type Manhwa, Naver Webtoon sejak 2020',
          source: 'https://myanimelist.net/manga/147863/Nano_Machine',
        },
        {
          title: 'One Piece',
          mediaType: 'manga',
          originCountry: 'Jepang',
          evidence: 'Wikipedia: manga Oda, Weekly Shonen Jump',
          source: 'https://en.wikipedia.org/wiki/One_Piece',
        },
        {
          title: 'Sovereign of a Hundred Blades: Heir to the Ultimate Style',
          mediaType: 'manga',
          originCountry: 'Jepang',
          evidence: 'MangaBaka: SORAJIMA manga',
          source: 'https://mangabaka.org/publisher/2158/SORAJIMA',
        },
        {
          title: "Gods' Gambit",
          mediaType: 'manhwa',
          originCountry: 'Korea',
          evidence: 'MAL Type Manhwa, Naver Webtoon',
          source: 'https://myanimelist.net/manga/164179/Gods_Gambit',
        },
      ],
      unclassified: [{ title: 'Restart Demon King!', reason: 'Canvas tanpa asal JP/KR/CN' }],
    };
    const results = await bulkApplyComicClassification(data, { runtime: false });
    expect(results.find((r) => r.title === 'Nano Machine')).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'manhwa',
    });
    // One Piece sudah manga: skipped, bukan applied.
    expect(results.find((r) => r.title === 'One Piece')).toMatchObject({
      status: 'skipped',
      from: 'manga',
      to: 'manga',
    });
    expect(
      results.find((r) => r.title === 'Sovereign of a Hundred Blades: Heir to the Ultimate Style'),
    ).toMatchObject({
      status: 'skipped',
      from: 'manga',
      to: 'manga',
    });
    expect(results.find((r) => r.title === "Gods' Gambit")).toMatchObject({
      status: 'applied',
      from: 'manga',
      to: 'manhwa',
    });
    const typeOf = async (id: string) =>
      (await db.select().from(schema.works).where(eq(schema.works.id, id)).limit(1))[0]?.mediaType;
    expect(await typeOf('w-nano')).toBe('manhwa');
    expect(await typeOf('w-op')).toBe('manga');
    expect(await typeOf('w-gambit')).toBe('manhwa');
    expect(results.find((r) => r.title === 'Restart Demon King!')?.status).toBe('unclassified');

    const second = await bulkApplyComicClassification(data, { runtime: false });
    expect(summarizeComicResults(second).applied).toBe(0);
    expect(second.find((r) => r.title === 'Nano Machine')?.status).toBe('skipped');
    await app.close();
  });
});
