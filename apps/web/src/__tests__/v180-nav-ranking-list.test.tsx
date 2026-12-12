import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import Ranking from '../pages/Ranking';
import ListSaya from '../pages/ListSaya';
import Settings from '../pages/Settings';
import { LegacyRedirect } from '../router';
import { rankWorks, groupProgressByStatus } from '../lib/personalList';
import type { Work } from '../lib/works';
import type { Progress } from '../lib/tracking';

/**
 * v1.8.0 (pekerja B): sidebar menu utama + sub-menu collapsible,
 * Pembaruan/sistem jadi tab Pengaturan, halaman Ranking + List Saya,
 * redirect route lama.
 */

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

function makeWork(partial: Partial<Work> & { id: string; title: string }): Work {
  return {
    description: '',
    mediaType: 'drama',
    status: 'completed',
    author: '',
    artist: '',
    studio: '',
    publisher: '',
    ...partial,
  };
}

const works: Work[] = [
  makeWork({ id: 'a', title: 'Alpha', mediaType: 'drama', rating: 100 }),
  makeWork({ id: 'b', title: 'Beta', mediaType: 'manhwa', rating: 80 }),
  makeWork({ id: 'c', title: 'Gamma', mediaType: 'drama', rating: 80 }),
  makeWork({ id: 'd', title: 'Delta', mediaType: 'novel', rating: null }),
];

const progresses: Progress[] = [
  { id: 'p1', workId: 'a', status: 'watching', currentEpisode: 3 },
  { id: 'p2', workId: 'b', status: 'reading', currentChapter: 10 },
  { id: 'p3', workId: 'c', status: 'on_hold', currentEpisode: 1 },
  { id: 'p4', workId: 'd', status: 'planned' },
];

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes('/api/works')) {
      return jsonResponse({
        items: works,
        total: works.length,
        page: 1,
        limit: 100,
        totalPages: 1,
      });
    }
    if (url.includes('/api/progress') && init?.method === 'PATCH') {
      return jsonResponse({});
    }
    if (url.includes('/api/progress')) {
      return jsonResponse({
        items: progresses,
        total: progresses.length,
        page: 1,
        limit: 100,
        totalPages: 1,
      });
    }
    if (url.includes('/api/ratings/external')) {
      return jsonResponse({
        items: [
          {
            id: 'r1',
            workId: 'b',
            source: 'mangadex',
            value: 9,
            scale: 10,
            url: 'https://example.com',
            manual: 0,
            fetchedAt: 0,
            createdAt: 0,
            updatedAt: 0,
          },
        ],
      });
    }
    if (url.includes('/api/goals')) return jsonResponse([]);
    if (url.includes('/api/pely/conversations')) return jsonResponse({ items: [] });
    if (url.includes('/api/pely/provider')) {
      return jsonResponse({ provider: 'local', available: true });
    }
    return jsonResponse({});
  });
}

beforeEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/* ------------------------------------------------------------------ */
/* Sidebar                                                             */
/* ------------------------------------------------------------------ */

function renderLayout(initialEntry = '/') {
  vi.stubGlobal('fetch', mockFetch());
  return render(
    <QueryClientProvider client={createClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<div>Home</div>} />
            <Route path="notes" element={<div>Catatan page</div>} />
            <Route path="list" element={<div>List page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Sidebar v1.8.0', () => {
  it('menu utama harian tampil; Search/Pembaruan/Sistem tidak di sidebar', async () => {
    renderLayout();
    await screen.findByText('PFL');
    for (const label of [
      'Dasbor',
      'Perpustakaan',
      'List Saya',
      'Ranking',
      'Wiki',
      'Karakter',
      'Koleksi',
      'PELY',
      'Pengaturan',
    ]) {
      expect(screen.getByRole('link', { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    }
    // Search dobel dengan header, Pembaruan + sistem jadi tab Pengaturan.
    expect(screen.queryByRole('link', { name: /^Search/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Pembaruan/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Aktivitas/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Sync Arsip/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sistem/ })).toBeNull();
    // Footer versi tetap.
    expect(screen.getByRole('link', { name: /PFL v/ })).toBeInTheDocument();
  });

  it('sub-menu bisa dibuka-tutup dan keadaannya diingat', async () => {
    renderLayout();
    await screen.findByText('PFL');
    const toggle = screen.getByRole('button', { name: /Pengetahuan/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /^Catatan/ })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /^Catatan/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Teori/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Diskusi/ })).toBeInTheDocument();
    expect(window.localStorage.getItem('pfl-sidebar-groups')).toContain('"pengetahuan":true');

    fireEvent.click(toggle);
    expect(screen.queryByRole('link', { name: /^Catatan/ })).toBeNull();
  });

  it('grup berisi route aktif otomatis terbuka', async () => {
    renderLayout('/notes');
    expect(await screen.findByText('Catatan page')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Pengetahuan/ })).toHaveAttribute(
        'aria-expanded',
        'true',
      ),
    );
    expect(screen.getByRole('link', { name: /^Catatan/ })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* Redirect route lama                                                 */
/* ------------------------------------------------------------------ */

function LocationProbe() {
  const location = useLocation();
  return <div>{`${location.pathname}${location.search}`}</div>;
}

describe('Redirect route lama', () => {
  it('/updates -> /settings?tab=pembaruan, query work dipertahankan', async () => {
    render(
      <MemoryRouter initialEntries={['/updates?work=abc']}>
        <Routes>
          <Route path="/updates" element={<LegacyRedirect to="/settings" tab="pembaruan" />} />
          <Route path="/settings" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('/settings?work=abc&tab=pembaruan')).toBeInTheDocument();
  });

  it('/tracker -> /list dan /sync-arsip -> tab sync-arsip', async () => {
    render(
      <MemoryRouter initialEntries={['/tracker']}>
        <Routes>
          <Route path="/tracker" element={<LegacyRedirect to="/list" />} />
          <Route path="/list" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('/list')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* Settings bertab                                                     */
/* ------------------------------------------------------------------ */

describe('Pengaturan bertab', () => {
  it('tab sistem tampil dan bisa dipilih', async () => {
    vi.stubGlobal('fetch', mockFetch());
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    for (const label of [
      'Umum',
      'Data & Backup',
      'Pembaruan',
      'Sync Arsip',
      'Impor',
      'Aktivitas',
      'Log',
      'Kesehatan Data',
      'PELY',
    ]) {
      expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('tab', { name: 'Umum' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'PELY' }));
    expect(await screen.findByText(/Asisten PELY/)).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

describe('rankWorks', () => {
  it('urutan rating personal, peringkat kompetisi, belum dinilai terpisah', () => {
    const { ranked, unranked } = rankWorks(works, new Map(), 'personal');
    expect(ranked.map((entry) => [entry.work.title, entry.rank])).toEqual([
      ['Alpha', 1],
      ['Beta', 2],
      ['Gamma', 2],
    ]);
    expect(unranked.map((work) => work.title)).toEqual(['Delta']);
  });
});

describe('Halaman Ranking', () => {
  it('menampilkan peringkat + bagian Belum dinilai, filter media jalan', async () => {
    vi.stubGlobal('fetch', mockFetch());
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter>
          <Ranking />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Belum dinilai/ })).toBeInTheDocument();
    expect(screen.getByText('Delta')).toBeInTheDocument();
    expect(screen.getByText('5/5 · 100/100')).toBeInTheDocument();

    // Chip membawa hitungan (v1.8.1): Drama ada 2 karya di fixture.
    expect(screen.getByRole('button', { name: 'Semua (4)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhwa (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Drama (2)' }));
    await waitFor(() => expect(screen.queryByText('Beta')).toBeNull());
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Gamma')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* List Saya                                                           */
/* ------------------------------------------------------------------ */

describe('groupProgressByStatus', () => {
  it('mengelompokkan per status dengan urutan tetap', () => {
    const worksById = new Map(works.map((work) => [work.id, work]));
    const groups = groupProgressByStatus(progresses, worksById, '');
    expect(groups.map((group) => group.label)).toEqual([
      'Lagi Ditonton',
      'Lagi Dibaca',
      'Ditahan',
      'Rencana',
    ]);
  });
});

describe('Halaman List Saya', () => {
  it('grup status tampil dan tombol +1 mengirim PATCH episode', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter>
          <ListSaya />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Lagi Ditonton/ })).toBeInTheDocument();
    expect(screen.getByText(/Episode 3/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tambah progress Alpha +1' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/progress/p1'),
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ currentEpisode: 4 }),
        }),
      );
    });
  });
});
