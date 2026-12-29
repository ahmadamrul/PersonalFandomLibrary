import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Library from '../pages/Library';
import WorkForm from '../pages/WorkForm';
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

function mockFetchForWorks(page: WorksPage) {
  return vi.fn((url: string) => {
    if (url.includes('/api/tags')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      });
    }
    if (url.includes('/api/genres')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([{ name: 'Fantasy', count: 1 }]),
      });
    }
    if (url.includes('/api/works')) {
      // Mock sadar parameter: filter `type` (tunggal maupun koma),
      // paginasi server-side via page/limit, `total` = jumlah cocok.
      const parsed = new URL(url, 'http://localhost');
      const typeParam = parsed.searchParams.get('type');
      const limit = Number(parsed.searchParams.get('limit') ?? '12');
      const pageNum = Number(parsed.searchParams.get('page') ?? '1');
      let items = page.items;
      if (typeParam) {
        const types = typeParam.split(',');
        items = items.filter((work) => types.includes(work.mediaType));
      }
      const total = items.length;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            ...page,
            items: items.slice((pageNum - 1) * limit, pageNum * limit),
            total,
            page: pageNum,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          }),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

const samplePage: WorksPage = {
  items: [
    {
      id: 'work-1',
      title: 'Overgeared',
      description: 'Novel tentang Grid.',
      mediaType: 'novel',
      status: 'reading',
      releaseYear: 2014,
      author: 'Park Saenal',
      artist: '',
      studio: '',
      publisher: '',
      rating: 90,
      genres: ['Fantasy'],
      tags: ['game'],
    },
    {
      id: 'work-2',
      title: 'Solo Leveling',
      description: 'Manhwa tentang Sung Jinwoo.',
      mediaType: 'manhwa',
      status: 'completed',
      releaseYear: 2018,
      author: 'Chugong',
      artist: 'DUBU',
      studio: '',
      publisher: '',
      rating: 95,
      genres: ['Action'],
      tags: ['hunter'],
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const emptyPage: WorksPage = {
  items: [],
  total: 0,
  page: 1,
  limit: 12,
  totalPages: 1,
};

describe('Library', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan daftar karya dari API', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    expect(screen.getByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1–2 dari 2 karya')).toBeInTheDocument();
  });

  it('menampilkan EmptyState saat list kosong', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(emptyPage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    expect(await screen.findByText('Belum ada judul di perpustakaan')).toBeInTheDocument();
  });

  it('toggle tampilan list mengubah aria-pressed dan tetap menampilkan karya', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    const listButton = screen.getByRole('button', { name: 'Tampilan list' });
    expect(listButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(listButton);
    expect(listButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Overgeared')).toBeInTheDocument();
    expect(screen.getByText('Solo Leveling')).toBeInTheDocument();
  });

  it('kartu karya memakai ikon bintang gradien, bukan karakter ★ teks (grid + list)', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    // Grid (default): kartu Overgeared tanpa ★ teks, ada bintang gradien + "90/100".
    const gridCard = screen.getByRole('link', { name: /Overgeared/ });
    expect(gridCard.textContent).not.toContain('★');
    expect(gridCard.textContent).toContain('90/100');
    const gridStar = gridCard.querySelector('svg.lucide-star');
    expect(gridStar?.getAttribute('fill')).toMatch(/^url\(#rating-star-/);

    // List: kartu yang sama, tetap tanpa ★ teks.
    fireEvent.click(screen.getByRole('button', { name: 'Tampilan list' }));
    const listCard = screen.getByRole('link', { name: /Overgeared/ });
    expect(listCard.textContent).not.toContain('★');
    expect(listCard.textContent).toContain('90/100');
    const listStar = listCard.querySelector('svg.lucide-star');
    expect(listStar?.getAttribute('fill')).toMatch(/^url\(#rating-star-/);
  });

  it('filter genre dan rating minimal dikirim sebagai query param works', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.change(screen.getByLabelText('Filter genre'), {
      target: { value: 'Fantasy' },
    });
    fireEvent.change(screen.getByLabelText('Rating minimal'), {
      target: { value: '70' },
    });

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(
        calls.some(
          (url) =>
            url.includes('/api/works') &&
            url.includes('genre=Fantasy') &&
            url.includes('minRating=70'),
        ),
      ).toBe(true);
    });
  });

  it('filter tahun dikirim sebagai query param works', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.change(screen.getByLabelText('Filter tahun rilis'), {
      target: { value: '2026' },
    });

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(calls.some((url) => url.includes('/api/works') && url.includes('year=2026'))).toBe(
        true,
      );
    });
  });
});

describe('Library — tab kategori media', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan jumlah karya per tab', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    // samplePage: 1 novel + 1 manhwa. Tab Manga/Manhwa/Manhua
    // TERPISAH (v1.8.1): manhwa tidak lagi masuk hitungan Manga.
    expect(await screen.findByRole('tab', { name: 'Semua (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Novel (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Manga (0)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Manhwa (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Manhua (0)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Anime (0)' })).toBeInTheDocument();
  });

  it('klik tab Manhwa mengirim type=manhwa saja + paginasi server-side', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('tab', { name: /Manhwa/ }));

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(
        calls.some(
          (url) =>
            url.includes('/api/works') &&
            url.includes('type=manhwa') &&
            !url.includes('manhua') &&
            url.includes('limit=12'),
        ),
      ).toBe(true);
    });
    // Hitungan tab memakai `total` dari response limit=1 per tab.
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(
        calls.some(
          (url) =>
            url.includes('/api/works') && url.includes('type=manhua') && url.includes('limit=1'),
        ),
      ).toBe(true);
    });
  });

  it('klik tab Manhwa memfilter daftar ke manhwa saja', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('tab', { name: /Manhwa/ }));

    // Tunggu hasil filter selesai dimuat (klik tab memicu refetch —
    // selama loading, daftar lama tetap tampil karena placeholderData,
    // jadi ketiadaan Overgeared baru boleh di-assert setelah hitungan
    // berubah ke data baru).
    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 1–1 dari 1 karya')).toBeInTheDocument();
    });
    expect(screen.queryByText('Overgeared')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Manhwa/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('klik tab Anime memakai filter server type=anime dan dropdown ikut berubah', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('tab', { name: /Anime/ }));

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(calls.some((url) => url.includes('/api/works') && url.includes('type=anime'))).toBe(
        true,
      );
    });
    expect((screen.getByLabelText('Filter tipe media') as HTMLSelectElement).value).toBe('anime');
    expect(screen.getByRole('tab', { name: /Anime/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('ubah filter tipe manual membuat tab ikut berubah (sinkron dua arah)', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    expect(screen.getByRole('tab', { name: /Semua/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.change(screen.getByLabelText('Filter tipe media'), {
      target: { value: 'manhwa' },
    });
    expect(screen.getByRole('tab', { name: /Manhwa/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(calls.some((url) => url.includes('/api/works') && url.includes('type=manhwa'))).toBe(
        true,
      );
    });

    fireEvent.change(screen.getByLabelText('Filter tipe media'), {
      target: { value: '' },
    });
    expect(screen.getByRole('tab', { name: /Semua/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('?tab=manga lama = manga murni (manhwa tidak ikut tampil)', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library?tab=manga'],
    );

    expect(await screen.findByRole('tab', { name: /Manga/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // samplePage tidak punya manga murni: daftar kosong, Solo
    // Leveling (manhwa) TIDAK tampil di tab Manga lagi.
    expect(
      await screen.findByText('Tidak ada karya yang cocok dengan filter ini.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Solo Leveling')).not.toBeInTheDocument();
  });

  it('?tab=manhwa di URL langsung mengaktifkan tab Manhwa', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library?tab=manhwa'],
    );

    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Manhwa/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(screen.queryByText('Overgeared')).not.toBeInTheDocument();
    });
  });

  it('?tab tidak valid kembali ke Semua', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library?tab=ngawur'],
    );

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Semua/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Solo Leveling')).toBeInTheDocument();
  });
});

describe('WorkForm', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan error validasi saat title kosong', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library/new" element={<WorkForm />} />
      </Routes>,
      ['/library/new'],
    );

    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));

    expect(await screen.findByText('Judul wajib diisi.')).toBeInTheDocument();
    // Tipe media mandatory (v1.8.1): kosong untuk karya baru.
    expect(screen.getByText('Tipe media wajib dipilih.')).toBeInTheDocument();
    expect((screen.getByLabelText('Tipe media') as HTMLSelectElement).value).toBe('');
    // Tidak ada request create yang dikirim saat validasi gagal
    // (fetch genre/tag untuk dropdown boleh jalan).
    expect(
      fetchMock.mock.calls.some(
        (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('dropdown tipe/status label Title Case, ada Manhua', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) }),
      ),
    );
    renderWithProviders(
      <Routes>
        <Route path="/library/new" element={<WorkForm />} />
      </Routes>,
      ['/library/new'],
    );
    const typeSelect = screen.getByLabelText('Tipe media');
    const typeLabels = [...typeSelect.querySelectorAll('option')].map((o) => o.textContent);
    expect(typeLabels).toContain('Pilih tipe media');
    expect(typeLabels).toContain('Light Novel');
    expect(typeLabels).toContain('Manga');
    expect(typeLabels).toContain('Manhwa');
    expect(typeLabels).toContain('Manhua');
    expect(typeLabels).not.toContain('light novel');
    const statusLabels = [...screen.getByLabelText('Status').querySelectorAll('option')].map(
      (o) => o.textContent,
    );
    expect(statusLabels).toContain('Rencana');
    expect(statusLabels).toContain('Lagi Dibaca');
    expect(statusLabels).toContain('Selesai');
    expect(statusLabels).not.toContain('planned');
    expect(statusLabels).not.toContain('completed');
  });

  it('genre/tag multi-select: pilih beberapa, simpan, buka lagi tetap terpilih', async () => {
    let savedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const json = (data: unknown) =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
      if (url.includes('/api/genres')) return json([{ name: 'isekai', count: 3 }]);
      if (url.includes('/api/tags')) return json([{ name: 'overpowered', count: 2 }]);
      if (url.includes('/api/works') && init?.method === 'POST') {
        savedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return json({ id: 'baru-1', title: 'Judul Baru', mediaType: 'manhua', status: 'planned' });
      }
      if (url.includes('/api/works/baru-1')) {
        return json({
          id: 'baru-1',
          title: 'Judul Baru',
          mediaType: 'manhua',
          status: 'planned',
          genres: (savedBody?.genres as string[]) ?? [],
          tags: (savedBody?.tags as string[]) ?? [],
        });
      }
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/library/new" element={<WorkForm />} />
        <Route path="/library/:id" element={<div>Detail karya</div>} />
      </Routes>,
      ['/library/new'],
    );

    fireEvent.change(screen.getByPlaceholderText('Judul karya'), {
      target: { value: 'Judul Baru' },
    });
    fireEvent.change(screen.getByLabelText('Tipe media'), { target: { value: 'manhua' } });

    // Genre: buka dropdown, centang Action + Isekai (ejaan DB lama
    // "isekai" dipertahankan supaya tidak dobel beda kapitalisasi).
    fireEvent.click(screen.getByRole('button', { name: 'Genre' }));
    fireEvent.click(await screen.findByLabelText('Action'));
    fireEvent.click(screen.getByLabelText('Isekai'));
    expect(screen.getByRole('button', { name: 'Hapus Action' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus Isekai' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('Cari genre'), { key: 'Escape' });

    // Tag: centang Overpowered + tambah baru eksplisit.
    fireEvent.click(screen.getByRole('button', { name: 'Tag' }));
    fireEvent.click(await screen.findByLabelText('Overpowered'));
    fireEvent.change(screen.getByLabelText('Cari tag'), { target: { value: 'dark fantasy' } });
    fireEvent.click(await screen.findByRole('button', { name: /Tambah baru: Dark Fantasy/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Detail karya')).toBeInTheDocument();
    expect((savedBody as Record<string, unknown> | null)?.mediaType).toBe('manhua');
    expect((savedBody as Record<string, unknown> | null)?.genres).toEqual(['Action', 'isekai']);
    expect((savedBody as Record<string, unknown> | null)?.tags).toEqual(['overpowered', 'Dark Fantasy']);
    unmount();

    // Buka lagi (edit): pilihan lama terbaca jadi chip terpilih.
    renderWithProviders(
      <Routes>
        <Route path="/library/:id/edit" element={<WorkForm />} />
      </Routes>,
      ['/library/baru-1/edit'],
    );
    expect(await screen.findByRole('button', { name: 'Hapus Action' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus Isekai' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus Overpowered' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus Dark Fantasy' })).toBeInTheDocument();
    expect((screen.getByLabelText('Tipe media') as HTMLSelectElement).value).toBe('manhua');
  });
});

describe('Negara asal Drama/Series', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('simpan drama tanpa negara ditolak UI, dengan negara lolos', async () => {
    const calls: Array<{ url: string; method?: string; body?: Record<string, unknown> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method,
          body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
        });
        const json = (data: unknown) =>
          Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
        if (url.includes('/api/genres') || url.includes('/api/tags')) return json([]);
        if (init?.method === 'POST') return json({ id: 'd1', title: 'Drama Baru' });
        return json({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/library/new" element={<WorkForm />} />
        <Route path="/library/:id" element={<div>Detail karya</div>} />
      </Routes>,
      ['/library/new'],
    );
    fireEvent.change(screen.getByPlaceholderText('Judul karya'), {
      target: { value: 'Drama Baru' },
    });
    fireEvent.change(screen.getByLabelText('Tipe media'), { target: { value: 'drama' } });
    // Field ditandai wajib saat Drama dipilih.
    expect(screen.getByText('Negara asal *')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(
      await screen.findByText('Negara asal wajib dipilih untuk Drama/Series.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('Negara asal'), { target: { value: 'china' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Detail karya')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body?.mediaType).toBe('drama');
    expect(post?.body?.country).toBe('china');
  });

  it('badge negara di kartu + filter negara Perpustakaan jalan', async () => {
    const dramaPage: WorksPage = {
      items: [
        {
          id: 'd1',
          title: 'Drama China Satu',
          description: '',
          mediaType: 'drama',
          status: 'watching',
          author: '',
          artist: '',
          studio: '',
          publisher: '',
          country: 'china',
        },
        {
          id: 'd2',
          title: 'Drama Korea Satu',
          description: '',
          mediaType: 'drama',
          status: 'planned',
          author: '',
          artist: '',
          studio: '',
          publisher: '',
          country: 'south_korea',
        },
      ],
      total: 2,
      page: 1,
      limit: 12,
      totalPages: 1,
    };
    const fetchMock = vi.fn((url: string) => {
      const json = (data: unknown) =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
      if (url.includes('/api/tags') || url.includes('/api/genres')) return json([]);
      if (url.includes('/api/works')) {
        const parsed = new URL(url, 'http://localhost');
        const country = parsed.searchParams.get('country');
        const type = parsed.searchParams.get('type');
        let items = dramaPage.items;
        if (country) items = items.filter((work) => work.country === country);
        if (type) items = items.filter((work) => type.split(',').includes(work.mediaType));
        return json({ ...dramaPage, items, total: items.length });
      }
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );
    expect(await screen.findByText('Drama China Satu')).toBeInTheDocument();
    expect(screen.getByText('Drama · China')).toBeInTheDocument();
    expect(screen.getByText('Drama · Korea Selatan')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter negara asal'), {
      target: { value: 'china' },
    });
    await waitFor(() => {
      expect(screen.queryByText('Drama Korea Satu')).not.toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes('country=china')),
    ).toBe(true);
  });
});

describe('Library — kepadatan tampilan (v1.6.1)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.removeItem('pfl-library-density');
  });

  it('slider kepadatan tampil dengan default 0 dan grid memakai minmax 320px', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    const slider = screen.getByRole('slider', { name: 'Kepadatan tampilan' });
    expect(slider).toHaveValue('0');
    expect(document.querySelector("div[style*='minmax(320px']")).not.toBeNull();
  });

  it('geser slider ke 5: tersimpan di localStorage dan grid mengecil ke 155px', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    const slider = screen.getByRole('slider', { name: 'Kepadatan tampilan' });
    fireEvent.change(slider, { target: { value: '5' } });

    expect(slider).toHaveValue('5');
    expect(window.localStorage.getItem('pfl-library-density')).toBe('5');
    await waitFor(() => {
      expect(document.querySelector("div[style*='minmax(155px']")).not.toBeNull();
    });
  });

  it('mode list: thumbnail mengecil dari 80px ke 20px di langkah 5', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('button', { name: 'Tampilan list' }));
    // Placeholder cover Overgeared = inisial "O" di dalam div thumbnail.
    const thumb = screen.getByText('O');
    expect(thumb).toHaveStyle({ height: '80px', width: '56px' });

    fireEvent.change(screen.getByRole('slider', { name: 'Kepadatan tampilan' }), {
      target: { value: '5' },
    });
    await waitFor(() => {
      expect(thumb).toHaveStyle({ height: '20px', width: '14px' });
    });
  });

  it('judul kartu grid di-clamp 2 baris dengan area tinggi tetap', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    const title = await screen.findByText('Overgeared');
    expect(title).toHaveClass('line-clamp-2', 'min-h-[2.75rem]');
    // Judul lengkap tetap tersedia lewat tooltip.
    expect(title).toHaveAttribute('title', 'Overgeared');
  });

  it('cover yang gagal load diganti placeholder inisial, bukan ikon rusak', async () => {
    const pageWithCover: WorksPage = {
      total: 2,
      page: 1,
      limit: 12,
      totalPages: 1,
      items: [
        { ...samplePage.items[0]!, coverPath: 'covers/overgeared.jpg' },
        samplePage.items[1]!,
      ],
    };
    vi.stubGlobal('fetch', mockFetchForWorks(pageWithCover));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    const img = await screen.findByAltText('Cover Overgeared');
    expect(img.tagName).toBe('IMG');
    fireEvent.error(img);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('O')).toBeInTheDocument();
  });

  it('nilai tersimpan di localStorage dipakai saat load', async () => {
    window.localStorage.setItem('pfl-library-density', '3');
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    expect(screen.getByRole('slider', { name: 'Kepadatan tampilan' })).toHaveValue('3');
    expect(document.querySelector("div[style*='minmax(205px']")).not.toBeNull();
  });
});

describe('Library — pagination adaptif (v1.7.5)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.removeItem('pfl-library-density');
  });

  // 25 karya: 20 novel (Karya 1–20) + 5 manhwa (Karya 21–25). Di jsdom
  // kolom grid tidak bisa diukur (tanpa layout) → fallback hitungan
  // density 0 di lebar default 1616px = 4 kolom → pageSize grid 12.
  function makeManyWorks(): WorksPage {
    const items: WorksPage['items'] = Array.from({ length: 25 }, (_, i) => {
      const n = i + 1;
      return {
        id: `work-${n}`,
        title: `Karya ${n}`,
        description: `Deskripsi karya ${n}.`,
        mediaType: n <= 20 ? 'novel' : 'manhwa',
        status: 'reading',
        releaseYear: 2020,
        author: 'Author',
        artist: '',
        studio: '',
        publisher: '',
        rating: 80,
        genres: ['Fantasy'],
        tags: [],
      };
    });
    return { items, total: 25, page: 1, limit: 12, totalPages: 3 };
  }

  function renderLibrary() {
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );
  }

  function worksCalls(fetchMock: ReturnType<typeof vi.fn>) {
    // Panggilan daftar utama saja — hitungan tab memakai limit=1 dan
    // harus dibedakan dari limit=12 (substring 'limit=1' ada di keduanya).
    return fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => {
        if (!url.includes('/api/works')) return false;
        const limit = new URL(url, 'http://localhost').searchParams.get('limit');
        return limit !== '1';
      });
  }

  it('pindah halaman dengan tombol nomor menampilkan karya halaman itu', async () => {
    const fetchMock = mockFetchForWorks(makeManyWorks());
    vi.stubGlobal('fetch', fetchMock);
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1–12 dari 25 karya')).toBeInTheDocument();
    expect(screen.queryByText('Karya 13')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));
    // Tunggu ITEM halaman baru (bukan hitungannya — hitungan berubah
    // begitu state page berubah, sementara item lama masih tampil
    // karena placeholderData sampai fetch selesai).
    expect(await screen.findByText('Karya 13')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    expect(screen.getByText('Karya 24')).toBeInTheDocument();
    expect(screen.queryByText('Karya 1')).not.toBeInTheDocument();
    expect(
      worksCalls(fetchMock).some((url) => url.includes('page=2') && url.includes('limit=12')),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 3' }));
    expect(await screen.findByText('Karya 25')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 25–25 dari 25 karya')).toBeInTheDocument();
    expect(screen.queryByText('Karya 13')).not.toBeInTheDocument();
    expect(
      worksCalls(fetchMock).some((url) => url.includes('page=3') && url.includes('limit=12')),
    ).toBe(true);
  });

  it('tombol Sebelumnya/Berikutnya nonaktif di ujung + aria-current di halaman aktif', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(makeManyWorks()));
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Halaman sebelumnya' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Halaman berikutnya' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Halaman 1' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Halaman berikutnya' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Halaman sebelumnya' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Halaman 2' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 3' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 25–25 dari 25 karya')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Halaman berikutnya' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Halaman sebelumnya' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    });
  });

  it('filter berubah me-reset ke halaman 1', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(makeManyWorks()));
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    });

    // Pindah ke tab Manhwa: hanya 5 manhwa yang cocok, satu halaman.
    fireEvent.click(screen.getByRole('tab', { name: /Manhwa/ }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 1–5 dari 5 karya')).toBeInTheDocument();
    });
    expect(screen.getByText('Karya 21')).toBeInTheDocument();
    expect(screen.queryByText('Karya 1')).not.toBeInTheDocument();
    expect(screen.getAllByText('Karya 21')).toHaveLength(1);
    // Satu halaman → kontrol nomor halaman tidak tampil.
    expect(screen.queryByRole('button', { name: 'Halaman 2' })).not.toBeInTheDocument();
  });

  it('geser density ke 5 mengubah page size jadi 27 dan reset ke halaman 1', async () => {
    const fetchMock = mockFetchForWorks(makeManyWorks());
    vi.stubGlobal('fetch', fetchMock);
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    });

    // Density 5 = kartu paling kecil: fallback hitungan jsdom 9 kolom
    // (lebar default 1616px) → pageSize 9 × 3 = 27, semua 25 karya
    // muat di satu halaman, kembali ke halaman 1.
    fireEvent.change(screen.getByRole('slider', { name: 'Kepadatan tampilan' }), {
      target: { value: '5' },
    });
    expect(await screen.findByText('Karya 25')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1–25 dari 25 karya')).toBeInTheDocument();
    expect(screen.getByText('Karya 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Halaman 2' })).not.toBeInTheDocument();
    expect(
      worksCalls(fetchMock).some((url) => url.includes('limit=27') && url.includes('page=1')),
    ).toBe(true);
  });

  it('list view berpaginasi dengan page size 12 tetap (tidak ikut density)', async () => {
    const fetchMock = mockFetchForWorks(makeManyWorks());
    vi.stubGlobal('fetch', fetchMock);
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tampilan list' }));
    expect(screen.getByText('Menampilkan 1–12 dari 25 karya')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));
    expect(await screen.findByText('Karya 13')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    expect(
      worksCalls(fetchMock).some((url) => url.includes('page=2') && url.includes('limit=12')),
    ).toBe(true);

    // Geser density di list view: page size tetap 12, tidak ada fetch limit=27.
    fireEvent.change(screen.getByRole('slider', { name: 'Kepadatan tampilan' }), {
      target: { value: '5' },
    });
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 13–24 dari 25 karya')).toBeInTheDocument();
    });
    expect(worksCalls(fetchMock).some((url) => url.includes('limit=27'))).toBe(false);
  });

  it('tidak ada request page=2 saat hanya 1 halaman', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderLibrary();

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1–2 dari 2 karya')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Halaman 2' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Halaman berikutnya' })).not.toBeInTheDocument();

    expect(worksCalls(fetchMock).some((url) => url.includes('page=2'))).toBe(false);
  });
});
