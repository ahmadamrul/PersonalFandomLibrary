import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Collections from '../pages/Collections';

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
});
