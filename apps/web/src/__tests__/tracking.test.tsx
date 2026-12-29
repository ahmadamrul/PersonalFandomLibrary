import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import NoteDetail from '../pages/NoteDetail';
import ProgressForm from '../pages/ProgressForm';
import Search from '../pages/Search';
import ListSaya from '../pages/ListSaya';
import type { ListPage } from '../lib/knowledge';
import type { Progress, Note, ProgressStats, SearchResponse } from '../lib/tracking';
import type { WorksPage } from '../lib/works';
import type { DashboardStats } from '@pfl/shared';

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

const worksPage: WorksPage = {
  items: [
    {
      id: 'legendary-hero-academy-honors-student',
      title: 'Legendary Hero',
      description: 'Novel tentang Leo.',
      mediaType: 'novel',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
    {
      id: 'overgeared',
      title: 'Overgeared',
      description: 'Novel tentang Grid.',
      mediaType: 'novel',
      status: 'completed',
      author: 'Park Saenal',
      artist: '',
      studio: '',
      publisher: '',
    },
  ],
  total: 2,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const progressPage: ListPage<Progress> = {
  items: [
    {
      id: 'prog-1',
      workId: 'legendary-hero-academy-honors-student',
      status: 'reading',
      currentChapter: 1302,
      currentEpisode: null,
      rating: 90,
      notes: 'Chapter terbaru terverifikasi.',
    },
    {
      id: 'prog-2',
      workId: 'overgeared',
      status: 'completed',
      currentChapter: 2059,
      currentEpisode: null,
      rating: 95,
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

function jsonResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

describe('List Saya (menyerap Tracker, v1.8.0)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan daftar progress dari API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/works')) return jsonResponse(worksPage);
        if (url.includes('/api/progress')) return jsonResponse(progressPage);
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/list" element={<ListSaya />} />
      </Routes>,
      ['/list'],
    );

    expect(await screen.findByText('Legendary Hero')).toBeInTheDocument();
    expect(screen.getByText('Overgeared')).toBeInTheDocument();
    // Dikelompokkan per status progress.
    expect(screen.getByRole('heading', { name: /Lagi Dibaca/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Selesai/ })).toBeInTheDocument();
    expect(screen.getByText(/Chapter 1302/)).toBeInTheDocument();
    expect(screen.getByText(/Chapter 2059/)).toBeInTheDocument();
  });

  it('tombol +1 mengirim PATCH chapter +1', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/api/works')) return jsonResponse(worksPage);
      if (url.includes('/api/progress/prog-1') && init?.method === 'PATCH') {
        return jsonResponse({ ...progressPage.items[0], currentChapter: 1303 });
      }
      if (url.includes('/api/progress')) return jsonResponse(progressPage);
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/list" element={<ListSaya />} />
      </Routes>,
      ['/list'],
    );

    await screen.findByText('Legendary Hero');
    fireEvent.click(
      screen.getByRole('button', { name: 'Tambah progress Legendary Hero +1' }),
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/progress/prog-1'),
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ currentChapter: 1303 }),
        }),
      );
    });
  });
});

describe('ProgressForm', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('form update mengirim PATCH dengan chapter baru', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/api/works')) return jsonResponse(worksPage);
      if (url.includes('/api/progress/prog-1') && init?.method === 'PATCH') {
        return jsonResponse({ ...progressPage.items[0], currentChapter: 1310 });
      }
      if (url.includes('/api/progress/prog-1')) return jsonResponse(progressPage.items[0]);
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/tracker/:id/edit" element={<ProgressForm />} />
      </Routes>,
      ['/tracker/prog-1/edit'],
    );

    const chapterInput = await screen.findByLabelText('Chapter saat ini');
    fireEvent.change(chapterInput, { target: { value: '1310' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/progress/prog-1'),
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"currentChapter":1310'),
        }),
      );
    });
  });
});

describe('NoteDetail', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('merender isi markdown catatan', async () => {
    const note: Note = {
      id: 'note-1',
      entityType: 'work',
      entityId: 'legendary-hero-academy-honors-student',
      title: 'Catatan Leo',
      bodyMarkdown: '# Istri Leo\n\nPacar confirmed **2** — Lysinas dan Luna.',
      tags: ['lore'],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/works')) return jsonResponse(worksPage);
        if (url.includes('/api/notes/note-1')) return jsonResponse(note);
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/notes/:id" element={<NoteDetail />} />
      </Routes>,
      ['/notes/note-1'],
    );

    expect(await screen.findByText('Catatan Leo')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Istri Leo' })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/Lysinas dan Luna\./)).toBeInTheDocument();
  });
});

describe('Search', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengelompokkan hasil per tipe entitas', async () => {
    const searchResponse: SearchResponse = {
      results: [
        {
          entityType: 'work',
          id: 'w-1',
          title: 'Legendary Hero',
          snippet: 'Novel tentang Leo.',
          rank: 1,
        },
        {
          entityType: 'note',
          id: 'n-1',
          title: 'Catatan Leo',
          snippet: 'Pacar confirmed 2.',
          rank: 2,
        },
        {
          entityType: 'work',
          id: 'w-2',
          title: 'Leo si Pahlawan',
          snippet: 'Judul lain.',
          rank: 3,
        },
        {
          entityType: 'theory',
          id: 't-1',
          title: 'Teori Leo',
          snippet: 'Leo adalah Kyle.',
          rank: 4,
        },
      ],
      total: 4,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/search')) return jsonResponse(searchResponse);
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/search" element={<Search />} />
      </Routes>,
      ['/search?q=leo'],
    );

    expect(await screen.findByText('Legendary Hero')).toBeInTheDocument();
    // Heading kelompok per tipe, dengan jumlah hasil.
    expect(screen.getByRole('heading', { name: /Karya \(2\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Notes \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Teori \(1\)/ })).toBeInTheDocument();
    expect(screen.getByText('Catatan Leo')).toBeInTheDocument();
    expect(screen.getByText('Teori Leo')).toBeInTheDocument();
  });
});

describe('Dashboard progress stats', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('dasbor redesain: ringkasan status ringkas, tanpa kartu Pelacakan besar', async () => {
    const dashboardStats: DashboardStats = {
      works: 2,
      characters: 0,
      wikiPages: 11,
      universes: 0,
      events: 0,
      notes: 1,
      discussions: 0,
      theories: 0,
      inProgress: 1,
      completed: 1,
      recentlyAdded: [],
    };
    const works = [
      { id: 'w1', title: 'Alpha', mediaType: 'novel', status: 'reading', rating: 90 },
      { id: 'w2', title: 'Beta', mediaType: 'drama', status: 'completed', rating: null },
    ];
    const progresses = [
      { id: 'p1', workId: 'w1', status: 'reading', currentChapter: 10 },
      { id: 'p2', workId: 'w1', status: 'reading', currentChapter: 3 },
      { id: 'p3', workId: 'w2', status: 'completed', currentEpisode: 16 },
      { id: 'p4', workId: 'w2', status: 'planned' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/dashboard')) return jsonResponse(dashboardStats);
        if (url.includes('/api/works'))
          return jsonResponse({ items: works, total: works.length, page: 1, limit: 100, totalPages: 1 });
        if (url.includes('/api/progress'))
          return jsonResponse({
            items: progresses,
            total: progresses.length,
            page: 1,
            limit: 100,
            totalPages: 1,
          });
        return jsonResponse({ items: [], total: 0, page: 1, limit: 5 });
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ['/'],
    );

    expect(await screen.findByRole('heading', { name: 'Lanjut Baca/Tonton' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lagi Dibaca: 2' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Selesai: 1' })).toBeInTheDocument();
    expect(screen.queryByText('Pelacakan')).not.toBeInTheDocument();
    expect(screen.queryByText('Dilacak')).not.toBeInTheDocument();
    expect(screen.getByText(/Karya 2 · Wiki 11/)).toBeInTheDocument();
  });
});

describe('workProgressPercent', () => {
  it('21 dari total 100 → 21%', async () => {
    const { workProgressPercent, searchResultLink } = await import('../lib/tracking');
    expect(workProgressPercent({ currentChapter: 21 }, { totalChapter: 100 })).toBe(21);
    expect(workProgressPercent({ currentEpisode: 5 }, { totalEpisode: 12 })).toBe(42);
    // Chapter diprioritaskan; episode dipakai bila chapter tak punya total.
    expect(
      workProgressPercent({ currentChapter: 10, currentEpisode: 5 }, { totalEpisode: 10 }),
    ).toBe(50);
    // Posisi melebihi total dibatasi 100%.
    expect(workProgressPercent({ currentChapter: 150 }, { totalChapter: 100 })).toBe(100);
  });

  it('tanpa total → null; total 0 → null (tidak bagi-nol)', async () => {
    const { workProgressPercent } = await import('../lib/tracking');
    expect(workProgressPercent({ currentChapter: 21 }, {})).toBeNull();
    expect(workProgressPercent({ currentChapter: 21 }, { totalChapter: 0 })).toBeNull();
    expect(workProgressPercent({ currentChapter: 21 }, { totalChapter: null })).toBeNull();
    expect(workProgressPercent({}, { totalChapter: 100 })).toBeNull();
  });

  it('searchResultLink event mengembalikan /events/:id', async () => {
    const { searchResultLink } = await import('../lib/tracking');
    expect(searchResultLink({ entityType: 'event', id: 'ev-1', title: 'Duel' })).toBe(
      '/events/ev-1',
    );
  });

  it('searchResultLink location/organization mengembalikan rute detailnya', async () => {
    const { searchResultLink } = await import('../lib/tracking');
    expect(searchResultLink({ entityType: 'location', id: 'loc-1', title: 'Kota A' })).toBe(
      '/locations/loc-1',
    );
    expect(
      searchResultLink({ entityType: 'organization', id: 'org-1', title: 'Sekolah B' }),
    ).toBe('/organizations/org-1');
  });
});

describe('List Saya — % progress', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan % bila total karya tersedia', async () => {
    const worksWithTotals: WorksPage = {
      ...worksPage,
      items: worksPage.items.map((work) =>
        work.id === 'legendary-hero-academy-honors-student' ? { ...work, totalChapter: 100 } : work,
      ),
    };
    const progressWithChapter: ListPage<Progress> = {
      items: [
        {
          id: 'prog-1',
          workId: 'legendary-hero-academy-honors-student',
          status: 'reading',
          currentChapter: 21,
          currentEpisode: null,
          rating: 90,
        },
      ],
      total: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/works')) return jsonResponse(worksWithTotals);
        if (url.includes('/api/progress')) return jsonResponse(progressWithChapter);
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/list" element={<ListSaya />} />
      </Routes>,
      ['/list'],
    );

    expect(await screen.findByText('Legendary Hero')).toBeInTheDocument();
    expect(screen.getByText(/Chapter 21\/100 · 21%/)).toBeInTheDocument();
  });
});
