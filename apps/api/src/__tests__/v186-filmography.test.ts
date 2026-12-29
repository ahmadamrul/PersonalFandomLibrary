import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Filmografi pemeran (v1.8.6) — GET /api/persons/:id harus
// menggabungkan cast library (work_cast) + kredit eksternal
// (person_credits). Regresi bug 13 Des 2026: Tian Xiwei (FL) dan
// Zhang Linghe (ML) tampil (0) padahal cast Pursuit of Jade sudah
// ada — endpoint lama hanya membaca person_credits, yang tidak
// pernah ditulis work-additions/manual. Test ini memakai DB temp
// kosong (seed works saja) + insert langsung, tanpa fetch luar.
const WORK_ID = 'v186-pursuit-of-jade';
const FL_ID = 'v186-fl';
const ML_ID = 'v186-ml';
const SUP_ID = 'v186-support';
const NONE_ID = 'v186-no-cast';
const BF_ID = 'v186-backfill';
const BF2_ID = 'v186-backfill-dry';

let app: FastifyInstance;

async function seedFilmography(): Promise<void> {
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const now = Date.now();
  await db.insert(schema.works).values({
    id: WORK_ID,
    title: 'Pursuit of Jade',
    mediaType: 'drama',
    status: 'completed',
    releaseYear: 2026,
    // Poster + rating library yang sudah ada — filmografi memakai
    // keduanya apa adanya (tidak ditimpa poster/rating eksternal).
    coverPath: 'covers/poj-test.jpg',
    rating: 86,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.workExternalRatings).values({
    id: 'v186-r1',
    workId: WORK_ID,
    source: 'MyDramaList',
    value: 9.1,
    scale: 10,
    url: 'https://mydramalist.com/760409-zhu-yu',
    manual: 1,
    fetchedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  const people = [
    { id: FL_ID, name: 'Tian Xiwei' },
    { id: ML_ID, name: 'Zhang Linghe' },
    { id: SUP_ID, name: 'Deng Kai' },
    { id: NONE_ID, name: 'Tanpa Cast' },
    { id: BF_ID, name: 'Backfill Aktor' },
    { id: BF2_ID, name: 'Backfill Kering' },
  ];
  for (const person of people) {
    await db.insert(schema.persons).values({ ...person, createdAt: now, updatedAt: now });
  }
  // FL (main, order 0) + ML (main, order 1) + pendukung.
  const cast = [
    { id: 'v186-c1', personId: FL_ID, characterName: 'Fan Changyu', role: 'main', orderIndex: 0 },
    { id: 'v186-c2', personId: ML_ID, characterName: 'Xie Zheng', role: 'main', orderIndex: 1 },
    { id: 'v186-c3', personId: SUP_ID, characterName: 'Qi Min', role: 'support', orderIndex: 3 },
  ];
  for (const row of cast) {
    await db
      .insert(schema.workCast)
      .values({ ...row, workId: WORK_ID, createdAt: now, updatedAt: now });
  }
  // Kredit eksternal: ML punya judul di luar library + satu judul
  // yang SAMA dengan karya library (uji dedupe); pendukung punya
  // satu judul luar.
  const credits = [
    {
      id: 'v186-k1',
      personId: ML_ID,
      source: 'tmdb',
      externalShowId: 1001,
      mediaType: 'drama',
      title: 'The Best Thing',
      character: 'He Suye',
      year: 2025,
      posterPath: null,
      // Poster lokal hasil unduhan + rating multi-sumber (migrasi 0026).
      posterLocalPath: 'covers/best-thing-test.jpg',
      ratingsJson: JSON.stringify([
        { source: 'MyDramaList', value: 8.7, scale: 10 },
        { source: 'TMDB', value: 8, scale: 10 },
      ]),
    },
    {
      id: 'v186-k2',
      personId: ML_ID,
      source: 'manual',
      externalShowId: 2002,
      mediaType: 'drama',
      title: 'Pursuit of Jade',
      character: 'Xie Zheng',
      year: 2026,
      posterPath: null,
    },
    {
      id: 'v186-k3',
      personId: SUP_ID,
      source: 'manual',
      externalShowId: 3003,
      mediaType: 'drama',
      title: 'Blood River',
      character: 'Mu Xuewei',
      year: 2025,
      posterPath: null,
    },
  ];
  for (const row of credits) {
    await db.insert(schema.personCredits).values({ ...row, createdAt: now, updatedAt: now });
  }
}

beforeAll(async () => {
  app = await setupTestServer('v186-filmography', { seed: true });
  await seedFilmography();
});

afterAll(async () => {
  await app.close();
});

interface CreditRatingJson {
  source: string;
  value: number;
  scale: number;
}

interface PersonCreditJson {
  id: string;
  source: string;
  title: string;
  character: string | null;
  year: number | null;
  mediaType: string;
  posterPath: string | null;
  workId: string | null;
  ratings: CreditRatingJson[];
}

interface PersonDetailJson {
  id: string;
  name: string;
  isMainCast?: boolean;
  credits: PersonCreditJson[];
}

async function getPerson(personId: string): Promise<{ status: number; body: PersonDetailJson }> {
  const res = await app.inject({ method: 'GET', url: `/api/persons/${personId}` });
  return { status: res.statusCode, body: res.json() as PersonDetailJson };
}

describe('GET /api/persons/:id — filmografi gabungan (v1.8.6)', () => {
  it('FL (role main) menampilkan karya library-nya + poster & rating library', async () => {
    const { status, body } = await getPerson(FL_ID);
    expect(status).toBe(200);
    expect(body.isMainCast).toBe(true);
    expect(body.credits).toHaveLength(1);
    expect(body.credits[0]).toMatchObject({
      source: 'library',
      title: 'Pursuit of Jade',
      character: 'Fan Changyu',
      year: 2026,
      mediaType: 'drama',
      workId: WORK_ID,
      // Poster = cover karya yang sudah ada (bukan hotlink).
      posterPath: 'covers/poj-test.jpg',
    });
    // Rating multi-sumber: MDL dari work_external_ratings + PFL
    // dari works.rating 86 -> 8.6/10.
    expect(body.credits[0]?.ratings).toEqual(
      expect.arrayContaining([
        { source: 'MyDramaList', value: 9.1, scale: 10 },
        { source: 'PFL', value: 8.6, scale: 10 },
      ]),
    );
  });

  it('ML (role main) menampilkan karya library-nya + kredit eksternal, tanpa duplikat judul', async () => {
    const { status, body } = await getPerson(ML_ID);
    expect(status).toBe(200);
    expect(body.isMainCast).toBe(true);
    // Pursuit of Jade SEKALI (entri library menang atas kredit
    // manual berjudul sama) + The Best Thing dari TMDB.
    expect(body.credits).toHaveLength(2);
    expect(body.credits[0]).toMatchObject({
      source: 'library',
      title: 'Pursuit of Jade',
      character: 'Xie Zheng',
      workId: WORK_ID,
    });
    expect(body.credits[1]).toMatchObject({
      source: 'tmdb',
      title: 'The Best Thing',
      character: 'He Suye',
      year: 2025,
      workId: null,
      // Poster lokal hasil unduhan (bukan poster_path mentah).
      posterPath: 'covers/best-thing-test.jpg',
    });
    expect(body.credits[1]?.ratings).toEqual([
      { source: 'MyDramaList', value: 8.7, scale: 10 },
      { source: 'TMDB', value: 8, scale: 10 },
    ]);
  });

  it('pemeran pendukung juga masuk filmografi (bukan cuma FL/ML)', async () => {
    const { status, body } = await getPerson(SUP_ID);
    expect(status).toBe(200);
    expect(body.isMainCast).toBe(false);
    expect(body.credits).toHaveLength(2);
    expect(body.credits.map((c) => c.title)).toEqual(['Pursuit of Jade', 'Blood River']);
    expect(body.credits[0]).toMatchObject({ source: 'library', workId: WORK_ID });
    expect(body.credits[1]).toMatchObject({ source: 'manual', workId: null });
  });

  it('pemeran tanpa cast dan tanpa kredit tetap 0', async () => {
    const { status, body } = await getPerson(NONE_ID);
    expect(status).toBe(200);
    expect(body.credits).toEqual([]);
  });

  it('orang tidak dikenal -> 404', async () => {
    const { status } = await getPerson('no-such-person');
    expect(status).toBe(404);
  });

  it('cast manual tanpa kredit diketik tetap muncul di filmografi (merge work_cast)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/works/sunshine-through-the-rain/cast/manual',
      payload: { name: 'Aktor Manual Baru', characterName: 'Zheng Yu', role: 'main' },
    });
    expect(res.statusCode).toBe(200);
    const added = res.json() as { personId: string };
    const { status, body } = await getPerson(added.personId);
    expect(status).toBe(200);
    expect(body.credits).toHaveLength(1);
    expect(body.credits[0]).toMatchObject({
      source: 'library',
      title: 'Sunshine Through the Rain',
      character: 'Zheng Yu',
      workId: 'sunshine-through-the-rain',
    });
  });
});

describe('mergeFilmography — pure (v1.8.6)', () => {
  it('dedupe per judul ternormalisasi, library menang, urut tahun terbaru dulu', async () => {
    const { mergeFilmography } = await import('../lib/filmography.js');
    const merged = mergeFilmography(
      [
        {
          id: 'k1',
          source: 'manual',
          title: 'Pursuit of Jade',
          character: 'Xie Zheng',
          year: 2026,
          mediaType: 'drama',
          posterLocalPath: 'covers/poj-manual.jpg',
          ratings: [{ source: 'MyDramaList', value: 9.1, scale: 10 }],
          workId: null,
        },
        {
          id: 'k2',
          source: 'tmdb',
          title: 'The Best Thing',
          character: 'He Suye',
          year: 2025,
          mediaType: 'drama',
          posterLocalPath: 'covers/best-thing.jpg',
          ratings: [
            { source: 'MyDramaList', value: 8.7, scale: 10 },
            { source: 'TMDB', value: 8, scale: 10 },
          ],
          workId: null,
        },
      ],
      [
        {
          id: 'c1',
          workId: 'w-poj',
          title: 'Pursuit of Jade',
          characterName: 'Xie Zheng',
          year: 2026,
          mediaType: 'drama',
          coverPath: 'covers/poj-library.jpg',
          ratings: [{ source: 'PFL', value: 8.6, scale: 10 }],
        },
      ],
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      source: 'library',
      title: 'Pursuit of Jade',
      workId: 'w-poj',
      // Entri library menang: poster + rating dari karya library.
      posterPath: 'covers/poj-library.jpg',
      ratings: [{ source: 'PFL', value: 8.6, scale: 10 }],
    });
    expect(merged[1]).toMatchObject({
      source: 'tmdb',
      title: 'The Best Thing',
      workId: null,
      posterPath: 'covers/best-thing.jpg',
      ratings: [
        { source: 'MyDramaList', value: 8.7, scale: 10 },
        { source: 'TMDB', value: 8, scale: 10 },
      ],
    });
  });
});

describe('applyPersonCredits — backfill idempoten (v1.8.6)', () => {
  it('jalan 2x tidak duplikat; dry-run tidak menulis; orang tak dikenal not-found', async () => {
    const { applyPersonCredits } = await import('../lib/person-credits.js');
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const data = {
      persons: [
        {
          person: 'Backfill Aktor',
          credits: [
            { title: 'Drama A', character: 'Tokoh A', year: 2024, mediaType: 'drama' as const },
            { title: 'Drama B', character: 'Tokoh B', year: 2025, mediaType: 'drama' as const },
          ],
        },
        { person: 'Orang Tak Ada', credits: [{ title: 'Drama X', year: 2020 }] },
      ],
    };

    const first = await applyPersonCredits(data);
    expect(first[0]?.status).toBe('ok');
    expect(first[0]?.filled).toHaveLength(2);
    expect(first[1]?.status).toBe('not-found');

    const countAfterFirst = (
      await db.select().from(schema.personCredits).where(eq(schema.personCredits.personId, BF_ID))
    ).length;
    expect(countAfterFirst).toBe(2);

    const second = await applyPersonCredits(data);
    expect(second[0]?.status).toBe('skipped');
    expect(second[0]?.filled).toHaveLength(0);
    const countAfterSecond = (
      await db.select().from(schema.personCredits).where(eq(schema.personCredits.personId, BF_ID))
    ).length;
    expect(countAfterSecond).toBe(2);

    const dry = await applyPersonCredits(
      {
        persons: [
          {
            person: 'Backfill Kering',
            credits: [{ title: 'Drama C', character: 'Tokoh C', year: 2024 }],
          },
        ],
      },
      { dryRun: true },
    );
    expect(dry[0]?.status).toBe('ok');
    const dryCount = (
      await db.select().from(schema.personCredits).where(eq(schema.personCredits.personId, BF2_ID))
    ).length;
    expect(dryCount).toBe(0);
  });

  it('backfill mengunduh poster sekali per URL + menyimpan rating; kredit lama diperkaya', async () => {
    const { applyPersonCredits } = await import('../lib/person-credits.js');
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const now = Date.now();
    // Kredit lama tanpa poster/rating (seperti 8 judul manual Ruonan).
    await db.insert(schema.personCredits).values({
      id: 'v186-k-old',
      personId: BF_ID,
      source: 'manual',
      externalShowId: (await import('../lib/filmography.js')).manualCreditShowId('Drama Lama'),
      mediaType: 'drama',
      title: 'Drama Lama',
      character: 'Tokoh Lama',
      year: 2023,
      posterPath: null,
      posterLocalPath: null,
      ratingsJson: null,
      createdAt: now,
      updatedAt: now,
    });
    const downloadedUrls: string[] = [];
    const stubDownload = async (url: string) => {
      downloadedUrls.push(url);
      return { coverPath: `covers/stub-${downloadedUrls.length}.jpg` };
    };
    const data = {
      persons: [
        {
          person: 'Backfill Aktor',
          credits: [
            {
              title: 'Drama Lama',
              character: 'Tokoh Lama',
              year: 2023,
              posterUrl: 'https://i.mydramalist.com/lama_4t.jpg',
              ratings: [{ source: 'MyDramaList', value: 8.1 }],
            },
            {
              title: 'Drama Baru',
              character: 'Tokoh Baru',
              year: 2026,
              posterUrl: 'https://i.mydramalist.com/baru_4t.jpg',
              ratings: [
                { source: 'MyDramaList', value: 9.1 },
                { source: 'TMDB', value: 8.2 },
              ],
            },
            // Poster SAMA dengan Drama Baru — unduhan harus sekali saja.
            {
              title: 'Drama Baru 2',
              character: 'Tokoh Baru 2',
              year: 2026,
              posterUrl: 'https://i.mydramalist.com/baru_4t.jpg',
              ratings: [{ source: 'MyDramaList', value: 7.5 }],
            },
          ],
        },
      ],
    };
    const result = await applyPersonCredits(data, { downloadPoster: stubDownload });
    expect(result[0]?.status).toBe('ok');
    expect(result[0]?.filled).toEqual(expect.arrayContaining(['Drama Baru', 'Drama Baru 2']));
    expect(result[0]?.enriched).toEqual(['Drama Lama']);
    expect(new Set(downloadedUrls)).toEqual(
      new Set(['https://i.mydramalist.com/lama_4t.jpg', 'https://i.mydramalist.com/baru_4t.jpg']),
    );
    expect(downloadedUrls).toHaveLength(2);

    const rows = await db
      .select()
      .from(schema.personCredits)
      .where(eq(schema.personCredits.personId, BF_ID));
    const byTitle = new Map(rows.map((row) => [row.title, row]));
    expect(byTitle.get('Drama Baru')?.posterLocalPath).toBe('covers/stub-2.jpg');
    expect(byTitle.get('Drama Baru')?.ratingsJson).toBe(
      JSON.stringify([
        { source: 'MyDramaList', value: 9.1, scale: 10 },
        { source: 'TMDB', value: 8.2, scale: 10 },
      ]),
    );
    // Kredit lama diperkaya, bukan diduplikat.
    expect(byTitle.get('Drama Lama')?.posterLocalPath).toBe('covers/stub-1.jpg');
    expect(byTitle.get('Drama Lama')?.ratingsJson).toBe(
      JSON.stringify([{ source: 'MyDramaList', value: 8.1, scale: 10 }]),
    );
    expect(rows.filter((row) => row.title === 'Drama Lama')).toHaveLength(1);
  });

  it('dry-run tidak mengunduh poster dan tidak memperkaya', async () => {
    const { applyPersonCredits } = await import('../lib/person-credits.js');
    let calls = 0;
    const stubDownload = async () => {
      calls += 1;
      return { coverPath: 'covers/stub-dry.jpg' };
    };
    const result = await applyPersonCredits(
      {
        persons: [
          {
            person: 'Backfill Kering',
            credits: [
              {
                title: 'Drama D',
                year: 2024,
                posterUrl: 'https://i.mydramalist.com/d_4t.jpg',
                ratings: [{ source: 'MyDramaList', value: 7.0 }],
              },
            ],
          },
        ],
      },
      { dryRun: true, downloadPoster: stubDownload },
    );
    expect(result[0]?.status).toBe('ok');
    expect(calls).toBe(0);
    expect(result[0]?.enriched).toEqual([]);
  });
});

describe('person-credits.json — data filmografi lengkap (v1.8.6)', () => {
  it('6 orang, jumlah judul per orang sesuai riset, tiap judul punya poster + rating', async () => {
    const { readFileSync } = await import('node:fs');
    const url = new URL('../db/person-credits.json', import.meta.url);
    const data = JSON.parse(readFileSync(url, 'utf-8')) as {
      persons: {
        person: string;
        mdlId?: number;
        credits: {
          title: string;
          posterUrl?: string;
          ratings?: { source: string; value: number }[];
        }[];
      }[];
    };
    const counts: Record<string, number> = {
      'Tian Xiwei': 19,
      'Zhang Linghe': 17,
      "Kong Xue'er": 19,
      'Deng Kai': 35,
      'Cao Yanning': 10,
      'Zhang Ruonan': 26,
    };
    expect(data.persons).toHaveLength(6);
    for (const entry of data.persons) {
      expect(entry.mdlId).toBeGreaterThan(0);
      expect(entry.credits).toHaveLength(counts[entry.person] ?? 0);
      const titles = new Set<string>();
      for (const credit of entry.credits) {
        expect(titles.has(credit.title.toLowerCase())).toBe(false);
        titles.add(credit.title.toLowerCase());
        expect(credit.posterUrl).toMatch(/^https:\/\/i\.mydramalist\.com\/.+\.jpg$/);
        expect(credit.ratings?.length).toBeGreaterThan(0);
        expect(credit.ratings?.[0]?.source).toBe('MyDramaList');
      }
      // Pursuit of Jade wajib ada untuk kelima pemeran PoJ
      // (FL/ML + pendukung); Ruonan bukan pemeran PoJ.
      if (entry.person !== 'Zhang Ruonan') {
        expect(titles.has('pursuit of jade')).toBe(true);
      }
    }
  });
});

// Filmografi exact-only (v1.8.14) — regresi bug 28 Des 2026: klik
// judul "W" di filmografi Han Hyo Joo mendarat di Twelve Letters
// karena matchWork skor 85-substring ("w" di dalam "tWelve").
// Jalur filmografi kini hanya menautkan kecocokan kanonis persis
// (matchWorkExactFilmography); dedupe merge memakai kunci kanonis
// yang sama supaya varian judul yang sama tampil sekali.
const LOFG_ID = 'v1814-legend-of-female-general';
const LAP_ID = 'v1814-lighter-and-princess';
const HAP_ID = 'v1814-happiness';
const TL_ID = 'v1814-twelve-letters';
const HAN_ID = 'v1814-han';
const ZHOU_ID = 'v1814-zhou';
const ARTHUR_ID = 'v1814-arthur';

async function seedFilmographyExact(): Promise<void> {
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const { manualCreditShowId } = await import('../lib/filmography.js');
  const now = Date.now();
  const works = [
    { id: LOFG_ID, title: 'Legend of Female General', releaseYear: 2025 },
    { id: LAP_ID, title: 'Lighter and Princess', releaseYear: 2022 },
    { id: HAP_ID, title: 'Happiness', releaseYear: 2021 },
    { id: TL_ID, title: 'Twelve Letters', releaseYear: 2025 },
  ];
  for (const work of works) {
    await db.insert(schema.works).values({
      ...work,
      mediaType: 'drama',
      status: 'completed',
      createdAt: now,
      updatedAt: now,
    });
  }
  const people = [
    { id: HAN_ID, name: 'Han Hyo Joo (v1814)' },
    { id: ZHOU_ID, name: 'Zhou Ye (v1814)' },
    { id: ARTHUR_ID, name: 'Arthur Chen (v1814)' },
  ];
  for (const person of people) {
    await db.insert(schema.persons).values({ ...person, createdAt: now, updatedAt: now });
  }
  // ZHOU + ARTHUR punya baris cast library (varian manual-nya harus
  // menyatu ke baris library, bukan tampil dua kali).
  const cast = [
    {
      id: 'v1814-c1',
      personId: ZHOU_ID,
      workId: LOFG_ID,
      characterName: 'He Yan',
      role: 'main',
      orderIndex: 0,
    },
    {
      id: 'v1814-c2',
      personId: ARTHUR_ID,
      workId: LAP_ID,
      characterName: 'Li Xun',
      role: 'main',
      orderIndex: 0,
    },
  ];
  for (const row of cast) {
    await db.insert(schema.workCast).values({ ...row, createdAt: now, updatedAt: now });
  }
  // HAN: semua kredit manual, tanpa cast library — "W" adalah
  // reproduksi persis bugnya (harus teks polos, bukan link).
  const credits = [
    { id: 'v1814-k1', personId: HAN_ID, title: 'W', character: 'O Yeon Ju', year: 2016 },
    {
      id: 'v1814-k2',
      personId: HAN_ID,
      title: 'Dong Yi',
      character: 'Dong Yi / Choi Suk Bin',
      year: 2010,
    },
    { id: 'v1814-k3', personId: HAN_ID, title: 'Twelve', character: 'Seo Do-yun', year: 2025 },
    {
      id: 'v1814-k4',
      personId: HAN_ID,
      title: 'Legend of the Female General',
      character: 'He Yan',
      year: 2025,
    },
    { id: 'v1814-k5', personId: HAN_ID, title: 'Happiness', character: 'Yun Sae Bom', year: 2021 },
    {
      id: 'v1814-k6',
      personId: ZHOU_ID,
      title: 'Legend of the Female General',
      character: 'He Yan',
      year: 2025,
    },
    {
      id: 'v1814-k7',
      personId: ARTHUR_ID,
      title: 'Lighter & Princess',
      character: 'Li Xun',
      year: 2022,
    },
  ];
  for (const row of credits) {
    await db.insert(schema.personCredits).values({
      ...row,
      source: 'manual',
      externalShowId: manualCreditShowId(row.title),
      mediaType: 'drama',
      posterPath: null,
      createdAt: now,
      updatedAt: now,
    });
  }
}

describe('GET /api/persons/:id — filmografi exact-only (v1.8.14)', () => {
  beforeAll(async () => {
    await seedFilmographyExact();
  });

  it('"W" satu huruf jadi teks polos (bukan link ke Twelve Letters)', async () => {
    const { status, body } = await getPerson(HAN_ID);
    expect(status).toBe(200);
    expect(body.credits).toHaveLength(5);
    const byTitle = new Map(body.credits.map((c) => [c.title, c]));
    // Reproduksi bug: sebelum v1.8.14, "W" ter-link ke Twelve Letters.
    expect(byTitle.get('W')).toMatchObject({ source: 'manual', workId: null });
    expect(byTitle.get('Dong Yi')).toMatchObject({ source: 'manual', workId: null });
    expect(byTitle.get('Twelve')).toMatchObject({ source: 'manual', workId: null });
    // Exact polos tetap ter-link meski tanpa cast library.
    expect(byTitle.get('Happiness')).toMatchObject({ source: 'manual', workId: HAP_ID });
    // Varian sejati tetap ter-link lewat kanonikalisasi.
    expect(byTitle.get('Legend of the Female General')).toMatchObject({
      source: 'manual',
      workId: LOFG_ID,
    });
  });

  it('varian judul menyatu ke baris library (bukan tampil dua kali)', async () => {
    const { status: zStatus, body: zBody } = await getPerson(ZHOU_ID);
    expect(zStatus).toBe(200);
    expect(zBody.credits).toHaveLength(1);
    expect(zBody.credits[0]).toMatchObject({
      source: 'library',
      title: 'Legend of Female General',
      workId: LOFG_ID,
    });
    const { status: aStatus, body: aBody } = await getPerson(ARTHUR_ID);
    expect(aStatus).toBe(200);
    expect(aBody.credits).toHaveLength(1);
    expect(aBody.credits[0]).toMatchObject({
      source: 'library',
      title: 'Lighter and Princess',
      workId: LAP_ID,
    });
  });
});

describe('mergeFilmography — dedupe kunci kanonis (v1.8.14)', () => {
  it('varian judul yang sama (beda the/&) menyatu, library menang', async () => {
    const { mergeFilmography } = await import('../lib/filmography.js');
    const merged = mergeFilmography(
      [
        {
          id: 'k1',
          source: 'manual',
          title: 'Legend of the Female General',
          character: 'He Yan',
          year: 2025,
          mediaType: 'drama',
          posterLocalPath: null,
          ratings: [],
          workId: LOFG_ID,
        },
      ],
      [
        {
          id: 'c1',
          workId: LOFG_ID,
          title: 'Legend of Female General',
          characterName: 'He Yan',
          year: 2025,
          mediaType: 'drama',
          coverPath: 'covers/lofg.jpg',
          ratings: [],
        },
      ],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      source: 'library',
      title: 'Legend of Female General',
      workId: LOFG_ID,
    });
  });
});
