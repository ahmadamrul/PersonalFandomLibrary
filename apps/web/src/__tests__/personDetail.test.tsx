import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PersonDetail from '../pages/PersonDetail';
import PersonSocialsPanel, { PersonSocialDeleteButton } from '../components/PersonSocialsPanel';
import type { PersonDetail as PersonDetailData, PersonSocialLink } from '../lib/cast';

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

const yangPerson: PersonDetailData = {
  id: 'person-yang',
  name: 'Yang Chaoyue',
  biography: null,
  profilePath: null,
  credits: [],
};

const filmographyPerson: PersonDetailData = {
  id: 'person-yang',
  name: 'Yang Chaoyue',
  biography: null,
  profilePath: null,
  credits: [
    {
      id: 'credit-library',
      source: 'library',
      title: 'Pursuit of Jade',
      character: 'Fan Changyu',
      year: 2026,
      mediaType: 'drama',
      posterPath: 'covers/poj.jpg',
      workId: 'work-poj',
      ratings: [
        { source: 'MyDramaList', value: 9.1, scale: 10 },
        { source: 'PFL', value: 8.6, scale: 10 },
      ],
    },
    {
      id: 'credit-external',
      source: 'manual',
      title: 'The Best Thing',
      character: 'He Suye',
      year: 2025,
      mediaType: 'drama',
      posterPath: 'covers/best-thing.jpg',
      workId: null,
      ratings: [
        { source: 'MyDramaList', value: 8.7, scale: 10 },
        { source: 'TMDB', value: 8, scale: 10 },
      ],
    },
    {
      id: 'credit-no-poster',
      source: 'tmdb',
      title: 'Judul Tanpa Poster',
      character: null,
      year: 2024,
      mediaType: 'movie',
      posterPath: null,
      workId: null,
      ratings: [],
    },
  ],
};

const yangSocials: PersonSocialLink[] = [
  {
    id: 'social-1',
    platform: 'instagram',
    handle: '@yang_cyyyyyy_',
    url: 'https://www.instagram.com/yang_cyyyyyy_',
    verified: true,
  },
  {
    id: 'social-2',
    platform: 'weibo',
    handle: null,
    url: 'https://weibo.com/u/123456',
    verified: false,
  },
];

function mockFetch(socials: PersonSocialLink[], postBody?: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    if (url.includes('/api/persons/person-yang/socials') && init?.method === 'POST') {
      return Promise.resolve(body(postBody ?? socials[0]));
    }
    if (url.includes('/api/persons/person-yang/socials') && init?.method === 'DELETE') {
      return Promise.resolve(body({ deleted: true }));
    }
    if (url.includes('/api/persons/person-yang/socials')) {
      return Promise.resolve(body({ items: socials }));
    }
    if (url.includes('/api/persons/person-yang')) {
      return Promise.resolve(body(yangPerson));
    }
    return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

function renderPersonDetail(withAdmin: boolean) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/persons/person-yang']}>
        <Routes>
          <Route
            path="/persons/:id"
            element={
              withAdmin ? (
                <PersonDetail
                  renderSocialsAdmin={(personId) => <PersonSocialsPanel personId={personId} />}
                  renderSocialRowActions={(personId, link) => (
                    <PersonSocialDeleteButton
                      personId={personId}
                      socialId={link.id}
                      label={link.platform}
                    />
                  )}
                />
              ) : (
                <PersonDetail />
              )
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('PersonDetail — media sosial (v1.7.4)', () => {
  it('menampilkan daftar sosmed: label platform, handle, badge Terverifikasi, tautan', async () => {
    mockFetch(yangSocials);
    renderPersonDetail(false);
    await screen.findByText('Media Sosial (2)');
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText('@yang_cyyyyyy_')).toBeTruthy();
    expect(screen.getByText('Terverifikasi')).toBeTruthy();
    expect(screen.getByText('Weibo')).toBeTruthy();
    const link = screen.getByText('https://www.instagram.com/yang_cyyyyyy_');
    expect(link.closest('a')?.getAttribute('href')).toBe('https://www.instagram.com/yang_cyyyyyy_');
    expect(link.closest('a')?.getAttribute('target')).toBe('_blank');
    // Tanpa prop admin: tidak ada tombol tambah/hapus.
    expect(screen.queryByRole('button', { name: 'Tambah media sosial' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
  });

  it('menampilkan "Belum ada media sosial." bila daftar kosong', async () => {
    mockFetch([]);
    renderPersonDetail(false);
    await screen.findByText('Media Sosial (0)');
    expect(screen.getByText('Belum ada media sosial.')).toBeTruthy();
  });

  it('panel privat menambah tautan dan menampilkan pesan sukses', async () => {
    const created: PersonSocialLink = {
      id: 'social-3',
      platform: 'weibo',
      handle: '@yangchaoyue',
      url: 'https://weibo.com/u/123456',
      verified: true,
    };
    const { calls } = mockFetch(yangSocials, created);
    renderPersonDetail(true);
    await screen.findByText('Media Sosial (2)');
    // v1.7.8: tambah/hapus sosmed hanya setelah klik Edit.
    expect(screen.queryByRole('button', { name: 'Tambah media sosial' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.click(screen.getByRole('button', { name: 'Tambah media sosial' }));
    fireEvent.change(screen.getByLabelText('Platform'), { target: { value: 'weibo' } });
    fireEvent.change(screen.getByLabelText('Handle'), { target: { value: '@yangchaoyue' } });
    fireEvent.change(screen.getByLabelText('URL media sosial'), {
      target: { value: 'https://weibo.com/u/123456' },
    });
    fireEvent.click(screen.getByLabelText('Akun terverifikasi / resmi (bukan akun fans)'));
    fireEvent.click(screen.getByRole('button', { name: 'Simpan tautan' }));

    await waitFor(() => {
      expect(screen.getByText(/Tersimpan: tautan weibo/)).toBeTruthy();
    });
    const postCall = calls.find(
      (call) => call.url.includes('/socials') && call.init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    expect(postCall?.init?.body).toBe(
      JSON.stringify({
        platform: 'weibo',
        handle: '@yangchaoyue',
        url: 'https://weibo.com/u/123456',
        verified: true,
      }),
    );
  });

  it('tombol hapus meminta konfirmasi dua langkah lalu DELETE', async () => {
    const { calls } = mockFetch(yangSocials);
    renderPersonDetail(true);
    await screen.findByText('Media Sosial (2)');
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const deleteButtons = screen.getAllByRole('button', { name: 'Hapus' });
    expect(deleteButtons).toHaveLength(2);
    fireEvent.click(deleteButtons[0]!);
    expect(screen.getByText('Hapus tautan instagram?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ya, hapus' }));

    await waitFor(() => {
      const delCall = calls.find(
        (call) => call.url.includes('/socials/social-1') && call.init?.method === 'DELETE',
      );
      expect(delCall).toBeDefined();
    });
  });
});

describe('PersonDetail — filmografi poster + rating (v1.8.6)', () => {
  function mockFilmographyFetch() {
    const fetchMock = vi.fn((url: string) => {
      const body = (data: unknown) => ({
        ok: true,
        status: 200,
        json: () => Promise.resolve(data),
      });
      if (url.includes('/api/persons/person-yang/socials')) {
        return Promise.resolve(body({ items: [] }));
      }
      if (url.includes('/api/persons/person-yang')) {
        return Promise.resolve(body(filmographyPerson));
      }
      return Promise.resolve(body({ items: [], total: 0, page: 1, limit: 100 }));
    });
    vi.stubGlobal('fetch', fetchMock);
  }

  it('kartu filmografi menampilkan poster lokal, peran, tahun, rating multi-sumber, tanpa badge episode', async () => {
    mockFilmographyFetch();
    renderPersonDetail(false);
    await screen.findByText('Filmografi (3)');

    // Poster lokal disajikan lewat /api/covers/:file (bukan hotlink).
    const libraryPoster = screen.getByAltText('Poster Pursuit of Jade');
    expect(libraryPoster.getAttribute('src')).toBe('/api/covers/poj.jpg');
    const externalPoster = screen.getByAltText('Poster The Best Thing');
    expect(externalPoster.getAttribute('src')).toBe('/api/covers/best-thing.jpg');

    // Judul library bisa diklik; judul eksternal hanya teks.
    expect(screen.getByText('Pursuit of Jade').closest('a')?.getAttribute('href')).toBe(
      '/library/work-poj',
    );
    expect(screen.getByText('The Best Thing').closest('a')).toBeNull();

    // Rating multi-sumber, dinormalisasi ke /10.
    expect(screen.getByText('MDL 9.1 · PFL 8.6')).toBeTruthy();
    expect(screen.getByText('MDL 8.7 · TMDB 8.0')).toBeTruthy();

    // Koreksi user: TIDAK ada badge "Total XX EP" di kartu filmografi.
    expect(screen.queryByText(/Total \d+ EP/)).toBeNull();

    // Kartu tanpa poster tetap tampil (placeholder huruf awal).
    expect(screen.getByText('Judul Tanpa Poster')).toBeTruthy();
    expect(screen.getByText('J')).toBeTruthy();
  });
});
