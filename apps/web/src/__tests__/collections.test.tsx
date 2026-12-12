import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Collections from '../pages/Collections';
import {
  CollectionCreateButton,
  CollectionDetailAdmin,
  CollectionItemActions,
} from '../components/CollectionsAdmin';

// Regresi crash /collections/watchlist-dracin (v1.8.0):
// "Cannot read properties of undefined (reading 'replaceAll')" karena
// item API tidak membawa title/mediaType. Halaman harus tetap render
// untuk item bentuk lama/parsial, item entity hilang tidak ditautkan,
// dan link per entityType mengarah ke rute yang benar.

function jsonResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

function renderCollections(initialEntry: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/collections" element={<Collections />} />
          <Route path="/collections/:id" element={<Collections />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Koleksi', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('detail: item karya + karakter ter-resolve dengan link dan label Indonesia', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse({
          id: 'watchlist-dracin',
          name: 'Watchlist dracin',
          description: 'Rencana nonton berikutnya.',
          itemCount: 2,
          items: [
            {
              id: 'item-1',
              entityType: 'work',
              entityId: 'never-ending-summer',
              title: 'Never Ending Summer',
              mediaType: 'drama',
              status: 'planned',
              coverPath: 'covers/never-ending-summer.webp',
              portraitPath: null,
              missing: false,
            },
            {
              id: 'item-2',
              entityType: 'character',
              entityId: 'irene',
              title: 'Irene',
              mediaType: null,
              status: 'Hidup',
              coverPath: null,
              portraitPath: 'portraits/irene.webp',
              missing: false,
            },
          ],
        }),
      ),
    );
    renderCollections('/collections/watchlist-dracin');

    expect(await screen.findByText('Never Ending Summer')).toBeInTheDocument();
    expect(screen.getByText('Drama · Rencana')).toBeInTheDocument();
    expect(screen.getByText('Irene')).toBeInTheDocument();
    expect(screen.getByText('Karakter · Hidup')).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: /Never Ending Summer/ }),
    ).toHaveAttribute('href', '/library/never-ending-summer');
    expect(screen.getByRole('link', { name: /Irene/ })).toHaveAttribute(
      'href',
      '/characters/irene',
    );
    expect(screen.getByRole('img', { name: 'Cover Never Ending Summer' })).toHaveAttribute(
      'src',
      '/api/covers/never-ending-summer.webp',
    );
  });

  it('detail: item tanpa title/mediaType (bentuk lama) dan entity hilang tidak crash, tidak ditautkan', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse({
          id: 'watchlist-dracin',
          name: 'Watchlist dracin',
          description: '',
          itemCount: 2,
          items: [
            // Bentuk lama persis penyebab crash: hanya id/entityType/entityId.
            { id: 'item-lama', entityType: 'work', entityId: 'eat-run-love' },
            {
              id: 'item-hilang',
              entityType: 'work',
              entityId: 'sudah-dihapus',
              title: 'Karya (sudah dihapus)',
              mediaType: null,
              status: null,
              coverPath: null,
              portraitPath: null,
              missing: true,
            },
          ],
        }),
      ),
    );
    renderCollections('/collections/watchlist-dracin');

    expect(await screen.findByText('Karya (tanpa judul)')).toBeInTheDocument();
    expect(screen.getByText('Karya (sudah dihapus)')).toBeInTheDocument();
    // Item hilang tidak boleh jadi link ke halaman yang salah.
    expect(
      screen.queryByRole('link', { name: /sudah dihapus/ }),
    ).not.toBeInTheDocument();
  });

  it('list: judul "Koleksi" dan itemCount dari API tampil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse([
          {
            id: 'watchlist-dracin',
            name: 'Watchlist dracin',
            description: 'Rencana nonton berikutnya.',
            itemCount: 6,
          },
        ]),
      ),
    );
    renderCollections('/collections');

    expect(
      await screen.findByRole('heading', { name: 'Koleksi' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('6 item')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Watchlist dracin/ })).toHaveAttribute(
      'href',
      '/collections/watchlist-dracin',
    );
  });

  it('detail 404: pesan ramah Bahasa Indonesia, tanpa pesan mentah API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 404,
          json: () =>
            Promise.resolve({
              error: { code: 'NOT_FOUND', message: 'collection xyz not found' },
            }),
        }),
      ),
    );
    renderCollections('/collections/xyz');

    expect(
      await screen.findByText('Koleksi tidak ditemukan'),
    ).toBeInTheDocument();
    expect(screen.getByText(/mungkin sudah dihapus/)).toBeInTheDocument();
    expect(screen.queryByText(/collection xyz not found/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Kembali ke Koleksi' }),
    ).toHaveAttribute('href', '/collections');
  });

  it('detail error selain 404: ada tombol Coba lagi', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 500,
          json: () =>
            Promise.resolve({
              error: { code: 'INTERNAL', message: 'boom' },
            }),
        }),
      ),
    );
    renderCollections('/collections/watchlist-dracin');

    expect(await screen.findByText('Gagal memuat koleksi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
  });

  it('loading menampilkan skeleton dengan status untuk screen reader', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    renderCollections('/collections/watchlist-dracin');

    expect(screen.getByRole('status')).toHaveTextContent('Memuat isi koleksi…');
  });

  it('data aneh (items bukan array, item null, field bukan string) tidak crash', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse({
          id: 'aneh',
          name: 42,
          description: null,
          itemCount: 'banyak',
          items: [
            null,
            { id: 'x', entityType: 7, entityId: null, title: 123, mediaType: {} },
            'bukan objek',
          ],
        }),
      ),
    );
    renderCollections('/collections/aneh');

    expect(await screen.findByText('Koleksi (tanpa nama)')).toBeInTheDocument();
    expect(screen.getByText('Item (tanpa judul)')).toBeInTheDocument();
  });

  it('daftar: kartu kolase thumbnail + judul + deskripsi + jumlah item', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse([
          {
            id: 'watchlist-dracin',
            name: 'Watchlist dracin',
            description: 'Rencana nonton berikutnya.',
            itemCount: 6,
            thumbnails: [
              { id: 't1', entityType: 'work', entityId: 'a', title: 'Drama A', coverPath: 'covers/a.webp' },
              { id: 't2', entityType: 'work', entityId: 'b', title: 'Drama B', coverPath: 'covers/b.webp' },
            ],
          },
          { id: 'kosong', name: 'Koleksi Kosong', description: null, itemCount: 0 },
        ]),
      ),
    );
    renderCollections('/collections');

    expect(await screen.findByText('Watchlist dracin')).toBeInTheDocument();
    expect(screen.getByText('Rencana nonton berikutnya.')).toBeInTheDocument();
    expect(screen.getByText('6 item')).toBeInTheDocument();
    expect(screen.getByText('0 item')).toBeInTheDocument();
    // Kolase dekoratif: gambar lazy-load dari thumbnail item.
    const imgs = document.querySelectorAll('img[loading="lazy"]');
    expect(imgs.length).toBeGreaterThanOrEqual(2);
    expect([...imgs].map((img) => img.getAttribute('src'))).toContain('/api/covers/a.webp');
  });

  it('mode normal detail bersih: tanpa kontrol hapus/edit item', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse({
          id: 'c1',
          name: 'Koleksi Satu',
          itemCount: 1,
          items: [
            { id: 'i1', entityType: 'work', entityId: 'w1', title: 'Karya Satu', mediaType: 'manhwa', status: 'reading', coverPath: null },
          ],
        }),
      ),
    );
    renderCollections('/collections/c1');
    expect(await screen.findByText('Karya Satu')).toBeInTheDocument();
    expect(screen.getByText('Manhwa · Lagi Dibaca')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hapus/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
});

/* CRUD lewat admin yang di-inject router privat (v1.8.1). */
function renderCollectionsAdmin(initialEntry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/collections"
            element={
              <Collections admin={{ renderListActions: () => <CollectionCreateButton /> }} />
            }
          />
          <Route
            path="/collections/:id"
            element={
              <Collections
                admin={{
                  renderDetailAdmin: (props) => <CollectionDetailAdmin {...props} />,
                  renderItemActions: (props) => <CollectionItemActions {...props} />,
                }}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Koleksi — CRUD admin', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('buat koleksi dari daftar mengirim POST lalu pindah ke detail', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (init?.method === 'POST') {
          return jsonResponse({ id: 'baru', name: 'Koleksi Baru', itemCount: 0 });
        }
        if (url.includes('/api/collections/baru')) {
          return jsonResponse({ id: 'baru', name: 'Koleksi Baru', itemCount: 0, items: [] });
        }
        return jsonResponse([]);
      }),
    );
    renderCollectionsAdmin('/collections');
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Koleksi' }));
    fireEvent.change(screen.getByLabelText(/Judul koleksi/), {
      target: { value: 'Koleksi Baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buat Koleksi' }));

    expect(await screen.findByRole('heading', { name: 'Koleksi Baru' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && (c.body as { name?: string })?.name === 'Koleksi Baru')).toBe(true);
  });

  it('edit judul, tambah item via pencarian, hapus item, urutan, hapus koleksi', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    let items = [
      { id: 'i1', entityType: 'work', entityId: 'w1', title: 'Karya Satu', mediaType: 'manhwa', status: 'reading', coverPath: null },
      { id: 'i2', entityType: 'character', entityId: 'ch1', title: 'Irene', mediaType: null, status: 'Hidup', coverPath: null },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (url.includes('/api/search')) {
          return jsonResponse({
            results: [
              { entityType: 'work', id: 'w2', title: 'Karya Dua' },
              { entityType: 'person', id: 'p1', title: 'Aktor Satu' },
            ],
            total: 2,
          });
        }
        if (url.includes('/items/reorder')) return jsonResponse({ id: 'c1', name: 'Koleksi Satu', items });
        if (init?.method === 'DELETE' && url.includes('/items/')) {
          items = items.filter((item) => !url.endsWith(item.id));
          return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve(null) });
        }
        if (init?.method === 'POST' && url.includes('/items')) {
          return jsonResponse({ id: 'i3', entityType: 'work', entityId: 'w2', title: 'Karya Dua' });
        }
        if (init?.method === 'PATCH') return jsonResponse({ id: 'c1', name: 'Nama Baru', items });
        if (init?.method === 'DELETE') {
          return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve(null) });
        }
        if (url.includes('/api/collections/c1')) {
          return jsonResponse({ id: 'c1', name: 'Koleksi Satu', itemCount: items.length, items });
        }
        return jsonResponse([]);
      }),
    );
    renderCollectionsAdmin('/collections/c1');
    expect(await screen.findByText('Karya Satu')).toBeInTheDocument();
    // Mode normal: belum ada kontrol hapus.
    expect(screen.queryByRole('button', { name: /Hapus Karya Satu/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    // Edit judul.
    fireEvent.change(screen.getByLabelText(/Judul koleksi/), { target: { value: 'Nama Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'PATCH' && (c.body as { name?: string })?.name === 'Nama Baru'),
      ).toBe(true),
    );

    // Tambah item lewat dropdown pencarian (bukan ketik ID).
    fireEvent.change(screen.getByLabelText(/Cari karya, karakter/), {
      target: { value: 'Karya' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Karya Dua ke koleksi' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url.includes('/collections/c1/items') &&
            (c.body as { entityId?: string })?.entityId === 'w2',
        ),
      ).toBe(true),
    );
    expect(await screen.findByText(/ditambahkan ke koleksi/)).toBeInTheDocument();

    // Urutan turun + hapus item.
    fireEvent.click(screen.getByRole('button', { name: 'Turunkan Karya Satu' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url.includes('/items/reorder') &&
            JSON.stringify((c.body as { itemIds?: string[] })?.itemIds) === '["i2","i1"]',
        ),
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Irene dari koleksi' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/items/i2'))).toBe(true),
    );

    // Hapus koleksi dengan konfirmasi.
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Koleksi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus Koleksi' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/collections/c1')),
      ).toBe(true),
    );
  });

  it('duplikat item ditolak ramah: pesan API tampil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes('/api/search')) {
          return jsonResponse({ results: [{ entityType: 'work', id: 'w9', title: 'Karya Sembilan' }], total: 1 });
        }
        if (init?.method === 'POST' && url.includes('/items')) {
          return Promise.resolve({
            ok: false,
            status: 409,
            json: () =>
              Promise.resolve({
                error: { code: 'CONFLICT', message: 'Item ini sudah ada di koleksi.' },
              }),
          });
        }
        return jsonResponse({ id: 'c1', name: 'Koleksi Satu', itemCount: 0, items: [] });
      }),
    );
    renderCollectionsAdmin('/collections/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText(/Cari karya, karakter/), {
      target: { value: 'Sembilan' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Karya Sembilan ke koleksi' }));
    expect(await screen.findByText('Item ini sudah ada di koleksi.')).toBeInTheDocument();
  });
});
