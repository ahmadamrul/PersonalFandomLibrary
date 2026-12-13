import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import type { DashboardStats } from '@pfl/shared';
import type { Work, WorksPage } from '../lib/works';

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
  works: 6,
  characters: 0,
  wikiPages: 0,
  universes: 0,
  events: 0,
  notes: 0,
  discussions: 0,
  theories: 0,
  inProgress: 4,
  completed: 0,
  recentlyAdded: [],
};

type FetchCall = { url: string; method?: string; body?: unknown };

function stubFetch(
  calls: FetchCall[],
  worksPage: WorksPage,
  progressPage: {
    items: unknown[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  },
) {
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
          totalChaptersRead: 0,
          totalEpisodesWatched: 0,
          ratedCount: 0,
          averageRating: null,
        });
      if (url.includes('/api/progress')) return jsonResponse(progressPage);
      if (url.includes('/api/works')) return jsonResponse(worksPage);
      if (url.includes('/api/insights')) return jsonResponse({ counts: {}, items: {} });
      return jsonResponse({ items: [], total: 0, page: 1, limit: 5 });
    }),
  );
}

function work(
  id: string,
  title: string,
  mediaType: Work['mediaType'],
  extra: Partial<Work> = {},
): Work {
  return {
    id,
    title,
    description: '',
    mediaType,
    status: 'reading',
    author: '',
    artist: '',
    studio: '',
    publisher: '',
    ...extra,
  };
}

function progress(
  id: string,
  workId: string,
  status: string,
  updatedAt: string,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    workId,
    status,
    currentChapter: null,
    currentEpisode: null,
    updatedAt,
    ...extra,
  };
}

describe('Dashboard v1.8.6 — Lanjut dipecah 2 + sisa', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('seksi 1 hanya 2 teratas, seksi 2 menampilkan 2 sisanya tanpa duplikat', async () => {
    const calls: FetchCall[] = [];
    const worksPage: WorksPage = {
      items: [
        work('work-a', 'Alpha Novel', 'novel'),
        work('work-b', 'Beta Manhwa', 'manhwa', { totalChapter: 100 }),
        work('work-c', 'Gamma Manga', 'manga', { totalChapter: 50 }),
        work('work-d', 'Delta Light Novel', 'light_novel'),
        work('work-e', 'Epsilon Rencana', 'novel'),
      ],
      total: 5,
      page: 1,
      limit: 100,
      totalPages: 1,
    };
    const progressPage = {
      items: [
        progress('prog-a', 'work-a', 'reading', '2026-12-13T00:00:00.000Z'),
        progress('prog-b', 'work-b', 'reading', '2026-12-12T00:00:00.000Z', {
          currentChapter: 10,
        }),
        progress('prog-c', 'work-c', 'reading', '2026-12-11T00:00:00.000Z', {
          currentChapter: 20,
        }),
        progress('prog-d', 'work-d', 'reading', '2026-12-10T00:00:00.000Z'),
        progress('prog-e', 'work-e', 'planned', '2026-12-09T00:00:00.000Z'),
      ],
      total: 5,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    stubFetch(calls, worksPage, progressPage);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    expect(await screen.findByRole('heading', { name: 'Lanjut Baca/Tonton' })).toBeInTheDocument();
    const lanjut = screen.getByRole('region', { name: 'Lanjut Baca/Tonton' });
    const sedang = screen.getByRole('region', { name: 'Sedang Dibaca/Ditonton' });

    // Seksi 1: hanya 2 teratas (update terbaru dulu).
    expect(within(lanjut).getByText('Alpha Novel')).toBeInTheDocument();
    expect(within(lanjut).getByText('Beta Manhwa')).toBeInTheDocument();
    expect(within(lanjut).queryByText('Gamma Manga')).not.toBeInTheDocument();
    expect(within(lanjut).queryByText('Delta Light Novel')).not.toBeInTheDocument();
    const lanjutOrder = within(lanjut)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '');
    expect(lanjutOrder.findIndex((t) => t.includes('Alpha Novel'))).toBeLessThan(
      lanjutOrder.findIndex((t) => t.includes('Beta Manhwa')),
    );

    // Seksi 2: 2 sisanya, tanpa duplikat dengan seksi 1.
    expect(within(sedang).getByText('Gamma Manga')).toBeInTheDocument();
    expect(within(sedang).getByText('Delta Light Novel')).toBeInTheDocument();
    expect(within(sedang).queryByText('Alpha Novel')).not.toBeInTheDocument();
    expect(within(sedang).queryByText('Beta Manhwa')).not.toBeInTheDocument();
    expect(within(sedang).getByRole('link', { name: 'List Saya →' })).toHaveAttribute(
      'href',
      '/list',
    );

    // Rencana tetap tampil di bawah karena seksi 2 menampilkan sisa.
    expect(screen.getByRole('heading', { name: 'Rencana Berikutnya' })).toBeInTheDocument();
    expect(screen.getByText('Epsilon Rencana')).toBeInTheDocument();
  });

  it('fallback: tanpa sisa, seksi ke-2 jadi Rencana dengan tombol Mulai; klik mengirim PATCH status', async () => {
    const calls: FetchCall[] = [];
    const worksPage: WorksPage = {
      items: [
        work('work-a', 'Alpha Novel', 'novel'),
        work('work-p1', 'Novel Rencana', 'novel'),
        work('work-p2', 'Drama Rencana', 'drama', { totalEpisode: 16 }),
      ],
      total: 3,
      page: 1,
      limit: 100,
      totalPages: 1,
    };
    const progressPage = {
      items: [
        progress('prog-a', 'work-a', 'reading', '2026-12-13T00:00:00.000Z'),
        progress('prog-p1', 'work-p1', 'planned', '2026-12-12T00:00:00.000Z'),
        progress('prog-p2', 'work-p2', 'planned', '2026-12-11T00:00:00.000Z'),
      ],
      total: 3,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    stubFetch(calls, worksPage, progressPage);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    expect(await screen.findByRole('heading', { name: 'Lanjut Baca/Tonton' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Sedang Dibaca/Ditonton' }),
    ).not.toBeInTheDocument();

    // Rencana hanya muncul sekali (sebagai fallback), bukan dua kali.
    expect(screen.getAllByRole('heading', { name: 'Rencana Berikutnya' })).toHaveLength(1);
    const rencana = screen.getByRole('region', { name: 'Rencana Berikutnya' });
    expect(within(rencana).getByText('Novel Rencana')).toBeInTheDocument();
    expect(within(rencana).getByText('Drama Rencana')).toBeInTheDocument();

    // Tombol mulai sesuai media: novel -> Baca, drama -> Tonton.
    const mulaiBaca = screen.getByRole('button', { name: 'Mulai Baca Novel Rencana' });
    const mulaiTonton = screen.getByRole('button', { name: 'Mulai Tonton Drama Rencana' });

    fireEvent.click(mulaiTonton);
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.includes('/api/progress/prog-p2') &&
            (c.body as { status?: string })?.status === 'watching',
        ),
      ).toBe(true),
    );

    fireEvent.click(mulaiBaca);
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.includes('/api/progress/prog-p1') &&
            (c.body as { status?: string })?.status === 'reading',
        ),
      ).toBe(true),
    );
  });

  it('tombol +1 di seksi 1 dan seksi 2 mengirim PATCH posisi +1', async () => {
    const calls: FetchCall[] = [];
    const worksPage: WorksPage = {
      items: [
        work('work-a', 'Alpha Novel', 'novel'),
        work('work-b', 'Beta Manhwa', 'manhwa', { totalChapter: 100 }),
        work('work-c', 'Gamma Manga', 'manga', { totalChapter: 50 }),
        work('work-d', 'Delta Light Novel', 'light_novel'),
      ],
      total: 4,
      page: 1,
      limit: 100,
      totalPages: 1,
    };
    const progressPage = {
      items: [
        progress('prog-a', 'work-a', 'reading', '2026-12-13T00:00:00.000Z'),
        progress('prog-b', 'work-b', 'reading', '2026-12-12T00:00:00.000Z', {
          currentChapter: 10,
        }),
        progress('prog-c', 'work-c', 'reading', '2026-12-11T00:00:00.000Z', {
          currentChapter: 20,
        }),
        progress('prog-d', 'work-d', 'reading', '2026-12-10T00:00:00.000Z'),
      ],
      total: 4,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    stubFetch(calls, worksPage, progressPage);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    expect(
      await screen.findByRole('heading', { name: 'Sedang Dibaca/Ditonton' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tambah progress Beta Manhwa +1' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.includes('/api/progress/prog-b') &&
            (c.body as { currentChapter?: number })?.currentChapter === 11,
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Tambah progress Gamma Manga +1' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.includes('/api/progress/prog-c') &&
            (c.body as { currentChapter?: number })?.currentChapter === 21,
        ),
      ).toBe(true),
    );
  });
});
