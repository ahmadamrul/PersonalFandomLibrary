import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Markdown from '../components/Markdown';
import Characters from '../pages/Characters';
import Theories from '../pages/Theories';
import Timeline from '../pages/Timeline';
import Wiki from '../pages/Wiki';
import type {
  ListPage,
  Character,
  CharacterRelationship,
  StoryEvent,
  Theory,
  WikiPage,
} from '../lib/knowledge';
import { relationshipTarget } from '../lib/knowledge';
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
      id: 'work-1',
      title: 'Overgeared',
      description: 'Novel tentang Grid.',
      mediaType: 'novel',
      status: 'reading',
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
    },
  ],
  total: 2,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const wikiPage: ListPage<WikiPage> = {
  items: [
    {
      id: 'wiki-1',
      workId: 'work-1',
      title: 'Grid dan Pagma',
      contentMarkdown: '# Grid\n\nPewaris **Pagma**.',
    },
    {
      id: 'wiki-2',
      workId: 'work-2',
      title: 'Hero Record',
      contentMarkdown: 'Catatan prestasi lima pahlawan.',
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const charactersPage: ListPage<Character> = {
  items: [
    {
      id: 'char-1',
      workId: 'work-1',
      name: 'Grid',
      altNames: ['Shin Youngwoo'],
      description: 'Pewaris Pagma, raja Overgeared.',
      abilities: ['Blacksmithing'],
      affiliations: ['Overgeared Kingdom'],
      detailImportant: 1,
      role: 'main',
    },
    {
      id: 'char-2',
      workId: 'work-2',
      name: 'Leo Plove',
      description: 'Pahlawan Awal yang bereinkarnasi.',
      detailImportant: 1,
      role: 'main',
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const theoriesPage: ListPage<Theory> = {
  items: [
    {
      id: 'theory-1',
      workId: 'work-2',
      title: 'Leo adalah Kyle',
      body: 'Leo Plove adalah reinkarnasi Kyle.',
      status: 'confirmed',
      evidence: 'Terungkap di ch. 1.',
    },
    {
      id: 'theory-2',
      workId: 'work-2',
      title: 'Novel tamat di ch. 1312',
      body: 'Klaim yang beredar soal chapter terakhir.',
      status: 'unconfirmed',
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const eventsPage: ListPage<StoryEvent> = {
  items: [
    {
      id: 'event-2',
      workId: 'work-2',
      title: 'Ch. 569 — Nikah kertas terungkap',
      description: 'Kontrak pendamping seumur hidup.',
      dateText: 'Novel ch. 569',
      sortOrder: 2,
      importance: 'high',
      participants: [{ id: 'p-1', characterId: 'char-2', characterName: 'Leo Plove' }],
    },
    {
      id: 'event-1',
      workId: 'work-2',
      title: 'Lima pahlawan melawan Erebos',
      description: 'Perang melawan kejahatan asli.',
      dateText: 'Masa lalu',
      sortOrder: 1,
      importance: 'high',
      participants: [],
    },
  ],
  total: 2,
  page: 1,
  limit: 20,
  totalPages: 1,
};

function mockFetch() {
  return vi.fn((url: string) => {
    const body = (data: unknown) => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data),
    });
    if (url.includes('/api/wiki')) return Promise.resolve(body(wikiPage));
    if (url.includes('/api/characters')) return Promise.resolve(body(charactersPage));
    if (url.includes('/api/theories')) return Promise.resolve(body(theoriesPage));
    if (url.includes('/api/events')) return Promise.resolve(body(eventsPage));
    if (url.includes('/api/works')) return Promise.resolve(body(worksPage));
    if (url.includes('/api/universes')) {
      return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
    }
    return Promise.resolve(body({}));
  });
}

describe('Wiki', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan daftar halaman wiki dari API', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/wiki" element={<Wiki />} />
      </Routes>,
      ['/wiki'],
    );

    expect(await screen.findByText('Grid dan Pagma')).toBeInTheDocument();
    expect(screen.getByText('Hero Record')).toBeInTheDocument();
    expect(screen.getByText('Halaman 1 dari 1 · 2 halaman')).toBeInTheDocument();
  });

  it('memfilter halaman wiki berdasarkan karya', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/wiki" element={<Wiki />} />
      </Routes>,
      ['/wiki'],
    );

    await screen.findByText('Grid dan Pagma');

    fireEvent.change(screen.getByLabelText('Filter karya'), {
      target: { value: 'work-2' },
    });

    await waitFor(() => {
      const wikiCalls = fetchMock.mock.calls
        .map((call) => String(call[0]))
        .filter((url) => url.includes('/api/wiki'));
      expect(wikiCalls.some((url) => url.includes('workId=work-2'))).toBe(true);
    });
  });
});

describe('Characters', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan daftar karakter beserta karya dan deskripsinya', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/characters" element={<Characters />} />
      </Routes>,
      ['/characters'],
    );

    expect(await screen.findByText('Grid')).toBeInTheDocument();
    expect(screen.getByText('Leo Plove')).toBeInTheDocument();
    expect(screen.getByText('Pewaris Pagma, raja Overgeared.')).toBeInTheDocument();
    expect(screen.getByText('Halaman 1 dari 1 · 2 karakter')).toBeInTheDocument();
  });
});

describe('Theories', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('membedakan badge CONFIRMED dan SPEKULASI secara visual', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/theories" element={<Theories />} />
      </Routes>,
      ['/theories'],
    );

    expect(await screen.findByText('Leo adalah Kyle')).toBeInTheDocument();
    // Label status juga muncul di <option> filter — badge-nya adalah <span>.
    const confirmedBadge = screen.getAllByText('TERKONFIRMASI').find((el) => el.tagName === 'SPAN');
    const speculationBadge = screen.getAllByText('SPEKULASI').find((el) => el.tagName === 'SPAN');
    expect(confirmedBadge).toBeDefined();
    expect(speculationBadge).toBeDefined();

    // Label berbeda — bukan sekadar teks yang sama.
    expect(confirmedBadge).not.toBe(speculationBadge);
    // Kelas warna berbeda: hijau untuk confirmed, kuning untuk spekulasi.
    expect(confirmedBadge?.className).toContain('emerald');
    expect(confirmedBadge?.className).not.toContain('amber');
    expect(speculationBadge?.className).toContain('amber');
    expect(speculationBadge?.className).not.toContain('emerald');
  });
});

describe('Timeline', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan event urut kronologis beserta peserta', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/timeline" element={<Timeline />} />
      </Routes>,
      ['/timeline'],
    );

    const first = await screen.findByText('Lima pahlawan melawan Erebos');
    expect(first).toBeInTheDocument();
    expect(screen.getByText('Ch. 569 — Nikah kertas terungkap')).toBeInTheDocument();
    // Peserta event tampil sebagai link ke karakter.
    expect(screen.getByText('Leo Plove')).toBeInTheDocument();
    // Urutan kronologis: sortOrder 1 tampil sebelum sortOrder 2.
    const items = screen.getAllByText(/Lima pahlawan|Nikah kertas/);
    expect(items[0]?.textContent).toContain('Lima pahlawan');
  });
});

describe('relationshipTarget', () => {
  it('memilih ujung lawan dari relasi dua arah API (from/toCharacter)', () => {
    const outgoing: CharacterRelationship = {
      id: 'rel-1',
      type: 'partner',
      direction: 'outgoing',
      fromCharacter: { id: 'char-2', title: 'Leo Plove' },
      toCharacter: { id: 'char-3', title: 'Lysinas' },
    };
    expect(relationshipTarget(outgoing, 'char-2')?.title).toBe('Lysinas');

    const incoming: CharacterRelationship = {
      id: 'rel-2',
      type: 'partner',
      direction: 'incoming',
      fromCharacter: { id: 'char-3', title: 'Lysinas' },
      toCharacter: { id: 'char-2', title: 'Leo Plove' },
    };
    expect(relationshipTarget(incoming, 'char-2')?.title).toBe('Lysinas');
  });
});

describe('Markdown', () => {
  it('merender heading, list, dan bold tanpa innerHTML mentah', () => {
    render(
      <Markdown
        content={
          '# Judul\n\nParagraf dengan **tebal**.\n\n- satu\n- dua\n\n<script>alert(1)</script>'
        }
      />,
    );

    expect(screen.getByText('Judul')).toBeInTheDocument();
    expect(screen.getByText('tebal')).toBeInTheDocument();
    expect(screen.getByText('satu')).toBeInTheDocument();
    // Tag script tidak pernah jadi elemen — hanya teks.
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText(/alert\(1\)/)).toBeInTheDocument();
  });
});
