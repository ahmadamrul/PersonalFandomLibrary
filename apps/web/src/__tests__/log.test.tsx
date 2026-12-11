import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Log from '../pages/Log';

// Menu Log (v1.7.6, privat): log perubahan sistem — history edit +
// penambahan + penghapusan dari Activity Log (detail field lama →
// baru, siapa, kapan, entitas terkait) disisipi milestone rilis
// dari changelog. Bukan log rating.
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
    createdAt: Date.parse('2026-12-11T09:00:00'),
  },
  {
    id: 'act-3',
    action: 'arsip_refresh_apply',
    entityType: 'works',
    entityId: 'work-2',
    detail: { proposalId: 'prop-1', kind: 'update', title: 'One Piece' },
    createdAt: Date.parse('2026-12-11T08:00:00'),
  },
];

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
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/activity')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                items: activityItems,
                total: activityItems.length,
                page: 1,
                limit: 20,
                totalPages: 1,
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
  });
});
