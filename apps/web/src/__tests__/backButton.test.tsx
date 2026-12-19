import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import BackButton from '../components/BackButton';
import CharacterDetail from '../pages/CharacterDetail';
import { hasPreviousHistoryEntry } from '../lib/navigation';
import type { Character } from '../lib/knowledge';

// v1.8.11 — REGRESI laporan user 19 Des 2026: halaman detail (mis.
// detail karakter He Yan) tidak punya tombol kembali di dalam aplikasi
// — hanya "Lihat Grafik" + "Edit". Pengguna yang membuka detail
// langsung dari tautan tidak bisa kembali tanpa tombol BACK browser.
//
// Perbaikan: komponen bersama BackButton di semua 11 halaman detail.
// Selama ada entri history sebelumnya, kembali ke entri itu
// (navigate(-1)) supaya URL daftar beserta query filter-nya pulih —
// sama seperti BACK browser (filter list tersimpan di URL sejak
// v1.8.10). Kalau halaman dibuka langsung (tidak ada history),
// jatuh ke halaman daftar induk `fallbackTo`.

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function setHistoryIdx(idx: number | null) {
  // jsdom: state history browser disetel lewat replaceState.
  // MemoryRouter memakai history memorinya sendiri, jadi state ini
  // hanya dibaca helper hasPreviousHistoryEntry.
  window.history.replaceState(idx === null ? null : { idx }, '');
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  setHistoryIdx(null);
});

describe('hasPreviousHistoryEntry', () => {
  it('false bila state history kosong', () => {
    setHistoryIdx(null);
    expect(hasPreviousHistoryEntry()).toBe(false);
  });

  it('false bila idx = 0 (entri pertama, dibuka langsung)', () => {
    setHistoryIdx(0);
    expect(hasPreviousHistoryEntry()).toBe(false);
  });

  it('true bila idx > 0 (ada entri sebelumnya)', () => {
    setHistoryIdx(1);
    expect(hasPreviousHistoryEntry()).toBe(true);
  });

  it('false bila state ada tapi tanpa idx', () => {
    window.history.replaceState({}, '');
    expect(hasPreviousHistoryEntry()).toBe(false);
  });
});

describe('BackButton', () => {
  function renderBackButton(initialEntries: string[]) {
    const client = createClient();
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route
              path="/characters"
              element={
                <>
                  <LocationProbe />
                  <div>Daftar Karakter</div>
                </>
              }
            />
            <Route
              path="/characters/:id"
              element={
                <>
                  <LocationProbe />
                  <BackButton fallbackTo="/characters" />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('kembali ke entri sebelumnya beserta query filter-nya', () => {
    setHistoryIdx(1);
    renderBackButton(['/characters?favorite=true', '/characters/leo-plove']);
    expect(screen.getByTestId('location')).toHaveTextContent('/characters/leo-plove');
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/characters?favorite=true');
    expect(screen.getByText('Daftar Karakter')).toBeTruthy();
  });

  it('jatuh ke daftar induk bila dibuka langsung tanpa history', () => {
    setHistoryIdx(0);
    renderBackButton(['/characters/leo-plove']);
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/characters');
    expect(screen.getByText('Daftar Karakter')).toBeTruthy();
  });
});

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

function mockCharacterFetch() {
  const fetchMock = vi.fn((url: string) => {
    const body = (data: unknown) => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data),
    });
    if (url.includes('/api/characters/leo-plove')) {
      return Promise.resolve(body(leoCharacter));
    }
    return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
  });
  vi.stubGlobal('fetch', fetchMock);
}

describe('Tombol Kembali di halaman detail', () => {
  it('CharacterDetail menampilkan tombol Kembali di samping Lihat Grafik', async () => {
    mockCharacterFetch();
    setHistoryIdx(0);
    const client = createClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/characters/leo-plove']}>
          <Routes>
            <Route path="/characters" element={<div>Daftar Karakter</div>} />
            <Route path="/characters/:id" element={<CharacterDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Leo Plove');
    const backButton = screen.getByRole('button', { name: 'Kembali' });
    expect(backButton).toBeTruthy();
    // Di sampingnya tetap ada tombol yang sudah ada sebelumnya.
    expect(screen.getByRole('button', { name: /Lihat Grafik/ })).toBeTruthy();
    // Tanpa history sebelumnya, klik Kembali jatuh ke daftar karakter.
    fireEvent.click(backButton);
    await waitFor(() => {
      expect(screen.getByText('Daftar Karakter')).toBeTruthy();
    });
  });
});
