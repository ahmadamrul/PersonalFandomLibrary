import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    lastError: null,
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
    lastError: null,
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
    lastError: null,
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
    // v1.6.3: pernah gagal apply (cover host tidak diizinkan) — kartu
    // harus menampilkan alasannya.
    lastError: 'cover host not allowed: example.com',
    createdAt: 1800000002000,
  },
];

const refreshResponse = {
  checked: 9,
  added: 1,
  updated: 1,
  conflicts: 1,
  coverStats: { fromCoverUrl: 5, fromRelativePath: 1, fromStorageListing: 2, missing: 1 },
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
      screen.getByText(/Cover: 5 dari tautan, 1 dari path, 2 dari Storage, 1 tanpa cover/),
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

  it('proposal yang pernah gagal apply menampilkan alasannya di kartu (v1.6.3)', async () => {
    vi.stubGlobal('fetch', mockFetch());
    renderSyncArsip();

    await screen.findByText('Sunshine Through the Rain');
    expect(
      screen.getByText(/Gagal diterapkan: cover host not allowed: example\.com/),
    ).toBeInTheDocument();
  });

  it('tombol Terapkan di baris menampilkan loading saat apply berjalan (v1.6.3)', async () => {
    const base = mockFetch();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/api/sync/arsip/proposals/prop-update/apply')) {
        // Apply pertama tidak pernah selesai — loading harus terlihat.
        return new Promise(() => {});
      }
      return base(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    // Dua tombol "Terapkan": Damn (update) + Sunshine (cover-only).
    // Urutan fixture: Damn dulu.
    const buttons = screen.getAllByRole('button', { name: 'Terapkan' });
    fireEvent.click(buttons[0]!);
    expect(await screen.findByText('Menerapkan…')).toBeInTheDocument();
    expect(buttons[0]).toBeDisabled();
  });

  it('Terapkan Semua: jendela konfirmasi menyebut jumlah, Terapkan menerapkan satu per satu + menampilkan ringkasan', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan Semua (4)' }));

    // Jendela konfirmasi muncul (bukan window.confirm) dan menyebut jumlah.
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Terapkan semua proposal?')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Terapkan 4 proposal yang menunggu sekaligus/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/1 konflik dilewati/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Terapkan' }));

    // Tiga apply per proposal (konflik dilewati), tanpa memanggil
    // endpoint apply-all — progress jalan dari client.
    await waitFor(() => {
      const applyCalls = fetchMock.mock.calls.filter(
        ([url, init]) =>
          typeof url === 'string' &&
          url.includes('/api/sync/arsip/proposals/') &&
          url.includes('/apply') &&
          !url.includes('apply-all') &&
          (init as RequestInit | undefined)?.method === 'POST',
      );
      expect(applyCalls).toHaveLength(3);
    });
    expect(
      fetchMock.mock.calls.some(([url]) => typeof url === 'string' && url.includes('/apply-all')),
    ).toBe(false);
    // Ringkasan di jendela selesai + kartu hasil di bawah (keduanya
    // menampilkan ringkasan yang sama): 3 diterapkan dari 4, 1 konflik
    // dilewati, 0 gagal.
    expect(await screen.findByText('Selesai')).toBeInTheDocument();
    expect(screen.getAllByText(/Diterapkan 3 dari 4 proposal/)).toHaveLength(2);
    expect(screen.getAllByText(/1 konflik dilewati/)).toHaveLength(2);
  });

  it('Terapkan Semua: kalau Batal ditekan di jendela, tidak ada apply yang jalan', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan Semua (4)' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some(([url]) => typeof url === 'string' && url.includes('/apply')),
    ).toBe(false);
  });

  it('Terapkan Semua: saat berjalan menampilkan progress "Menerapkan X dari N"', async () => {
    const base = mockFetch();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/api/sync/arsip/proposals/prop-update/apply')) {
        // Apply pertama tidak pernah selesai — jendela tetap di fase berjalan.
        return new Promise(() => {});
      }
      return base(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSyncArsip();

    await screen.findByText('Damn Reincarnation');
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan Semua (4)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Terapkan' }));

    expect(await within(dialog).findByText('Sync berjalan…')).toBeInTheDocument();
    expect(within(dialog).getByText(/Menerapkan 1 dari 3 proposal/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Saat ini: Damn Reincarnation/)).toBeInTheDocument();
    expect(within(dialog).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });
});
