import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import EventDetail from '../pages/EventDetail';
import Timeline from '../pages/Timeline';
import { graphNodePath, type GraphNode } from '../lib/graph';
import { searchResultLink, type SearchResult } from '../lib/tracking';
import type { ListPage, StoryEvent } from '../lib/knowledge';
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

const worksPage: WorksPage = {
  items: [
    {
      id: 'overgeared',
      title: 'Overgeared',
      description: 'Dunia game Satisfy.',
      mediaType: 'manhwa',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
  ],
  total: 1,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const duelEvent: StoryEvent = {
  id: 'duel-grid-kraugel',
  universeId: 'satisfy-universe',
  workId: 'overgeared',
  title: 'Duel Grid vs Kraugel',
  description: 'Duel sengit memperebutkan gelar terkuat.',
  dateText: 'Tahun 5, musim panas',
  sortOrder: 3,
  importance: 'high',
  universeName: 'Satisfy',
  workTitle: 'Overgeared',
  spoilerLevel: 'none',
  participants: [
    { id: 'p-1', characterId: 'grid', characterName: 'Grid', role: 'peserta' },
    { id: 'p-2', characterId: 'kraugel', characterName: 'Kraugel', role: 'peserta' },
  ],
};

const eventsPage: ListPage<StoryEvent> = {
  items: [duelEvent],
  total: 1,
  page: 1,
  limit: 20,
  totalPages: 1,
};

const emptyPage: ListPage<StoryEvent> = {
  items: [],
  total: 0,
  page: 1,
  limit: 100,
  totalPages: 1,
};

function mockFetch() {
  return vi.fn((url: string) => {
    const body = (data: unknown) => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data),
    });
    const notFound = () => ({
      ok: false,
      status: 404,
      json: () =>
        Promise.resolve({
          error: { code: 'NOT_FOUND', message: 'not found' },
        }),
    });
    if (url.includes('/api/works')) return Promise.resolve(body(worksPage));
    if (url.startsWith('/api/events/')) {
      return url === '/api/events/duel-grid-kraugel'
        ? Promise.resolve(body(duelEvent))
        : Promise.resolve(notFound());
    }
    if (url.includes('/api/events')) return Promise.resolve(body(eventsPage));
    if (url.includes('/api/universes')) return Promise.resolve(body(emptyPage));
    return Promise.resolve(body({}));
  });
}

describe('EventDetail', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan data event + peserta dan tombol kembali', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/events/:id" element={<EventDetail />} />
      </Routes>,
      ['/events/duel-grid-kraugel'],
    );

    expect(await screen.findByText('Duel Grid vs Kraugel')).toBeInTheDocument();
    expect(screen.getByText('Duel sengit memperebutkan gelar terkuat.')).toBeInTheDocument();
    expect(screen.getByText(/Tahun 5, musim panas/)).toBeInTheDocument();
    const gridLink = screen.getByRole('link', { name: /^Grid/ });
    expect(gridLink.getAttribute('href')).toBe('/characters/grid');
    const kraugelLink = screen.getByRole('link', { name: /^Kraugel/ });
    expect(kraugelLink.getAttribute('href')).toBe('/characters/kraugel');
    const workLink = screen.getByRole('link', { name: 'Overgeared' });
    expect(workLink.getAttribute('href')).toBe('/library/overgeared');
    const universeLink = screen.getByRole('link', { name: 'Satisfy' });
    expect(universeLink.getAttribute('href')).toBe('/universes/satisfy-universe');
    // v1.8.11: tautan "Semua Peristiwa" diganti tombol Kembali bersama
    // (navigate(-1) bila ada history, fallback ke /timeline bila tidak).
    expect(screen.getByRole('button', { name: 'Kembali' })).toBeInTheDocument();
  });

  it('menampilkan EmptyState untuk event yang tidak ada', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/events/:id" element={<EventDetail />} />
      </Routes>,
      ['/events/tidak-ada'],
    );

    expect(await screen.findByText('Peristiwa tidak ditemukan')).toBeInTheDocument();
  });
});

describe('Timeline menautkan ke EventDetail', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('judul event adalah link ke /events/:id', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/timeline" element={<Timeline />} />
      </Routes>,
      ['/timeline'],
    );

    const titleLink = await screen.findByRole('link', {
      name: 'Duel Grid vs Kraugel',
    });
    expect(titleLink.getAttribute('href')).toBe('/events/duel-grid-kraugel');
  });
});

describe('graphNodePath dan searchResultLink untuk event', () => {
  it('graphNodePath event mengembalikan /events/:id', () => {
    const node = {
      id: 'duel-grid-kraugel',
      type: 'event',
      label: 'Duel Grid vs Kraugel',
    } as GraphNode;
    expect(graphNodePath(node)).toBe('/events/duel-grid-kraugel');
  });

  it('searchResultLink event mengembalikan /events/:id', () => {
    const result: SearchResult = {
      entityType: 'event',
      id: 'duel-grid-kraugel',
      title: 'Duel Grid vs Kraugel',
    };
    expect(searchResultLink(result)).toBe('/events/duel-grid-kraugel');
  });
});
