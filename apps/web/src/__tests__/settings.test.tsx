import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Settings from '../pages/Settings';
import { PREFERENCES_STORAGE_KEY } from '../lib/settings';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWithProviders(ui: React.ReactElement, initialEntry = '/') {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const dashboardData = {
  works: 2,
  characters: 5,
  universes: 1,
  events: 3,
  notes: 4,
  discussions: 0,
  theories: 1,
  inProgress: 1,
  completed: 0,
  recentlyAdded: [],
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes('/api/export')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        blob: () => Promise.resolve(new Blob(['{"works":[]}'], { type: 'application/json' })),
      });
    }
    if (url.includes('/api/backup')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        blob: () => Promise.resolve(new Blob(['db-bytes'])),
      });
    }
    if (url.includes('/api/import') && init?.method === 'POST') {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ imported: 3, skipped: 1 }),
      });
    }
    if (url.includes('/api/dashboard')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(dashboardData),
      });
    }
    if (url.includes('/api/health')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ status: 'ok', version: '0.1.0' }),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

describe('Settings', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock'),
      revokeObjectURL: vi.fn(),
    });
  });

  it('menampilkan jumlah data dari dashboard dan versi aplikasi', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Settings />} />
      </Routes>,
      '/?tab=data',
    );

    expect(await screen.findByText('v0.1.0')).toBeInTheDocument();
    expect(screen.getByText('Karya')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument(); // karakter
  });

  it('tombol Export JSON mengunduh dari /api/export', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Settings />} />
      </Routes>,
      '/?tab=data',
    );

    await screen.findByText('v0.1.0');
    fireEvent.click(screen.getByRole('button', { name: /Export JSON/ }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/export'))).toBe(true);
    });
  });

  it('tombol Backup Database mengunduh dari /api/backup', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Settings />} />
      </Routes>,
      '/?tab=data',
    );

    await screen.findByText('v0.1.0');
    fireEvent.click(screen.getByRole('button', { name: /Backup Database/ }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/backup'))).toBe(true);
    });
  });

  it('import JSON menampilkan ringkasan imported/skipped', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Settings />} />
      </Routes>,
      '/?tab=data',
    );

    await screen.findByText('v0.1.0');
    const file = new File(['{"works":[]}'], 'export.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('Pilih file JSON untuk import'), {
      target: { files: [file] },
    });

    expect(await screen.findByText(/Import selesai: 3 diimpor/)).toBeInTheDocument();
    expect(screen.getByText(/1 dilewati/)).toBeInTheDocument();
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes('/api/import') &&
            (init as RequestInit | undefined)?.method === 'POST',
        ),
      ).toBe(true);
    });
  });

  it('preferensi tersimpan di localStorage dan dimuat kembali', async () => {
    vi.stubGlobal('fetch', mockFetch());
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ theme: 'light', pageSize: 50, showSpoilers: false }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Settings />} />
      </Routes>,
      '/',
    );

    expect(await screen.findByLabelText('Tema')).toBeInTheDocument();
    expect((screen.getByLabelText('Tema') as HTMLSelectElement).value).toBe('light');
    expect((screen.getByLabelText('Item per halaman') as HTMLSelectElement).value).toBe('50');
    expect((screen.getByLabelText('Tampilkan konten spoiler') as HTMLInputElement).checked).toBe(
      false,
    );

    // Mengubah tema menulis kembali ke localStorage.
    fireEvent.change(screen.getByLabelText('Tema'), {
      target: { value: 'dark' },
    });
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}') as {
      theme?: string;
    };
    expect(saved.theme).toBe('dark');
  });
});
