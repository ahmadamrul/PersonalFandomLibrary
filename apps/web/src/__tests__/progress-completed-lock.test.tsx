import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProgressPanel from '../components/ProgressPanel';
import { positionLabel } from '../lib/personalList';
import type { Work } from '../lib/works';
import type { Progress } from '../lib/tracking';

// v1.8.6: kunci input posisi saat status Selesai — isi otomatis ke
// total karya bila diketahui, kunci lepas begitu status diubah ke
// status aktif, dan jangan pernah tampil "Belum mulai" saat Selesai.

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
}

function makeWork(mediaType: Work['mediaType'], totals: Partial<Work> = {}): Work {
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
    totalSeason: 2,
    totalVolume: 10,
    totalPage: 400,
    ...totals,
  };
}

function renderPanel(work: Work, progress: Progress | undefined) {
  return render(
    <QueryClientProvider client={client()}>
      <ProgressPanel work={work} progress={progress} isPending={false} history={[]} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => jsonResponse({ id: 'prog-1' })),
  );
});

describe('ProgressPanel: kunci posisi saat Selesai (v1.8.6)', () => {
  it('drama Selesai + total diketahui: episode/season terisi otomatis dan input + tombol +1 disabled', () => {
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'completed',
      currentEpisode: null,
      currentSeason: null,
    });
    expect(screen.getByLabelText('Episode saat ini') as HTMLInputElement).toHaveProperty(
      'value',
      '24',
    );
    expect(screen.getByLabelText('Season saat ini') as HTMLInputElement).toHaveProperty(
      'value',
      '2',
    );
    expect(screen.getByLabelText('Episode saat ini')).toBeDisabled();
    expect(screen.getByLabelText('Season saat ini')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah 1 episode' })).toBeDisabled();
    expect(screen.getByText(/Episode 24/)).toBeTruthy();
    expect(screen.queryByText('Belum mulai')).toBeNull();
    expect(screen.getByText(/Posisi dikunci di episode terakhir/)).toBeTruthy();
  });

  it('manhwa Selesai + total diketahui: chapter terisi otomatis dan terkunci', () => {
    renderPanel(makeWork('manhwa'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'completed',
      currentChapter: null,
    });
    expect(screen.getByLabelText('Chapter saat ini') as HTMLInputElement).toHaveProperty(
      'value',
      '100',
    );
    expect(screen.getByLabelText('Chapter saat ini')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah 1 chapter' })).toBeDisabled();
    expect(screen.queryByText('Belum mulai')).toBeNull();
  });

  it('Selesai tanpa total: input disabled, kosong, tanpa angka karangan + ada penjelasan', () => {
    renderPanel(makeWork('drama', { totalEpisode: null, totalSeason: null }), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'completed',
      currentEpisode: null,
      currentSeason: null,
    });
    expect(screen.getByLabelText('Episode saat ini') as HTMLInputElement).toHaveProperty(
      'value',
      '',
    );
    expect(screen.getByLabelText('Episode saat ini')).toBeDisabled();
    expect(screen.getByLabelText('Season saat ini')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah 1 episode' })).toBeDisabled();
    expect(screen.queryByText('Belum mulai')).toBeNull();
    expect(screen.getByText('Posisi tidak tercatat')).toBeTruthy();
    expect(screen.getByText(/Total episode tidak tercatat/)).toBeTruthy();
  });

  it('ubah status Selesai -> Lagi Ditonton: kunci lepas, nilai total tetap tampil sebagai titik awal dan bisa diubah', () => {
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'completed',
      currentEpisode: null,
      currentSeason: null,
    });
    const episodeInput = screen.getByLabelText('Episode saat ini') as HTMLInputElement;
    expect(episodeInput).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Status progress'), {
      target: { value: 'watching' },
    });
    expect(episodeInput).not.toBeDisabled();
    expect(episodeInput.value).toBe('24');
    expect(screen.getByRole('button', { name: 'Tambah 1 episode' })).not.toBeDisabled();
    fireEvent.change(episodeInput, { target: { value: '10' } });
    expect(episodeInput.value).toBe('10');
    // Balik lagi ke Selesai: kunci lagi dan isi otomatis total.
    fireEvent.change(screen.getByLabelText('Status progress'), {
      target: { value: 'completed' },
    });
    expect(episodeInput).toBeDisabled();
    expect(episodeInput.value).toBe('24');
  });

  it('status Rencana: posisi tidak bisa diisi (konsisten: belum mulai)', () => {
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'planned',
      currentEpisode: null,
      currentSeason: null,
    });
    expect(screen.getByLabelText('Episode saat ini')).toBeDisabled();
    expect(screen.getByLabelText('Season saat ini')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah 1 episode' })).toBeDisabled();
    expect(screen.getByText(/Status masih Rencana/)).toBeTruthy();
  });

  it('status aktif tetap bisa edit seperti biasa', () => {
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'watching',
      currentEpisode: 3,
      currentSeason: 1,
    });
    expect(screen.getByLabelText('Episode saat ini')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah 1 episode' })).not.toBeDisabled();
    expect(screen.queryByText(/Posisi dikunci/)).toBeNull();
  });
});

describe('positionLabel saat Selesai (v1.8.6)', () => {
  it('Selesai tanpa posisi -> "Posisi tidak tercatat", bukan "Belum mulai"', () => {
    const work = makeWork('drama');
    const progress: Progress = { id: 'p1', workId: 'work-1', status: 'completed' };
    expect(positionLabel(progress, work)).toBe('Posisi tidak tercatat');
  });

  it('Selesai dengan posisi -> "Episode 24/24"', () => {
    const work = makeWork('drama');
    const progress: Progress = {
      id: 'p1',
      workId: 'work-1',
      status: 'completed',
      currentEpisode: 24,
    };
    expect(positionLabel(progress, work)).toBe('Episode 24/24');
  });

  it('status lain tanpa posisi tetap "Belum mulai"', () => {
    const work = makeWork('drama');
    const progress: Progress = { id: 'p1', workId: 'work-1', status: 'watching' };
    expect(positionLabel(progress, work)).toBe('Belum mulai');
  });
});

describe('ProgressPanel: tombol Tandai Selesai (v1.8.16, P1-7)', () => {
  it('tombol tampil saat belum Selesai; klik memanggil POST /complete dan menampilkan notice sukses', async () => {
    const fetchMock = vi.fn(() => jsonResponse({ complete: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'watching',
      currentEpisode: 3,
      currentSeason: 1,
    });
    const button = screen.getByRole('button', { name: 'Tandai Selesai' });
    fireEvent.click(button);
    expect(await screen.findByText('Karya ditandai Selesai.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/works/work-1/complete'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('tombol tidak tampil saat status sudah Selesai', () => {
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'completed',
      currentEpisode: 24,
      currentSeason: 2,
    });
    expect(screen.queryByRole('button', { name: 'Tandai Selesai' })).toBeNull();
  });

  it('gate gagal (422) menampilkan pesan server apa adanya, bukan gagal diam-diam', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: false,
        status: 422,
        json: () =>
          Promise.resolve({
            error: {
              code: 'INCOMPLETE_WORK',
              message: 'karya belum lengkap (2 kekurangan): cover belum ada; sinopsis belum diisi',
            },
            missing: [],
          }),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPanel(makeWork('drama'), {
      id: 'prog-1',
      workId: 'work-1',
      status: 'watching',
      currentEpisode: 3,
      currentSeason: 1,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tandai Selesai' }));
    expect(
      await screen.findByText(/karya belum lengkap \(2 kekurangan\)/),
    ).toBeInTheDocument();
  });
});
