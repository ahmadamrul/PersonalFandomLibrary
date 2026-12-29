import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Characters from '../pages/Characters';
import type { Character } from '../lib/knowledge';

// Thumbnail kartu daftar Karakter ikut stills (sinkron dengan tab Wiki
// + foto utama detail): still galeri dulu, fallback portrait aktor,
// terakhir inisial. Endpoint list membawa `firstGalleryImagePath`.
function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

const xiaoQiao: Character = {
  id: 'xiao-qiao',
  workId: 'the-prisoner-of-beauty',
  name: 'Xiao Qiao',
  altNames: [],
  portraitPath: 'portraits/xiaoqiao-head.jpg',
  firstGalleryImagePath: 'portraits/xiaoqiao-still.jpg',
  description: 'Nyonya Wei.',
  personality: '',
  abilities: [],
  affiliations: [],
  firstAppearance: null,
  detailImportant: 1,
  role: 'main',
  relationships: [],
  appearances: [],
};

const weiShao: Character = {
  id: 'wei-shao',
  workId: 'the-prisoner-of-beauty',
  name: 'Wei Shao',
  altNames: [],
  portraitPath: 'portraits/weishao-head.jpg',
  firstGalleryImagePath: null,
  description: 'Penguasa Wei.',
  personality: '',
  abilities: [],
  affiliations: [],
  firstAppearance: null,
  detailImportant: 1,
  role: 'main',
  relationships: [],
  appearances: [],
};

const tanpaFoto: Character = {
  id: 'tanpa-foto',
  workId: null,
  name: 'Tanpa Foto',
  altNames: [],
  portraitPath: null,
  firstGalleryImagePath: null,
  description: '',
  personality: '',
  abilities: [],
  affiliations: [],
  firstAppearance: null,
  detailImportant: 1,
  role: 'main',
  relationships: [],
  appearances: [],
};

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

describe('Characters — thumbnail kartu pakai still galeri', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const body = (data: unknown) => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(data),
        });
        if (url.includes('/api/characters')) {
          return Promise.resolve(
            body({
              items: [xiaoQiao, weiShao, tanpaFoto],
              total: 3,
              page: 1,
              limit: 12,
              totalPages: 1,
            }),
          );
        }
        return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100, totalPages: 0 }));
      }),
    );
  });

  it('still menang atas portrait; tanpa still fallback portrait; tanpa keduanya inisial', async () => {
    renderCharacters();

    // Ber-galeri: thumbnail = still pertama, bukan headshot.
    expect(await screen.findByText('Xiao Qiao')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Potret Xiao Qiao' })).toHaveAttribute(
      'src',
      '/api/portraits/xiaoqiao-still.jpg',
    );
    // Tanpa galeri: portrait aktor.
    expect(screen.getByRole('img', { name: 'Potret Wei Shao' })).toHaveAttribute(
      'src',
      '/api/portraits/weishao-head.jpg',
    );
    // Tanpa still + portrait: inisial, tanpa <img>.
    expect(screen.getByText('Tanpa Foto')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Potret Tanpa Foto' })).toBeNull();
  });
});
