import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import WorkDetail, { parseWorkDetailTab } from '../pages/WorkDetail';
import { WORK_DETAIL_CONTENT_GRID_CLASS } from '../lib/workDetailLayout';
import {
  groupCharactersByRole,
  resolveCharacterCardImage,
  roleGroupLabel,
} from '../components/WorkWikiTab';
import type { ListPage, WikiPage } from '../lib/knowledge';
import type { Work, WorkCharacter } from '../lib/works';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWorkDetail(initialEntries: string[]) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/library/:id" element={<WorkDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const overgearedWork: Work = {
  id: 'overgeared',
  title: 'Overgeared',
  description: 'Grid, pemain Satisfy yang jadi blacksmith legendaris.',
  mediaType: 'novel',
  status: 'completed',
  author: 'Park Saenal',
  artist: '',
  studio: 'Redice Studio',
  publisher: '',
  rating: 90,
  genres: ['Fantasy'],
  tags: [],
};

const firstFrostWork: Work = {
  id: 'the-first-frost',
  title: 'The First Frost',
  description: 'Wen Yifan dan Sang Yan bertemu lagi setelah bertahun-tahun.',
  mediaType: 'drama',
  status: 'completed',
  author: '',
  artist: '',
  studio: '',
  publisher: '',
  genres: [],
  tags: [],
};

const overgearedCharacters: WorkCharacter[] = [
  {
    id: 'app-1',
    characterId: 'grid',
    name: 'Grid',
    portraitPath: null,
    role: 'main',
    firstAppearance: 'Ch. 1',
  },
  {
    id: 'app-2',
    characterId: 'irene',
    name: 'Irene',
    portraitPath: null,
    role: 'supporting',
  },
  {
    id: 'app-3',
    characterId: 'jishuka',
    name: 'Jishuka',
    portraitPath: null,
    role: 'supporting',
  },
];

const firstFrostCharacters: WorkCharacter[] = [
  {
    id: 'app-4',
    characterId: 'wen-yifan',
    name: 'Wen Yifan',
    portraitPath: null,
    role: 'main',
  },
  {
    id: 'app-5',
    characterId: 'sang-yan',
    name: 'Sang Yan',
    portraitPath: null,
    role: 'main',
  },
];

const wikiPages: ListPage<WikiPage> = {
  items: [
    {
      id: 'wiki-1',
      workId: 'overgeared',
      title: 'Grid dan Pagma',
      contentMarkdown: 'Rahasia besar Grid sebagai pewaris Pagma.',
      spoilerLevel: 'major',
      sourceVerification: 'canon',
    },
  ],
  total: 1,
  page: 1,
  limit: 5,
};

const emptyPage = { items: [], total: 0, page: 1, limit: 5 };

function mockFetch() {
  return vi.fn((url: string) => {
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    if (url.includes('/api/works/overgeared/characters')) {
      return Promise.resolve(body(overgearedCharacters));
    }
    if (url.includes('/api/works/the-first-frost/characters')) {
      return Promise.resolve(body(firstFrostCharacters));
    }
    if (url.includes('/api/works/overgeared')) {
      return Promise.resolve(body(overgearedWork));
    }
    if (url.includes('/api/works/the-first-frost')) {
      return Promise.resolve(body(firstFrostWork));
    }
    if (url.includes('/api/wiki')) return Promise.resolve(body(wikiPages));
    if (url.includes('/api/characters')) {
      return Promise.resolve(body(emptyPage));
    }
    if (url.includes('/api/progress')) {
      return Promise.resolve(
        body({ error: { code: 'NOT_FOUND', message: 'not found' } }, false, 404),
      );
    }
    return Promise.resolve(body(emptyPage));
  });
}

describe('groupCharactersByRole', () => {
  it('mengelompokkan main/supporting/npc dan membuang grup kosong', () => {
    const groups = groupCharactersByRole([
      ...overgearedCharacters,
      {
        id: 'app-9',
        characterId: 'npc-1',
        name: 'Pedagang',
        portraitPath: null,
        role: 'npc',
      },
      // Role tak dikenal / null dibaca sebagai supporting.
      {
        id: 'app-10',
        characterId: 'mystery',
        name: 'Misterius',
        portraitPath: null,
        role: 'cameo' as WorkCharacter['role'],
      },
    ]);
    expect(groups.map((group) => group.role)).toEqual(['main', 'supporting', 'npc']);
    expect(groups.find((group) => group.role === 'supporting')?.items.map((c) => c.name)).toEqual([
      'Irene',
      'Jishuka',
      'Misterius',
    ]);
  });

  it('label grup drama memakai istilah cast', () => {
    expect(roleGroupLabel('main', true)).toBe('Pemeran Utama');
    expect(roleGroupLabel('supporting', true)).toBe('Pemeran Pendukung');
    expect(roleGroupLabel('main', false)).toBe('Karakter Utama');
  });

  it('foto kartu: still galeri dulu, lalu portrait, lalu null (inisial)', () => {
    const base: WorkCharacter = {
      id: 'app-x',
      characterId: 'grid',
      name: 'Grid',
      portraitPath: 'portraits/grid-head.jpg',
      role: 'main',
    };
    expect(
      resolveCharacterCardImage({ ...base, firstGalleryImagePath: 'portraits/grid-still.jpg' }),
    ).toBe('/api/portraits/grid-still.jpg');
    expect(resolveCharacterCardImage({ ...base, firstGalleryImagePath: null })).toBe(
      '/api/portraits/grid-head.jpg',
    );
    expect(
      resolveCharacterCardImage({ ...base, portraitPath: null, firstGalleryImagePath: null }),
    ).toBeNull();
    expect(resolveCharacterCardImage({ ...base, portraitPath: undefined })).toBeNull();
  });
});

describe('WorkDetail — tab Wiki', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan infobox, sinopsis, dan grid karakter per role dengan link ke detail karakter', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWorkDetail(['/library/overgeared']);

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));

    // Infobox + sinopsis.
    expect(await screen.findByText('Park Saenal')).toBeInTheDocument();
    expect(
      screen.getByText('Grid, pemain Satisfy yang jadi blacksmith legendaris.'),
    ).toBeInTheDocument();

    // Grup karakter dari API, bukan hardcode.
    expect(await screen.findByText('Karakter Utama (1)')).toBeInTheDocument();
    expect(screen.getByText('Karakter Pendukung (2)')).toBeInTheDocument();
    expect(screen.queryByText(/NPC/)).not.toBeInTheDocument();

    const gridLink = screen.getByRole('link', { name: /Grid Utama/ });
    expect(gridLink).toHaveAttribute('href', '/characters/grid');
    expect(screen.getByRole('link', { name: /Irene/ })).toHaveAttribute(
      'href',
      '/characters/irene',
    );
  });

  it('tab Ringkasan dan Wiki memakai wrapper grid yang sama (lebar konten tidak bergeser)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    const { container } = renderWorkDetail(['/library/overgeared']);

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();

    // Ringkasan: wrapper grid dari konstanta bersama.
    const gridInOverview = container.querySelector('[class*="240px"]');
    expect(gridInOverview).not.toBeNull();
    expect(gridInOverview?.getAttribute('class')).toContain(WORK_DETAIL_CONTENT_GRID_CLASS);

    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));
    await screen.findByText('Karakter Utama (1)');

    // Wiki: wrapper grid yang sama persis — bukan layout 280px/lg yang lama.
    const gridInWiki = container.querySelector('[class*="240px"]');
    expect(gridInWiki).not.toBeNull();
    expect(gridInWiki?.getAttribute('class')).toContain(WORK_DETAIL_CONTENT_GRID_CLASS);
    expect(container.querySelector('[class*="280px"]')).toBeNull();
  });

  it('konten wiki bertanda spoiler major tetap collapsed sampai dibuka', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWorkDetail(['/library/overgeared']);

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));

    await screen.findByText('Karakter Utama (1)');
    expect(screen.queryByText('Rahasia besar Grid sebagai pewaris Pagma.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan spoiler' }));
    await waitFor(() =>
      expect(screen.getByText('Rahasia besar Grid sebagai pewaris Pagma.')).toBeInTheDocument(),
    );
  });

  it('drama memakai label Pemeran dan Pemeran Utama', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWorkDetail(['/library/the-first-frost']);

    expect(await screen.findByText('The First Frost')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));

    expect(await screen.findByText('Pemeran')).toBeInTheDocument();
    expect(await screen.findByText('Pemeran Utama (2)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Wen Yifan/ })).toHaveAttribute(
      'href',
      '/characters/wen-yifan',
    );
  });

  it('kartu karakter memakai still bila ada, portrait bila tidak, inisial bila keduanya tidak ada', async () => {
    const charactersWithStills: WorkCharacter[] = [
      {
        id: 'app-11',
        characterId: 'grid',
        name: 'Grid',
        portraitPath: 'portraits/grid-head.jpg',
        firstGalleryImagePath: 'portraits/grid-still.jpg',
        role: 'main',
        firstAppearance: 'Ch. 1',
      },
      {
        id: 'app-12',
        characterId: 'irene',
        name: 'Irene',
        portraitPath: 'portraits/irene-head.jpg',
        firstGalleryImagePath: null,
        role: 'supporting',
      },
      {
        id: 'app-13',
        characterId: 'jishuka',
        name: 'Jishuka',
        portraitPath: null,
        firstGalleryImagePath: null,
        role: 'supporting',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const body = (data: unknown) => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(data),
        });
        if (url.includes('/api/works/overgeared/characters')) {
          return Promise.resolve(body(charactersWithStills));
        }
        if (url.includes('/api/works/overgeared')) {
          return Promise.resolve(body(overgearedWork));
        }
        if (url.includes('/api/wiki')) return Promise.resolve(body(wikiPages));
        if (url.includes('/api/characters')) return Promise.resolve(body(emptyPage));
        if (url.includes('/api/progress')) {
          return Promise.resolve({
            ok: false,
            status: 404,
            json: () => Promise.resolve({ error: { code: 'NOT_FOUND', message: 'not found' } }),
          });
        }
        return Promise.resolve(body(emptyPage));
      }),
    );
    renderWorkDetail(['/library/overgeared']);

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));
    await screen.findByText('Karakter Utama (1)');

    // Still menang atas portrait.
    expect(screen.getByRole('img', { name: 'Grid' })).toHaveAttribute(
      'src',
      '/api/portraits/grid-still.jpg',
    );
    // Tanpa still: portrait.
    expect(screen.getByRole('img', { name: 'Irene' })).toHaveAttribute(
      'src',
      '/api/portraits/irene-head.jpg',
    );
    // Tanpa keduanya: inisial, bukan img.
    expect(screen.queryByRole('img', { name: 'Jishuka' })).not.toBeInTheDocument();
    expect(screen.getByText('J')).toBeInTheDocument();
  });
});

describe('WorkDetail — tab aktif tersimpan di URL (v1.8.17)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('parseWorkDetailTab: hanya ?tab=wiki yang diakui', () => {
    expect(parseWorkDetailTab('wiki')).toBe('wiki');
    expect(parseWorkDetailTab(null)).toBe('overview');
    expect(parseWorkDetailTab('overview')).toBe('overview');
    expect(parseWorkDetailTab('ngawur')).toBe('overview');
    expect(parseWorkDetailTab('WIKI')).toBe('overview');
  });

  it('?tab=wiki membuka tab Wiki langsung; tanpa param / param tidak valid membuka Ringkasan', async () => {
    vi.stubGlobal('fetch', mockFetch());
    const first = renderWorkDetail(['/library/overgeared?tab=wiki']);
    // Tab Wiki langsung tampil tanpa klik (judul karya muncul dua
    // kali di tab ini — header + infobox — jadi tunggu konten Wiki).
    expect(await screen.findByText('Karakter Utama (1)')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Wiki' })).toHaveAttribute('aria-selected', 'true');
    first.unmount();

    renderWorkDetail(['/library/overgeared?tab=ngawur']);
    expect(await screen.findByRole('tab', { name: 'Ringkasan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByText('Karakter Utama (1)')).not.toBeInTheDocument();
  });

  it('klik tab menulis ?tab= ke URL (replace), jadi back browser kembali ke tab asal', async () => {
    vi.stubGlobal('fetch', mockFetch());
    let currentUrl = '';
    function LocationProbe() {
      const location = useLocation();
      currentUrl = `${location.pathname}${location.search}`;
      return null;
    }
    const client = createClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library/overgeared']}>
          <LocationProbe />
          <Routes>
            <Route path="/library/:id" element={<WorkDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    expect(currentUrl).toBe('/library/overgeared');

    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));
    await screen.findByText('Karakter Utama (1)');
    expect(currentUrl).toBe('/library/overgeared?tab=wiki');

    fireEvent.click(screen.getByRole('tab', { name: 'Ringkasan' }));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Ringkasan' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(currentUrl).toBe('/library/overgeared');
  });
});
