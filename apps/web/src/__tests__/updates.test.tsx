import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Updates from '../pages/Updates';
import Layout from '../components/Layout';
import { parseSourceUrl } from '../lib/updates';

function renderUpdates() {
  return render(
    <MemoryRouter>
      <Updates />
    </MemoryRouter>,
  );
}

const pendingProposals = [
  {
    id: 'prop-1',
    workId: 'work-sl',
    workTitle: 'Solo Leveling',
    field: 'latest_chapter',
    oldValue: '178',
    newValue: '179',
    source: 'mangadex',
    sourceUrl: 'https://mangadex.org/title/abc',
    status: 'pending',
    isEnding: false,
    detectedAt: 1765274400000,
  },
  {
    id: 'prop-2',
    workId: 'work-op',
    workTitle: 'One Piece',
    field: 'status',
    oldValue: 'reading',
    newValue: 'completed',
    source: 'jikan',
    sourceUrl: null,
    status: 'pending',
    isEnding: true,
    detectedAt: 1765270800000,
  },
  {
    id: 'prop-3',
    workId: 'work-sl',
    workTitle: 'Solo Leveling',
    field: 'cover',
    oldValue: 'covers/sl-old.jpg',
    newValue: 'https://cdn.example.com/sl-new.jpg',
    source: 'mangadex',
    sourceUrl: null,
    status: 'pending',
    isEnding: false,
    detectedAt: 1765267200000,
  },
];

const historyProposals = [
  {
    id: 'prop-4',
    workId: 'work-sl',
    workTitle: 'Solo Leveling',
    field: 'latest_chapter',
    oldValue: '170',
    newValue: '171',
    source: 'mangadex',
    sourceUrl: null,
    status: 'applied',
    isEnding: false,
    detectedAt: 1765188000000,
  },
  {
    id: 'prop-5',
    workId: 'work-op',
    workTitle: 'One Piece',
    field: 'total_chapter',
    oldValue: '1100',
    newValue: '1101',
    source: 'jikan',
    sourceUrl: null,
    status: 'rejected',
    isEnding: false,
    detectedAt: 1765184400000,
  },
];

const watchlistResponse = {
  items: [
    {
      id: 'wl-1',
      workId: 'work-sl',
      workTitle: 'Solo Leveling',
      source: 'mangadex',
      externalId: 'f9c33607-1111-2222-3333-444455556666',
      sourceUrl: 'https://mangadex.org/title/abc',
      createdAt: 1765188000000,
    },
  ],
};

const worksResponse = {
  items: [
    { id: 'work-sl', title: 'Solo Leveling' },
    { id: 'work-op', title: 'One Piece' },
  ],
  total: 2,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const checkResponse = {
  checked: 2,
  proposalsCreated: 2,
  failures: [
    {
      workId: 'work-op',
      workTitle: 'One Piece',
      source: 'jikan',
      error: 'Sumber tidak merespons',
    },
  ],
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes('/api/updates/proposals?status=pending')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items: pendingProposals }),
      });
    }
    if (url.includes('/api/updates/proposals?status=all')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items: [...pendingProposals, ...historyProposals] }),
      });
    }
    if (url.includes('/api/updates/watchlist')) {
      if ((init as RequestInit | undefined)?.method === 'DELETE') {
        return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve(undefined) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(watchlistResponse),
      });
    }
    if (url.includes('/api/updates/check')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(checkResponse),
      });
    }
    if (url.includes('/api/updates/apply')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ results: [{ id: 'prop-1', applied: true }] }),
      });
    }
    if (url.includes('/api/updates/reject')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ results: [{ id: 'prop-1', rejected: true }] }),
      });
    }
    if (url.includes('/api/updates/pending-count')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ count: 3 }),
      });
    }
    if (url.includes('/api/works')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(worksResponse),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

describe('Halaman Pembaruan — proposal pending', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('render daftar proposal + diff lama/baru tampil', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderUpdates();

    expect(await screen.findByText('Chapter terbaru')).toBeInTheDocument();
    expect(screen.getAllByText('Solo Leveling').length).toBeGreaterThan(0);
    // Diff chapter: lama 178, baru 179.
    expect(screen.getByText('178')).toBeInTheDocument();
    expect(screen.getByText('179')).toBeInTheDocument();
    // Label field Bahasa Indonesia.
    expect(screen.getByText('Status')).toBeInTheDocument();
    // "Cover baru" muncul dua kali: badge field + caption thumbnail baru.
    expect(screen.getAllByText('Cover baru').length).toBeGreaterThan(0);
    // Catatan: tidak ada yang berubah otomatis.
    expect(screen.getByText(/Tidak ada yang berubah otomatis/)).toBeInTheDocument();
  });

  it("proposal ending diberi badge 'Ending terdeteksi'", async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderUpdates();

    expect(await screen.findByText('Ending terdeteksi')).toBeInTheDocument();
    // Status baru 'completed' tampil Bahasa Indonesia, bukan slug mentah.
    expect(screen.getByText('Selesai')).toBeInTheDocument();
    expect(screen.queryByText('completed')).not.toBeInTheDocument();
  });

  it('proposal cover menampilkan dua thumbnail (lama lokal, baru eksternal)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderUpdates();

    const oldImg = await screen.findByAltText('Cover lama Solo Leveling');
    const newImg = screen.getByAltText('Cover baru Solo Leveling');
    // Cover lama: coverPath lokal "covers/..." -> /api/covers/<file>.
    expect(oldImg.getAttribute('src')).toBe('/api/covers/sl-old.jpg');
    // Cover baru: URL sumber dipakai langsung.
    expect(newImg.getAttribute('src')).toBe('https://cdn.example.com/sl-new.jpg');
  });

  it('centang satu proposal -> apply mengirim ID itu ke endpoint', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.click(screen.getByLabelText('Pilih proposal Solo Leveling Chapter terbaru'));
    fireEvent.click(screen.getByRole('button', { name: /Terapkan yang dicentang \(1\)/ }));

    expect(await screen.findByText(/1 proposal diterapkan/)).toBeInTheDocument();

    const applyCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === '/api/updates/apply' &&
        (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(applyCall).toBeDefined();
    const sentBody = JSON.parse(String((applyCall?.[1] as RequestInit).body)) as {
      proposalIds: string[];
    };
    expect(sentBody.proposalIds).toEqual(['prop-1']);
  });

  it("tombol 'Cek update' menampilkan hasil cek + daftar failures", async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.click(screen.getByRole('button', { name: 'Cek update' }));

    expect(await screen.findByText(/Dicek 2 karya/)).toBeInTheDocument();
    expect(screen.getByText(/2 proposal baru/)).toBeInTheDocument();
    expect(screen.getByText(/Gagal: One Piece/)).toBeInTheDocument();
    expect(screen.getByText(/Sumber tidak merespons/)).toBeInTheDocument();
  });

  it('watchlist tampil + riwayat applied/rejected dikelompokkan', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    // Watchlist: external ID MangaDex tampil.
    expect(screen.getByText('f9c33607-1111-2222-3333-444455556666')).toBeInTheDocument();
    // Bantuan cara menemukan ID tampil di mode manual (link-only).
    fireEvent.click(screen.getByRole('button', { name: 'isi manual' }));
    expect(screen.getByText(/UUID di URL manga/)).toBeInTheDocument();
    // Riwayat: diterapkan dan ditolak terpisah.
    expect(screen.getByText(/Diterapkan \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Ditolak \(1\)/)).toBeInTheDocument();
  });
});

describe('Sidebar — badge pending-count di Pengaturan (v1.8.0)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('badge angka tampil di nav Pengaturan saat pending-count > 0', async () => {
    vi.stubGlobal('fetch', mockFetch());
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<div>Home</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const badge = await screen.findByLabelText('3 proposal pending');
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toBe('3');
    const navLink = screen.getByRole('link', { name: /Pengaturan/ });
    expect(navLink.getAttribute('href')).toBe('/settings');
    // Pembaruan sudah jadi tab Pengaturan, bukan menu sidebar.
    expect(screen.queryByRole('link', { name: /^Pembaruan/ })).toBeNull();
  });

  it('badge disembunyikan saat endpoint pending-count gagal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (String(url).includes('/api/updates/pending-count')) {
          return Promise.resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve({ error: { message: 'Server error' } }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({}),
        });
      }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<div>Home</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText('PFL');
    await waitFor(() => expect(screen.queryByLabelText(/proposal pending/)).toBeNull());
    // Nav tetap ada, halaman tidak crash.
    expect(screen.getByRole('link', { name: /Pengaturan/ })).toBeInTheDocument();
  });
});

describe('parseSourceUrl — Komiku', () => {
  it('link judul /manga/<slug>/ → slug sebagai External ID', () => {
    expect(parseSourceUrl('https://komiku.org/manga/fairy-tail/')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
  });

  it('link judul tanpa trailing slash juga dikenali', () => {
    expect(parseSourceUrl('https://komiku.org/manga/fairy-tail')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
  });

  it('link chapter /<slug>-chapter-<nomor>/ → slug judul', () => {
    expect(parseSourceUrl('https://komiku.org/fairy-tail-chapter-545/')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
  });

  it('link chapter desimal (489.5) → slug judul', () => {
    expect(parseSourceUrl('https://komiku.org/fairy-tail-chapter-489.5/')).toEqual({
      source: 'komiku',
      externalId: 'fairy-tail',
    });
  });

  it('www.komiku.org + slug bersambung dikenali', () => {
    expect(parseSourceUrl('https://www.komiku.org/manga/overgeared-new/')).toEqual({
      source: 'komiku',
      externalId: 'overgeared-new',
    });
  });

  it('halaman utama dan /manga/ tanpa slug → null', () => {
    expect(parseSourceUrl('https://komiku.org/')).toBeNull();
    expect(parseSourceUrl('https://komiku.org/manga/')).toBeNull();
  });
});

describe('parseSourceUrl — MyDramaList (v1.7.0)', () => {
  it('link drama /{id}-{slug} → externalId segmen lengkap', () => {
    expect(parseSourceUrl('https://mydramalist.com/760711-solar-rain-today')).toEqual({
      source: 'mydramalist',
      externalId: '760711-solar-rain-today',
    });
  });

  it('subpath drama (/cast, /episodes) diabaikan, tetap link drama', () => {
    expect(parseSourceUrl('https://mydramalist.com/760711-solar-rain-today/cast')).toEqual({
      source: 'mydramalist',
      externalId: '760711-solar-rain-today',
    });
    expect(parseSourceUrl('https://mydramalist.com/722171-first-frost/episodes')).toEqual({
      source: 'mydramalist',
      externalId: '722171-first-frost',
    });
  });

  it('link orang /people/{id}-{slug} dikenali (server yang menolaknya sebagai link judul)', () => {
    expect(parseSourceUrl('https://mydramalist.com/people/20399-yang-chao-yue')).toEqual({
      source: 'mydramalist',
      externalId: '20399-yang-chao-yue',
    });
  });

  it('URL numerik saja dan halaman utama → null (slug wajib)', () => {
    expect(parseSourceUrl('https://mydramalist.com/760711')).toBeNull();
    expect(parseSourceUrl('https://mydramalist.com/')).toBeNull();
    expect(parseSourceUrl('https://mydramalist.com/search?q=sunshine')).toBeNull();
  });
});

describe('parseSourceUrl — tempel link, ID terisi otomatis', () => {
  it('MangaDex: UUID dari URL title (dengan slug + query)', () => {
    expect(
      parseSourceUrl(
        'https://mangadex.org/title/f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d/overgeared?tab=chapters',
      ),
    ).toEqual({
      source: 'mangadex',
      externalId: 'f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d',
    });
  });

  it('MangaDex: www + domain .com juga dikenali', () => {
    expect(
      parseSourceUrl('https://www.mangadex.com/title/f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d'),
    ).toEqual({
      source: 'mangadex',
      externalId: 'f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d',
    });
  });

  it('Jikan: angka ID dari URL manga dan anime MAL', () => {
    expect(parseSourceUrl('https://myanimelist.net/manga/12345/Overgeared')).toEqual({
      source: 'jikan',
      externalId: '12345',
    });
    expect(parseSourceUrl('https://myanimelist.net/anime/52991/Sousou_no_Frieren')).toEqual({
      source: 'jikan',
      externalId: '52991',
    });
  });

  it('AniList: angka ID dari URL manga dan anime', () => {
    expect(parseSourceUrl('https://anilist.co/manga/12345/Overgeared/')).toEqual({
      source: 'anilist',
      externalId: '12345',
    });
    expect(parseSourceUrl('https://anilist.co/anime/52991/')).toEqual({
      source: 'anilist',
      externalId: '52991',
    });
  });

  it('Shinigami: UUID dari URL series (s1, tanpa s1, dan www)', () => {
    expect(
      parseSourceUrl('https://s1.shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484'),
    ).toEqual({
      source: 'shinigami',
      externalId: '6db525c6-ef1e-4292-b169-dc4b6ade7484',
    });
    expect(
      parseSourceUrl('https://shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484'),
    ).toEqual({
      source: 'shinigami',
      externalId: '6db525c6-ef1e-4292-b169-dc4b6ade7484',
    });
    expect(
      parseSourceUrl('https://www.s1.shinigami.mx/series/6db525c6-ef1e-4292-b169-dc4b6ade7484'),
    ).toEqual({
      source: 'shinigami',
      externalId: '6db525c6-ef1e-4292-b169-dc4b6ade7484',
    });
  });

  it('Shinigami: bukan UUID atau domain lain → null', () => {
    expect(parseSourceUrl('https://s1.shinigami.mx/series/bukan-uuid')).toBeNull();
    expect(parseSourceUrl('https://shinigami.mx/series/bukan-uuid')).toBeNull();
    expect(
      parseSourceUrl('https://example.com/series/6db525c6-ef1e-4292-b169-dc4b6ade7484'),
    ).toBeNull();
  });

  it('Link tidak dikenali → null (bukan URL judul)', () => {
    expect(parseSourceUrl('https://mangadex.org/')).toBeNull();
    expect(parseSourceUrl('https://mangadex.org/title/bukan-uuid')).toBeNull();
    expect(parseSourceUrl('https://myanimelist.net/manga/abc/')).toBeNull();
    expect(parseSourceUrl('https://example.com/title/123')).toBeNull();
    expect(parseSourceUrl('bukan link')).toBeNull();
    expect(parseSourceUrl('')).toBeNull();
  });
});

describe('Flow link-saja — kenali link', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  const MANGADEX_URL =
    'https://mangadex.org/title/f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d/solo-leveling';

  const resolveMatchResponse = {
    source: 'mangadex',
    externalId: 'f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d',
    title: 'Solo Leveling',
    status: 'reading',
    latestChapter: 179,
    latestEpisode: null,
    totalChapter: null,
    totalEpisode: null,
    coverUrl: null,
    mediaType: 'manhwa',
    match: { workId: 'work-sl', title: 'Solo Leveling', score: 0.95 },
  };

  const resolveNoMatchResponse = {
    source: 'mangadex',
    externalId: 'f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d',
    title: 'Overgeared',
    status: 'reading',
    latestChapter: 210,
    latestEpisode: null,
    totalChapter: null,
    totalEpisode: null,
    coverUrl: null,
    mediaType: 'manhwa',
    match: null,
  };

  const createFromLinkResponse = {
    work: {
      id: 'work-og',
      title: 'Overgeared',
      description: '',
      mediaType: 'manhwa',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    },
    watchlist: {
      id: 'wl-2',
      workId: 'work-og',
      workTitle: 'Overgeared',
      source: 'mangadex',
      externalId: 'f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d',
      sourceUrl: MANGADEX_URL,
      createdAt: 1765274400000,
    },
  };

  function mockFetchLink({
    resolveResponse,
    resolveError,
    createResponse,
  }: {
    resolveResponse?: unknown;
    resolveError?: { status: number; message: string };
    createResponse?: unknown;
  }) {
    const base = mockFetch();
    return vi.fn((url: string, init?: RequestInit) => {
      if (String(url) === '/api/updates/resolve') {
        if (resolveError) {
          return Promise.resolve({
            ok: false,
            status: resolveError.status,
            json: () =>
              Promise.resolve({
                error: { code: 'SOURCE_FAILED', message: resolveError.message },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(resolveResponse),
        });
      }
      if (String(url) === '/api/updates/create-from-link') {
        return Promise.resolve({
          ok: true,
          status: 201,
          json: () => Promise.resolve(createResponse),
        });
      }
      return base(url, init);
    });
  }

  function resolveCalls(fetchMock: ReturnType<typeof vi.fn>) {
    return fetchMock.mock.calls.filter(([url]) => String(url) === '/api/updates/resolve');
  }

  it('tempel link yang cocok → karya terpilih otomatis + ringkasan tampil', async () => {
    const fetchMock = mockFetchLink({
      resolveResponse: resolveMatchResponse,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });

    expect(await screen.findByText(/Terdeteksi: MangaDex — Solo Leveling/)).toBeInTheDocument();
    expect(screen.getByText(/Chapter terbaru: 179/)).toBeInTheDocument();
    expect(screen.getByText(/Status: Lagi Dibaca/)).toBeInTheDocument();
    // Karya match otomatis terpilih (tampil read-only, form link-only).
    expect(screen.getByText(/Karya terpilih:/)).toBeInTheDocument();
    // Field manual disembunyikan (di balik toggle "isi manual").
    expect(screen.queryByLabelText('External ID')).toBeNull();
    expect(screen.queryByLabelText('Sumber pantauan')).toBeNull();
    expect(screen.queryByLabelText('Karya yang dipantau')).toBeNull();
    // Auto-resolve sekali saja untuk URL yang sama.
    expect(resolveCalls(fetchMock)).toHaveLength(1);
    const resolveCall = resolveCalls(fetchMock)[0];
    expect(resolveCall).toBeDefined();
    const sentBody = JSON.parse(String((resolveCall?.[1] as RequestInit).body)) as {
      sourceUrl: string;
    };
    expect(sentBody.sourceUrl).toBe(MANGADEX_URL);
  });

  it("tombol 'Kenali link' memaksa resolve ulang untuk URL yang sama", async () => {
    const fetchMock = mockFetchLink({
      resolveResponse: resolveMatchResponse,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });
    await screen.findByText(/Terdeteksi: MangaDex — Solo Leveling/);
    fireEvent.click(screen.getByRole('button', { name: 'Kenali link' }));

    await waitFor(() => expect(resolveCalls(fetchMock)).toHaveLength(2));
  });

  it('resolve tanpa match → tombol buat karya baru muncul, klik → karya terpilih + watchlist tertambah', async () => {
    const fetchMock = mockFetchLink({
      resolveResponse: resolveNoMatchResponse,
      createResponse: createFromLinkResponse,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });

    const createButton = await screen.findByRole('button', {
      name: 'Buat karya baru dari link ini',
    });
    fireEvent.click(createButton);

    expect(await screen.findByText(/Karya baru "Overgeared" dibuat/)).toBeInTheDocument();
    // Karya baru langsung terpilih (tampil read-only).
    expect(screen.getByText(/Karya terpilih:/)).toBeInTheDocument();
    expect(screen.getByText('Overgeared', { selector: 'span' })).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === '/api/updates/create-from-link',
    );
    expect(createCall).toBeDefined();
    const sentBody = JSON.parse(String((createCall?.[1] as RequestInit).body)) as {
      sourceUrl: string;
      mediaType: string;
    };
    expect(sentBody.sourceUrl).toBe(MANGADEX_URL);
    expect(sentBody.mediaType).toBe('manhwa');
  });

  it('resolve gagal (502) → pesan error API tampil, form kembali manual', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchLink({
        resolveError: { status: 502, message: 'Sumber tidak merespons' },
      }),
    );
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });

    expect(await screen.findByText('Sumber tidak merespons')).toBeInTheDocument();
    // Fallback manual tersedia lewat toggle "isi manual" (link-only).
    expect(screen.queryByLabelText('External ID')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'isi manual' }));
    expect(screen.getByLabelText('External ID')).toBeInTheDocument();
    expect(screen.getByLabelText('Sumber pantauan')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Buat karya baru dari link ini',
      }),
    ).toBeNull();
  });

  it('resolve parsial (fetch gagal, karya cocok) → karya terpilih + peringatan tampil (v1.6.6)', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchLink({
        resolveResponse: {
          ...resolveMatchResponse,
          snapshotError:
            'mangadex: request to https://api.mangadex.org/manga/f9c33607-9180-4e20-8a5f-9d7a1e2b3c4d?includes[]=cover_art failed: fetch failed',
        },
      }),
    );
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });

    expect(await screen.findByText(/Terdeteksi: MangaDex — Solo Leveling/)).toBeInTheDocument();
    // Karya match otomatis terpilih (tampil read-only).
    expect(screen.getByText(/Karya terpilih:/)).toBeInTheDocument();
    // Kegagalan fetch jadi peringatan, bukan error merah.
    expect(screen.getByText(/Metadata dari sumber tidak bisa diambil/)).toBeInTheDocument();
    expect(screen.queryByText('Sumber tidak merespons')).toBeNull();
    // Tidak ada tombol buat karya baru (karya sudah ada).
    expect(
      screen.queryByRole('button', {
        name: 'Buat karya baru dari link ini',
      }),
    ).toBeNull();
  });

  it('link tidak dikenali → resolve tidak dipanggil, fallback manual di balik toggle', async () => {
    const fetchMock = mockFetchLink({});
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: 'https://example.com/title/123' },
    });

    // Form link-only: field manual tidak tampil sebelum toggle dibuka.
    expect(screen.queryByLabelText('External ID')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'isi manual' }));
    await waitFor(() => expect(screen.getByLabelText('External ID')).toBeInTheDocument());
    expect(resolveCalls(fetchMock)).toHaveLength(0);
    expect(
      screen.queryByRole('button', {
        name: 'Buat karya baru dari link ini',
      }),
    ).toBeNull();
  });

  it('form link-only: awalnya hanya input link, field manual tersembunyi (v1.7.6)', async () => {
    vi.stubGlobal('fetch', mockFetchLink({ resolveResponse: resolveMatchResponse }));
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    expect(screen.getByLabelText('Tempel link judul')).toBeInTheDocument();
    expect(screen.queryByLabelText('Karya yang dipantau')).toBeNull();
    expect(screen.queryByLabelText('Sumber pantauan')).toBeNull();
    expect(screen.queryByLabelText('External ID')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'isi manual' }));
    expect(screen.getByLabelText('Karya yang dipantau')).toBeInTheDocument();
    expect(screen.getByLabelText('Sumber pantauan')).toBeInTheDocument();
    expect(screen.getByLabelText('External ID')).toBeInTheDocument();
  });

  it('resolve membawa link Arsip + kesehatan link; tombol tambah link Arsip jalan (v1.7.6)', async () => {
    const base = mockFetchLink({
      resolveResponse: {
        ...resolveMatchResponse,
        arsipLinks: [
          { label: 'Komiku', url: 'https://komiku.org/manga/solo-leveling/' },
          { label: 'Situs Mati', url: 'https://situs-mati.example/sl' },
        ],
        linkHealth: {
          [MANGADEX_URL]: { status: 'alive', reason: 'HTTP 200' },
          'https://komiku.org/manga/solo-leveling/': {
            status: 'unknown',
            reason: 'HTTP 403 (mungkin login/bot-check, tidak bisa dicek)',
          },
          'https://situs-mati.example/sl': { status: 'dead', reason: 'HTTP 404' },
        },
      },
    });
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).includes('/references')) {
        return Promise.resolve({
          ok: true,
          status: 201,
          json: () => Promise.resolve({ id: 'ref-1' }),
        });
      }
      return base(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderUpdates();

    await screen.findByText('Chapter terbaru');
    fireEvent.change(screen.getByLabelText('Tempel link judul'), {
      target: { value: MANGADEX_URL },
    });

    expect(await screen.findByText('Link baca dari Arsip:')).toBeInTheDocument();
    expect(screen.getByText(/Link hidup — HTTP 200/)).toBeInTheDocument();
    expect(screen.getByText(/Tidak bisa dicek — HTTP 403/)).toBeInTheDocument();
    expect(screen.getByText(/Link mati — HTTP 404/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tambah link Arsip ke karya' }));
    expect(await screen.findByText(/2 link Arsip ditambahkan/)).toBeInTheDocument();
    const referenceCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/api/works/work-sl/references'),
    );
    expect(referenceCalls).toHaveLength(2);
  });
});
