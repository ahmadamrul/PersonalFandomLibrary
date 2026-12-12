import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import type { DashboardStats } from '@pfl/shared';
import type { WorksPage } from '../lib/works';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWithProviders(ui: React.ReactElement, initialEntries: string[]) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

const dashboardStats: DashboardStats = {
  works: 137,
  characters: 30,
  wikiPages: 11,
  universes: 4,
  events: 18,
  notes: 6,
  discussions: 8,
  theories: 4,
  inProgress: 12,
  completed: 3,
  recentlyAdded: [{ id: 'work-1', title: 'Overgeared', mediaType: 'novel' }],
};

const worksPage: WorksPage = {
  items: [
    {
      id: 'work-1',
      title: 'Overgeared',
      description: 'Novel tentang Grid.',
      mediaType: 'novel',
      status: 'completed',
      author: 'Park Saenal',
      artist: '',
      studio: '',
      publisher: '',
    },
    {
      id: 'work-2',
      title: 'Legendary Hero',
      description: 'Novel tentang Leo.',
      mediaType: 'novel',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
      rating: 95,
      totalChapter: 2000,
    },
    {
      id: 'work-3',
      title: 'Solo Leveling',
      description: '',
      mediaType: 'manhwa',
      status: 'planned',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
      rating: 90,
    },
    {
      id: 'work-4',
      title: 'Martial Peak',
      description: '',
      mediaType: 'manhua',
      status: 'planned',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
    {
      id: 'work-5',
      title: 'One Piece',
      description: '',
      mediaType: 'manga',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
    {
      id: 'work-6',
      title: 'Re:Zero',
      description: '',
      mediaType: 'light_novel',
      status: 'planned',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
  ],
  total: 6,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const progressPage = {
  items: [
    {
      id: 'prog-1',
      workId: 'work-2',
      status: 'reading',
      currentChapter: 1302,
      currentEpisode: null,
      updatedAt: '2026-12-12T00:00:00.000Z',
    },
    {
      id: 'prog-2',
      workId: 'work-3',
      status: 'planned',
      currentChapter: null,
      currentEpisode: null,
      updatedAt: '2026-12-11T00:00:00.000Z',
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

describe('Dashboard sections', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('Lanjut Baca/Tonton di atas + Rencana + chip media terpisah, tanpa kartu statistik besar', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (init?.method === 'PATCH') return jsonResponse({});
        if (url.includes('/api/dashboard')) return jsonResponse(dashboardStats);
        if (url.includes('/api/progress/stats'))
          return jsonResponse({
            totalTracked: 1,
            byStatus: { reading: 1 },
            totalChaptersRead: 1302,
            totalEpisodesWatched: 0,
            ratedCount: 0,
            averageRating: null,
          });
        if (url.includes('/api/progress')) return jsonResponse(progressPage);
        if (url.includes('/api/works')) return jsonResponse(worksPage);
        if (url.includes('/api/characters'))
          return jsonResponse({
            items: [{ id: 'char-1', name: 'Leo Plove', updatedAt: 2000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes('/api/wiki'))
          return jsonResponse({
            items: [{ id: 'wiki-1', title: 'Wiki Leo', updatedAt: 3000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes('/api/notes'))
          return jsonResponse({
            items: [{ id: 'note-1', title: 'Note 1', updatedAt: 1000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes('/api/insights'))
          return jsonResponse({
            counts: { worksWithoutCover: 2, worksMissingDescription: 0 },
            items: {
              worksWithoutCover: [{ id: 'work-1', label: 'Overgeared', href: '/library/work-1' }],
            },
          });
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    // Lanjut Baca/Tonton paling atas: karya aktif + posisi + tipe.
    expect(await screen.findByRole('heading', { name: 'Lanjut Baca/Tonton' })).toBeInTheDocument();
    expect(screen.getAllByText('Legendary Hero').length).toBeGreaterThan(0);
    expect(screen.getByText(/Chapter 1302\/2000/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /Progress Legendary Hero/ })).toBeInTheDocument();

    // +1 cepat mengirim PATCH chapter+1.
    fireEvent.click(screen.getByRole('button', { name: 'Tambah progress Legendary Hero +1' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.includes('/api/progress/prog-1') &&
            (c.body as { currentChapter?: number })?.currentChapter === 1303,
        ),
      ).toBe(true),
    );

    // Ringkasan status ringkas bisa diklik ke List Saya terfilter.
    expect(screen.getByRole('link', { name: 'Lagi Dibaca: 1' })).toHaveAttribute(
      'href',
      '/list?status=reading',
    );
    expect(screen.getByRole('link', { name: 'Rencana: 1' })).toHaveAttribute(
      'href',
      '/list?status=planned',
    );

    // Rencana Berikutnya.
    expect(screen.getByRole('heading', { name: 'Rencana Berikutnya' })).toBeInTheDocument();
    expect(screen.getAllByText('Solo Leveling').length).toBeGreaterThan(0);

    // Breakdown media terpisah + hitungan; chip Drama & Film hilang.
    expect(screen.getByRole('link', { name: 'Manga (1)' })).toHaveAttribute('href', '/library?tab=manga');
    expect(screen.getByRole('link', { name: 'Manhwa (1)' })).toHaveAttribute('href', '/library?tab=manhwa');
    expect(screen.getByRole('link', { name: 'Manhua (1)' })).toHaveAttribute('href', '/library?tab=manhua');
    expect(screen.getByRole('link', { name: 'Light Novel (1)' })).toBeInTheDocument();
    expect(screen.queryByText('Drama & Film')).not.toBeInTheDocument();

    // Kartu statistik besar lama hilang; angka lain satu baris kecil.
    expect(screen.queryByRole('heading', { name: 'Pelacakan' })).not.toBeInTheDocument();
    expect(screen.queryByText('Sedang Berjalan')).not.toBeInTheDocument();
    expect(screen.getByText(/Karya 137 · Wiki 11 · Karakter 30 · Semesta 4/)).toBeInTheDocument();

    // Mini rating tertinggi + aktivitas terakhir + wawasan ringkas.
    expect(screen.getByRole('heading', { name: 'Rating Tertinggi' })).toBeInTheDocument();
    expect(screen.getByText('95/100')).toBeInTheDocument();
    expect(screen.getByText('Aktivitas Terakhir')).toBeInTheDocument();
    expect(screen.getByText('Wiki Leo')).toBeInTheDocument();
    expect(screen.getByText(/Wawasan PELY: 2 temuan/)).toBeInTheDocument();
  });

  it("menampilkan 'Data bersih' saat insights kosong", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/dashboard')) return jsonResponse(dashboardStats);
        if (url.includes('/api/progress/stats'))
          return jsonResponse({
            totalTracked: 0,
            byStatus: {},
            totalChaptersRead: 0,
            totalEpisodesWatched: 0,
            ratedCount: 0,
            averageRating: null,
          });
        if (url.includes('/api/insights')) return jsonResponse({ counts: {}, items: {} });
        return jsonResponse({ items: [], total: 0, page: 1, limit: 5 });
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    expect(
      await screen.findByText('Data bersih — tidak ada temuan kualitas data.'),
    ).toBeInTheDocument();
  });
});
