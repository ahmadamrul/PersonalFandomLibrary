import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkOptions } from '../lib/knowledge';

/**
 * Dropdown karya tanpa cap 100 (P1-9, audit-2): `useWorkOptions` dulu
 * minta `listWorks({ limit: 100 })` satu halaman — 56 karya tertua
 * (live 156 karya) hilang dari semua dropdown. Sekarang hook
 * mem-paginasi sampai habis lewat `listAllWorks`: halaman 1 (100)
 * + halaman 2 (56) digabung, karya tertua tetap bisa dipilih.
 */

function OptionsProbe() {
  const { data, isPending } = useWorkOptions();
  if (isPending) return <p>Memuat…</p>;
  return (
    <div>
      <p>Total: {data?.total}</p>
      <ul>
        {(data?.items ?? []).map((work) => (
          <li key={work.id}>{work.title}</li>
        ))}
      </ul>
    </div>
  );
}

function makeWork(id: string, title: string) {
  return {
    id,
    title,
    description: '',
    mediaType: 'novel',
    status: 'planned',
    author: '',
    artist: '',
    studio: '',
    publisher: '',
  };
}

describe('useWorkOptions memuat semua karya (P1-9)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('menggabungkan halaman 1 + 2: karya tertua dari halaman 2 ikut tampil', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => makeWork(`baru-${i}`, `Karya Baru ${i + 1}`));
    const page2 = Array.from({ length: 56 }, (_, i) => makeWork(`lama-${i}`, `Karya Lama ${i + 1}`));
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url);
        const page = url.includes('page=2')
          ? { items: page2, total: 156, page: 2, limit: 100, totalPages: 2 }
          : { items: page1, total: 156, page: 1, limit: 100, totalPages: 2 };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(page) });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <OptionsProbe />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Total: 156')).toBeInTheDocument();
    expect(screen.getByText('Karya Baru 1')).toBeInTheDocument();
    // Karya tertua — hanya ada di halaman 2, dulu hilang dari dropdown.
    expect(screen.getByText('Karya Lama 1')).toBeInTheDocument();
    expect(screen.getByText('Karya Lama 56')).toBeInTheDocument();
    expect(calls.some((url) => url.includes('page=1'))).toBe(true);
    expect(calls.some((url) => url.includes('page=2'))).toBe(true);
  });

  it('satu halaman saja bila total di bawah 100 (tanpa request halaman 2)', async () => {
    const items = [makeWork('w-1', 'Satu Karya')];
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ items, total: 1, page: 1, limit: 100, totalPages: 1 }),
        });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <OptionsProbe />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Total: 1')).toBeInTheDocument();
    expect(screen.getByText('Satu Karya')).toBeInTheDocument();
    expect(calls.some((url) => url.includes('page=2'))).toBe(false);
  });
});
