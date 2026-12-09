import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import SyncArsip from '../pages/SyncArsip';

function renderSyncArsip() {
  return render(
    <MemoryRouter>
      <SyncArsip />
    </MemoryRouter>,
  );
}

const pendingProposals = [
  {
    id: 'prop-update',
    arsipComicId: 'arsip-damn',
    workId: 'damn-reincarnation',
    title: 'Damn Reincarnation',
    kind: 'update',
    oldChapter: 21,
    newChapter: 32,
    oldCoverPath: null,
    newCoverUrl: 'https://example.supabase.co/storage/v1/object/public/covers/damn.jpg',
    oldStatus: 'reading',
    newStatus: null,
    oldDescription: 'Deskripsi lama Damn di PFL.',
    newDescription: 'Reinkarnasi Hamel, pahlawan yang dikhianati.',
    oldGenres: ['Action', 'Reincarnation', 'Fantasy'],
    newGenres: ['Action', 'Fantasy'],
    oldLinks: [],
    newLinks: [{ label: 'Komiku', url: 'https://komiku.org/manga/damn-reincarnation/' }],
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: 1797000000000,
    status: 'pending',
    createdAt: 1800000002000,
  },
  {
    id: 'prop-add',
    arsipComicId: 'arsip-solo',
    workId: null,
    title: 'Solo Leveling',
    kind: 'add',
    oldChapter: null,
    newChapter: 179,
    oldCoverPath: null,
    newCoverUrl: null,
    oldStatus: null,
    newStatus: 'reading',
    oldDescription: null,
    newDescription: 'Hunter terlemah jadi terkuat.',
    oldGenres: null,
    newGenres: ['Action', 'Fantasy'],
    oldLinks: null,
    newLinks: [{ label: 'MangaDex', url: 'https://mangadex.org/title/solo-leveling' }],
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: null,
    status: 'pending',
    createdAt: 1800000002000,
  },
  {
    id: 'prop-conflict',
    arsipComicId: 'arsip-overgeared',
    workId: 'overgeared',
    title: 'Overgeared',
    kind: 'conflict',
    oldChapter: 2059,
    newChapter: 2000,
    oldCoverPath: null,
    newCoverUrl: null,
    oldStatus: 'completed',
    newStatus: null,
    oldDescription: null,
    newDescription: null,
    oldGenres: null,
    newGenres: null,
    oldLinks: null,
    newLinks: null,
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: 1797000000000,
    status: 'pending',
    createdAt: 1800000002000,
  },
  {
    // Cover-only (v1.6.2): chapter + status agree, only the cover
    // differs — newChapter/newStatus are null.
    id: 'prop-cover-only',
    arsipComicId: 'arsip-sunshine',
    workId: 'sunshine-through-the-rain',
    title: 'Sunshine Through the Rain',
    kind: 'update',
    oldChapter: null,
    newChapter: null,
    oldCoverPath: null,
    newCoverUrl: 'https://example.supabase.co/storage/v1/object/public/covers/sunshine.jpg',
    oldStatus: 'completed',
    newStatus: null,
    oldDescription: null,
    newDescription: null,
    oldGenres: null,
    newGenres: null,
    oldLinks: null,
    newLinks: null,
    arsipUpdatedAt: 1700000000000,
    pflUpdatedAt: 1797000000000,
    status: 'pending',
    createdAt: 1800000002000,
  },
];

const refreshResponse = {
  checked: 9,
  added: 1,
  updated: 1,
  conflicts: 1,
  failures: [{ title: 'Solo Leveling', error: 'duplicate title in Arsip catalog — skipped' }],
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (
      url.includes('/api/sync/arsip/proposals') &&
      (init as RequestInit | undefined)?.method === 'POST'
    ) {
      // apply-all first: its URL also contains "/apply".
      if (url.includes('/api/sync/arsip/proposals/apply-all')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              applied: 2,
              failed: [{ id: 'prop-aneh', title: 'Komik Aneh', error: 'cover download gagal' }],
              skipped: 1,
              total: 4,
            }),
        });
      }
      // apply / reject — route by URL suffix
      if (url.includes('/apply')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ applied: true, proposalId: 'prop-update', kind: 'update' }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ rejected: true, proposalId: 'prop-update' }),
      });
    }
    if (url.includes('/api/sync/arsip/proposals')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items: pendingProposals }),
      });
    }
    if (url.includes('/api/sync/arsip/refresh')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(refreshResponse),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

describe('Halaman Sync Arsip — proposal pending', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('render daftar proposal + badge kind + diff lama/baru tampil', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderSyncArsip();

    expect(await screen.findByText('Damn Reincarnation')).toBeInTheDocument();
    expect(screen.getByText('Solo Leveling')).toBeInTheDocument();
    expect(screen.getByText('Overgeared')).toBeInTheDocument();
    expect(screen.getByText('Sunshine Through the Rain')).toBeInTheDocument();
    // Badge kind (dua "Update": Damn + cover-only Sunshine).
    expect(screen.getByText('Baru')).toBeInTheDocument();
    expect(screen.getAllByText('Update')).toHaveLength(2);
    expect(screen.getByText('Konflik')).toBeInTheDocument();
    // Diff chapter: lama 21, baru 32.
    expect(screen.getByText('21')).toBeInTheDocument();
    expect(screen.getByText('32')).toBeInTheDocument();
    // Cover baru tampil sebagai thumbnail.
    expect(screen.getByAltText('Cover baru Damn Reincarnation')).toBeInTheDocument();
    // Catatan: tidak ada yang berubah otomatis.
    expect(screen.getByText(/Tidak ada yang berubah otomatis/)).toBeInTheDocument();
  });

  it('proposal konflik menampilkan tombol pilih sisi (Pakai Arsip / Pakai PFL)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderSyncArsip();

    await screen.findByText('Overgeared');
    expect(screen.getByRole('button', { name: 'Pakai Arsip' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pakai PFL' })).toBeInTheDocument();
    expect(screen.getByText(/Chapter dan waktu berlawanan arah/)).toBeInTheDocument();
  });

  it('tombol Refresh dari Arsip memanggil endpoint + menampilkan ringkasan', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh dari Arsip' }));

    expect(
      await screen.findByText(/Dicek 9 judul: 1 baru, 1 update, 1 konflik/),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          typeof url === 'string' &&
          url.includes('/api/sync/arsip/refresh') &&
          (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(true);
  });

  it('centang satu proposal -> Terapkan mengirim ID itu ke endpoint', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByLabelText('Pilih proposal Damn Reincarnation'));
    fireEvent.click(screen.getByRole('button', { name: /Terapkan yang dicentang \(1\)/ }));

    await waitFor(() => {
      const applyCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          typeof url === 'string' &&
          url.includes('/api/sync/arsip/proposals/prop-update/apply') &&
          (init as RequestInit | undefined)?.method === 'POST',
      );
      expect(applyCall).toBeDefined();
    });
  });

  it("tombol Pakai PFL pada konflik mengirim side 'pfl'", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Overgeared');
    fireEvent.click(screen.getByRole('button', { name: 'Pakai PFL' }));

    await waitFor(() => {
      const applyCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          typeof url === 'string' &&
          url.includes('/api/sync/arsip/proposals/prop-conflict/apply') &&
          (init as RequestInit | undefined)?.method === 'POST',
      );
      expect(applyCall).toBeDefined();
      const body = JSON.parse(
        String((applyCall?.[1] as RequestInit | undefined)?.body ?? '{}'),
      ) as {
        side?: string;
      };
      expect(body.side).toBe('pfl');
    });
  });

  it('proposal cover-only tidak menampilkan baris Chapter/Status, tapi cover baru tampil', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderSyncArsip();

    await screen.findByText('Sunshine Through the Rain');
    // Tiga baris Chapter: Damn (21→32), Solo (→179), Overgeared
    // (2059→2000). Hanya Solo yang punya baris Status (→reading).
    // Sunshine (newChapter/newStatus null) tidak menambah satu pun.
    expect(screen.getAllByText('Chapter')).toHaveLength(3);
    expect(screen.getAllByText('Status')).toHaveLength(1);
    expect(screen.getByAltText('Cover baru Sunshine Through the Rain')).toBeInTheDocument();
  });

  it('deskripsi, genre, dan link baru tampil di kartu proposal', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    expect(screen.getByText(/Reinkarnasi Hamel, pahlawan yang dikhianati/)).toBeInTheDocument();
    // Genre tampil di dua kartu: Damn (update) dan Solo (add).
    expect(screen.getAllByText(/Action, Fantasy/)).toHaveLength(2);
    const link = screen.getByRole('link', { name: 'Komiku' });
    expect(link).toHaveAttribute('href', 'https://komiku.org/manga/damn-reincarnation/');
    // Solo (add) juga membawa deskripsi + genre + link.
    expect(screen.getByText(/Hunter terlemah jadi terkuat/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MangaDex' })).toHaveAttribute(
      'href',
      'https://mangadex.org/title/solo-leveling',
    );
  });

  it('Terapkan Semua: konfirmasi menyebut jumlah, lalu memanggil apply-all + menampilkan ringkasan', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan Semua (4)' }));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(String(confirmSpy.mock.calls[0]?.[0] ?? '')).toContain('4 proposal');
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            typeof url === 'string' &&
            url.includes('/api/sync/arsip/proposals/apply-all') &&
            (init as RequestInit | undefined)?.method === 'POST',
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/Diterapkan 2 dari 4 proposal/)).toBeInTheDocument();
    expect(screen.getByText(/1 konflik dilewati/)).toBeInTheDocument();
    expect(screen.getByText(/1 gagal dan tetap menunggu/)).toBeInTheDocument();
    expect(screen.getByText(/Komik Aneh: cover download gagal/)).toBeInTheDocument();
    confirmSpy.mockRestore();
  });

  it('Terapkan Semua: kalau konfirmasi dibatalkan, apply-all tidak dipanggil', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan Semua (4)' }));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(
      fetchMock.mock.calls.some(([url]) => typeof url === 'string' && url.includes('/apply-all')),
    ).toBe(false);
    confirmSpy.mockRestore();
  });
});
