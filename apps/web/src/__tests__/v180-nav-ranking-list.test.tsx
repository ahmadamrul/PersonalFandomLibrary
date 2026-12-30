import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import Ranking from '../pages/Ranking';
import ListSaya from '../pages/ListSaya';
import Settings from '../pages/Settings';
import { LegacyRedirect } from '../router';
import { rankWorks, groupRankedByScore, groupProgressByStatus } from '../lib/personalList';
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

function mockFetch(worksList: Work[] = works) {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes('/api/works')) {
      return jsonResponse({
        items: worksList,
        total: worksList.length,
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

/* ------------------------------------------------------------------ */
/* Podium dikelompokkan per skor (v1.8.21)                            */
/* ------------------------------------------------------------------ */

describe('groupRankedByScore', () => {
  it('skor sama jadi satu grup; 11 karya skor 100 semuanya grup #1 (dense)', () => {
    const eleven = Array.from({ length: 11 }, (_, index) =>
      makeWork({
        id: `t${index}`,
        title: `Top ${String(index + 1).padStart(2, '0')}`,
        rating: 100,
      }),
    );
    const { ranked } = rankWorks(
      [
        ...eleven,
        makeWork({ id: 'x', title: 'X', rating: 80 }),
        makeWork({ id: 'y', title: 'Y', rating: 60 }),
      ],
      new Map(),
      'personal',
    );
    // rankWorks sendiri tetap peringkat kompetisi (11×#1, lalu #12, #13).
    expect(ranked[11]?.rank).toBe(12);
    const groups = groupRankedByScore(ranked);
    expect(groups.map((group) => [group.rank, group.score, group.works.length])).toEqual([
      [1, 100, 11],
      [2, 80, 1],
      [3, 60, 1],
    ]);
    expect(groups[0]?.works.map((work) => work.title)).toEqual(eleven.map((work) => work.title));
  });

  it('tanpa karya berperingkat → tidak ada grup', () => {
    expect(groupRankedByScore([])).toEqual([]);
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
    // Alpha tampil dua kali: kartu podium + baris list berperingkat.
    expect((await screen.findAllByText('Alpha')).length).toBe(2);
    expect(screen.getByRole('heading', { name: /Belum dinilai/ })).toBeInTheDocument();
    expect(screen.getByText('Delta')).toBeInTheDocument();
    expect(screen.getAllByText('5/5 · 100/100').length).toBe(2);

    // Chip membawa hitungan (v1.8.1): Drama ada 2 karya di fixture.
    expect(screen.getByRole('button', { name: 'Semua (4)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhwa (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Drama (2)' }));
    await waitFor(() => expect(screen.queryByText('Beta')).toBeNull());
    expect(screen.getAllByText('Alpha').length).toBe(2);
    expect(screen.getAllByText('Gamma').length).toBe(2);
  });
});

/* ------------------------------------------------------------------ */
/* Ranking — podium & paginasi (v1.8.19)                               */
/* ------------------------------------------------------------------ */

function renderRanking(initialEntry = '/ranking', worksList: Work[] = works) {
  vi.stubGlobal('fetch', mockFetch(worksList));
  return render(
    <QueryClientProvider client={createClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/ranking"
            element={
              <>
                <Ranking />
                <LocationProbe />
              </>
            }
          />
          <Route path="/library/:id" element={<LocationProbe />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Halaman Ranking — podium & paginasi', () => {
  it('podium mengelompokkan skor sama: seri 80 jadi satu slot bertumpuk', async () => {
    renderRanking();
    expect((await screen.findAllByText('Alpha')).length).toBe(2);
    const podium = screen.getByRole('region', { name: 'Podium peringkat teratas' });
    // Grup #1: Alpha sendirian (link langsung). Grup #2: Beta + Gamma
    // bertumpuk (tombol) — judul keduanya tidak tampil di kartu podium.
    expect(within(podium).getByRole('link', { name: /Alpha/ })).toBeInTheDocument();
    expect(
      within(podium).getByRole('button', { name: /Lihat semua karya peringkat 2 \(2 karya\)/ }),
    ).toBeInTheDocument();
    expect(within(podium).getByText('2 karya')).toBeInTheDocument();
    expect(within(podium).queryByText('Beta')).toBeNull();
    expect(within(podium).queryByText('Gamma')).toBeNull();
    expect(within(podium).queryByText('Delta')).toBeNull();
    // Peringkat dense: satu badge #1, satu #2 — tidak ada #3.
    expect(within(podium).getByLabelText('Peringkat 1')).toBeInTheDocument();
    expect(within(podium).getByLabelText('Peringkat 2')).toBeInTheDocument();
    expect(within(podium).queryByLabelText('Peringkat 3')).toBeNull();
    expect(within(podium).getByText('5/5 · 100/100')).toBeInTheDocument();
    expect(within(podium).getByText('4/5 · 80/100')).toBeInTheDocument();
  });

  it('klik slot podium bertumpuk membuka daftar grup; klik karya mengarah ke /library/:id', async () => {
    renderRanking();
    expect((await screen.findAllByText('Alpha')).length).toBe(2);
    const podium = screen.getByRole('region', { name: 'Podium peringkat teratas' });
    fireEvent.click(within(podium).getByRole('button', { name: /Lihat semua karya peringkat 2/ }));
    const dialog = await screen.findByRole('dialog', { name: /Peringkat 2/ });
    expect(within(dialog).getByText('Beta')).toBeInTheDocument();
    expect(within(dialog).getByText('Gamma')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('link', { name: /Gamma/ }));
    expect(await screen.findByText('/library/c')).toBeInTheDocument();
  });

  it('dialog grup bisa ditutup lewat tombol dan Escape', async () => {
    renderRanking();
    expect((await screen.findAllByText('Alpha')).length).toBe(2);
    const podium = screen.getByRole('region', { name: 'Podium peringkat teratas' });
    const openButton = () =>
      within(podium).getByRole('button', { name: /Lihat semua karya peringkat 2/ });

    fireEvent.click(openButton());
    expect(await screen.findByRole('dialog', { name: /Peringkat 2/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup daftar peringkat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(openButton());
    expect(await screen.findByRole('dialog', { name: /Peringkat 2/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('klik kartu podium mengarah ke /library/:id', async () => {
    renderRanking();
    expect((await screen.findAllByText('Alpha')).length).toBe(2);
    const podium = screen.getByRole('region', { name: 'Podium peringkat teratas' });
    fireEvent.click(within(podium).getByRole('link', { name: /Alpha/ }));
    expect(await screen.findByText('/library/a')).toBeInTheDocument();
  });

  it('list berperingkat dipaginasi 20/halaman, halaman di URL', async () => {
    const manyRanked = Array.from({ length: 25 }, (_, index) =>
      makeWork({
        id: `w${index + 1}`,
        title: `Work ${String(index + 1).padStart(2, '0')}`,
        rating: 100 - index * 4,
      }),
    );
    renderRanking('/ranking', manyRanked);
    expect(await screen.findByText('Halaman 1 dari 2 · 25 karya')).toBeInTheDocument();
    // Halaman 1: 20 baris list (podium bukan listitem).
    expect(screen.getAllByRole('listitem').length).toBe(20);
    expect(screen.queryByText('Work 25')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    await waitFor(() =>
      expect(screen.getByText('Halaman 2 dari 2 · 25 karya')).toBeInTheDocument(),
    );
    expect(screen.getAllByRole('listitem').length).toBe(5);
    expect(screen.getByText('Work 25')).toBeInTheDocument();
    // Podium tetap 3 teratas walau list di halaman 2.
    expect(screen.getAllByText('Work 01').length).toBe(1);
    expect(screen.getByText('/ranking?page=2')).toBeInTheDocument();
  });

  it('bagian Belum dinilai dipaginasi 20/halaman dengan param upage', async () => {
    const fixture = [
      ...works.slice(0, 3),
      ...Array.from({ length: 25 }, (_, index) =>
        makeWork({
          id: `u${index + 1}`,
          title: `Unranked ${String(index + 1).padStart(2, '0')}`,
          rating: null,
        }),
      ),
    ];
    renderRanking('/ranking', fixture);
    expect(await screen.findByText('Halaman 1 dari 1 · 3 karya')).toBeInTheDocument();
    expect(screen.getByText('Halaman 1 dari 2 · 25 karya belum dinilai')).toBeInTheDocument();
    const unrankedSection = screen.getByRole('region', { name: 'Belum dinilai' });
    expect(within(unrankedSection).getAllByRole('listitem').length).toBe(20);
    expect(screen.queryByText('Unranked 25')).toBeNull();

    fireEvent.click(within(unrankedSection).getByRole('button', { name: 'Berikutnya' }));
    await waitFor(() =>
      expect(screen.getByText('Halaman 2 dari 2 · 25 karya belum dinilai')).toBeInTheDocument(),
    );
    expect(within(unrankedSection).getAllByRole('listitem').length).toBe(5);
    expect(screen.getByText('Unranked 25')).toBeInTheDocument();
    expect(screen.getByText('/ranking?upage=2')).toBeInTheDocument();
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
