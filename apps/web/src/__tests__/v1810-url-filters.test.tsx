import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Characters from '../pages/Characters';
import CharacterDetail from '../pages/CharacterDetail';
import Persons from '../pages/Persons';
import PersonDetail from '../pages/PersonDetail';
import Wiki from '../pages/Wiki';
import WikiDetail from '../pages/WikiDetail';
import type { Character } from '../lib/knowledge';
import type { PersonDetail as PersonDetailData } from '../lib/cast';

// v1.8.10 — REGRESI bug laporan user 14 Des 2026: filter/tab halaman
// list TIDAK kembali setelah BACK browser. Halaman Karakter: klik
// toggle "Favorit" → list jadi 3 karakter, tapi URL tetap /characters;
// buka 1 karakter lalu BACK → filter reset ke "Semua (63)".
//
// Akar masalah: filter Karakter hanya hidup di state halaman, tidak
// ditulis ke URL — saat BACK, halaman me-mount ulang dari state awal.
// Perpustakaan tidak kena karena tab-nya sudah sinkron ke URL
// (?tab=drama). Perbaikan: SEMUA halaman list memakai hook bersama
// lib/urlFilters.ts — filter/tab ditulis ke query param (replace,
// seperti Library), URL jadi sumber kebenaran, BACK/FORWARD
// mengembalikan filter yang sama.
//
// Test ini memakai MemoryRouter beneran (bukan mock useSearchParams):
// klik filter → URL berubah, klik kartu → detail, navigate(-1) →
// filter di URL + di UI tetap terpilih dan fetch list membawa
// param filter yang sama.

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

function pageOf<T>(items: T[], total = items.length) {
  return { items, total, page: 1, limit: 12, totalPages: 1 };
}

const leoCharacter: Character = {
  id: 'leo-plove',
  workId: 'legendary-hero',
  name: 'Leo Plove',
  altNames: ['Kyle'],
  portraitPath: null,
  description: 'Pahlawan Awal yang bereinkarnasi jadi siswa akademi.',
  personality: 'Tenang dan kuat.',
  abilities: ['Pedang'],
  affiliations: ['Lumine'],
  firstAppearance: 'Ch. 1',
  detailImportant: 1,
  isFavorite: 0,
  role: 'main',
  relationships: [],
  appearances: [],
};

const gridCharacter: Character = {
  ...leoCharacter,
  id: 'grid',
  workId: 'overgeared',
  name: 'Grid',
  altNames: [],
  description: 'Pemain Satisfy yang jadi blacksmith legendaris.',
  personality: '',
  abilities: [],
  affiliations: [],
  firstAppearance: null,
  isFavorite: 1,
};

const tianPerson: PersonDetailData = {
  id: 'person-tian',
  name: 'Tian Xiwei',
  biography: null,
  profilePath: null,
  occupation: 'Aktris',
  nationality: 'Tiongkok',
  detailImportant: true,
  isFavorite: 1,
  credits: [],
};

const zhangPerson: PersonDetailData = {
  ...tianPerson,
  id: 'person-zhang',
  name: 'Zhang Linghe',
  occupation: 'Aktor',
  isFavorite: 1,
};

const wikiPages = [
  {
    id: 'wiki-1',
    workId: 'w-manhwa',
    title: 'Grid',
    contentMarkdown: 'Tipe: manhwa. Ringkasan Grid.',
    workCoverPath: null,
  },
  {
    id: 'wiki-2',
    workId: 'w-manhua',
    title: 'Yang Kai',
    contentMarkdown: 'Tipe: manhua. Ringkasan Yang Kai.',
    workCoverPath: null,
  },
];
const wikiMedia: Record<string, string> = { 'wiki-1': 'manhwa', 'wiki-2': 'manhua' };

function mockFetch() {
  const calls: string[] = [];
  const fetchMock = vi.fn((url: string) => {
    calls.push(url);
    const parsed = new URL(url, 'http://localhost');
    if (url.includes('/api/characters/')) {
      const id = url.includes('leo-plove') ? 'leo-plove' : 'grid';
      return jsonResponse(id === 'leo-plove' ? leoCharacter : gridCharacter);
    }
    if (url.includes('/api/characters')) {
      const favorite = parsed.searchParams.get('favorite') === 'true';
      const items = [leoCharacter, gridCharacter].filter(
        (character) => !favorite || character.isFavorite === 1,
      );
      return jsonResponse(pageOf(items));
    }
    if (url.includes('/api/persons/') && url.includes('/socials')) {
      return jsonResponse({ items: [] });
    }
    if (url.includes('/api/persons/')) {
      const id = url.includes('person-tian') ? 'person-tian' : 'person-zhang';
      return jsonResponse(id === 'person-tian' ? tianPerson : zhangPerson);
    }
    if (url.includes('/api/persons')) {
      const favorite = parsed.searchParams.get('favorite') === 'true';
      const occupation = parsed.searchParams.get('occupation') ?? '';
      const items = [tianPerson, zhangPerson].filter(
        (person) =>
          (!favorite || person.isFavorite === 1) &&
          (!occupation || person.occupation === occupation),
      );
      return jsonResponse(pageOf(items));
    }
    if (url.includes('/api/wiki/') && url.includes('/gallery')) {
      return jsonResponse({ work: null, items: [] });
    }
    if (url.includes('/api/wiki/')) {
      const id = url.includes('wiki-1') ? 'wiki-1' : 'wiki-2';
      return jsonResponse(wikiPages.find((page) => page.id === id));
    }
    if (url.includes('/api/wiki')) {
      const mediaType = parsed.searchParams.get('mediaType');
      const items = wikiPages.filter((page) => !mediaType || wikiMedia[page.id] === mediaType);
      return jsonResponse(pageOf(items));
    }
    if (url.includes('/api/works')) {
      return jsonResponse(
        pageOf([
          { id: 'legendary-hero', title: 'The Legendary Hero' },
          { id: 'overgeared', title: 'Overgeared' },
          { id: 'w-manhwa', title: 'Overgeared' },
          { id: 'w-manhua', title: 'Martial God Regressed' },
        ]),
      );
    }
    return jsonResponse(pageOf([]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

function LocationDisplay() {
  const location = useLocation();
  return (
    <p data-testid="location">
      {location.pathname}
      {location.search}
    </p>
  );
}

function locationText() {
  return screen.getByTestId('location').textContent ?? '';
}

function renderApp(initialEntries: string[], routes: React.ReactElement) {
  const client = createClient();
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <LocationDisplay />
        {routes}
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, client };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  // v1.8.11: klik BACK di test ini memakai tombol Kembali ASLI di
  // halaman detail (bukan lagi helper simulasi). Tombol itu memakai
  // navigate(-1) selama window.history.state.idx > 0 — setel di sini
  // supaya perilakunya sama seperti BACK browser di MemoryRouter.
  window.history.replaceState({ idx: 1 }, '');
});

afterEach(() => {
  window.history.replaceState(null, '');
});

describe('Karakter — filter Favorit bertahan setelah BACK (v1.8.10)', () => {
  it('klik Favorit menulis ?favorite=true, buka detail lalu BACK filter tetap terpilih', async () => {
    const { calls } = mockFetch();
    renderApp(
      ['/characters'],
      <Routes>
        <Route path="/characters" element={<Characters />} />
        <Route path="/characters/:id" element={<CharacterDetail />} />
      </Routes>,
    );
    await screen.findByText('Leo Plove');
    expect(locationText()).toBe('/characters');

    fireEvent.click(screen.getByRole('button', { name: 'Favorit' }));
    // URL berubah seperti tab Perpustakaan (?tab=drama).
    await waitFor(() => expect(locationText()).toBe('/characters?favorite=true'));
    // List terfilter: hanya Grid yang favorit.
    await screen.findByText('Grid');
    expect(screen.queryByText('Leo Plove')).not.toBeInTheDocument();
    expect(
      calls.some((url) => url.includes('/api/characters?') && url.includes('favorite=true')),
    ).toBe(true);

    // Buka detail lalu BACK.
    fireEvent.click(screen.getByText('Grid'));
    await screen.findByText(/Pemain Satisfy/);
    expect(locationText()).toBe('/characters/grid');
    fireEvent.click(await screen.findByRole('button', { name: 'Kembali' }));
    await waitFor(() => expect(locationText()).toBe('/characters?favorite=true'));

    // Filter tetap terpilih: tombol aria-pressed + list tetap terfilter.
    expect(screen.getByRole('button', { name: 'Favorit' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('Grid');
    expect(screen.queryByText('Leo Plove')).not.toBeInTheDocument();
  });

  it('URL ?favorite=true langsung membuka daftar terfilter (deep link)', async () => {
    mockFetch();
    renderApp(
      ['/characters?favorite=true'],
      <Routes>
        <Route path="/characters" element={<Characters />} />
        <Route path="/characters/:id" element={<CharacterDetail />} />
      </Routes>,
    );
    await screen.findByText('Grid');
    expect(screen.queryByText('Leo Plove')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorit' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Pemeran — tab Favorit bertahan setelah BACK (v1.8.10)', () => {
  it('klik tab Favorit menulis ?tab=favorit, buka detail lalu BACK tab tetap Favorit', async () => {
    const { calls } = mockFetch();
    renderApp(
      ['/persons'],
      <Routes>
        <Route path="/persons" element={<Persons />} />
        <Route path="/persons/:id" element={<PersonDetail />} />
      </Routes>,
    );
    await screen.findByText('Tian Xiwei');

    fireEvent.click(screen.getByRole('tab', { name: 'Favorit' }));
    await waitFor(() => expect(locationText()).toBe('/persons?tab=favorit'));
    expect(
      calls.some((url) => url.includes('/api/persons?') && url.includes('favorite=true')),
    ).toBe(true);
    await screen.findByText('Tian Xiwei');

    fireEvent.click(screen.getByText('Tian Xiwei'));
    await waitFor(() => expect(locationText()).toBe('/persons/person-tian'));
    fireEvent.click(await screen.findByRole('button', { name: 'Kembali' }));
    await waitFor(() => expect(locationText()).toBe('/persons?tab=favorit'));

    expect(screen.getByRole('tab', { name: 'Favorit' })).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('Tian Xiwei');
  });

  it('pemisah Aktris di dalam tab Favorit menulis ?occupation=Aktris dan bertahan setelah BACK', async () => {
    mockFetch();
    renderApp(
      ['/persons'],
      <Routes>
        <Route path="/persons" element={<Persons />} />
        <Route path="/persons/:id" element={<PersonDetail />} />
      </Routes>,
    );
    await screen.findByText('Tian Xiwei');
    fireEvent.click(screen.getByRole('tab', { name: 'Favorit' }));
    await screen.findByText('Tian Xiwei');

    fireEvent.click(screen.getByRole('button', { name: 'Aktris' }));
    await waitFor(() => expect(locationText()).toBe('/persons?tab=favorit&occupation=Aktris'));
    await screen.findByText('Tian Xiwei');
    expect(screen.queryByText('Zhang Linghe')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Tian Xiwei'));
    await waitFor(() => expect(locationText()).toBe('/persons/person-tian'));
    fireEvent.click(await screen.findByRole('button', { name: 'Kembali' }));
    await waitFor(() => expect(locationText()).toBe('/persons?tab=favorit&occupation=Aktris'));
    expect(screen.getByRole('button', { name: 'Aktris' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('Tian Xiwei');
    expect(screen.queryByText('Zhang Linghe')).not.toBeInTheDocument();
  });
});

describe('Wiki — chip media bertahan setelah BACK (v1.8.10)', () => {
  it('klik chip Manhwa menulis ?media=manhwa, buka halaman lalu BACK chip tetap terpilih', async () => {
    const { calls } = mockFetch();
    renderApp(
      ['/wiki'],
      <Routes>
        <Route path="/wiki" element={<Wiki />} />
        <Route path="/wiki/:id" element={<WikiDetail />} />
      </Routes>,
    );
    await screen.findByText('Yang Kai');

    fireEvent.click(screen.getByRole('button', { name: /Manhwa/ }));
    await waitFor(() => expect(locationText()).toBe('/wiki?media=manhwa'));
    await screen.findByText('Grid');
    expect(screen.queryByText('Yang Kai')).not.toBeInTheDocument();
    expect(
      calls.some((url) => url.includes('/api/wiki?') && url.includes('mediaType=manhwa')),
    ).toBe(true);

    fireEvent.click(screen.getByText('Grid'));
    await waitFor(() => expect(locationText()).toBe('/wiki/wiki-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Kembali' }));
    await waitFor(() => expect(locationText()).toBe('/wiki?media=manhwa'));

    expect(screen.getByRole('button', { name: /Manhwa/ })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('Grid');
    expect(screen.queryByText('Yang Kai')).not.toBeInTheDocument();
  });
});
