import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PersonDetail from '../pages/PersonDetail';
import Persons from '../pages/Persons';
import type { PersonDetail as PersonDetailData } from '../lib/cast';

// v1.8.6 — Pemeran Favorit (web): toggle hati sekali klik tanpa
// mode Edit di daftar + detail, tab Favorit di daftar (menggantikan
// chip filter), pemisah Aktris/Aktor di dalam tab Favorit
// (occupation), PATCH { isFavorite } ke API.

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

const tian: PersonDetailData = {
  id: 'person-tian',
  name: 'Tian Xiwei',
  biography: null,
  profilePath: null,
  occupation: 'Aktris',
  nationality: 'Tiongkok',
  detailImportant: true,
  isFavorite: 1,
  credits: [],
};

const zhang: PersonDetailData = {
  id: 'person-zhang',
  name: 'Zhang Linghe',
  biography: null,
  profilePath: null,
  occupation: 'Aktor',
  nationality: 'Tiongkok',
  detailImportant: true,
  isFavorite: 1,
  credits: [],
};

const kong: PersonDetailData = {
  id: 'person-kong',
  name: "Kong Xue'er",
  biography: null,
  profilePath: null,
  // Pemeran dari MDL: Pekerjaan kosong (tidak ada data gender di
  // MDL) — favorit tapi tidak masuk tab Aktris/Aktor.
  occupation: null,
  nationality: 'Tiongkok',
  detailImportant: true,
  isFavorite: 1,
  credits: [],
};

const biasa: PersonDetailData = {
  id: 'person-biasa',
  name: 'Pemeran Biasa',
  biography: null,
  profilePath: null,
  occupation: 'Aktor',
  nationality: null,
  detailImportant: true,
  isFavorite: 0,
  credits: [],
};

const allPersons = [tian, zhang, kong, biasa];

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
      const target = allPersons.find((person) => url.includes(`/api/persons/${person.id}`));
      return Promise.resolve(
        body({ ...(target ?? biasa), isFavorite: parsed.isFavorite === true ? 1 : 0 }),
      );
    }
    if (url.includes('/socials')) {
      return Promise.resolve(body({ items: [] }));
    }
    const detailMatch = allPersons.find((person) => url.includes(`/api/persons/${person.id}`));
    if (detailMatch) {
      return Promise.resolve(body(detailMatch));
    }
    if (url.includes('/api/persons')) {
      const parsed = new URL(url, 'http://test');
      let items = [...allPersons];
      if (parsed.searchParams.get('favorite') === 'true') {
        items = items.filter((person) => person.isFavorite === 1);
      }
      const occupation = parsed.searchParams.get('occupation');
      if (occupation) {
        items = items.filter((person) => person.occupation === occupation);
      }
      const q = parsed.searchParams.get('q');
      if (q) {
        items = items.filter((person) => person.name.toLowerCase().includes(q.toLowerCase()));
      }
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
          <Route path="/persons/:id" element={<PersonDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderPersons() {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/persons']}>
        <Routes>
          <Route path="/persons" element={<Persons />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('Pemeran Favorit — web (v1.8.6)', () => {
  it('detail: tombol Favoritkan mengirim PATCH isFavorite=true tanpa mode Edit', async () => {
    const { calls } = mockFetch();
    renderDetail(['/persons/person-biasa']);
    await screen.findByText('Pemeran Biasa');
    // Tanpa klik Edit: tombol favorit sudah ada (aksi cepat).
    const button = screen.getByRole('button', { name: 'Tandai Pemeran Biasa sebagai favorit' });
    expect(button).toBeTruthy();
    fireEvent.click(button);
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.url.includes('/api/persons/person-biasa') && call.init?.method === 'PATCH',
      );
      expect(patch).toBeDefined();
      expect(patch?.init?.body).toBe(JSON.stringify({ isFavorite: true }));
    });
  });

  it('detail: pemeran favorit menampilkan tombol Hapus + label Favorit', async () => {
    mockFetch();
    renderDetail(['/persons/person-tian']);
    await screen.findByText('Tian Xiwei');
    expect(screen.getByRole('button', { name: 'Hapus Tian Xiwei dari favorit' })).toBeTruthy();
    expect(screen.getByText('Favorit')).toBeTruthy();
  });

  it('daftar: tab Favorit memanggil API ?favorite=true dan hanya menampilkan favorit', async () => {
    const { calls } = mockFetch();
    renderPersons();
    await screen.findByText('Tian Xiwei');
    expect(screen.getByText('Pemeran Biasa')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Favorit' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url.includes('favorite=true'))).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText('Pemeran Biasa')).toBeNull();
      expect(screen.getByText('Tian Xiwei')).toBeTruthy();
      expect(screen.getByText('Zhang Linghe')).toBeTruthy();
      expect(screen.getByText("Kong Xue'er")).toBeTruthy();
    });
  });

  it('daftar: di tab Favorit, pemisah Aktris memanggil ?occupation=Aktris dan hanya menampilkan aktris', async () => {
    const { calls } = mockFetch();
    renderPersons();
    await screen.findByText('Tian Xiwei');
    fireEvent.click(screen.getByRole('tab', { name: 'Favorit' }));
    await screen.findByRole('button', { name: 'Aktris' });
    // Catatan jujur soal data tampil di bawah pemisah.
    expect(screen.getByText(/Aktris\/Aktor dibaca dari kolom Pekerjaan/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aktris' }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) => call.url.includes('favorite=true') && call.url.includes('occupation=Aktris'),
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByText('Tian Xiwei')).toBeTruthy();
      expect(screen.queryByText('Zhang Linghe')).toBeNull();
      // Kong favorit tapi Pekerjaan kosong (MDL) — tidak ikut tab Aktris.
      expect(screen.queryByText("Kong Xue'er")).toBeNull();
    });
  });

  it('daftar: tombol hati di kartu mengirim PATCH tanpa mode Edit', async () => {
    const { calls } = mockFetch();
    renderPersons();
    await screen.findByText('Pemeran Biasa');
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Pemeran Biasa sebagai favorit' }));
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.url.includes('/api/persons/person-biasa') && call.init?.method === 'PATCH',
      );
      expect(patch).toBeDefined();
      expect(patch?.init?.body).toBe(JSON.stringify({ isFavorite: true }));
    });
  });
});
