import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FavoriteHeart from '../components/FavoriteHeart';

/**
 * Hati favorit bersama (v1.8.17): terisi = gradien merah→pink +
 * glow, kosong = outline abu-abu. Dekoratif (aria-hidden) —
 * tombol pembungkus yang membawa label/state.
 */
describe('FavoriteHeart', () => {
  it('hati terisi memakai fill gradien url + glow, bukan warna flat', () => {
    const { container } = render(<FavoriteHeart filled className="h-5 w-5" />);
    const svg = container.querySelector('svg.lucide-heart') as SVGSVGElement | null;
    expect(svg).not.toBeNull();
    const fill = svg?.getAttribute('fill') ?? '';
    expect(fill).toMatch(/^url\(#favorite-heart-/);
    expect(svg?.style.filter).toContain('drop-shadow');
    // Def gradien-nya ikut ter-render dengan id yang sama.
    const gradientId = fill.slice(5, -1);
    expect(container.querySelector(`#${gradientId}`)).not.toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('hati kosong outline abu-abu tanpa gradien', () => {
    const { container } = render(<FavoriteHeart filled={false} className="h-4 w-4" />);
    const svg = container.querySelector('svg.lucide-heart') as SVGSVGElement | null;
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('class')).toContain('text-gray-400');
    expect(container.querySelector('linearGradient')).toBeNull();
  });

  it('dua hati di satu halaman memakai id gradien berbeda', () => {
    const { container } = render(
      <>
        <FavoriteHeart filled className="h-5 w-5" />
        <FavoriteHeart filled className="h-5 w-5" />
      </>,
    );
    const gradients = container.querySelectorAll('linearGradient');
    expect(gradients).toHaveLength(2);
    expect(gradients[0]?.id).not.toBe(gradients[1]?.id);
  });
});
