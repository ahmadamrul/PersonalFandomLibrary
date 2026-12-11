import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageErrorBoundary } from '../components/PageErrorBoundary';

// Error boundary per halaman (v1.8.0): error render anak tidak boleh
// membuat aplikasi blank — tampil pesan ramah + "Coba lagi" +
// "Kembali ke Dashboard", dan reset saat resetKey (route) berubah.

let shouldThrow = true;

function Boom() {
  if (shouldThrow) {
    throw new Error("Cannot read properties of undefined (reading 'replaceAll')");
  }
  return <p>Halaman pulih</p>;
}

describe('PageErrorBoundary', () => {
  beforeEach(() => {
    shouldThrow = true;
    // React + boundary mencatat error ke konsol; diamkan di test.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('anak normal tampil apa adanya', () => {
    shouldThrow = false;
    render(
      <PageErrorBoundary>
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Halaman pulih')).toBeInTheDocument();
  });

  it('error render ditangkap: pesan ramah + tombol Dashboard + Coba lagi', () => {
    render(
      <PageErrorBoundary>
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Halaman ini bermasalah')).toBeInTheDocument();
    expect(screen.getByText(/Datamu aman/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Kembali ke Dashboard' }),
    ).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('"Coba lagi" me-reset boundary dan me-render ulang anak', () => {
    render(
      <PageErrorBoundary>
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Halaman ini bermasalah')).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(screen.getByText('Halaman pulih')).toBeInTheDocument();
  });

  it('resetKey berubah (pindah route) membersihkan error lama', () => {
    const { rerender } = render(
      <PageErrorBoundary resetKey="/collections/watchlist-dracin">
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Halaman ini bermasalah')).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <PageErrorBoundary resetKey="/">
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Halaman pulih')).toBeInTheDocument();
  });

  it('panel berperan alert, fokus pindah ke judul, detail teknis tersedia', () => {
    render(
      <PageErrorBoundary>
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Halaman ini bermasalah' }),
    ).toHaveFocus();
    expect(screen.getByText('Detail teknis')).toBeInTheDocument();
    expect(screen.getByText(/replaceAll/)).toBeInTheDocument();
  });
});
