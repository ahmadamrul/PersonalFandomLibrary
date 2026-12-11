import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Layout from '../components/Layout';

/**
 * Test sidebar di sini (bukan di app.test.tsx): Layout dirender lewat
 * MemoryRouter, bukan data router — klik NavLink di data router membuat
 * React Router membangun Request dengan AbortSignal jsdom yang ditolak
 * undici Node ("Expected signal to be an instance of AbortSignal").
 */
function renderLayout() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<div>Home</div>} />
            <Route path="library" element={<div>Library page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('sidebar hide / drawer', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      }),
    );
  });

  it('tombol hide menyembunyikan sidebar desktop dan bisa ditampilkan lagi', async () => {
    renderLayout();
    await screen.findByText('PFL');
    const aside = screen.getByLabelText('Navigasi utama');
    expect(aside.className).not.toContain('md:hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan sidebar' }));
    expect(aside.className).toContain('md:hidden');
    expect(window.localStorage.getItem('pfl-sidebar-collapsed')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan sidebar' }));
    expect(aside.className).not.toContain('md:hidden');
    expect(window.localStorage.getItem('pfl-sidebar-collapsed')).toBe('0');
  });

  it('pilihan hide tersimpan dan dipakai saat aplikasi dibuka lagi', async () => {
    window.localStorage.setItem('pfl-sidebar-collapsed', '1');
    renderLayout();
    await screen.findByText('PFL');
    expect(screen.getByLabelText('Navigasi utama').className).toContain('md:hidden');
  });

  it('drawer mobile bisa dibuka, tertutup saat memilih menu, dan lewat tombol X', async () => {
    renderLayout();
    await screen.findByText('PFL');
    const aside = screen.getByLabelText('Navigasi utama');
    expect(aside.className).toContain('-translate-x-full');

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }));
    expect(aside.className).toContain('translate-x-0');
    expect(aside.className).not.toContain('-translate-x-full');

    fireEvent.click(screen.getByRole('link', { name: /Perpustakaan/ }));
    expect(aside.className).toContain('-translate-x-full');
    expect(await screen.findByText('Library page')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tutup menu' }));
    expect(aside.className).toContain('-translate-x-full');
  });
});
