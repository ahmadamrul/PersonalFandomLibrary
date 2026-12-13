import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CharacterDetail from '../pages/CharacterDetail';
import type { Character } from '../lib/knowledge';

// v1.8.5 — Ikon love di detail karakter diperjelas: tombol hati BESAR
// menempel di pojok foto utama (bukan lagi tombol ghost kecil di
// header), sekali klik tanpa mode Edit, hati merah terisi = favorit.
// Tetap privat + state/mutation favorit yang sama seperti v1.8.4.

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
  ...leoCharacter,
  id: 'grid',
  name: 'Grid',
  altNames: [],
  isFavorite: 1,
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

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('Ikon love detail karakter — web (v1.8.5)', () => {
  it('tombol hati besar di foto mengirim PATCH isFavorite=true tanpa mode Edit', async () => {
    const { calls } = mockFetch();
    renderDetail(['/characters/leo-plove']);
    await screen.findByText('Leo Plove');
    const button = screen.getByRole('button', { name: 'Tandai Leo Plove sebagai favorit' });
    expect(button).toBeTruthy();
    // Tombolnya besar dan menempel di foto (bukan ghost kecil header).
    expect(button.className).toContain('h-11');
    expect(button.className).toContain('rounded-full');
    fireEvent.click(button);
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.url.includes('/api/characters/leo-plove') && call.init?.method === 'PATCH',
      );
      expect(patch).toBeDefined();
      expect(patch?.init?.body).toBe(JSON.stringify({ isFavorite: true }));
    });
  });

  it('karakter favorit menampilkan hati terisi + label Favorit', async () => {
    mockFetch();
    renderDetail(['/characters/grid']);
    await screen.findByText('Grid');
    expect(screen.getByRole('button', { name: 'Hapus Grid dari favorit' })).toBeTruthy();
    expect(screen.getByText('Favorit')).toBeTruthy();
  });
});
