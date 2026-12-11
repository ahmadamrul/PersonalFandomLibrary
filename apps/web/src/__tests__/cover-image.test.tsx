import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CoverImage } from '../components/CoverImage';

describe('CoverImage', () => {
  it('menampilkan placeholder inisial saat src null', () => {
    render(
      <CoverImage
        src={null}
        alt="Cover Overgeared"
        title="Overgeared"
        className="aspect-[3/4] w-full object-cover"
        placeholderClassName="flex aspect-[3/4] w-full items-center justify-center"
      />,
    );
    expect(screen.getByText('O')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('menampilkan inisial dua kata pertama untuk judul panjang', () => {
    render(
      <CoverImage
        src={null}
        alt="Cover The Legendary Hero"
        title="The Legendary Hero is an Academy Honors Student"
        className="w-full"
        placeholderClassName="flex"
      />,
    );
    expect(screen.getByText('TL')).toBeInTheDocument();
  });

  it('menampilkan gambar saat src ada', () => {
    render(
      <CoverImage
        src="/api/covers/overgeared.jpg"
        alt="Cover Overgeared"
        title="Overgeared"
        className="aspect-[3/4] w-full object-cover"
        placeholderClassName="flex"
      />,
    );
    const img = screen.getByAltText('Cover Overgeared');
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', '/api/covers/overgeared.jpg');
    expect(screen.queryByText('O')).not.toBeInTheDocument();
  });

  it('gambar yang gagal load diganti placeholder inisial, bukan ikon rusak', () => {
    render(
      <CoverImage
        src="/api/covers/rusak.jpg"
        alt="Cover Rusak"
        title="Yondome wa Iya na Shizokusei Majutsushi"
        className="aspect-[3/4] w-full object-cover"
        placeholderClassName="flex aspect-[3/4] w-full items-center justify-center"
      />,
    );
    const img = screen.getByAltText('Cover Rusak');
    fireEvent.error(img);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('YW')).toBeInTheDocument();
  });

  it('fallback kustom dipakai saat src null', () => {
    render(
      <CoverImage
        src={null}
        alt="Cover baru Komik Aneh"
        title="Komik Aneh"
        className="h-36 w-24 rounded object-cover"
        placeholderClassName="flex h-36 w-24 items-center justify-center"
        fallback="—"
      />,
    );
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('KA')).not.toBeInTheDocument();
  });
});
