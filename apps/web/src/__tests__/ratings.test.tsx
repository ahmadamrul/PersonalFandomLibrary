import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RatingsPanel from '../components/RatingsPanel';
import WorkLinksSection from '../components/WorkLinksSection';

// Bagian Rating + Link baca halaman karya (v1.7.6, privat):
// bintang personal 1–5 (disimpan ×20), rating eksternal otomatis
// read-only + manual bisa edit/hapus, log rating, dan cek kesehatan
// link (403 = tidak bisa dicek, bukan mati).
function renderWithClient(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const ratingsResponse = {
  personal: 80,
  external: [
    {
      id: 'ext-1',
      workId: 'work-1',
      source: 'mangadex',
      value: 8.61,
      scale: 10,
      url: 'https://mangadex.org/title/abc',
      manual: 0,
      fetchedAt: 1765274400000,
      createdAt: 1765274400000,
      updatedAt: 1765274400000,
    },
    {
      id: 'ext-2',
      workId: 'work-1',
      source: 'netflix',
      value: 8.5,
      scale: 10,
      url: 'https://www.netflix.com/title/123',
      manual: 1,
      fetchedAt: 1765274400000,
      createdAt: 1765274400000,
      updatedAt: 1765274400000,
    },
  ],
};

const historyResponse = {
  items: [
    {
      id: 'hist-1',
      workId: 'work-1',
      kind: 'personal',
      source: null,
      oldValue: null,
      newValue: 80,
      scale: 100,
      actor: 'pengguna',
      createdAt: 1765274400000,
    },
    {
      id: 'hist-2',
      workId: 'work-1',
      kind: 'external',
      source: 'mangadex',
      oldValue: 8.5,
      newValue: 8.61,
      scale: 10,
      actor: 'fetch',
      createdAt: 1765274400000,
    },
  ],
};

describe('RatingsPanel (v1.7.6)', () => {
  const calls: { url: string; method: string; body?: string }[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (url.includes('/ratings/history')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(historyResponse),
          });
        }
        if (url.includes('/ratings/refresh')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                results: [
                  { source: 'mangadex', status: 'unchanged', value: 8.61, scale: 10 },
                  {
                    source: 'tmdb',
                    status: 'unavailable',
                    message: 'TMDB_API_KEY belum diatur — rating TMDB tidak tersedia',
                  },
                ],
                external: ratingsResponse.external,
              }),
          });
        }
        if (url.includes('/ratings/manual')) {
          return Promise.resolve({
            ok: true,
            status: 201,
            json: () =>
              Promise.resolve({ ...ratingsResponse.external[1], id: 'ext-3', source: 'wetv' }),
          });
        }
        if (url.includes('/ratings')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(ratingsResponse),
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

  it('tampil bintang personal 4/5 (80/100), rating eksternal, dan log rating', async () => {
    renderWithClient(<RatingsPanel workId="work-1" />);
    expect(await screen.findByText('4/5 (80/100)')).toBeInTheDocument();
    expect(screen.getByText('MangaDex')).toBeInTheDocument();
    expect(screen.getByText('8.61/10')).toBeInTheDocument();
    expect(screen.getByText('Otomatis')).toBeInTheDocument();
    expect(screen.getByText('Netflix')).toBeInTheDocument();
    expect(screen.getByText('Manual')).toBeInTheDocument();
    expect(screen.getByText('Log rating')).toBeInTheDocument();
    expect(screen.getByText(/Rating personal: — → 80\/100 \(pengguna\)/)).toBeInTheDocument();
    expect(screen.getByText(/Rating MangaDex: 8.5\/10 → 8.61\/10 \(fetch\)/)).toBeInTheDocument();
    // Rating otomatis tidak punya tombol edit/hapus; manual punya.
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Hapus' })).toHaveLength(1);
  });

  it('bintang editor memakai RatingStar gradien (4 terisi, 1 kosong)', async () => {
    const { container } = renderWithClient(<RatingsPanel workId="work-1" />);
    await screen.findByText('4/5 (80/100)');
    const stars = [...container.querySelectorAll('svg.lucide-star')];
    expect(stars).toHaveLength(5);
    const filled = stars.filter((star) =>
      (star.getAttribute('fill') ?? '').startsWith('url(#rating-star-'),
    );
    expect(filled).toHaveLength(4);
    const empty = stars.filter((star) => star.getAttribute('fill') === 'none');
    expect(empty).toHaveLength(1);
    // Bukan Star flat: bintang terisi punya glow drop-shadow.
    expect(filled[0]?.getAttribute('style')).toContain('drop-shadow');
  });

  it('klik bintang 5 menyimpan rating 100 (5×20)', async () => {
    renderWithClient(<RatingsPanel workId="work-1" />);
    await screen.findByText('4/5 (80/100)');
    fireEvent.click(screen.getByRole('button', { name: 'Beri rating 5 bintang' }));
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.method === 'PATCH' && call.url.endsWith('/api/works/work-1'),
      );
      expect(patch).toBeDefined();
      expect(JSON.parse(patch?.body ?? '{}')).toEqual({ rating: 100 });
    });
  });

  it('refresh menampilkan hasil per sumber termasuk TMDB tidak tersedia', async () => {
    renderWithClient(<RatingsPanel workId="work-1" />);
    await screen.findByText('4/5 (80/100)');
    fireEvent.click(screen.getByRole('button', { name: /Refresh rating otomatis/ }));
    expect(await screen.findByText(/TMDB: TMDB_API_KEY belum diatur/)).toBeInTheDocument();
    expect(screen.getByText(/MangaDex: tidak berubah \(8.61\/10\)/)).toBeInTheDocument();
  });

  it('form manual menyimpan rating WeTV dengan URL sumber', async () => {
    renderWithClient(<RatingsPanel workId="work-1" />);
    await screen.findByText('4/5 (80/100)');
    fireEvent.click(screen.getByRole('button', { name: 'Tambah rating manual' }));
    fireEvent.change(screen.getByLabelText('Sumber rating manual'), {
      target: { value: 'wetv' },
    });
    fireEvent.change(screen.getByLabelText('Nilai rating'), { target: { value: '9.1' } });
    fireEvent.change(screen.getByLabelText('URL sumber rating'), {
      target: { value: 'https://wetv.vip/play/1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan rating' }));
    await waitFor(() => {
      const post = calls.find(
        (call) => call.method === 'POST' && call.url.includes('/ratings/manual'),
      );
      expect(post).toBeDefined();
      expect(JSON.parse(post?.body ?? '{}')).toEqual({
        source: 'wetv',
        value: 9.1,
        scale: 10,
        url: 'https://wetv.vip/play/1',
      });
    });
  });
});

describe('RatingsPanel bintang personal tanpa mode Edit (v1.8.12)', () => {
  const calls: { url: string; method: string; body?: string }[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (url.includes('/ratings/history')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(historyResponse),
          });
        }
        if (url.includes('/ratings')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(ratingsResponse),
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

  it('editable=false: bintang aktif dan klik langsung auto-save (PATCH rating 100)', async () => {
    renderWithClient(<RatingsPanel workId="work-1" editable={false} />);
    await screen.findByText('4/5 (80/100)');
    const star5 = screen.getByRole('button', { name: 'Beri rating 5 bintang' });
    expect(star5).not.toBeDisabled();
    fireEvent.click(star5);
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.method === 'PATCH' && call.url.endsWith('/api/works/work-1'),
      );
      expect(patch).toBeDefined();
      expect(JSON.parse(patch?.body ?? '{}')).toEqual({ rating: 100 });
    });
  });

  it('editable=false: Hapus rating ada dan klik mengirim PATCH rating null', async () => {
    renderWithClient(<RatingsPanel workId="work-1" editable={false} />);
    await screen.findByText('4/5 (80/100)');
    const hapus = screen.getByRole('button', { name: 'Hapus rating' });
    expect(hapus).toBeInTheDocument();
    fireEvent.click(hapus);
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.method === 'PATCH' && call.url.endsWith('/api/works/work-1'),
      );
      expect(patch).toBeDefined();
      expect(JSON.parse(patch?.body ?? '{}')).toEqual({ rating: null });
    });
  });

  it('editable=false: kontrol rating eksternal tetap tersembunyi', async () => {
    renderWithClient(<RatingsPanel workId="work-1" editable={false} />);
    await screen.findByText('4/5 (80/100)');
    expect(screen.queryByRole('button', { name: /Refresh rating otomatis/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tambah rating manual' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
  });
});

describe('WorkLinksSection (v1.7.6)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/references')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                items: [
                  {
                    id: 'ref-1',
                    entityType: 'works',
                    entityId: 'work-1',
                    label: 'Komiku',
                    url: 'https://komiku.org/manga/x/',
                    createdAt: 1765274400000,
                    updatedAt: 1765274400000,
                  },
                  {
                    id: 'ref-2',
                    entityType: 'works',
                    entityId: 'work-1',
                    label: 'Situs Mati',
                    url: 'https://situs-mati.example/x',
                    createdAt: 1765274400000,
                    updatedAt: 1765274400000,
                  },
                ],
              }),
          });
        }
        if (url.includes('/links/check')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                results: [
                  {
                    url: 'https://komiku.org/manga/x/',
                    status: 'unknown',
                    reason: 'HTTP 403 (mungkin login/bot-check, tidak bisa dicek)',
                  },
                  {
                    url: 'https://situs-mati.example/x',
                    status: 'dead',
                    reason: 'HTTP 404',
                  },
                ],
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

  it('cek link menandai mati vs tidak bisa dicek (403 bukan mati)', async () => {
    renderWithClient(<WorkLinksSection workId="work-1" />);
    expect(await screen.findByText('Komiku')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cek link' }));
    expect(await screen.findByText(/Tidak bisa dicek — HTTP 403/)).toBeInTheDocument();
    expect(screen.getByText(/Link mati — HTTP 404/)).toBeInTheDocument();
  });
});
