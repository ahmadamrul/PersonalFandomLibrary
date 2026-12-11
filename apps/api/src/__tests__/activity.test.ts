import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Filter jenis + judul entitas lama di Activity Log (v1.7.7):
// - GET /api/activity?kind=penambahan|edit|penghapusan memfilter di
//   server dengan klasifikasi yang sama seperti entryKind() di
//   halaman Log web, sehingga total/totalPages mengikuti hasil
//   terfilter (sebelumnya label pagination "Halaman 1 dari 17" tidak
//   berubah walau filter kosong).
// - Entri lama tanpa detail.title (mis. cast_manual_add) mendapat
//   entityTitle hasil resolve dari entity_type + entity_id bila
//   entitasnya masih ada; detail diff lama tidak dikarang.
interface ActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  detail: Record<string, unknown> | null;
  entityTitle: string | null;
}

interface ActivityPage {
  items: ActivityItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

let app: FastifyInstance;

async function getActivity(query: string): Promise<{ status: number; body: ActivityPage }> {
  const res = await app.inject({ method: 'GET', url: `/api/activity${query}` });
  return { status: res.statusCode, body: res.json() as ActivityPage };
}

beforeAll(async () => {
  app = await setupTestServer('activity', { seed: false });
  const { db } = await import('../db/index.js');
  const { activityLogs, works } = await import('../db/schema.js');

  const now = Date.parse('2026-12-11T10:00:00Z');
  await db.insert(works).values({
    id: 'work-legacy',
    title: 'One Piece',
    mediaType: 'manga',
    status: 'reading',
    createdAt: now,
    updatedAt: now,
  });

  // Urutan createdAt menaik; daftar dikembalikan terbaru dulu.
  const rows: Array<{
    action: string;
    entityType: string;
    entityId: string | null;
    detail: Record<string, unknown> | null;
  }> = [
    // penambahan (detail sudah punya judul -> entityTitle null)
    {
      action: 'create',
      entityType: 'work',
      entityId: 'work-legacy',
      detail: { actor: 'pengguna', title: 'One Piece', changes: [] },
    },
    // penambahan lama tanpa judul -> entityTitle di-resolve
    {
      action: 'cast_manual_add',
      entityType: 'works',
      entityId: 'work-legacy',
      detail: { personId: 'person-1', characterName: 'Luffy' },
    },
    // edit
    {
      action: 'update',
      entityType: 'work',
      entityId: 'work-legacy',
      detail: { actor: 'pengguna', title: 'One Piece', changes: [] },
    },
    // edit lama tanpa judul -> entityTitle di-resolve
    {
      action: 'update_apply',
      entityType: 'works',
      entityId: 'work-legacy',
      detail: { field: 'latestChapter', oldValue: 1100, newValue: 1101 },
    },
    // penambahan via Arsip Refresh
    {
      action: 'arsip_refresh_apply',
      entityType: 'works',
      entityId: 'work-legacy',
      detail: { proposalId: 'p1', kind: 'add' },
    },
    // edit via Arsip Refresh
    {
      action: 'arsip_refresh_apply',
      entityType: 'works',
      entityId: 'work-legacy',
      detail: { proposalId: 'p2', kind: 'update' },
    },
    // edit: arsip_refresh_apply tanpa detail tidak boleh hilang
    { action: 'arsip_refresh_apply', entityType: 'works', entityId: 'work-legacy', detail: null },
    // penghapusan
    {
      action: 'delete',
      entityType: 'character',
      entityId: 'char-gone',
      detail: { actor: 'pengguna', title: 'Karakter Hilang', changes: [] },
    },
    // penghapusan, entitas sudah tidak ada -> entityTitle null
    { action: 'person_social_delete', entityType: 'persons', entityId: 'person-1', detail: {} },
    // penambahan lampiran
    { action: 'attachment.create', entityType: 'work', entityId: 'work-legacy', detail: {} },
    // penambahan import
    { action: 'import', entityType: 'library', entityId: null, detail: { imported: 3 } },
    // penambahan konfirmasi cast
    { action: 'cast_confirm', entityType: 'works', entityId: 'work-legacy', detail: {} },
  ];

  await db.insert(activityLogs).values(
    rows.map((row, index) => ({
      id: `act-${index + 1}`,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      detail: row.detail,
      createdAt: now + index * 1000,
    })),
  );
});

afterAll(async () => {
  await app.close();
});

describe('GET /api/activity filter kind (v1.7.7)', () => {
  it('tanpa filter mengembalikan semua entri + totalPages dari total', async () => {
    const { status, body } = await getActivity('?limit=5');
    expect(status).toBe(200);
    expect(body.total).toBe(12);
    expect(body.totalPages).toBe(3);
    expect(body.items).toHaveLength(5);
  });

  it('kind=penambahan hanya penambahan, total/totalPages terfilter', async () => {
    const page1 = await getActivity('?kind=penambahan&limit=4');
    expect(page1.body.total).toBe(6);
    expect(page1.body.totalPages).toBe(2);
    expect(page1.body.items.map((item) => item.action).sort()).toEqual(
      ['arsip_refresh_apply', 'attachment.create', 'cast_confirm', 'import'].sort(),
    );

    const page2 = await getActivity('?kind=penambahan&limit=4&page=2');
    expect(page2.body.items).toHaveLength(2);
    expect(page2.body.items.map((item) => item.action).sort()).toEqual(
      ['cast_manual_add', 'create'].sort(),
    );
  });

  it('kind=edit mencakup update/update_apply/arsip kind update/detail kosong', async () => {
    const { body } = await getActivity('?kind=edit');
    expect(body.total).toBe(4);
    expect(body.totalPages).toBe(1);
    expect(body.items.map((item) => item.action).sort()).toEqual(
      ['arsip_refresh_apply', 'arsip_refresh_apply', 'update', 'update_apply'].sort(),
    );
  });

  it('kind=penghapusan hanya penghapusan', async () => {
    const { body } = await getActivity('?kind=penghapusan');
    expect(body.total).toBe(2);
    expect(body.items.map((item) => item.action).sort()).toEqual(
      ['delete', 'person_social_delete'].sort(),
    );
  });

  it('hasil filter kosong: total 0 dan totalPages 0 (bukan total lama)', async () => {
    const { body } = await getActivity('?kind=penghapusan&entityType=work');
    expect(body.total).toBe(0);
    expect(body.totalPages).toBe(0);
    expect(body.items).toEqual([]);
  });

  it('kind gabungan entityType', async () => {
    const { body } = await getActivity('?kind=penambahan&entityType=works');
    expect(body.total).toBe(3);
    expect(body.items.map((item) => item.action).sort()).toEqual(
      ['arsip_refresh_apply', 'cast_confirm', 'cast_manual_add'].sort(),
    );
  });

  it('kind tidak valid ditolak 400', async () => {
    const { status } = await getActivity('?kind=rilis');
    expect(status).toBe(400);
  });
});

describe('GET /api/activity entityTitle entri lama (v1.7.7)', () => {
  it('resolve judul karya untuk entri lama tanpa detail.title', async () => {
    const { body } = await getActivity('?kind=penambahan&entityType=works');
    const legacy = body.items.find((item) => item.action === 'cast_manual_add');
    expect(legacy?.entityTitle).toBe('One Piece');
  });

  it('entri yang detail.title-nya ada tidak di-resolve ulang (entityTitle null)', async () => {
    const { body } = await getActivity('?action=create');
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.entityTitle).toBeNull();
  });

  it('entitas yang sudah tidak ada -> entityTitle null', async () => {
    const { body } = await getActivity('?kind=penghapusan');
    const social = body.items.find((item) => item.action === 'person_social_delete');
    expect(social?.entityTitle).toBeNull();
  });
});
