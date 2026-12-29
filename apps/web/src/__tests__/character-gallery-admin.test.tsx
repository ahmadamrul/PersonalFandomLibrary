import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import GalleryAdmin from '../components/GalleryAdmin';

/**
 * Galeri karakter dari UI (P1-5, audit-2): tombol "Unggah Foto
 * Galeri" untuk karakter dulu menulis ke `attachments` — fotonya
 * tampil tapi gate tetap gagal. Sekarang cabang karakter menulis ke
 * `character_gallery_images` (dihitung gate): upload file + tambah
 * dari URL + hapus lewat endpoint galeri karakter. Cabang person
 * tetap memakai lampiran seperti sebelumnya.
 */

function renderAdmin(entityType: 'character' | 'person', entityId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GalleryAdmin entityType={entityType} entityId={entityId} editMode />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonBody(data: unknown, ok = true, status = 200) {
  return { ok, status, json: () => Promise.resolve(data) };
}

const galleryRows = [
  {
    id: 'gal-1',
    characterId: 'char-1',
    imagePath: 'portraits/grid-galeri-1.jpg',
    sourceUrl: null,
    sourceImageUrl: 'https://i.namu.wiki/i/grid-1.webp',
    caption: 'Still resmi 1',
    sortOrder: 0,
    createdAt: 1,
  },
  {
    id: 'gal-2',
    characterId: 'char-1',
    imagePath: 'portraits/grid-galeri-2.jpg',
    sourceUrl: null,
    sourceImageUrl: null,
    caption: null,
    sortOrder: 1,
    createdAt: 2,
  },
];

describe('GalleryAdmin karakter memakai tabel galeri (P1-5)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  function mockCharacterGallery() {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url === '/api/characters/char-1/gallery' && init?.method === 'POST') {
          return Promise.resolve(jsonBody({ ...galleryRows[0], id: 'gal-3' }, true, 201));
        }
        if (url === '/api/characters/char-1/gallery') {
          return Promise.resolve(jsonBody(galleryRows));
        }
        if (url.startsWith('/api/characters/char-1/gallery/') && init?.method === 'DELETE') {
          return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve(null) });
        }
        return Promise.resolve(jsonBody({ items: [], total: 0 }));
      }),
    );
    return calls;
  }

  it('menampilkan foto galeri karakter + catatan dihitung gate', async () => {
    mockCharacterGallery();
    renderAdmin('character', 'char-1');
    expect(await screen.findByText('Still resmi 1')).toBeInTheDocument();
    expect(screen.getByText('Foto galeri')).toBeInTheDocument();
    expect(
      screen.getByText(/Foto galeri karakter dihitung untuk syarat kelengkapan karya/),
    ).toBeInTheDocument();
  });

  it('upload file POST ke endpoint galeri karakter, bukan /api/attachments', async () => {
    const calls = mockCharacterGallery();
    renderAdmin('character', 'char-1');
    await screen.findByText('Still resmi 1');
    const file = new File(['fake-png'], 'foto.png', { type: 'image/png' });
    const input = screen.getByLabelText('Pilih foto galeri') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      const post = calls.find(
        (call) => call.url === '/api/characters/char-1/gallery' && call.init?.method === 'POST',
      );
      expect(post).toBeDefined();
      expect(post?.init?.body).toBeInstanceOf(FormData);
    });
    expect(
      calls.some((call) => call.url.startsWith('/api/attachments')),
    ).toBe(false);
  });

  it('tambah dari URL POST JSON ke endpoint galeri karakter', async () => {
    const calls = mockCharacterGallery();
    renderAdmin('character', 'char-1');
    await screen.findByText('Still resmi 1');
    fireEvent.change(screen.getByLabelText('URL foto galeri'), {
      target: { value: 'https://i.namu.wiki/i/grid-3.webp' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tambah dari URL' }));
    await waitFor(() => {
      const post = calls.find(
        (call) => call.url === '/api/characters/char-1/gallery' && call.init?.method === 'POST',
      );
      expect(post).toBeDefined();
      expect(post?.init?.body).toBe(
        JSON.stringify({ url: 'https://i.namu.wiki/i/grid-3.webp' }),
      );
    });
  });

  it('hapus foto galeri memanggil DELETE endpoint galeri karakter', async () => {
    const calls = mockCharacterGallery();
    renderAdmin('character', 'char-1');
    await screen.findByText('Still resmi 1');
    fireEvent.click(screen.getByRole('button', { name: 'Hapus foto Still resmi 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya, hapus' }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url === '/api/characters/char-1/gallery/gal-1' &&
            call.init?.method === 'DELETE',
        ),
      ).toBe(true);
    });
  });

  it('cabang person tetap memakai lampiran (tanpa catatan gate)', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.includes('/api/attachments')) {
          return Promise.resolve(jsonBody({ items: [], total: 0 }));
        }
        return Promise.resolve(jsonBody({}));
      }),
    );
    renderAdmin('person', 'person-1');
    expect(await screen.findByRole('button', { name: /Unggah Foto Galeri/ })).toBeInTheDocument();
    expect(
      screen.queryByText(/Foto galeri karakter dihitung untuk syarat kelengkapan karya/),
    ).not.toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/api/characters/'))).toBe(false);
  });
});
