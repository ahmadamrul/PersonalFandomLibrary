import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('progress');
});

afterAll(async () => {
  await app.close();
});

describe('progress: seed', () => {
  it('seed loaded 11 progress rows', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/progress?limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number };
    expect(body.total).toBe(11);
  });

  it('GET /api/progress filters by status', async () => {
    const reading = await app.inject({
      method: 'GET',
      url: '/api/progress?status=reading&limit=100',
    });
    expect((reading.json() as { total: number }).total).toBe(2);

    const planned = await app.inject({
      method: 'GET',
      url: '/api/progress?status=planned&limit=100',
    });
    expect((planned.json() as { total: number }).total).toBe(6);

    // No seeded row uses these statuses yet.
    const watching = await app.inject({
      method: 'GET',
      url: '/api/progress?status=watching',
    });
    expect((watching.json() as { total: number }).total).toBe(0);
  });

  it('GET /api/progress/work/:workId returns the row, 404 when untracked', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/progress/work/overgeared',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      workId: string;
      status: string;
      currentChapter: number | null;
    };
    expect(body.workId).toBe('overgeared');
    expect(body.status).toBe('completed');
    expect(body.currentChapter).toBe(2059);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/progress/work/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('GET /api/progress/stats matches the seed exactly', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/progress/stats',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      totalTracked: number;
      byStatus: Record<string, number>;
      totalChaptersRead: number;
      totalEpisodesWatched: number;
      ratedCount: number;
      averageRating: number | null;
    };
    // 11 seeded rows: reading 2, completed 3, planned 6.
    expect(body.totalTracked).toBe(11);
    expect(body.byStatus).toEqual({
      planned: 6,
      reading: 2,
      watching: 0,
      completed: 3,
      paused: 0,
      dropped: 0,
      on_hold: 0,
    });
    // Chapters: 1302 (Legendary Hero) + 2059 (Overgeared) + 21 (Damn Reincarnation).
    expect(body.totalChaptersRead).toBe(3382);
    // Episodes: 21 (Damn Reincarnation) + 24 (Sunshine Through the Rain).
    expect(body.totalEpisodesWatched).toBe(45);
    // The seed rates no progress row, so there is no average yet.
    expect(body.ratedCount).toBe(0);
    expect(body.averageRating).toBeNull();
  });
});

describe('progress: CRUD', () => {
  it('POST creates progress for an untracked work; duplicate workId is 409', async () => {
    // Every seeded work already has progress, so make a fresh work first.
    const work = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Work Tes Progress',
        mediaType: 'novel',
        status: 'reading',
      },
    });
    expect(work.statusCode).toBe(201);
    const workId = (work.json() as { id: string }).id;

    const created = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: {
        workId,
        status: 'reading',
        currentChapter: 10,
        rating: 80,
      },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as {
      id: string;
      workId: string;
      status: string;
      currentChapter: number;
      rating: number;
    };
    expect(createdBody.workId).toBe(workId);
    expect(createdBody.status).toBe('reading');
    expect(createdBody.currentChapter).toBe(10);
    expect(createdBody.rating).toBe(80);

    // One work, one progress row: a second POST for the same work is 409.
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'planned' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect((duplicate.json() as { error: { code: string } }).error.code).toBe('CONFLICT');

    // PATCH then DELETE the row again. Status tetap reading: transisi
    // ke completed pada karya minimal DITOLAK gate (P1-2) — karya ini
    // tidak lolos kelengkapan (tanpa sampul/deskripsi/genre/karakter).
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${createdBody.id}`,
      payload: { currentChapter: 12, rating: 90 },
    });
    expect(patched.statusCode).toBe(200);
    const patchedBody = patched.json() as {
      currentChapter: number;
      status: string;
      rating: number;
    };
    expect(patchedBody.currentChapter).toBe(12);
    expect(patchedBody.status).toBe('reading');
    expect(patchedBody.rating).toBe(90);

    const blocked = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${createdBody.id}`,
      payload: { status: 'completed' },
    });
    expect(blocked.statusCode).toBe(422);
    expect((blocked.json() as { error: { code: string } }).error.code).toBe('INCOMPLETE_WORK');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/progress/${createdBody.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/progress/${createdBody.id}`,
        })
      ).statusCode,
    ).toBe(404);

    // Clean up the helper work too.
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/works/${workId}`,
        })
      ).statusCode,
    ).toBe(204);
  });

  it('POST duplicate for a seeded work is 409', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: 'overgeared', status: 'reading' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('POST validation: rating > 100, negative chapter, bad status are 400', async () => {
    const badRating = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: 'overgeared', rating: 101 },
    });
    expect(badRating.statusCode).toBe(400);

    const negativeChapter = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: 'overgeared', currentChapter: -1 },
    });
    expect(negativeChapter.statusCode).toBe(400);

    const badStatus = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: 'overgeared', status: 'binge' },
    });
    expect(badStatus.statusCode).toBe(400);
  });

  it('POST for an unknown work is 404; PATCH/DELETE of a missing row is 404', async () => {
    const unknownWork = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: 'tidak-ada', status: 'planned' },
    });
    expect(unknownWork.statusCode).toBe(404);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/progress/does-not-exist',
          payload: { status: 'completed' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/progress/does-not-exist',
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('progress: history', () => {
  it('PATCH that changes chapter writes a history row; GET /api/progress/:id/history reads it', async () => {
    // damn-reincarnation (reading), bukan overgeared: posisi karya yang
    // sudah completed TERKUNCI (P1-2), jadi ubah chapter di atas baris
    // completed ditolak 422.
    const row = await app.inject({
      method: 'GET',
      url: '/api/progress/work/damn-reincarnation',
    });
    const progressId = (row.json() as { id: string }).id;

    const empty = await app.inject({
      method: 'GET',
      url: `/api/progress/${progressId}/history`,
    });
    expect(empty.statusCode).toBe(200);
    expect((empty.json() as { total: number }).total).toBe(0);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progressId}`,
      payload: { currentChapter: 22 },
    });
    expect(patched.statusCode).toBe(200);

    const history = await app.inject({
      method: 'GET',
      url: `/api/progress/${progressId}/history`,
    });
    expect(history.statusCode).toBe(200);
    const body = history.json() as {
      total: number;
      items: { chapter: number; status: string }[];
    };
    expect(body.total).toBe(1);
    expect(body.items[0]?.chapter).toBe(22);
    expect(body.items[0]?.status).toBe('reading');
  });

  it('PATCH that changes nothing (rating only) writes no history row', async () => {
    const row = await app.inject({
      method: 'GET',
      url: '/api/progress/work/overgeared',
    });
    const progressId = (row.json() as { id: string }).id;
    const before = (
      await app.inject({
        method: 'GET',
        url: `/api/progress/${progressId}/history`,
      })
    ).json() as { total: number };

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progressId}`,
      payload: { rating: 95 },
    });
    expect(patched.statusCode).toBe(200);

    const after = (
      await app.inject({
        method: 'GET',
        url: `/api/progress/${progressId}/history`,
      })
    ).json() as { total: number };
    expect(after.total).toBe(before.total);
  });

  it('GET /api/progress/:id/history for a missing row is 404', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/progress/does-not-exist/history',
    });
    expect(res.statusCode).toBe(404);
  });

  it('POST writes an initial history snapshot', async () => {
    const work = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Work Tes History', mediaType: 'novel', status: 'reading' },
    });
    const workId = (work.json() as { id: string }).id;
    const created = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'reading', currentChapter: 3 },
    });
    const progressId = (created.json() as { id: string }).id;
    const history = await app.inject({
      method: 'GET',
      url: `/api/progress/${progressId}/history`,
    });
    const body = history.json() as {
      total: number;
      items: { chapter: number; status: string }[];
    };
    expect(body.total).toBe(1);
    expect(body.items[0]?.chapter).toBe(3);
    expect(body.items[0]?.status).toBe('reading');
  });
});

describe('goals', () => {
  it('POST creates a goal; GET lists it; DELETE removes it', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/goals',
      payload: { kind: 'chapters_per_week', targetValue: 10, period: 'week' },
    });
    expect(created.statusCode).toBe(201);
    const goal = created.json() as { id: string; kind: string; targetValue: number };
    expect(goal.kind).toBe('chapters_per_week');
    expect(goal.targetValue).toBe(10);

    const listed = await app.inject({ method: 'GET', url: '/api/goals' });
    expect(listed.statusCode).toBe(200);
    const items = listed.json() as { id: string }[];
    expect(items.some((item) => item.id === goal.id)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/goals/${goal.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    const relisted = (await app.inject({ method: 'GET', url: '/api/goals' })).json() as {
      id: string;
    }[];
    expect(relisted.some((item) => item.id === goal.id)).toBe(false);
  });

  it('POST goal validation: bad kind, target 0, unknown workId', async () => {
    const badKind = await app.inject({
      method: 'POST',
      url: '/api/goals',
      payload: { kind: 'streak', targetValue: 5 },
    });
    expect(badKind.statusCode).toBe(400);

    const zeroTarget = await app.inject({
      method: 'POST',
      url: '/api/goals',
      payload: { kind: 'chapters_per_week', targetValue: 0 },
    });
    expect(zeroTarget.statusCode).toBe(400);

    const unknownWork = await app.inject({
      method: 'POST',
      url: '/api/goals',
      payload: { kind: 'custom', targetValue: 3, workId: 'tidak-ada' },
    });
    expect(unknownWork.statusCode).toBe(404);
  });

  it('DELETE of a missing goal is 404', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/goals/does-not-exist',
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('progress: progressPercent (migration 0009)', () => {
  it('derives % from the work total, null when the total is unknown', async () => {
    // Seeded works have no totals, so no % can be computed.
    const seeded = await app.inject({
      method: 'GET',
      url: '/api/progress/work/overgeared',
    });
    expect(seeded.statusCode).toBe(200);
    expect((seeded.json() as { progressPercent: number | null }).progressPercent).toBeNull();

    // Chapter pair: 25 of 100 chapters = 25%.
    const novel = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Work Persen Tes',
        mediaType: 'novel',
        status: 'reading',
        totalChapter: 100,
      },
    });
    expect(novel.statusCode).toBe(201);
    const novelId = (novel.json() as { id: string }).id;
    const novelProgress = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: novelId, status: 'reading', currentChapter: 25 },
    });
    expect(novelProgress.statusCode).toBe(201);
    const novelFetched = await app.inject({
      method: 'GET',
      url: `/api/progress/work/${novelId}`,
    });
    expect((novelFetched.json() as { progressPercent: number | null }).progressPercent).toBe(25);

    // Episode pair: 4 of 16 episodes = 25%.
    const drama = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Persen Tes',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        totalEpisode: 16,
      },
    });
    expect(drama.statusCode).toBe(201);
    const dramaId = (drama.json() as { id: string }).id;
    const dramaProgress = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId: dramaId, status: 'watching', currentEpisode: 4 },
    });
    expect(dramaProgress.statusCode).toBe(201);
    const dramaFetched = await app.inject({
      method: 'GET',
      url: `/api/progress/work/${dramaId}`,
    });
    expect((dramaFetched.json() as { progressPercent: number | null }).progressPercent).toBe(25);
  });
});
