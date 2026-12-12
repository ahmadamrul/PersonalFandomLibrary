import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Wiki from '../pages/Wiki';
import Characters from '../pages/Characters';

/**
 * Filter tipe media chip di Wiki + Karakter (v1.8.1): chip dari
 * hitungan API per tipe (limit=1), klik chip mengirim ?mediaType=
 * gabung pencarian/dropdown yang sudah ada.
 */

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

function pageOf<T>(items: T[], total = items.length) {
  return { items, total, page: 1, limit: 12, totalPages: 1 };
}

const wikiPages = [
  {
    id: 'wiki-1',
    workId: 'w-manhwa',
    title: 'Grid',
    contentMarkdown: 'Tipe: manhwa · Genre: Fantasy. Ringkasan Grid.',
    workCoverPath: null,
  },
  {
    id: 'wiki-2',
    workId: 'w-manhua',
    title: 'Yang Kai',
    contentMarkdown: 'Tipe: manhua. Ringkasan Yang Kai.',
    workCoverPath: null,
  },
  {
    id: 'wiki-3',
    workId: 'w-drama',
    title: 'Wen Yifan',
    contentMarkdown: 'Tipe: drama. Ringkasan Wen Yifan.',
    workCoverPath: null,
  },
];
const wikiMedia: Record<string, string> = {
  'wiki-1': 'manhwa',
  'wiki-2': 'manhua',
  'wiki-3': 'drama',
};

function mockWikiFetch() {
  return vi.fn((url: string) => {
    if (url.includes('/api/works')) return jsonResponse(pageOf([]));
    if (url.includes('/api/wiki')) {
      const parsed = new URL(url, 'http://localhost');
      const mediaType = parsed.searchParams.get('mediaType');
      const items = mediaType
        ? wikiPages.filter((page) => wikiMedia[page.id] === mediaType)
        : wikiPages;
      return jsonResponse(pageOf(items));
    }
    return jsonResponse({});
  });
}

describe('Wiki — chip filter tipe media', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('chip per tipe + hitungan, klik Manhua filter, ringkasan Title Case', async () => {
    const fetchMock = mockWikiFetch();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter>
          <Wiki />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Grid')).toBeInTheDocument();
    // Ringkasan lama "Tipe: manhwa" tampil Title Case.
    expect(screen.getByText(/Tipe: Manhwa/)).toBeInTheDocument();
    expect(screen.queryByText(/Tipe: manhwa/)).not.toBeInTheDocument();

    expect(await screen.findByRole('button', { name: 'Semua (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhwa (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhua (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drama (1)' })).toBeInTheDocument();
    // Tipe tanpa halaman wiki tidak jadi chip.
    expect(screen.queryByRole('button', { name: /Manga/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Manhua (1)' }));
    expect(await screen.findByText('Yang Kai')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Grid')).not.toBeInTheDocument());
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes('mediaType=manhua')),
    ).toBe(true);
  });
});

const characters = [
  { id: 'ch-1', name: 'Grid', workId: 'w1', description: '', detailImportant: 1, role: 'main' },
  { id: 'ch-2', name: 'Yang Kai', workId: 'w2', description: '', detailImportant: 1, role: 'main' },
  { id: 'ch-3', name: 'Wen Yifan', workId: 'w3', description: '', detailImportant: 1, role: 'main' },
];
const characterMedia: Record<string, string> = {
  'ch-1': 'manhwa',
  'ch-2': 'manhua',
  'ch-3': 'drama',
};

describe('Karakter — chip filter tipe media', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('chip per tipe + hitungan, klik filter, reset mengembalikan', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('/api/works')) return jsonResponse(pageOf([]));
      if (url.includes('/api/characters')) {
        const parsed = new URL(url, 'http://localhost');
        const mediaType = parsed.searchParams.get('mediaType');
        const items = mediaType
          ? characters.filter((character) => characterMedia[character.id] === mediaType)
          : characters;
        return jsonResponse(pageOf(items));
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter>
          <Characters />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Grid')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Semua (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhwa (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manhua (1)' })).toBeInTheDocument();
    expect(screen.getByText('3 karakter')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Manhua (1)' }));
    expect(await screen.findByText('Yang Kai')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Grid')).not.toBeInTheDocument());
    expect(screen.getByText('1 karakter')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes('mediaType=manhua')),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Reset filter' }));
    expect(await screen.findByText('Grid')).toBeInTheDocument();
    expect(screen.getByText('3 karakter')).toBeInTheDocument();
  });
});
