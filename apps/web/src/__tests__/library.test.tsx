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
    expect(screen.getByText('Menampilkan 2 dari 2 karya')).toBeInTheDocument();
  });

  it('menampilkan EmptyState saat list kosong', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(emptyPage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    expect(await screen.findByText('Belum ada judul di library')).toBeInTheDocument();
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

    // samplePage: 1 novel + 1 manhwa.
    expect(await screen.findByRole('tab', { name: 'Semua (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Novel (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Manga (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Anime (0)' })).toBeInTheDocument();
  });

  it('klik tab Manga mengirim type koma + paginasi server-side', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('tab', { name: /Manga/ }));

    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(
        calls.some(
          (url) =>
            url.includes('/api/works') &&
            url.includes('type=manga') &&
            url.includes('manhwa') &&
            url.includes('manhua') &&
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
            url.includes('/api/works') && url.includes('type=manga') && url.includes('limit=1'),
        ),
      ).toBe(true);
    });
  });

  it('klik tab Manga memfilter daftar ke manga/manhwa/manhua', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library'],
    );

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('tab', { name: /Manga/ }));

    // Tunggu hasil filter selesai dimuat (klik tab memicu refetch — selama
    // loading, daftar kosong sesaat, jadi jangan assert dari ketiadaan saja).
    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.queryByText('Overgeared')).not.toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1 dari 1 karya')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Manga/ })).toHaveAttribute('aria-selected', 'true');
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
    expect(screen.getByRole('tab', { name: /Manga/ })).toHaveAttribute('aria-selected', 'true');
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

  it('?tab=manga di URL langsung mengaktifkan tab Manga', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ['/library?tab=manga'],
    );

    // Tunggu data termuat dulu (sebelum itu spinner, Overgeared memang
    // belum ada — jangan jadikan itu bukti filter bekerja).
    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Manga/ })).toHaveAttribute('aria-selected', 'true');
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
    // Tidak ada request create yang dikirim saat validasi gagal.
    expect(fetchMock).not.toHaveBeenCalled();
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

describe('Library — infinite scroll (v1.7.2)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  // 25 karya: 20 novel (Karya 1–20) + 5 manhwa (Karya 21–25), limit 12
  // berarti 3 halaman server (12 + 12 + 1).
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

  it('Muat lagi memuat halaman berikutnya dan menambahkan item tanpa duplikat', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(makeManyWorks()));
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 12 dari 25 karya')).toBeInTheDocument();
    expect(screen.queryByText('Karya 13')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Muat lagi' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 24 dari 25 karya')).toBeInTheDocument();
    });
    expect(screen.getByText('Karya 13')).toBeInTheDocument();
    expect(screen.getByText('Karya 24')).toBeInTheDocument();
    // Item halaman pertama tidak dobel setelah halaman kedua ditambahkan.
    expect(screen.getAllByText('Karya 1')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Muat lagi' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 25 dari 25 karya')).toBeInTheDocument();
    });
    expect(screen.getByText('Karya 25')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Muat lagi' })).not.toBeInTheDocument();
    expect(screen.getByText('Semua karya sudah ditampilkan.')).toBeInTheDocument();
  });

  it('filter berubah me-reset ke halaman pertama', async () => {
    vi.stubGlobal('fetch', mockFetchForWorks(makeManyWorks()));
    renderLibrary();

    expect(await screen.findByText('Karya 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Muat lagi' }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 24 dari 25 karya')).toBeInTheDocument();
    });

    // Pindah ke tab Manga: hanya 5 manhwa yang cocok, satu halaman.
    fireEvent.click(screen.getByRole('tab', { name: /Manga/ }));
    await waitFor(() => {
      expect(screen.getByText('Menampilkan 5 dari 5 karya')).toBeInTheDocument();
    });
    expect(screen.getByText('Karya 21')).toBeInTheDocument();
    expect(screen.queryByText('Karya 1')).not.toBeInTheDocument();
    expect(screen.getAllByText('Karya 21')).toHaveLength(1);
  });

  it('tidak ada request halaman berikutnya saat sudah di halaman terakhir', async () => {
    const fetchMock = mockFetchForWorks(samplePage);
    vi.stubGlobal('fetch', fetchMock);
    renderLibrary();

    expect(await screen.findByText('Overgeared')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Muat lagi' })).not.toBeInTheDocument();
    expect(screen.getByText('Semua karya sudah ditampilkan.')).toBeInTheDocument();

    const calls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calls.some((url) => url.includes('page=2'))).toBe(false);
  });
});
