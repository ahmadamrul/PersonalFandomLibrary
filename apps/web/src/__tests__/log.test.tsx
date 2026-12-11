import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Log from '../pages/Log';

// Menu Log (v1.7.6, privat): log perubahan sistem — history edit +
// penambahan + penghapusan dari Activity Log (detail field lama →
// baru, siapa, kapan, entitas terkait) disisipi milestone rilis
// dari changelog. Bukan log rating.
//
// v1.7.7: filter jenis diterapkan di server — mock fetch di bawah
// meniru perilaku itu (parameter kind memfilter item dan
// total/totalPages mengikuti hasil terfilter). Tanpa filter,
// totalPages dibuat 17 untuk mereproduksi label pagination lama.
const activityItems = [
  {
    id: 'act-1',
    action: 'update',
    entityType: 'work',
    entityId: 'work-1',
    detail: {
      actor: 'pengguna',
      title: 'Judul Uji Baru',
      changes: [
        { field: 'title', old: 'Judul Uji', new: 'Judul Uji Baru' },
        { field: 'rating', old: null, new: 80 },
      ],
    },
    entityTitle: null,
    createdAt: Date.parse('2026-12-11T10:00:00'),
  },
  {
    id: 'act-2',
    action: 'create',
    entityType: 'character',
    entityId: 'char-1',
    detail: {
      actor: 'pengguna',
      title: 'Karakter Uji',
      changes: [{ field: 'name', old: null, new: 'Karakter Uji' }],
    },
    entityTitle: null,
    createdAt: Date.parse('2026-12-11T09:00:00'),
  },
  {
    id: 'act-3',
    action: 'arsip_refresh_apply',
    entityType: 'works',
    entityId: 'work-2',
    detail: { proposalId: 'prop-1', kind: 'update', title: 'One Piece' },
    entityTitle: null,
    createdAt: Date.parse('2026-12-11T08:00:00'),
  },
  {
    // Entri lama tanpa judul di detail: judul datang dari
    // entityTitle hasil resolve server (v1.7.7).
    id: 'act-4',
    action: 'cast_manual_add',
    entityType: 'works',
    entityId: 'work-2',
    detail: { personId: 'person-1', characterName: 'Zheng Yu' },
    entityTitle: 'Sunshine Through the Rain',
    createdAt: Date.parse('2026-12-11T07:00:00'),
  },
];

type MockItem = (typeof activityItems)[number];

// Klasifikasi yang sama dengan entryKind() di Log.tsx / kondisi SQL
// di routes/activity.ts — mock server untuk test ini.
function mockKind(item: MockItem): string {
  const action = item.action;
  if (
    action === 'create' ||
    action.endsWith('_add') ||
    action.endsWith('.create') ||
    action === 'import' ||
    action === 'cast_confirm'
  ) {
    return 'penambahan';
  }
  if (action === 'arsip_refresh_apply') {
    return item.detail?.kind === 'add' ? 'penambahan' : 'edit';
  }
  if (action === 'delete' || action.endsWith('_delete') || action.endsWith('.delete')) {
    return 'penghapusan';
  }
  return 'edit';
}

const requestedUrls: string[] = [];

function renderLog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Log />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Halaman Log (v1.7.6)', () => {
  beforeEach(() => {
    requestedUrls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/activity')) {
          requestedUrls.push(url);
          const params = new URLSearchParams(url.split('?')[1] ?? '');
          const kind = params.get('kind');
          const page = Number(params.get('page') ?? '1');
          const items = kind
            ? activityItems.filter((item) => mockKind(item) === kind)
            : activityItems;
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                items,
                total: kind ? items.length : 340,
                page,
                limit: 20,
                totalPages: kind ? (items.length === 0 ? 0 : 1) : 17,
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({}),
        });
      }),
    );
  });

  it('menampilkan history edit detail + penambahan + milestone rilis kronologis', async () => {
    renderLog();
    // Entri edit dengan detail field lama → baru + aktor.
    expect(await screen.findByText(/Karya: Judul Uji Baru/)).toBeInTheDocument();
    expect(screen.getAllByText('Edit').length).toBeGreaterThanOrEqual(2); // opsi filter + badge
    expect(screen.getByText(/→ Judul Uji Baru/)).toBeInTheDocument();
    expect(screen.getAllByText(/oleh pengguna/).length).toBeGreaterThanOrEqual(1);
    // Penambahan karakter.
    expect(screen.getAllByText('Penambahan').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Karakter: Karakter Uji/)).toBeInTheDocument();
    // Entri lama tanpa detail changes tetap tampil + aktor subsistem.
    expect(screen.getByText(/oleh Arsip Refresh/)).toBeInTheDocument();
    // Entri lama tanpa judul di detail menampilkan judul entitas
    // hasil resolve server (v1.7.7), bukan label generik saja.
    expect(screen.getByText(/Karya: Sunshine Through the Rain/)).toBeInTheDocument();
    // Milestone rilis v1.7.6 dari changelog tersisip di feed.
    expect(screen.getAllByText('Rilis').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('PFL v1.7.6')).toBeInTheDocument();
  });

  it('filter jenis Rilis hanya menampilkan milestone', async () => {
    renderLog();
    await screen.findByText(/Karya: Judul Uji Baru/);
    fireEvent.change(screen.getByLabelText('Filter jenis log'), {
      target: { value: 'rilis' },
    });
    expect(await screen.findByText('PFL v1.7.6')).toBeInTheDocument();
    expect(screen.queryByText(/Karya: Judul Uji Baru/)).not.toBeInTheDocument();
    expect(screen.getByText('PFL v1.7.5')).toBeInTheDocument();
  });

  it('filter jenis Edit hanya menampilkan entri edit', async () => {
    renderLog();
    await screen.findByText(/Karya: Judul Uji Baru/);
    fireEvent.change(screen.getByLabelText('Filter jenis log'), {
      target: { value: 'edit' },
    });
    expect(await screen.findByText(/Karya: Judul Uji Baru/)).toBeInTheDocument();
    expect(screen.queryByText(/Karakter: Karakter Uji/)).not.toBeInTheDocument();
    expect(screen.queryByText('PFL v1.7.6')).not.toBeInTheDocument();
    // Filter dikirim ke server, bukan diterapkan di client.
    expect(requestedUrls.some((url) => url.includes('kind=edit'))).toBe(true);
  });

  it('label pagination mengikuti filter: hasil kosong tidak menampilkan total halaman lama', async () => {
    renderLog();
    expect(await screen.findByText('Halaman 1 dari 17')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter jenis log'), {
      target: { value: 'penghapusan' },
    });
    expect(await screen.findByText('Belum ada entri log')).toBeInTheDocument();
    expect(screen.queryByText(/Halaman \d+ dari \d+/)).not.toBeInTheDocument();
  });

  it('ganti filter reset ke halaman 1', async () => {
    renderLog();
    expect(await screen.findByText('Halaman 1 dari 17')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Halaman 2 dari 17')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter jenis log'), {
      target: { value: 'penambahan' },
    });
    expect(await screen.findByText(/Karakter: Karakter Uji/)).toBeInTheDocument();
    const lastActivityUrl = requestedUrls.filter((url) => url.includes('/api/activity')).at(-1);
    expect(lastActivityUrl).toContain('kind=penambahan');
    expect(lastActivityUrl).toContain('page=1');
    // Hasil terfilter hanya 1 halaman: label pagination hilang.
    expect(screen.queryByText(/Halaman \d+ dari \d+/)).not.toBeInTheDocument();
  });
});
