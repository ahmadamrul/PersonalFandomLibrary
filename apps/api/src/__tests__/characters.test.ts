import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('characters');
});

afterAll(async () => {
  await app.close();
});

describe('characters', () => {
  it('seed loaded 30 characters', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters?limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(30);
    expect(body.items.some((item) => item.id === 'leo-plove')).toBe(true);
  });

  it('GET /api/characters filters by workId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters?workId=overgeared&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; workId: string }[];
    };
    expect(body.total).toBe(7);
    expect(body.items.every((item) => item.workId === 'overgeared')).toBe(true);
    expect(body.items.some((item) => item.id === 'grid')).toBe(true);
  });

  it('GET /api/characters filters by q (name/description)', async () => {
    // 'Jishuka' appears in Jishuka's own name and in Grid's and Yura's descriptions (v1.7.8).
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters?q=Jishuka&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(3);
    expect(body.items.map((item) => item.id).sort()).toEqual(['grid', 'jishuka', 'yura']);
  });

  it('GET /api/characters/:id returns detail + relationships + appearances + work', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters/leo-plove',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      id: string;
      name: string;
      work: { id: string; title: string } | null;
      relationships: {
        type: string;
        direction: string;
        toCharacter: { id: string; name: string };
      }[];
      appearances: unknown[];
    };
    expect(body.name).toBe('Leo Plove');
    expect(body.work?.id).toBe('legendary-hero-academy-honors-student');
    // Seed: 13 relationships from Leo (2 partner, 1x family x2, rest other).
    expect(body.relationships.length).toBe(13);
    const partners = body.relationships.filter((rel) => rel.type === 'partner');
    expect(partners.length).toBe(2);
    expect(partners.map((rel) => rel.toCharacter.id).sort()).toEqual(['luna-rubinance', 'lysinas']);
    expect(partners.every((rel) => rel.direction === 'outgoing')).toBe(true);
    // The seed fills one appearance per character in its primary work
    // (migration 0007 backfills the same for older databases).
    expect(body.appearances).toEqual([
      expect.objectContaining({
        workId: 'legendary-hero-academy-honors-student',
        role: 'main',
      }),
    ]);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/characters/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
    expect((missing.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });

  it('GET /api/characters/:id/relationships lists both sides with names', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters/lysinas/relationships',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      type: string;
      direction: string;
      fromCharacter: { id: string; name: string };
      toCharacter: { id: string; name: string };
    }[];
    // Lysinas is a target of Leo (incoming) and, since v1.7.8, also
    // has an outgoing ally relationship to Luna.
    expect(body.length).toBeGreaterThan(0);
    expect(body.some((rel) => rel.direction === 'incoming')).toBe(true);
    expect(body.some((rel) => rel.direction === 'outgoing')).toBe(true);
    const partner = body.find((rel) => rel.type === 'partner');
    expect(partner?.fromCharacter.name).toBe('Leo Plove');
    expect(partner?.toCharacter.name).toBe('Lysinas');

    const missing = await app.inject({
      method: 'GET',
      url: '/api/characters/does-not-exist/relationships',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('relasi mutual (dua arah) tampil sekali per pasangan (v1.8.13)', async () => {
    // Regresi: pasangan resiprokal (A -> B + B -> A, seperti bulk-add
    // Happiness) tampil dua kali di halaman yang sama — dua kartu
    // "Suami Jung Yi-hyun" di halaman Yoon Sae-bom. Satu kartu per
    // pasangan; deskripsi yang tampil dari sudut pandang karakter
    // yang dibuka (baris outgoing).
    const a = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Pasangan Tes A', description: 'Karakter tes relasi mutual.' },
    });
    expect(a.statusCode).toBe(201);
    const b = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Pasangan Tes B', description: 'Karakter tes relasi mutual.' },
    });
    expect(b.statusCode).toBe(201);
    const aId = (a.json() as { id: string }).id;
    const bId = (b.json() as { id: string }).id;

    const r1 = await app.inject({
      method: 'POST',
      url: `/api/characters/${aId}/relationships`,
      payload: { toCharacterId: bId, label: 'husband', description: 'B adalah suami A.' },
    });
    expect(r1.statusCode).toBe(201);
    const r2 = await app.inject({
      method: 'POST',
      url: `/api/characters/${bId}/relationships`,
      payload: { toCharacterId: aId, label: 'wife', description: 'A adalah istri B.' },
    });
    expect(r2.statusCode).toBe(201);

    type RelView = {
      direction: string;
      displayLabelId: string | null;
      description: string | null;
      fromCharacter: { id: string };
      toCharacter: { id: string };
    };
    const otherId = (rel: RelView) =>
      rel.direction === 'outgoing' ? rel.toCharacter.id : rel.fromCharacter.id;

    const listA = await app.inject({ method: 'GET', url: `/api/characters/${aId}/relationships` });
    expect(listA.statusCode).toBe(200);
    const relsA = (listA.json() as RelView[]).filter((rel) => otherId(rel) === bId);
    expect(relsA).toHaveLength(1);
    expect(relsA[0]?.direction).toBe('outgoing');
    expect(relsA[0]?.displayLabelId).toBe('Suami');
    expect(relsA[0]?.description).toBe('B adalah suami A.');

    const listB = await app.inject({ method: 'GET', url: `/api/characters/${bId}/relationships` });
    expect(listB.statusCode).toBe(200);
    const relsB = (listB.json() as RelView[]).filter((rel) => otherId(rel) === aId);
    expect(relsB).toHaveLength(1);
    expect(relsB[0]?.direction).toBe('outgoing');
    expect(relsB[0]?.displayLabelId).toBe('Istri');
    expect(relsB[0]?.description).toBe('A adalah istri B.');
  });

  it('relasi searah tetap tampil dari sisi yang dituju (v1.8.13)', async () => {
    const a = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Searah Tes A', description: 'Karakter tes relasi searah.' },
    });
    const b = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { name: 'Searah Tes B', description: 'Karakter tes relasi searah.' },
    });
    const aId = (a.json() as { id: string }).id;
    const bId = (b.json() as { id: string }).id;
    const r1 = await app.inject({
      method: 'POST',
      url: `/api/characters/${aId}/relationships`,
      payload: { toCharacterId: bId, label: 'friend', description: 'B teman A.' },
    });
    expect(r1.statusCode).toBe(201);

    const listB = await app.inject({ method: 'GET', url: `/api/characters/${bId}/relationships` });
    const relsB = listB.json() as {
      direction: string;
      displayLabelId: string | null;
      fromCharacter: { id: string };
    }[];
    expect(relsB).toHaveLength(1);
    expect(relsB[0]?.direction).toBe('incoming');
    expect(relsB[0]?.displayLabelId).toBe('Teman');
    expect(relsB[0]?.fromCharacter.id).toBe(aId);
  });

  it('POST / PATCH / DELETE a character', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: {
        name: 'Karakter Tes',
        workId: 'overgeared',
        abilities: ['Tes'],
        affiliations: ['Guild Tes'],
      },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as {
      id: string;
      name: string;
      abilities: string[];
    };
    expect(createdBody.name).toBe('Karakter Tes');
    expect(createdBody.abilities).toEqual(['Tes']);
    const { id } = createdBody;

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/characters/${id}`,
      payload: { name: 'Karakter Tes (diubah)' },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { name: string }).name).toBe('Karakter Tes (diubah)');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/characters/${id}`,
    });
    expect(deleted.statusCode).toBe(204);
    const gone = await app.inject({
      method: 'GET',
      url: `/api/characters/${id}`,
    });
    expect(gone.statusCode).toBe(404);
  });

  it('appearances: POST, detail shows work title, duplicate 409, DELETE', async () => {
    const added = await app.inject({
      method: 'POST',
      url: '/api/characters/grid/appearances',
      payload: {
        workId: 'damn-reincarnation',
        role: 'npc',
        firstAppearance: 'Ch. 1',
      },
    });
    expect(added.statusCode).toBe(201);
    const addedBody = added.json() as {
      id: string;
      workId: string;
      workTitle: string;
      role: string;
    };
    expect(addedBody.workTitle).toBe('Damn Reincarnation');
    expect(addedBody.role).toBe('npc');

    const detail = await app.inject({
      method: 'GET',
      url: '/api/characters/grid',
    });
    const detailBody = detail.json() as {
      appearances: { id: string; workId: string; workTitle: string; role: string }[];
    };
    // Seed row (overgeared, main) + the row just added.
    expect(detailBody.appearances.length).toBe(2);
    expect(detailBody.appearances.find((row) => row.workId === 'overgeared')?.role).toBe('main');
    expect(detailBody.appearances.find((row) => row.workId === 'damn-reincarnation')?.role).toBe(
      'npc',
    );

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/characters/grid/appearances',
      payload: { workId: 'damn-reincarnation' },
    });
    expect(duplicate.statusCode).toBe(409);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/characters/grid/appearances/${addedBody.id}`,
    });
    expect(removed.statusCode).toBe(204);

    const detailAfter = await app.inject({
      method: 'GET',
      url: '/api/characters/grid',
    });
    // Only the seeded overgeared appearance remains.
    expect((detailAfter.json() as { appearances: { workId: string }[] }).appearances).toEqual([
      expect.objectContaining({ workId: 'overgeared' }),
    ]);
  });

  it('appearances: role defaults to supporting, unknown role is 400', async () => {
    const added = await app.inject({
      method: 'POST',
      url: '/api/characters/irene/appearances',
      payload: { workId: 'damn-reincarnation' },
    });
    expect(added.statusCode).toBe(201);
    expect((added.json() as { role: string }).role).toBe('supporting');

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/characters/irene/appearances',
      payload: { workId: 'legendary-hero-academy-honors-student', role: 'cameo' },
    });
    expect(invalid.statusCode).toBe(400);

    await app.inject({
      method: 'DELETE',
      url: `/api/characters/irene/appearances/${(added.json() as { id: string }).id}`,
    });
  });
});

describe('characters: backfilled descriptions (migration 0010)', () => {
  it('the three Damn Reincarnation wives now have descriptions', async () => {
    const cases: [string, string, string][] = [
      ['sienna-merdein', 'Archmage jenius dari keluarga Merdein', 'Keluarga Merdein'],
      ['anise-slywood', 'Saintess Yuras', 'Yuras'],
      ['kristina-rogeris', 'Santa baru Yuras', 'Lionhearts'],
    ];
    for (const [id, descriptionPart, affiliation] of cases) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/characters/${id}`,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        description: string;
        affiliations: string[] | null;
      };
      expect(body.description).toContain(descriptionPart);
      expect(body.affiliations ?? []).toContain(affiliation);
    }
  });

  it('no seeded character is left without a description', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/characters?limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: { id: string; description: string }[];
    };
    const empty = body.items.filter((item) => item.description.trim() === '');
    expect(empty).toEqual([]);
  });
});
