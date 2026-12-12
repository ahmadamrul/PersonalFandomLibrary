import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Import from '../pages/Import';
import { confirmMetadata, lookupMetadata, parseArsipJson } from '../lib/import';
import { resolveCoverSrc as resolveWorkCover } from '../lib/covers';

function renderImport() {
  return render(
    <MemoryRouter>
      <Import />
    </MemoryRouter>,
  );
}

const previewResponse = {
  items: [
    {
      index: 0,
      title: 'Solo Leveling',
      mediaType: 'manhwa',
      status: 'completed',
      currentChapter: 179,
      genres: ['Action'],
      coverUrl: 'https://example.com/sl.jpg',
      hasCover: true,
      duplicate: false,
      errors: [],
    },
    {
      index: 1,
      title: 'One Piece',
      mediaType: 'manga',
      status: 'reading',
      currentChapter: 1100,
      genres: ['Adventure'],
      coverUrl: null,
      hasCover: false,
      duplicate: true,
      existingWorkId: 'work-existing',
      errors: [],
    },
  ],
  duplicates: 1,
  errors: 0,
};

const importResponse = {
  imported: 1,
  skipped: [{ title: 'One Piece', reason: 'Duplikat' }],
  failed: [],
  coverDownloaded: 1,
  coverFailed: [],
};

const jikanResponse = {
  provider: 'jikan',
  results: [
    {
      externalId: 123,
      title: 'Solo Leveling',
      originalTitle: '나 혼자만 레벨업',
      mediaType: 'manhwa',
      status: 'completed',
      year: 2018,
      author: 'Chugong',
      synopsis: 'Sung Jinwoo, hunter terlemah, mendapatkan sistem misterius.',
      genres: ['Action', 'Fantasy'],
      coverUrl: 'https://cdn.myanimelist.net/sl.jpg',
      sourceUrl: 'https://myanimelist.net/manga/123',
      score: 8.5,
    },
  ],
};

const confirmResponse = {
  work: {
    id: 'work-new',
    title: 'Solo Leveling',
    mediaType: 'manhwa',
    status: 'completed',
    coverPath: 'covers/sl.jpg',
  },
  coverDownloaded: true,
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    if (url.includes('/api/import/arsip/preview')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(previewResponse),
      });
    }
    if (url.includes('/api/import/arsip')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(importResponse),
      });
    }
    if (url.includes('/api/import/lookup')) {
      if (body?.provider === 'tmdb') {
        return Promise.resolve({
          ok: false,
          status: 503,
          json: () =>
            Promise.resolve({
              error: {
                code: 'TMDB_NOT_CONFIGURED',
                message: 'TMDB_API_KEY belum diatur di server.',
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(jikanResponse),
      });
    }
    if (url.includes('/api/import/confirm')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(confirmResponse),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

const arsipJson = JSON.stringify([
  {
    title: 'Solo Leveling',
    type: 'Manhwa',
    status: 'Selesai',
    currentChapter: 179,
    genres: ['Action'],
    coverUrl: 'https://example.com/sl.jpg',
  },
  { title: 'One Piece', type: 'Manga', status: 'Sedang dibaca' },
]);

describe('Halaman Import — Arsip', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('paste JSON -> pratinjau menampilkan tabel + duplikat terdeteksi (tidak tercentang)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderImport();

    fireEvent.click(screen.getByRole('button', { name: 'Paste JSON' }));
    fireEvent.change(screen.getByLabelText('Paste JSON Arsip'), {
      target: { value: arsipJson },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }));

    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.getByText('One Piece')).toBeInTheDocument();
    expect(screen.getByText(/1 duplikat/)).toBeInTheDocument();

    // Bukan duplikat + tanpa error -> tercentang; duplikat -> tidak.
    expect(screen.getByLabelText('Pilih Solo Leveling') as HTMLInputElement).toBeChecked();
    expect(screen.getByLabelText('Pilih One Piece') as HTMLInputElement).not.toBeChecked();

    // Duplikat menautkan ke karya yang sudah ada.
    const dupLink = screen.getByText('Ya — lihat karya').closest('a');
    expect(dupLink?.getAttribute('href')).toBe('/library/work-existing');
  });

  it('upload file JSON -> pratinjau tampil, lalu import menampilkan hasil', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderImport();

    const file = new File([arsipJson], 'arsip.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('Pilih file JSON Arsip'), {
      target: { files: [file] },
    });

    expect(await screen.findByText('Solo Leveling')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Import yang dipilih \(1\)/ }));

    expect(await screen.findByText(/Import selesai: 1 berhasil/)).toBeInTheDocument();
    expect(screen.getByText(/cover ter-download: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Dilewati: One Piece/)).toBeInTheDocument();
    const libraryLink = screen.getByText('Lihat di Library').closest('a');
    expect(libraryLink?.getAttribute('href')).toBe('/library');

    // Confirm hanya mengirim item yang dicentang (Solo Leveling saja).
    // Samakan URL persis — jangan sampai menangkap preview
    // (/api/import/arsip/preview) yang mengirim semua item.
    const importCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === '/api/import/arsip' && (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(importCall).toBeDefined();
    const sentBody = JSON.parse(String((importCall?.[1] as RequestInit).body)) as {
      items: { title: string }[];
    };
    expect(sentBody.items.map((item) => item.title)).toEqual(['Solo Leveling']);
  });
});

describe('Halaman Import — metadata otomatis', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('lookup Jikan -> kandidat tampil, pilih satu -> confirm -> link karya tampil', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderImport();

    fireEvent.change(screen.getByLabelText('Judul untuk pencarian metadata'), {
      target: { value: 'Solo Leveling' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    expect(await screen.findByText('Ditemukan 1 kandidat:')).toBeInTheDocument();
    expect(screen.getByText(/Sung Jinwoo, hunter terlemah/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pakai ini' }));

    const workLink = await screen.findByRole('link', {
      name: 'Solo Leveling',
    });
    expect(workLink.getAttribute('href')).toBe('/library/work-new');
    expect(screen.getByText(/cover berhasil di-download/)).toBeInTheDocument();
  });

  it('lookup TMDB tanpa key -> error 503 tampil apa adanya', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderImport();

    fireEvent.change(screen.getByLabelText('Judul untuk pencarian metadata'), {
      target: { value: 'Solo Leveling' },
    });
    fireEvent.change(screen.getByLabelText('Provider metadata'), {
      target: { value: 'tmdb' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    expect(await screen.findByText('TMDB_API_KEY belum diatur di server.')).toBeInTheDocument();
    expect(screen.queryByText(/Ditemukan .* kandidat/)).not.toBeInTheDocument();
  });

  it("lookup tanpa hasil -> tampil jujur 'Tidak ditemukan'", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('/api/import/lookup')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ provider: 'jikan', results: [] }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({}),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderImport();

    fireEvent.change(screen.getByLabelText('Judul untuk pencarian metadata'), {
      target: { value: 'judul yang tidak ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    expect(await screen.findByText('Tidak ditemukan')).toBeInTheDocument();
  });
});

describe('Halaman Import — dropdown tipe', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('tipe lookup ada Manhua dan label Title Case', () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })));
    renderImport();
    const select = screen.getByLabelText('Tipe metadata');
    const labels = [...select.querySelectorAll('option')].map((o) => o.textContent);
    expect(labels).toEqual(['Manga', 'Manhwa', 'Manhua', 'Anime', 'Drama', 'Film']);
  });
});

describe('lib/import — normalisasi tipe lookup & mediaTypeHint', () => {
  function captureFetch() {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          url,
          body:
            typeof init?.body === 'string'
              ? (JSON.parse(init.body) as Record<string, unknown>)
              : {},
        });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ provider: 'jikan', results: [], work: {} }),
        });
      }),
    );
    return calls;
  }

  it("Jikan: 'manhwa'/'manhua' diteruskan, 'drama'/'film' dihilangkan (Jikan tidak kenal)", async () => {
    const calls = captureFetch();
    await lookupMetadata('jikan', 'Solo Leveling', 'manhwa');
    expect(calls[0]?.body.type).toBe('manhwa');
    await lookupMetadata('jikan', 'Martial Peak', 'manhua');
    expect(calls[1]?.body.type).toBe('manhua');
    await lookupMetadata('jikan', 'Solo Leveling', 'drama');
    expect(calls[2]?.body.type).toBeUndefined();
    await lookupMetadata('jikan', 'Solo Leveling', 'film');
    expect(calls[3]?.body.type).toBeUndefined();
  });

  it("TMDB: 'film' jadi 'movie', 'drama'/'anime' dihilangkan (default TV)", async () => {
    const calls = captureFetch();
    await lookupMetadata('tmdb', 'Dune', 'film');
    expect(calls[0]?.body.type).toBe('movie');
    await lookupMetadata('tmdb', 'Dune', 'drama');
    expect(calls[1]?.body.type).toBeUndefined();
    await lookupMetadata('tmdb', 'Dune', 'anime');
    expect(calls[2]?.body.type).toBeUndefined();
  });

  it('confirm mengirim mediaTypeHint supaya endpoint detail tidak salah', async () => {
    const calls = captureFetch();
    await confirmMetadata('jikan', 123, { mediaType: 'anime' }, 'manga');
    expect(calls[0]?.body.mediaTypeHint).toBe('manga');
    expect(calls[0]?.body.overrides).toEqual({ mediaType: 'anime' });
  });
});

describe('parseArsipJson', () => {
  it('menerima array dan objek {items}, menolak JSON invalid dan format lain', () => {
    expect(parseArsipJson('[{"title":"A"}]').length).toBe(1);
    expect(parseArsipJson('{"items":[{"title":"A"}]}').length).toBe(1);
    expect(() => parseArsipJson('bukan json')).toThrow(/JSON tidak valid/);
    expect(() => parseArsipJson('{"foo":1}')).toThrow(/Format tidak dikenali/);
    expect(() => parseArsipJson('[]')).toThrow(/Tidak ada item/);
  });
});

describe('resolveCoverSrc (lib/covers)', () => {
  it('covers/<file> -> /api/covers/<file>, URL eksternal dipakai langsung, kosong -> null', () => {
    expect(resolveWorkCover('covers/sl.jpg')).toBe('/api/covers/sl.jpg');
    expect(resolveWorkCover('https://cdn.example.com/sl.jpg')).toBe(
      'https://cdn.example.com/sl.jpg',
    );
    expect(resolveWorkCover('/api/covers/sl.jpg')).toBe('/api/covers/sl.jpg');
    expect(resolveWorkCover(null)).toBeNull();
    expect(resolveWorkCover(undefined)).toBeNull();
  });
});
