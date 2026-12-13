import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CharacterDetail from '../pages/CharacterDetail';
import Characters from '../pages/Characters';
import type { Character } from '../lib/knowledge';

// v1.8.4 — Karakter Favorit (web): toggle hati sekali klik tanpa
// mode Edit di daftar + detail, filter Favorit di daftar, PATCH
// { isFavorite } ke API.

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

const leoCharacter: Character = {
  id: 'leo-plove',
  workId: 'legendary-hero-academy-honors-student',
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
};

function mockFetch() {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    if (typeof init?.method === 'string' && init.method === 'PATCH') {
      const parsed = JSON.parse(String(init.body ?? '{}')) as { isFavorite?: boolean };
      const target = url.includes('leo-plove') ? leoCharacter : gridCharacter;
      return Promise.resolve(body({ ...target, isFavorite: parsed.isFavorite === true ? 1 : 0 }));
    }
    if (url.includes('/api/characters/leo-plove')) {
      return Promise.resolve(body(leoCharacter));
    }
    if (url.includes('/api/characters/grid')) {
      return Promise.resolve(body(gridCharacter));
    }
    if (url.includes('/api/characters')) {
      const favoritesOnly = url.includes('favorite=true');
      const items = favoritesOnly ? [gridCharacter] : [leoCharacter, gridCharacter];
      return Promise.resolve(
        body({ items, total: items.length, page: 1, limit: 12, totalPages: 1 }),
      );
    }
    return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100, totalPages: 0 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

function renderDetail(initialEntries: string[]) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/characters/:id" element={<CharacterDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderCharacters() {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/characters']}>
        <Routes>
          <Route path="/characters" element={<Characters />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('Karakter Favorit — web (v1.8.4)', () => {
  it('detail: tombol Favoritkan mengirim PATCH isFavorite=true tanpa mode Edit', async () => {
    const { calls } = mockFetch();
    renderDetail(['/characters/leo-plove']);
    await screen.findByText('Leo Plove');
    // Tanpa klik Edit: tombol favorit sudah ada (aksi cepat).
    const button = screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' });
    expect(button).toBeTruthy();
    fireEvent.click(button);
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.url.includes('/api/characters/leo-plove') && call.init?.method === 'PATCH',
      );
      expect(patch).toBeDefined();
      expect(patch?.init?.body).toBe(JSON.stringify({ isFavorite: true }));
    });
  });

  it('detail: karakter favorit menampilkan tombol Favorit (terisi)', async () => {
    mockFetch();
    renderDetail(['/characters/grid']);
    await screen.findByText('Grid');
    expect(screen.getByRole('button', { name: 'Hapus Grid dari favorit' })).toBeTruthy();
  });

  it('daftar: filter Favorit memanggil API ?favorite=true', async () => {
    const { calls } = mockFetch();
    renderCharacters();
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByRole('button', { name: 'Favorit' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url.includes('favorite=true'))).toBe(true);
    });
    // Setelah filter aktif, hanya karakter favorit yang tampil.
    await waitFor(() => {
      expect(screen.queryByText('Leo Plove')).toBeNull();
      expect(screen.getByText('Grid')).toBeTruthy();
    });
  });

  it('daftar: tombol hati di kartu mengirim PATCH tanpa mode Edit', async () => {
    const { calls } = mockFetch();
    renderCharacters();
    await screen.findByText('Leo Plove');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' }));
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.url.includes('/api/characters/leo-plove') && call.init?.method === 'PATCH',
      );
      expect(patch).toBeDefined();
      expect(patch?.init?.body).toBe(JSON.stringify({ isFavorite: true }));
    });
  });
});
