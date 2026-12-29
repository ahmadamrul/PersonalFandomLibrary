import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PersonDetail from '../pages/PersonDetail';
import WorkDetail from '../pages/WorkDetail';
import CharacterDetail from '../pages/CharacterDetail';
import Characters from '../pages/Characters';
import ProgressPanel from '../components/ProgressPanel';
import RatingsPanel from '../components/RatingsPanel';
import { isCastClickable, type WorkCastItem } from '../lib/cast';
import { isCharacterClickable } from '../lib/knowledge';
import type { Work } from '../lib/works';
import type { Progress } from '../lib/tracking';

// v1.7.8 web: infobox aktor/karakter, label relationship Indonesia,
// pendukung tidak penting = nama polos tidak bisa diklik, tidak ada
// Hapus sebelum Edit, panel progress per media (episode/chapter/halaman).

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('klikable pendukung (v1.7.8)', () => {
  it('cast: utama + pendukung penting klikable, pendukung kecil tidak', () => {
    const base: WorkCastItem = {
      id: 'c1',
      personId: 'p1',
      name: 'A',
      profilePath: null,
      characterName: 'X',
      role: 'support',
      orderIndex: 0,
      detailImportant: 0,
    };
    expect(isCastClickable(base)).toBe(false);
    expect(isCastClickable({ ...base, detailImportant: 1 })).toBe(true);
    expect(isCastClickable({ ...base, role: 'main' })).toBe(true);
  });

  it('karakter: penting/main klikable, pendukung kecil tidak', () => {
    expect(isCharacterClickable({ detailImportant: 0, role: 'supporting' })).toBe(false);
    expect(isCharacterClickable({ detailImportant: 1, role: 'supporting' })).toBe(true);
    expect(isCharacterClickable({ detailImportant: 0, role: 'main' })).toBe(true);
  });
});

describe('PersonDetail infobox (v1.7.8)', () => {
  it('menampilkan tanggal lahir + umur, tempat, kewarganegaraan, pekerjaan, bio', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/socials')) return jsonResponse({ items: [] });
        return jsonResponse({
          id: 'person-yang',
          name: 'Yang Chao Yue',
          biography: 'Aktris Tiongkok kelahiran Jiangsu.',
          profilePath: null,
          birthDate: '1998-07-31',
          birthPlace: 'Dafeng, Yancheng, Jiangsu',
          nationality: 'Tiongkok',
          occupation: 'Aktris',
          altNames: ['Yang Chaoyue'],
          detailImportant: true,
          isMainCast: true,
          credits: [],
        });
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={['/persons/person-yang']}>
          <Routes>
            <Route
              path="/persons/:id"
              element={<PersonDetail renderDetailAdmin={() => <div>Panel edit privat</div>} />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/31 Juli 1998/);
    expect(screen.getByText(/umur \d+ tahun/)).toBeTruthy();
    expect(screen.getByText('Dafeng, Yancheng, Jiangsu')).toBeTruthy();
    expect(screen.getByText('Tiongkok')).toBeTruthy();
    expect(screen.getByText('Aktris')).toBeTruthy();
    expect(screen.getByText('Aktris Tiongkok kelahiran Jiangsu.')).toBeTruthy();
    // Panel edit hanya setelah klik Edit.
    expect(screen.queryByText('Panel edit privat')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Panel edit privat')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Selesai' }));
    expect(screen.queryByText('Panel edit privat')).toBeNull();
  });
});

describe('CharacterDetail relationship label (v1.7.8)', () => {
  it('grup Pasangan/Lainnya, badge Istri vs Naksir sepihak, target kecil nama polos', async () => {
    const leo = {
      id: 'leo-plove',
      workId: 'legendary',
      name: 'Leo Plove',
      altNames: [],
      portraitPath: null,
      description: 'Pahlawan Awal.',
      personality: 'Tenang.',
      abilities: [],
      affiliations: ['Lumene'],
      firstAppearance: 'Ch. 1',
      gender: 'Laki-laki',
      status: 'Hidup',
      species: 'Manusia',
      occupationTitle: 'Siswa Lumene',
      detailImportant: 1,
      relationships: [
        {
          id: 'r1',
          type: 'partner',
          label: 'girlfriend',
          displayLabel: 'girlfriend',
          displayLabelId: 'Pacar',
          direction: 'outgoing',
          fromCharacter: { id: 'leo-plove', name: 'Leo Plove', detailImportant: true },
          toCharacter: { id: 'lysinas', name: 'Lysinas', detailImportant: true },
          description: 'Pacar Leo.',
        },
        {
          id: 'r2',
          type: 'other',
          label: 'crush_unrequited',
          displayLabel: 'crush_unrequited',
          displayLabelId: 'Naksir sepihak',
          direction: 'outgoing',
          fromCharacter: { id: 'leo-plove', name: 'Leo Plove', detailImportant: true },
          toCharacter: { id: 'tokoh-kecil', name: 'Tokoh Kecil', detailImportant: false },
          description: 'Naksir sepihak.',
        },
      ],
      appearances: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/characters/leo-plove')) return jsonResponse(leo);
        return jsonResponse({ items: [], total: 0, page: 1, limit: 100 });
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={['/characters/leo-plove']}>
          <Routes>
            <Route path="/characters/:id" element={<CharacterDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Pasangan');
    expect(screen.getByText('Lainnya')).toBeTruthy();
    expect(screen.getByText('Pacar')).toBeTruthy();
    expect(screen.getByText('Naksir sepihak')).toBeTruthy();
    expect(screen.getByText('Laki-laki')).toBeTruthy();
    expect(screen.getByText('Siswa Lumene')).toBeTruthy();
    // Lysinas penting = link; Tokoh Kecil = teks polos.
    expect(screen.getByText('Lysinas').closest('a')?.getAttribute('href')).toBe(
      '/characters/lysinas',
    );
    expect(screen.getByText('Tokoh Kecil').closest('a')).toBeNull();
    // Tidak ada Hapus/Ganti Foto sebelum Edit.
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ganti Foto' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Hapus' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ganti Foto' })).toBeTruthy();
  });
});

describe('Characters list pendukung (v1.7.8)', () => {
  it('pendukung tidak penting nama polos, utama bisa diklik', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/characters')) {
          return jsonResponse({
            items: [
              {
                id: 'leo-plove',
                name: 'Leo Plove',
                description: 'Utama.',
                detailImportant: 1,
                role: 'main',
                workId: 'legendary',
              },
              {
                id: 'tokoh-kecil',
                name: 'Tokoh Kecil',
                description: 'Pendukung.',
                detailImportant: 0,
                role: 'supporting',
                workId: 'legendary',
              },
            ],
            total: 2,
            page: 1,
            limit: 12,
            totalPages: 1,
          });
        }
        return jsonResponse({ items: [], total: 0, page: 1, limit: 100 });
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter>
          <Characters />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Leo Plove');
    expect(screen.getByText('Leo Plove').closest('a')?.getAttribute('href')).toBe(
      '/characters/leo-plove',
    );
    expect(screen.getByText('Tokoh Kecil').closest('a')).toBeNull();
  });
});

function makeWork(mediaType: Work['mediaType']): Work {
  return {
    id: 'work-1',
    title: 'Karya Tes',
    description: '',
    mediaType,
    status: 'reading',
    author: '',
    artist: '',
    studio: '',
    publisher: '',
    totalChapter: 100,
    totalEpisode: 24,
    totalPage: 400,
  };
}

describe('ProgressPanel per media (v1.7.8)', () => {
  it('drama: status Lagi Ditonton + episode +1 menyimpan currentEpisode', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return jsonResponse({ id: 'prog-1' });
      }),
    );
    const progress: Progress = {
      id: 'prog-1',
      workId: 'work-1',
      status: 'watching',
      currentEpisode: 3,
      currentSeason: 1,
    };
    render(
      <QueryClientProvider client={client()}>
        <ProgressPanel
          work={makeWork('drama')}
          progress={progress}
          isPending={false}
          history={[]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getAllByText('Lagi Ditonton').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Episode saat ini')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tambah 1 episode' }));
    await waitFor(() => {
      const patch = calls.find((c) => c.method === 'PATCH');
      expect(patch).toBeDefined();
      // v1.7.9: status tidak dikirim bila dropdown tidak diubah —
      // simpan posisi saja tidak boleh mengubah status.
      const body = JSON.parse(patch?.body ?? '{}') as Record<string, unknown>;
      expect(body).toMatchObject({ currentEpisode: 4 });
      expect(body.status).toBeUndefined();
    });
  });

  it('regresi v1.7.9: data completed ter-load belakangan, dropdown Selesai, Simpan tidak menurunkan ke Rencana', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return jsonResponse({ id: 'prog-sunshine' });
      }),
    );
    const work = { ...makeWork('drama'), status: 'completed' as const };
    const { rerender } = render(
      <QueryClientProvider client={client()}>
        <ProgressPanel work={work} progress={undefined} isPending={true} history={[]} />
      </QueryClientProvider>,
    );
    rerender(
      <QueryClientProvider client={client()}>
        <ProgressPanel
          work={work}
          progress={{
            id: 'prog-sunshine',
            workId: 'work-1',
            status: 'completed',
            currentEpisode: 24,
            updatedAt: '2026-12-12T00:00:00.000Z',
          }}
          isPending={false}
          history={[]}
        />
      </QueryClientProvider>,
    );
    const select = screen.getByLabelText('Status progress') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('completed'));
    expect(screen.getAllByText('Selesai').length).toBeGreaterThan(0);
    expect((screen.getByLabelText('Episode saat ini') as HTMLInputElement).value).toBe('24');
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() => {
      const patch = calls.find((c) => c.method === 'PATCH');
      expect(patch).toBeDefined();
      const body = JSON.parse(patch?.body ?? '{}') as Record<string, unknown>;
      expect(body.status).toBeUndefined();
      expect(body).toMatchObject({ currentEpisode: 24 });
    });
  });

  it('manhwa: Lagi Dibaca + chapter; buku: halaman + persen', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => jsonResponse({})),
    );
    const { unmount } = render(
      <QueryClientProvider client={client()}>
        <ProgressPanel
          work={makeWork('manhwa')}
          progress={{ id: 'p1', workId: 'work-1', status: 'reading', currentChapter: 10 }}
          isPending={false}
          history={[]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getAllByText('Lagi Dibaca').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Chapter saat ini')).toBeTruthy();
    unmount();
    render(
      <QueryClientProvider client={client()}>
        <ProgressPanel
          work={makeWork('novel')}
          progress={{ id: 'p2', workId: 'work-1', status: 'reading', currentPage: 200 }}
          isPending={false}
          history={[{ id: 'h1', page: 200, status: 'reading', createdAt: Date.now() } as never]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText('Halaman saat ini')).toBeTruthy();
    expect(screen.getByText(/50% selesai/)).toBeTruthy();
    expect(screen.getByText(/Hal\. 200/)).toBeTruthy();
  });
});

describe('RatingsPanel editable=false (v1.7.8, diubah v1.8.12)', () => {
  it('mode baca: kontrol eksternal tersembunyi, tapi bintang personal tetap bisa diklik + Hapus rating ada', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/ratings/history')) return jsonResponse({ items: [] });
        return jsonResponse({
          personal: 80,
          external: [
            {
              id: 'ext-2',
              workId: 'work-1',
              source: 'netflix',
              value: 8.5,
              scale: 10,
              url: 'https://www.netflix.com/title/123',
              manual: 1,
              fetchedAt: 1765274400000,
              createdAt: 1765274400000,
              updatedAt: 1765274400000,
            },
          ],
        });
      }),
    );
    render(
      <QueryClientProvider client={client()}>
        <RatingsPanel workId="work-1" editable={false} />
      </QueryClientProvider>,
    );
    await screen.findByText('Netflix');
    // Kontrol eksternal tetap di belakang mode Edit.
    expect(screen.queryByRole('button', { name: 'Hapus' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tambah rating manual' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Refresh rating/ })).toBeNull();
    // Bintang personal + Hapus rating tidak digate mode Edit sejak v1.8.12.
    expect(screen.getByRole('button', { name: 'Beri rating 5 bintang' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hapus rating' })).toBeInTheDocument();
  });
});

import WorkWikiTab from '../components/WorkWikiTab';

describe('WorkWikiTab draf wiki (v1.7.8)', () => {
  it('tombol Buat draf wiki dari data langsung tampil tanpa mode Edit, menyusun dari data ada', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (url.includes('/api/works/work-1/characters')) return jsonResponse([]);
        if (url.includes('/api/characters?')) {
          return jsonResponse({
            items: [
              {
                id: 'char-1',
                name: 'Tokoh Tes',
                description: 'Deskripsi tokoh tes.',
                detailImportant: 1,
                role: 'main',
              },
            ],
            total: 1,
            page: 1,
            limit: 50,
          });
        }
        if (url.includes('/api/characters/char-1')) {
          return jsonResponse({ id: 'char-1', name: 'Tokoh Tes', relationships: [] });
        }
        if (url.includes('/cast')) return jsonResponse({ items: [] });
        if (url.includes('/api/events'))
          return jsonResponse({ items: [], total: 0, page: 1, limit: 50 });
        if (url.includes('/api/wiki') && init?.method === 'POST') {
          return jsonResponse({ id: 'wiki-1', title: 'Karya Tes — Wiki' });
        }
        return jsonResponse({ items: [], total: 0, page: 1, limit: 100 });
      }),
    );
    const work = { ...makeWork('manhwa'), description: 'Sinopsis karya tes.' };
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter>
          <WorkWikiTab work={work} wikiPage={null} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Sinopsis karya tes.');
    // v1.8.6: tidak ada lagi tombol Edit di bawah Sinopsis (sinopsis
    // diedit lewat "Edit data" di header WorkDetail) — aksi wiki
    // langsung tampil.
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Buat draf wiki dari data' }));
    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.url.includes('/api/wiki'));
      expect(post).toBeDefined();
      const payload = JSON.parse(post?.body ?? '{}') as { contentMarkdown: string };
      expect(payload.contentMarkdown).toContain('Sinopsis karya tes.');
      expect(payload.contentMarkdown).toContain('Tokoh Tes');
    });
    expect(await screen.findByText(/Draf wiki dibuat/)).toBeTruthy();
  });
});

describe('WorkDetail infobox total (v1.8.6)', () => {
  function stubWorkDetailFetch(work: Work) {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/works/work-1/characters')) return jsonResponse([]);
        if (url.includes('/progress/work/')) {
          return Promise.resolve({
            ok: false,
            status: 404,
            json: () => Promise.resolve({ error: { message: 'not found' } }),
          });
        }
        if (url.includes('/works/work-1')) return jsonResponse(work);
        if (url.includes('/cast')) return jsonResponse({ items: [] });
        return jsonResponse({ items: [], total: 0, page: 1, limit: 50 });
      }),
    );
  }

  function renderWorkDetail() {
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={['/library/work-1']}>
          <Routes>
            <Route path="/library/:id" element={<WorkDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  /** Nilai baris infobox: label + nilai ada di satu wadah yang sama. */
  function infoboxValue(label: string) {
    return screen.getByText(label).parentElement?.textContent ?? '';
  }

  it('drama Pursuit of Jade: Total Episode 40 + Total Season 1', async () => {
    const work: Work = {
      id: 'work-1',
      title: 'Pursuit of Jade',
      description: 'Sinopsis Pursuit of Jade.',
      mediaType: 'drama',
      status: 'completed',
      releaseYear: 2026,
      author: 'Tuanzi Laixi',
      artist: '',
      studio: '',
      publisher: 'Tencent Video & iQIYI',
      totalEpisode: 40,
      totalSeason: 1,
    };
    stubWorkDetailFetch(work);
    renderWorkDetail();
    await screen.findByText('Sinopsis Pursuit of Jade.');
    expect(infoboxValue('Total Episode')).toContain('40');
    expect(infoboxValue('Total Season')).toContain('1');
    // Tidak ada total lain yang tidak diketahui.
    expect(screen.queryByText('Total Chapter')).toBeNull();
    expect(screen.queryByText('Total Volume')).toBeNull();
    expect(screen.queryByText('Total Halaman')).toBeNull();
  });

  it('manhwa: hanya Total Chapter yang tampil, tanpa Total Episode', async () => {
    const work: Work = {
      ...makeWork('manhwa'),
      description: 'Sinopsis manhwa tes.',
      totalChapter: 100,
      totalEpisode: null,
      totalSeason: null,
      totalVolume: null,
      totalPage: null,
    };
    stubWorkDetailFetch(work);
    renderWorkDetail();
    await screen.findByText('Sinopsis manhwa tes.');
    expect(infoboxValue('Total Chapter')).toContain('100');
    expect(screen.queryByText('Total Episode')).toBeNull();
    expect(screen.queryByText('Total Season')).toBeNull();
    expect(screen.queryByText('Total Volume')).toBeNull();
    expect(screen.queryByText('Total Halaman')).toBeNull();
  });

  it('total tidak diketahui: tidak ada baris total sama sekali', async () => {
    const work: Work = {
      ...makeWork('novel'),
      description: 'Sinopsis novel tes.',
      totalChapter: null,
      totalEpisode: null,
      totalSeason: null,
      totalVolume: null,
      totalPage: null,
    };
    stubWorkDetailFetch(work);
    renderWorkDetail();
    await screen.findByText('Sinopsis novel tes.');
    expect(screen.queryByText('Total Episode')).toBeNull();
    expect(screen.queryByText('Total Season')).toBeNull();
    expect(screen.queryByText('Total Chapter')).toBeNull();
    expect(screen.queryByText('Total Volume')).toBeNull();
    expect(screen.queryByText('Total Halaman')).toBeNull();
  });
});

describe('WorkDetail tombol Edit utama (v1.8.6)', () => {
  it('tombol Edit header tetap ada; tab Wiki tanpa tombol Edit di bawah Sinopsis', async () => {
    const work = { ...makeWork('manhwa'), description: 'Sinopsis karya tes.' };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/works/work-1/characters')) return jsonResponse([]);
        if (url.includes('/progress/work/')) {
          return Promise.resolve({
            ok: false,
            status: 404,
            json: () => Promise.resolve({ error: { message: 'not found' } }),
          });
        }
        if (url.includes('/works/work-1')) return jsonResponse(work);
        if (url.includes('/cast')) return jsonResponse({ items: [] });
        return jsonResponse({ items: [], total: 0, page: 1, limit: 50 });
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
    await screen.findByText('Sinopsis karya tes.');
    // Hanya satu tombol Edit: yang di header, dekat Pantau.
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Wiki' }));
    await screen.findByText('Sinopsis karya tes.');
    // Di tab Wiki pun tetap satu: Edit header. Aksi wiki langsung tampil.
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Buat draf wiki dari data' })).toBeTruthy();
  });
});
