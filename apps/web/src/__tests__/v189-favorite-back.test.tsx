import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CharacterDetail from '../pages/CharacterDetail';
import Characters from '../pages/Characters';
import PersonDetail from '../pages/PersonDetail';
import Persons from '../pages/Persons';
import type { PersonDetail as PersonDetailData } from '../lib/cast';
import type { Character } from '../lib/knowledge';

// v1.8.9 — REGRESI bug laporan user 14 Des 2026: klik hati Favorit di
// daftar Karakter lalu BACK, hati kembali kosong (harus diklik ulang).
//
// Penyebab: tombol hati di kartu daftar berada DI DALAM <Link> kartu.
// React Router 6 (useLinkClickHandler) TIDAK memeriksa
// event.defaultPrevented — preventDefault() di onClick tombol tidak
// menghentikan navigasi programatiknya. Klik hati ikut menavigasi ke
// halaman detail; saat BACK, daftar me-mount ulang dengan cache list
// yang masih segar (staleTime 30 dtk, produksi) dan belum ter-invalidasi
// karena PATCH masih jalan — hati tampil kosong. Test ini memakai
// QueryClient dengan staleTime produksi (30 dtk) + mock server
// stateful (PATCH benar-benar mengubah state) supaya alur itu
// tertangkap; test lama (favorites.test.tsx) memakai staleTime 0 dan
// mock list statis sehingga bug ini lolos.

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000 },
    },
  });
}

type ServerCharacter = Character & { isFavorite: number };

function mockServer() {
  const server: Record<string, ServerCharacter> = {
    'leo-plove': {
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
    },
    grid: {
      id: 'grid',
      workId: 'overgeared',
      name: 'Grid',
      altNames: [],
      portraitPath: null,
      description: 'Pemain Satisfy yang jadi blacksmith legendaris.',
      personality: '',
      abilities: [],
      affiliations: [],
      firstAppearance: null,
      detailImportant: 1,
      isFavorite: 1,
      role: 'main',
      relationships: [],
      appearances: [],
    },
  };
  const calls: { url: string; init?: RequestInit }[] = [];
  const body = (data: unknown, ok = true, status = 200) => ({
    ok,
    status,
    json: () => Promise.resolve(data),
  });
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (typeof init?.method === 'string' && init.method === 'PATCH') {
      const parsed = JSON.parse(String(init.body ?? '{}')) as { isFavorite?: boolean };
      const id = url.includes('leo-plove') ? 'leo-plove' : 'grid';
      const current = server[id];
      if (parsed.isFavorite !== undefined && current !== undefined) {
        server[id] = { ...current, isFavorite: parsed.isFavorite ? 1 : 0 };
      }
      return Promise.resolve(body(server[id]));
    }
    if (url.includes('/api/characters/leo-plove')) {
      return Promise.resolve(body({ ...server['leo-plove'] }));
    }
    if (url.includes('/api/characters/grid')) {
      return Promise.resolve(body({ ...server.grid }));
    }
    if (url.includes('/api/characters')) {
      const favoritesOnly = url.includes('favorite=true');
      const items = Object.values(server).filter(
        (character) => !favoritesOnly || character.isFavorite === 1,
      );
      return Promise.resolve(
        body({ items, total: items.length, page: 1, limit: 12, totalPages: 1 }),
      );
    }
    if (url.includes('/api/works')) {
      return Promise.resolve(
        body({
          items: [
            { id: 'legendary-hero', title: 'The Legendary Hero' },
            { id: 'overgeared', title: 'Overgeared' },
          ],
          total: 2,
          page: 1,
          limit: 100,
          totalPages: 1,
        }),
      );
    }
    return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100, totalPages: 0 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls, server };
}

function LocationDisplay() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function pathname() {
  return screen.getByTestId('location').textContent;
}

function renderApp(initialEntries: string[]) {
  const client = createClient();
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <LocationDisplay />
        <Routes>
          <Route path="/characters" element={<Characters />} />
          <Route path="/characters/:id" element={<CharacterDetail />} />
        </Routes>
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

describe('Favorit karakter — tetap tersimpan setelah navigasi kembali (v1.8.9)', () => {
  it('daftar: klik hati TIDAK menavigasi ke detail dan hati langsung terisi', async () => {
    mockServer();
    renderApp(['/characters']);
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    // Tanpa perbaikan: klik ini ikut menavigasi ke /characters/leo-plove
    // (tombol berada di dalam <Link> kartu; RR6 mengabaikan preventDefault).
    // toHaveTextContent('/characters') TIDAK cukup — '/characters/leo-plove'
    // mengandung substring itu; pakai perbandingan persis + penanda yang
    // hanya ada di halaman daftar (kolom pencarian).
    expect(pathname()).toBe('/characters');
    expect(screen.getByPlaceholderText('Cari karakter…')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    });
  });

  it('daftar: toggle hati lalu ke detail lalu BACK — hati di daftar tetap terisi', async () => {
    mockServer();
    renderApp(['/characters']);
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    });
    // Masuk ke detail lewat nama kartu, lalu BACK (persis alur user).
    fireEvent.click(screen.getByText('Leo Plove'));
    await screen.findByText('Pahlawan Awal yang bereinkarnasi jadi siswa akademi.');
    expect(pathname()).toBe('/characters/leo-plove');
    // Detail juga harus menampilkan hati terisi.
    expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(pathname()).toBe('/characters');
    // Setelah BACK, hati di daftar harus LANGSUNG terisi — tanpa menunggu
    // refetch dan tanpa klik ulang. Inilah gejala yang dilaporkan user:
    // sesaat setelah BACK hati tampil kosong (cache list masih lama).
    expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
  });

  it('detail: toggle hati lalu BACK — hati di daftar tetap terisi', async () => {
    mockServer();
    renderApp(['/characters']);
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByText('Leo Plove'));
    await screen.findByText('Pahlawan Awal yang bereinkarnasi jadi siswa akademi.');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(pathname()).toBe('/characters');
    expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
  });

  it('daftar: batalkan favorit lalu BACK dari detail — hati kembali kosong', async () => {
    mockServer();
    renderApp(['/characters']);
    await screen.findByText('Grid');
    // Grid sudah favorit; batalkan dari daftar.
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Grid dari favorit' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Tandai Grid sebagai favorit' })).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Grid'));
    await screen.findByText('Pemain Satisfy yang jadi blacksmith legendaris.');
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(pathname()).toBe('/characters');
    expect(screen.getByRole('button', { name: 'Tandai Grid sebagai favorit' })).toBeTruthy();
  });

  it('daftar: karakter yang baru difavoritkan muncul di filter Favorit', async () => {
    mockServer();
    renderApp(['/characters']);
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Favorit' }));
    await waitFor(() => {
      expect(screen.getByText('Leo Plove')).toBeTruthy();
      expect(screen.getByText('Grid')).toBeTruthy();
      expect(screen.queryByText('Leo Plove')).not.toBeNull();
    });
  });
});

describe('Favorit pemeran — tetap tersimpan setelah navigasi kembali (v1.8.9)', () => {
  const biasa: PersonDetailData = {
    id: 'person-biasa',
    name: 'Pemeran Biasa',
    biography: null,
    profilePath: null,
    occupation: 'Aktor',
    nationality: null,
    detailImportant: true,
    isFavorite: 0,
    credits: [],
  };

  function renderPersonsApp(initialEntries: string[]) {
    const server: Record<string, PersonDetailData> = {
      'person-biasa': { ...biasa },
    };
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (typeof init?.method === 'string' && init.method === 'PATCH') {
          const parsed = JSON.parse(String(init.body ?? '{}')) as { isFavorite?: boolean };
          const current = server['person-biasa'];
          if (parsed.isFavorite !== undefined && current !== undefined) {
            server['person-biasa'] = {
              ...current,
              isFavorite: parsed.isFavorite ? 1 : 0,
            };
          }
          return Promise.resolve(body(server['person-biasa']));
        }
        if (url.includes('/socials')) {
          return Promise.resolve(body({ items: [] }));
        }
        if (url.includes('/api/persons/person-biasa')) {
          return Promise.resolve(body(server['person-biasa']));
        }
        if (url.includes('/api/persons')) {
          const parsed = new URL(url, 'http://test');
          let items = Object.values(server);
          if (parsed.searchParams.get('favorite') === 'true') {
            items = items.filter((person) => person.isFavorite === 1);
          }
          return Promise.resolve(
            body({ items, total: items.length, page: 1, limit: 12, totalPages: 1 }),
          );
        }
        return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100, totalPages: 0 }));
      }),
    );
    const client = createClient();
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={initialEntries}>
          <LocationDisplay />
          <Routes>
            <Route path="/persons" element={<Persons />} />
            <Route path="/persons/:id" element={<PersonDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('daftar: klik hati TIDAK menavigasi ke detail dan hati langsung terisi', async () => {
    renderPersonsApp(['/persons']);
    await screen.findByText('Pemeran Biasa');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Pemeran Biasa sebagai favorit' }));
    expect(pathname()).toBe('/persons');
    expect(screen.getByPlaceholderText('Cari pemeran…')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Pemeran Biasa dari favorit' })).toBeTruthy();
    });
  });

  it('detail: toggle hati lalu BACK — hati di daftar langsung terisi', async () => {
    renderPersonsApp(['/persons']);
    await screen.findByText('Pemeran Biasa');
    fireEvent.click(screen.getByText('Pemeran Biasa'));
    await screen.findByText('Filmografi (0)');
    expect(pathname()).toBe('/persons/person-biasa');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Pemeran Biasa sebagai favorit' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Pemeran Biasa dari favorit' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(pathname()).toBe('/persons');
    expect(screen.getByRole('button', { name: 'Hapus Pemeran Biasa dari favorit' })).toBeTruthy();
  });
});

describe('Favorit karakter — rollback saat PATCH gagal (v1.8.9)', () => {
  it('detail: PATCH 500 — hati optimistis batal dan kembali kosong', async () => {
    const { fetchMock } = mockServer();
    const failBody = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    // PATCH ditahan (deferred) supaya state optimistis sempat diamati,
    // baru digagalkan — kalau mock langsung resolve, rollback terjadi
    // sebelum waitFor sempat melihat hati terisi.
    let resolvePatch!: (value: unknown) => void;
    const patchGate = new Promise((resolve) => {
      resolvePatch = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (typeof init?.method === 'string' && init.method === 'PATCH') {
          return patchGate;
        }
        return fetchMock(url, init);
      }),
    );
    renderApp(['/characters/leo-plove']);
    await screen.findByText('Pahlawan Awal yang bereinkarnasi jadi siswa akademi.');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    // Optimistis: hati langsung terisi walau PATCH belum tentu berhasil.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hapus Leo Plove dari favorit' })).toBeTruthy();
    });
    // PATCH gagal: rollback — hati kembali kosong (bukan nyangkut terisi).
    resolvePatch(failBody({ error: { message: 'gagal' } }, false, 500));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' })).toBeTruthy();
    });
  });
});
