import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RouterProvider } from 'react-router-dom';
import { router } from '../router';

const emptyStats = {
  works: 0,
  characters: 0,
  universes: 0,
  events: 0,
  notes: 0,
  discussions: 0,
  theories: 0,
  inProgress: 0,
  completed: 0,
  recentlyAdded: [],
};

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('app', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(emptyStats),
      }),
    );
  });

  it('renders the app title and Dashboard nav', async () => {
    renderApp();
    // AuthGuard (build private) cek /api/auth/status dulu; mock fetch di
    // sini menjawab tanpa passwordEnabled → guard menganggap terbuka.
    // Tunggu guard selesai sebelum assert.
    await screen.findByText('PFL');
    // Title appears twice: sidebar brand + header.
    expect(screen.getAllByText('PFL').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Dasbor/ })).toBeInTheDocument();
    // Dashboard loads real (mocked) stats: all zeros, no fabricated numbers.
    expect(await screen.findByText('Belum ada judul — tambahkan dari Perpustakaan')).toBeInTheDocument();
  });
});
