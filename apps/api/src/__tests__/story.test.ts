import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('story');
});

afterAll(async () => {
  await app.close();
});

describe('story: universes', () => {
  it('seed loaded 4 universes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/universes?limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(4);
    expect(body.items.some((item) => item.id === 'overgeared-universe')).toBe(true);
  });

  it('GET /api/universes filters by workId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/universes?workId=overgeared',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { id: string }[] };
    expect(body.total).toBe(1);
    expect(body.items[0]?.id).toBe('overgeared-universe');
  });

  it('GET /api/universes/:id returns short lists + counts (seed links derived from work)', async () => {
    // The seed derives universe links from each row's work (universes
    // .workSlug), so a seeded universe detail is pre-filled: Legendary
    // Hero has 2 locations, 1 organization, 9 events.
    const res = await app.inject({
      method: 'GET',
      url: '/api/universes/legendary-hero-universe',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      id: string;
      name: string;
      locations: { id: string }[];
      organizations: { id: string }[];
      events: { id: string }[];
      counts: { locations: number; organizations: number; events: number };
    };
    expect(body.name).toContain('Legendary Hero');
    expect(body.locations.map((l) => l.id).sort()).toEqual(['nebula', 'sekolah-militer-pahlawan']);
    expect(body.organizations.map((o) => o.id)).toEqual(['lima-pahlawan']);
    expect(body.events.length).toBe(9);
    expect(body.counts).toEqual({
      locations: 2,
      organizations: 1,
      events: 9,
    });

    const missing = await app.inject({
      method: 'GET',
      url: '/api/universes/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('POST / PATCH / DELETE a universe', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/universes',
      payload: { name: 'Universe Tes', workId: 'overgeared' },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/universes/${id}`,
      payload: { description: 'Dunia tes.' },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { description: string }).description).toBe('Dunia tes.');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/universes/${id}`,
    });
    expect(deleted.statusCode).toBe(204);
    const gone = await app.inject({
      method: 'GET',
      url: `/api/universes/${id}`,
    });
    expect(gone.statusCode).toBe(404);
  });
});

describe('story: locations & organizations', () => {
  it('seed loaded 4 locations and 2 organizations', async () => {
    const locs = await app.inject({
      method: 'GET',
      url: '/api/locations?limit=100',
    });
    expect((locs.json() as { total: number }).total).toBe(4);

    const orgs = await app.inject({
      method: 'GET',
      url: '/api/organizations?limit=100',
    });
    expect((orgs.json() as { total: number }).total).toBe(2);
  });

  it('locations filter by workId; organizations filter by workId', async () => {
    const locs = await app.inject({
      method: 'GET',
      url: '/api/locations?workId=overgeared&limit=100',
    });
    expect((locs.json() as { total: number }).total).toBe(2);

    const orgs = await app.inject({
      method: 'GET',
      url: '/api/organizations?workId=overgeared&limit=100',
    });
    expect((orgs.json() as { total: number }).total).toBe(1);
  });

  it('linking a location + organization to a universe shows up in universe detail', async () => {
    const loc = await app.inject({
      method: 'POST',
      url: '/api/locations',
      payload: {
        name: 'Kota Tes',
        universeId: 'overgeared-universe',
        workId: 'overgeared',
      },
    });
    expect(loc.statusCode).toBe(201);
    const locId = (loc.json() as { id: string }).id;

    const org = await app.inject({
      method: 'POST',
      url: '/api/organizations',
      payload: {
        name: 'Guild Tes',
        universeId: 'overgeared-universe',
        workId: 'overgeared',
      },
    });
    expect(org.statusCode).toBe(201);
    const orgId = (org.json() as { id: string }).id;

    // Overgeared already has 2 seeded locations + 1 seeded organization.
    const filteredLocs = await app.inject({
      method: 'GET',
      url: '/api/locations?universeId=overgeared-universe',
    });
    expect((filteredLocs.json() as { total: number }).total).toBe(3);

    const filteredOrgs = await app.inject({
      method: 'GET',
      url: '/api/organizations?universeId=overgeared-universe',
    });
    expect((filteredOrgs.json() as { total: number }).total).toBe(2);

    const detail = await app.inject({
      method: 'GET',
      url: '/api/universes/overgeared-universe',
    });
    const detailBody = detail.json() as {
      locations: { id: string; name: string }[];
      organizations: { id: string; name: string }[];
      counts: { locations: number; organizations: number; events: number };
    };
    expect(detailBody.locations.map((l) => l.name)).toContain('Kota Tes');
    expect(detailBody.organizations.map((o) => o.name)).toContain('Guild Tes');
    expect(detailBody.counts.locations).toBe(3);
    expect(detailBody.counts.organizations).toBe(2);

    // Clean up so later tests see the seeded state again.
    expect(
      (await app.inject({ method: 'DELETE', url: `/api/locations/${locId}` })).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/organizations/${orgId}`,
        })
      ).statusCode,
    ).toBe(204);
  });

  it('locations/organizations CRUD on a standalone row', async () => {
    const loc = await app.inject({
      method: 'POST',
      url: '/api/locations',
      payload: { name: 'Lokasi Hapus' },
    });
    expect(loc.statusCode).toBe(201);
    const locId = (loc.json() as { id: string }).id;
    expect(
      (await app.inject({ method: 'DELETE', url: `/api/locations/${locId}` })).statusCode,
    ).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/locations/${locId}` })).statusCode).toBe(
      404,
    );

    const org = await app.inject({
      method: 'POST',
      url: '/api/organizations',
      payload: { name: 'Org Hapus' },
    });
    expect(org.statusCode).toBe(201);
    const orgId = (org.json() as { id: string }).id;
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/organizations/${orgId}`,
      payload: { name: 'Org Hapus (diubah)' },
    });
    expect(patched.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/organizations/${orgId}`,
        })
      ).statusCode,
    ).toBe(204);
  });
});

describe('story: events & timeline', () => {
  it('seed loaded 18 events, chronological by sortOrder by default', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/events?workId=legendary-hero-academy-honors-student&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      items: { id: string; sortOrder: number }[];
    };
    expect(body.total).toBe(9);
    expect(body.items[0]?.id).toBe('lh-ch-569-nikah-kertas');
    expect(body.items[0]?.sortOrder).toBe(1);
    const orders = body.items.map((item) => item.sortOrder);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('GET /api/events filters by workId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/events?workId=overgeared&limit=100',
    });
    expect((res.json() as { total: number }).total).toBe(6);
  });

  it('GET /api/events/:id returns detail + participants with names', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/events/lh-ch-569-nikah-kertas',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      id: string;
      title: string;
      participants: { characterId: string; characterName: string }[];
    };
    expect(body.title).toContain('Ch. 569');
    expect(body.participants.length).toBe(2);
    expect(body.participants.map((p) => p.characterName).sort()).toEqual(['Leo Plove', 'Lysinas']);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/events/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('POST an event with universeId, then filter by universeId', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: {
        title: 'Event Tes Universe',
        universeId: 'overgeared-universe',
        workId: 'overgeared',
        dateText: 'Ch. 1',
        sortOrder: 99,
        importance: 2,
      },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };

    const filtered = await app.inject({
      method: 'GET',
      url: '/api/events?universeId=overgeared-universe',
    });
    const filteredBody = filtered.json() as {
      total: number;
      items: { id: string }[];
    };
    // 6 seeded Overgeared events + the new one.
    expect(filteredBody.total).toBe(7);
    expect(filteredBody.items.some((item) => item.id === id)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/events/${id}`,
    });
    expect(deleted.statusCode).toBe(204);
  });

  it('POST event with importance > 3 is 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { title: 'Event Salah', importance: 5 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('participants: POST, duplicate 409, DELETE, DELETE again 404', async () => {
    const added = await app.inject({
      method: 'POST',
      url: '/api/events/lh-ch-569-nikah-kertas/participants',
      payload: { characterId: 'grid', role: 'saksi' },
    });
    expect(added.statusCode).toBe(201);
    const addedBody = added.json() as {
      id: string;
      characterId: string;
      characterName: string;
      role: string;
    };
    expect(addedBody.characterName).toBe('Grid');
    expect(addedBody.role).toBe('saksi');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/events/lh-ch-569-nikah-kertas/participants',
      payload: { characterId: 'grid' },
    });
    expect(duplicate.statusCode).toBe(409);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/events/lh-ch-569-nikah-kertas/participants/${addedBody.id}`,
    });
    expect(removed.statusCode).toBe(204);

    const again = await app.inject({
      method: 'DELETE',
      url: `/api/events/lh-ch-569-nikah-kertas/participants/${addedBody.id}`,
    });
    expect(again.statusCode).toBe(404);

    const unknownCharacter = await app.inject({
      method: 'POST',
      url: '/api/events/lh-ch-569-nikah-kertas/participants',
      payload: { characterId: 'tidak-ada' },
    });
    expect(unknownCharacter.statusCode).toBe(404);
  });
});

describe('story: agregat kartu v1.8.0', () => {
  it('organisasi membawa workTitle/universeName + anggota dari affiliations', async () => {
    const org = await app.inject({
      method: 'POST',
      url: '/api/organizations',
      payload: {
        name: 'Guild Tes Anggota',
        description: 'Organisasi tes.',
        workId: 'overgeared',
        universeId: 'overgeared-universe',
      },
    });
    expect(org.statusCode).toBe(201);
    const orgId = (org.json() as { id: string }).id;

    const character = await app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: {
        name: 'Anggota Tes',
        workId: 'overgeared',
        affiliations: ['guild tes anggota'],
      },
    });
    expect(character.statusCode).toBe(201);

    const detail = await app.inject({ method: 'GET', url: `/api/organizations/${orgId}` });
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as {
      workTitle: string | null;
      universeName: string | null;
      memberCount: number;
      members: { name: string; detailImportant: boolean }[];
    };
    expect(body.workTitle).toBe('Overgeared');
    expect(body.universeName).toBeTruthy();
    expect(body.memberCount).toBe(1);
    expect(body.members[0]?.name).toBe('Anggota Tes');
  });

  it('list events membawa peserta + workTitle/universeName untuk linimasa', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/events?workId=legendary-hero-academy-honors-student&limit=100',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: {
        id: string;
        workTitle: string | null;
        participants: { characterName: string; detailImportant: boolean }[];
      }[];
    };
    const nikah = body.items.find((item) => item.id === 'lh-ch-569-nikah-kertas');
    expect(nikah?.workTitle).toBeTruthy();
    expect(nikah?.participants.map((p) => p.characterName).sort()).toEqual([
      'Leo Plove',
      'Lysinas',
    ]);
    expect(typeof nikah?.participants[0]?.detailImportant).toBe('boolean');
  });

  it('list universes membawa workTitle + counts', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/universes?limit=100' });
    const body = res.json() as {
      items: {
        id: string;
        workTitle: string | null;
        counts: { locations: number; organizations: number; events: number };
      }[];
    };
    const legendary = body.items.find((item) => item.id === 'legendary-hero-universe');
    expect(legendary?.workTitle).toBeTruthy();
    expect(legendary?.counts.events).toBe(9);
  });
});
