import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CharacterDetail from '../pages/CharacterDetail';
import type { Character } from '../lib/knowledge';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderCharacterDetail(initialEntries: string[]) {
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

const leoCharacter: Character = {
  id: 'leo-plove',
  workId: 'legendary-hero-academy-honors-student',
  name: 'Leo Plove',
  altNames: ['Kyle', 'Leo Plov'],
  portraitPath: 'portraits/leo.jpg',
  description: 'Pahlawan Awal yang bereinkarnasi jadi siswa akademi.',
  personality: 'Tenang dan kuat.',
  abilities: ['Pedang'],
  affiliations: ['Lumine'],
  firstAppearance: 'Ch. 1',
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
  relationships: [],
  appearances: [],
};

function mockFetch(portraitPost: { ok: boolean; body: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    if (url.includes('/api/characters/leo-plove/portrait')) {
      return Promise.resolve(body(portraitPost.body, portraitPost.ok, portraitPost.ok ? 200 : 400));
    }
    if (url.includes('/api/characters/leo-plove')) {
      return Promise.resolve(body(leoCharacter));
    }
    if (url.includes('/api/characters/grid')) {
      return Promise.resolve(body(gridCharacter));
    }
    if (url.includes('/api/works')) {
      return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
    }
    return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('CharacterDetail — portrait (v1.7.3)', () => {
  it('menampilkan portrait tersimpan lewat /api/portraits/, bukan path mentah', async () => {
    mockFetch({ ok: true, body: leoCharacter });
    renderCharacterDetail(['/characters/leo-plove']);
    const img = await screen.findByAltText('Potret Leo Plove');
    expect(img.getAttribute('src')).toBe('/api/portraits/leo.jpg');
  });

  it('menampilkan inisial bila belum ada portrait', async () => {
    mockFetch({ ok: true, body: gridCharacter });
    renderCharacterDetail(['/characters/grid']);
    await screen.findByText('Grid');
    expect(screen.queryByAltText('Potret Grid')).toBeNull();
    expect(screen.getByText('G')).toBeTruthy();
  });

  it('Ganti Foto memasang portrait dari URL dan menampilkan pesan sukses', async () => {
    const { calls } = mockFetch({
      ok: true,
      body: { ...leoCharacter, portraitPath: 'portraits/leo-new.jpg' },
    });
    renderCharacterDetail(['/characters/leo-plove']);
    await screen.findByAltText('Potret Leo Plove');
    // v1.7.8: ganti foto + hapus hanya setelah klik Edit.
    expect(screen.queryByRole('button', { name: 'Ganti Foto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.click(screen.getByRole('button', { name: 'Ganti Foto' }));
    const input = screen.getByLabelText('URL foto karakter');
    fireEvent.change(input, { target: { value: 'https://i.namu.wiki/i/leo-baru.webp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pasang Foto' }));

    await waitFor(() => {
      expect(screen.getByText('Foto karakter berhasil dipasang.')).toBeTruthy();
    });
    const postCall = calls.find((call) => call.url.includes('/portrait'));
    expect(postCall).toBeDefined();
    expect(postCall?.init?.method).toBe('POST');
    expect(postCall?.init?.body).toBe(
      JSON.stringify({ url: 'https://i.namu.wiki/i/leo-baru.webp' }),
    );
  });

  it('menampilkan pesan error bila pemasangan portrait gagal', async () => {
    mockFetch({
      ok: false,
      body: {
        error: {
          code: 'PORTRAIT_HOST_NOT_ALLOWED',
          message: 'portrait host not allowed: example.com',
        },
      },
    });
    renderCharacterDetail(['/characters/leo-plove']);
    await screen.findByAltText('Potret Leo Plove');
    // v1.7.8: ganti foto + hapus hanya setelah klik Edit.
    expect(screen.queryByRole('button', { name: 'Ganti Foto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.click(screen.getByRole('button', { name: 'Ganti Foto' }));
    fireEvent.change(screen.getByLabelText('URL foto karakter'), {
      target: { value: 'https://example.com/aneh.jpg' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pasang Foto' }));

    await waitFor(() => {
      expect(screen.getByText('portrait host not allowed: example.com')).toBeTruthy();
    });
  });
});

describe('CharacterDetail — foto kotak + anti-overflow (v1.8.0)', () => {
  it('portrait utama kotak membulat besar, bukan lingkaran', async () => {
    mockFetch({ ok: true, body: leoCharacter });
    renderCharacterDetail(['/characters/leo-plove']);
    const img = await screen.findByAltText('Potret Leo Plove');
    expect(img.className).toContain('rounded-xl');
    expect(img.className).toContain('aspect-[3/4]');
    expect(img.className).toContain('object-top');
    expect(img.className).not.toContain('rounded-full');
  });

  it('fallback inisial juga kotak membulat ukuran sama', async () => {
    mockFetch({ ok: true, body: gridCharacter });
    renderCharacterDetail(['/characters/grid']);
    const fallback = await screen.findByText('G');
    expect(fallback.className).toContain('rounded-xl');
    expect(fallback.className).toContain('aspect-[3/4]');
    expect(fallback.className).not.toContain('rounded-full');
  });

  it('relasi menampilkan foto kotak lawan + label Indonesia', async () => {
    const withRelationship: Character = {
      ...leoCharacter,
      description:
        'Deskripsi sangat panjang tanpa jeda yang wajar untuk menguji pembungkusan teks di tepi kanan layar sempit.',
      relationships: [
        {
          id: 'rel-1',
          type: 'partner',
          direction: 'outgoing',
          displayLabelId: 'Pasangan',
          fromCharacter: { id: 'leo-plove', name: 'Leo Plove', detailImportant: true },
          toCharacter: {
            id: 'lysinas',
            name: 'Lysinas',
            detailImportant: true,
            portraitPath: 'portraits/lysinas.jpg',
          },
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve(
              url.includes('/api/works')
                ? { items: [], total: 0, page: 1, limit: 100 }
                : withRelationship,
            ),
        }),
      ),
    );
    const { container } = renderCharacterDetail(['/characters/leo-plove']);
    const relImg = await screen.findByAltText('Potret Lysinas');
    expect(relImg.getAttribute('src')).toBe('/api/portraits/lysinas.jpg');
    expect(relImg.className).toContain('rounded-lg');
    expect(relImg.className).not.toContain('rounded-full');
    expect(screen.getByText('Relasi')).toBeInTheDocument();
    expect(screen.getAllByText('Kemampuan').length).toBeGreaterThan(0);
    expect(screen.queryByText('Relationships')).toBeNull();
    expect(screen.queryByText('Abilities')).toBeNull();
    // Guard overflow: wadah halaman dibatasi lebar + kolom teks min-w-0.
    expect(container.querySelector('.max-w-5xl')).not.toBeNull();
    expect(container.querySelector('.min-w-0.flex-1')).not.toBeNull();
  });
});
