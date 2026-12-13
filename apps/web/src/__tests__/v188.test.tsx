import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import WorkDetail from '../pages/WorkDetail';
import CharacterDetail from '../pages/CharacterDetail';
import type { DashboardStats } from '@pfl/shared';
import type { Work, WorksPage } from '../lib/works';
import type { Character } from '../lib/knowledge';

// v1.8.8 web — Dasbor dua kolom, Rating sejajar Terkait di
// WorkDetail (tanpa "Rating progress"), galeri karakter dari
// endpoint detail (tabel character_gallery_images).

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------
// Dasbor dua kolom
// ---------------------------------------------------------------------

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

function dashWork(id: string, title: string, mediaType: Work['mediaType']): Work {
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
  };
}

function dashProgress(id: string, workId: string, status: string, updatedAt: string) {
  return { id, workId, status, currentChapter: null, currentEpisode: null, updatedAt };
}

function stubDashboardFetch(worksPage: WorksPage, progressItems: unknown[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return jsonResponse({});
      if (url.includes('/api/dashboard')) return jsonResponse(dashboardStats);
      if (url.includes('/api/progress'))
        return jsonResponse({
          items: progressItems,
          total: progressItems.length,
          page: 1,
          limit: 12,
          totalPages: 1,
        });
      if (url.includes('/api/works')) return jsonResponse(worksPage);
      if (url.includes('/api/insights')) return jsonResponse({ counts: {}, items: {} });
      return jsonResponse({ items: [], total: 0, page: 1, limit: 5 });
    }),
  );
}

describe('Dashboard dua kolom (v1.8.8)', () => {
  it('Lanjut + Sedang berdampingan dalam satu grid lg:grid-cols-2, urutan DOM tetap', async () => {
    const worksPage: WorksPage = {
      items: [
        dashWork('work-a', 'Alpha Novel', 'novel'),
        dashWork('work-b', 'Beta Manhwa', 'manhwa'),
        dashWork('work-c', 'Gamma Manga', 'manga'),
      ],
      total: 3,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    stubDashboardFetch(worksPage, [
      dashProgress('prog-a', 'work-a', 'reading', '2026-12-13T00:00:00.000Z'),
      dashProgress('prog-b', 'work-b', 'reading', '2026-12-12T00:00:00.000Z'),
      dashProgress('prog-c', 'work-c', 'reading', '2026-12-11T00:00:00.000Z'),
    ]);
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Lanjut Baca/Tonton' })).toBeInTheDocument();
    const lanjut = screen.getByRole('region', { name: 'Lanjut Baca/Tonton' });
    const sedang = screen.getByRole('region', { name: 'Sedang Dibaca/Ditonton' });
    // Satu pembungkus grid dua kolom (bukan dua seksi bertumpuk).
    expect(lanjut.parentElement).toBe(sedang.parentElement);
    expect(lanjut.parentElement?.className).toContain('lg:grid-cols-2');
    // Urutan DOM tetap: Lanjut dulu, Sedang sesudahnya.
    expect(lanjut.compareDocumentPosition(sedang) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Logika slice tidak berubah: seksi 1 tetap maks 2.
    expect(within(lanjut).getByText('Alpha Novel')).toBeInTheDocument();
    expect(within(lanjut).getByText('Beta Manhwa')).toBeInTheDocument();
    expect(within(lanjut).queryByText('Gamma Manga')).not.toBeInTheDocument();
    expect(within(sedang).getByText('Gamma Manga')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------
// WorkDetail: Rating sejajar Terkait, tanpa "Rating progress"
// ---------------------------------------------------------------------

function stubWorkDetailFetch(work: Work) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.includes('/progress/work/')) {
        return Promise.resolve({
          ok: false,
          status: 404,
          json: () => Promise.resolve({ error: { message: 'not found' } }),
        });
      }
      if (url.includes('/works/work-1/cast')) return jsonResponse({ items: [] });
      if (url.includes('/works/work-1/characters')) return jsonResponse([]);
      if (url.includes('/works/work-1')) return jsonResponse(work);
      if (url.includes('/api/characters')) {
        return jsonResponse({
          items: [{ id: 'char-1', name: 'Fan Changyu', detailImportant: 1 }],
          total: 1,
          page: 1,
          limit: 10,
        });
      }
      return jsonResponse({ items: [], total: 0, page: 1, limit: 50 });
    }),
  );
}

function renderWorkDetail(props: {
  renderRatingsSection?: (workId: string, editable: boolean) => React.ReactNode;
}) {
  render(
    <QueryClientProvider client={createClient()}>
      <MemoryRouter initialEntries={['/library/work-1']}>
        <Routes>
          <Route
            path="/library/:id"
            element={<WorkDetail renderRatingsSection={props.renderRatingsSection} />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const testWork: Work = {
  id: 'work-1',
  title: 'Pursuit of Jade',
  description: 'Sinopsis Pursuit of Jade.',
  mediaType: 'drama',
  status: 'completed',
  releaseYear: 2026,
  author: 'Tuanzi Laixi',
  artist: '',
  studio: '',
  publisher: 'Tencent Video & iQIYI',
  totalEpisode: 40,
  totalSeason: 1,
};

describe('WorkDetail Rating + Terkait (v1.8.8)', () => {
  it('privat: Rating di kiri, Terkait di kanan dalam satu grid; "Rating progress" hilang', async () => {
    stubWorkDetailFetch(testWork);
    renderWorkDetail({
      renderRatingsSection: () => (
        <div>
          <h2>Rating</h2>
          <p>rating tes</p>
        </div>
      ),
    });
    await screen.findByText('Sinopsis Pursuit of Jade.');
    // Kartu Pribadi tidak lagi menampilkan "Rating progress".
    expect(screen.queryByText(/Rating progress/)).toBeNull();
    const ratingHeading = screen.getByRole('heading', { name: 'Rating' });
    const terkaitHeading = screen.getByRole('heading', { name: 'Terkait' });
    expect(ratingHeading).toBeInTheDocument();
    expect(terkaitHeading).toBeInTheDocument();
    // Rating dulu (kiri), Terkait sesudahnya (kanan), satu grid.
    expect(
      ratingHeading.compareDocumentPosition(terkaitHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const grid = ratingHeading.closest('div[class*="lg:grid-cols-2"]');
    expect(grid).not.toBeNull();
    expect(grid?.contains(terkaitHeading)).toBe(true);
    // Terkait tetap menampilkan karakternya.
    expect(screen.getByText('Fan Changyu')).toBeInTheDocument();
  });

  it('publik (tanpa renderRatingsSection): Terkait full-width, tanpa Rating', async () => {
    stubWorkDetailFetch(testWork);
    renderWorkDetail({});
    await screen.findByText('Sinopsis Pursuit of Jade.');
    expect(screen.queryByRole('heading', { name: 'Rating' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Terkait' })).toBeInTheDocument();
    expect(screen.queryByText(/Rating progress/)).toBeNull();
  });
});

// ---------------------------------------------------------------------
// CharacterDetail: galeri dari endpoint detail
// ---------------------------------------------------------------------

describe('CharacterDetail galeri (v1.8.8)', () => {
  it('foto galeri dari detail tampil setelah portrait utama, pakai /api/portraits/', async () => {
    const character: Character = {
      id: 'changyu',
      workId: 'poj',
      name: 'Fan Changyu',
      portraitPath: 'portraits/changyu-main.jpg',
      description: 'Jenderal wanita.',
      personality: 'Berani.',
      relationships: [],
      appearances: [],
      gallery: [
        {
          id: 'g1',
          imagePath: 'portraits/changyu-kuda.jpg',
          sourceUrl: 'https://news.mydramalist.com/article/x',
          caption: 'Changyu di atas kuda',
          sortOrder: 0,
        },
        {
          id: 'g2',
          imagePath: 'portraits/changyu-salju.jpg',
          sourceUrl: 'https://news.mydramalist.com/article/x',
          caption: 'Changyu di tengah salju',
          sortOrder: 1,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/characters/changyu')) return jsonResponse(character);
        return jsonResponse({ items: [], total: 0, page: 1, limit: 100 });
      }),
    );
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter initialEntries={['/characters/changyu']}>
          <Routes>
            <Route path="/characters/:id" element={<CharacterDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByAltText('Potret Fan Changyu');
    // 1 portrait utama + 2 foto galeri.
    expect(screen.getByRole('heading', { name: /Galeri \(3\)/ })).toBeInTheDocument();
    expect(await screen.findByText('Changyu di atas kuda')).toBeInTheDocument();
    expect(await screen.findByText('Changyu di tengah salju')).toBeInTheDocument();
    const galleryImg = screen.getByAltText('Changyu di atas kuda');
    expect(galleryImg.getAttribute('src')).toBe('/api/portraits/changyu-kuda.jpg');
  });
});
