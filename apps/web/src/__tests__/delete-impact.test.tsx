import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import WorkDetail from '../pages/WorkDetail';
import CharacterDetail from '../pages/CharacterDetail';
import type { Work } from '../lib/works';
import type { Character } from '../lib/knowledge';

/**
 * Dialog hapus menyebut dampaknya (P1-6, audit-2): hapus karya dulu
 * hanya bilang "akan dihapus permanen" tanpa menyebut karakter yang
 * jadi yatim, cover, dan lampiran yang ikut terhapus. Sekarang dialog
 * menampilkan angka dari endpoint delete-impact server.
 */

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

const emptyPage = { items: [], total: 0, page: 1, limit: 50 };

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('WorkDetail — dialog hapus menampilkan dampak (P1-6)', () => {
  it('menyebut karakter yatim, cover, dan lampiran dari delete-impact', async () => {
    const work: Work = {
      id: 'work-1',
      title: 'Karya Hapus',
      description: 'Sinopsis.',
      mediaType: 'novel',
      status: 'reading',
      author: '',
      artist: '',
      studio: '',
      publisher: '',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/works/work-1/delete-impact')) {
          return jsonResponse({
            workId: 'work-1',
            title: 'Karya Hapus',
            characterCount: 2,
            attachmentCount: 3,
            hasCover: true,
          });
        }
        if (url.includes('/progress/work/')) {
          return Promise.resolve({
            ok: false,
            status: 404,
            json: () => Promise.resolve({ error: { message: 'not found' } }),
          });
        }
        if (url.includes('/works/work-1')) return jsonResponse(work);
        if (url.includes('/cast')) return jsonResponse({ items: [] });
        return jsonResponse(emptyPage);
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={['/library/work-1']}>
          <Routes>
            <Route path="/library/:id" element={<WorkDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Sinopsis.');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(await screen.findByText(/2 karakter akan menjadi tanpa karya/)).toBeInTheDocument();
    expect(screen.getByText(/Cover karya ikut terhapus dari storage/)).toBeInTheDocument();
    expect(screen.getByText(/3 lampiran karya/)).toBeInTheDocument();
  });
});

describe('CharacterDetail — dialog hapus menampilkan dampak (P1-6)', () => {
  it('menyebut portrait, galeri, lampiran, relasi, dan kemunculan', async () => {
    const character: Character = {
      id: 'char-1',
      workId: 'work-1',
      name: 'Karakter Hapus',
      altNames: [],
      portraitPath: 'portraits/karakter.jpg',
      description: 'Deskripsi karakter.',
      personality: '',
      abilities: [],
      affiliations: [],
      firstAppearance: null,
      relationships: [],
      appearances: [],
      gallery: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/characters/char-1/delete-impact')) {
          return jsonResponse({
            characterId: 'char-1',
            name: 'Karakter Hapus',
            hasPortrait: true,
            galleryImageCount: 2,
            attachmentCount: 1,
            relationshipCount: 3,
            appearanceCount: 2,
          });
        }
        if (url.includes('/characters/char-1')) return jsonResponse(character);
        return jsonResponse(emptyPage);
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={['/characters/char-1']}>
          <Routes>
            <Route path="/characters/:id" element={<CharacterDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Deskripsi karakter.');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(await screen.findByText(/Foto portrait ikut terhapus/)).toBeInTheDocument();
    expect(screen.getByText(/2 foto galeri/)).toBeInTheDocument();
    expect(screen.getByText(/1 lampiran/)).toBeInTheDocument();
    expect(screen.getByText(/3 relasi ikut terhapus/)).toBeInTheDocument();
    expect(screen.getByText(/2 kemunculan ikut terhapus/)).toBeInTheDocument();
  });
});
