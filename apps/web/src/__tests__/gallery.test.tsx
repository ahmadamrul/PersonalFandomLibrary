import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Gallery from '../components/Gallery';
import GalleryAdmin from '../components/GalleryAdmin';
import Wiki from '../pages/Wiki';
import WikiDetail from '../pages/WikiDetail';

/**
 * Galeri + kartu Wiki (v1.8.0): thumbnail cover di kanan kartu,
 * placeholder inisial tanpa cover, infobox + galeri + volume di
 * WikiDetail, lightbox buka/tutup keyboard, admin hanya mode Edit.
 */

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonBody(data: unknown) {
  return { ok: true, status: 200, json: () => Promise.resolve(data) };
}

const wikiList = {
  items: [
    {
      id: 'wiki-1',
      workId: 'work-1',
      title: 'Overgeared — Wiki',
      contentMarkdown: 'Ensiklopedia Overgeared.',
      workTitle: 'Overgeared',
      workCoverPath: 'covers/overgeared.jpg',
    },
    {
      id: 'wiki-2',
      workId: 'work-2',
      title: 'Hero Record — Wiki',
      contentMarkdown: 'Ensiklopedia Legendary Hero.',
      workTitle: 'Legendary Hero',
      workCoverPath: null,
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const worksPage = {
  items: [
    {
      id: 'work-1',
      title: 'Overgeared',
      description: '',
      mediaType: 'novel',
      status: 'reading',
      author: 'Park Saenal',
      artist: '',
      studio: '',
      publisher: '',
      coverPath: 'covers/overgeared.jpg',
    },
  ],
  total: 1,
  page: 1,
  limit: 100,
  totalPages: 1,
};

describe('kartu Wiki', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('menampilkan thumbnail cover karya dan placeholder inisial tanpa cover', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(jsonBody(url.includes('/api/wiki') ? wikiList : worksPage)),
      ),
    );
    renderWithProviders(
      <Routes>
        <Route path="/wiki" element={<Wiki />} />
      </Routes>,
      ['/wiki'],
    );

    const cover = await screen.findByAltText('Cover Overgeared');
    expect(cover).toHaveAttribute('src', '/api/covers/overgeared.jpg');
    // Tanpa cover: placeholder inisial judul karya, bukan gambar rusak.
    expect(screen.getByRole('img', { name: 'Cover Legendary Hero' })).toHaveTextContent('LH');
  });
});

describe('WikiDetail infobox + galeri + volume', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('render infobox, galeri cover/karakter, dan bagian volume dari data API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/wiki/wiki-1/gallery')) {
          return Promise.resolve(
            jsonBody({
              work: {
                id: 'work-1',
                title: 'Overgeared',
                originalTitle: null,
                mediaType: 'manhwa',
                status: 'reading',
                releaseYear: 2020,
                author: 'Park Saenal',
                artist: 'Monohumbly',
                studio: '',
                publisher: 'KakaoPage',
                rating: 90,
                coverPath: 'covers/overgeared.jpg',
                genres: ['Action', 'Fantasy'],
                totalChapter: 200,
                totalEpisode: null,
                totalVolume: 12,
                totalSeason: null,
                totalPage: null,
              },
              items: [
                {
                  id: 'cover-work-1',
                  kind: 'cover',
                  caption: 'Cover Overgeared',
                  subcaption: null,
                  path: 'covers/overgeared.jpg',
                  attachmentId: null,
                  href: '/library/work-1',
                },
                {
                  id: 'character-char-1',
                  kind: 'character',
                  caption: 'Grid',
                  subcaption: 'Karakter',
                  path: 'portraits/grid.jpg',
                  attachmentId: null,
                  href: '/characters/char-1',
                },
              ],
              volumeItems: [
                {
                  id: 'attachment-att-1',
                  kind: 'attachment',
                  caption: 'volume-1',
                  subcaption: null,
                  path: null,
                  attachmentId: 'att-1',
                  href: null,
                },
              ],
            }),
          );
        }
        if (url.includes('/api/wiki/wiki-1')) {
          return Promise.resolve(
            jsonBody({
              id: 'wiki-1',
              workId: 'work-1',
              title: 'Overgeared — Wiki',
              contentMarkdown: 'Isi ensiklopedia.',
              workTitle: 'Overgeared',
              workCoverPath: 'covers/overgeared.jpg',
              spoilerLevel: 'none',
            }),
          );
        }
        return Promise.resolve(jsonBody(worksPage));
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/wiki/:id" element={<WikiDetail />} />
      </Routes>,
      ['/wiki/wiki-1'],
    );

    expect(await screen.findByText('Park Saenal')).toBeInTheDocument();
    expect(screen.getByText('Monohumbly')).toBeInTheDocument();
    expect(screen.getByText('KakaoPage')).toBeInTheDocument();
    expect(screen.getByText('Action, Fantasy')).toBeInTheDocument();
    expect(screen.getByText('90/100')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    // Galeri: cover + portrait karakter.
    expect(screen.getByRole('button', { name: 'Lihat foto Cover Overgeared' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lihat foto Grid' })).toBeInTheDocument();
    // Volume dari data nyata.
    expect(screen.getByText(/12 volume · 200 chapter/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lihat foto volume-1' })).toBeInTheDocument();

    // Lightbox buka lalu tutup dengan Escape.
    fireEvent.click(screen.getByRole('button', { name: 'Lihat foto Grid' }));
    expect(await screen.findByRole('dialog', { name: 'Galeri: Grid' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Galeri: Grid' })).not.toBeInTheDocument(),
    );
  });
});

describe('Gallery karakter + GalleryAdmin', () => {
  beforeEach(() => vi.unstubAllGlobals());

  function mockAttachments() {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/attachments')) {
          return Promise.resolve(
            jsonBody({
              items: [
                {
                  id: 'att-9',
                  entityType: 'character',
                  entityId: 'char-1',
                  fileName: 'grid-armor.png',
                  mimeType: 'image/png',
                  sizeBytes: 1234,
                },
                {
                  id: 'att-10',
                  entityType: 'character',
                  entityId: 'char-1',
                  fileName: 'catatan.txt',
                  mimeType: 'text/plain',
                  sizeBytes: 10,
                },
              ],
              total: 2,
            }),
          );
        }
        return Promise.resolve(jsonBody({}));
      }),
    );
  }

  it('foto utama tampil pertama, lampiran gambar ikut, non-gambar disaring; lightbox bisa ditutup tombol', async () => {
    mockAttachments();
    renderWithProviders(
      <Gallery
        entityType="character"
        entityId="char-1"
        primaryImage={{ path: 'portraits/grid.jpg', caption: 'Grid' }}
      />,
    );

    expect(await screen.findByRole('button', { name: 'Lihat foto Grid' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lihat foto grid armor' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /catatan/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lihat foto grid armor' }));
    expect(await screen.findByRole('dialog', { name: 'Galeri: grid armor' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup galeri' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('foto utama yang sama dengan foto galeri pertama hanya tampil sekali (v1.8.17)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonBody({ items: [], total: 0 }))),
    );
    renderWithProviders(
      <Gallery
        entityType="character"
        entityId="char-1"
        primaryImage={{ path: 'portraits/grid-still.jpg', caption: 'Grid' }}
        extraImages={[
          {
            id: 'gallery-1',
            kind: 'character',
            caption: 'Grid',
            subcaption: null,
            src: '/api/portraits/grid-still.jpg',
            href: null,
            attachmentId: null,
          },
          {
            id: 'gallery-2',
            kind: 'character',
            caption: 'Grid kedua',
            subcaption: null,
            src: '/api/portraits/grid-still-2.jpg',
            href: null,
            attachmentId: null,
          },
        ]}
      />,
    );

    // Primary + 2 extra, satu duplikat -> judul menghitung 2, bukan 3.
    expect(await screen.findByText('Galeri (2)')).toBeInTheDocument();
    // Tunggu grid selesai dimuat (query lampiran), baru hitung tombol.
    expect(
      await screen.findByRole('button', { name: 'Lihat foto Grid kedua' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Lihat foto Grid' })).toHaveLength(1);
  });

  it('GalleryAdmin hanya tampil di mode Edit', async () => {
    mockAttachments();
    const { rerender } = renderWithProviders(
      <GalleryAdmin entityType="person" entityId="person-1" editMode={false} />,
    );
    expect(screen.queryByRole('button', { name: /Unggah Foto Galeri/ })).not.toBeInTheDocument();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <GalleryAdmin entityType="person" entityId="person-1" editMode />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: /Unggah Foto Galeri/ })).toBeInTheDocument();
  });
});
