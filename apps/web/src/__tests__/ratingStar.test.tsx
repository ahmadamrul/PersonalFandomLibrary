import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RatingStar from '../components/RatingStar';

/**
 * Bintang rating bersama: terisi = gradien emas + glow, kosong =
 * outline abu-abu; `perfect` (100/100) = gradien lebih terang + glow
 * lebih kuat dari terisi biasa. Dekoratif (aria-hidden) — tombol
 * pembungkus yang membawa label/state.
 */
describe('RatingStar', () => {
  it('bintang terisi memakai fill gradien emas + glow, bukan warna flat', () => {
    const { container } = render(<RatingStar filled className="h-4 w-4" />);
    const svg = container.querySelector('svg.lucide-star') as SVGSVGElement | null;
    expect(svg).not.toBeNull();
    const fill = svg?.getAttribute('fill') ?? '';
    expect(fill).toMatch(/^url\(#rating-star-/);
    expect(svg?.style.filter).toContain('drop-shadow');
    // Def gradien-nya ikut ter-render dengan id yang sama.
    const gradientId = fill.slice(5, -1);
    const gradient = container.querySelector(`#${gradientId}`);
    expect(gradient).not.toBeNull();
    const stops = [...(gradient?.querySelectorAll('stop') ?? [])].map((stop) =>
      stop.getAttribute('stop-color'),
    );
    expect(stops).toEqual(['#fcd34d', '#f59e0b']);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('varian perfect memakai gradien lebih terang + glow lebih kuat dari biasa', () => {
    const normal = render(<RatingStar filled className="h-4 w-4" />);
    const perfect = render(<RatingStar filled perfect className="h-4 w-4" />);
    const stopColors = (container: HTMLElement) => {
      const gradient = container.querySelector('linearGradient');
      return [...(gradient?.querySelectorAll('stop') ?? [])].map((stop) =>
        stop.getAttribute('stop-color'),
      );
    };
    expect(stopColors(perfect.container)).toEqual(['#fef08a', '#fbbf24']);
    expect(stopColors(perfect.container)).not.toEqual(stopColors(normal.container));
    const glow = (container: HTMLElement) =>
      container.querySelector('svg.lucide-star')?.getAttribute('style') ?? '';
    expect(glow(perfect.container)).toContain('rgba(251, 191, 36, 0.65)');
    expect(glow(normal.container)).toContain('rgba(245, 158, 11, 0.35)');
  });

  it('bintang kosong outline abu-abu tanpa gradien', () => {
    const { container } = render(<RatingStar filled={false} className="h-4 w-4" />);
    const svg = container.querySelector('svg.lucide-star') as SVGSVGElement | null;
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('class')).toContain('text-gray-400');
    expect(container.querySelector('linearGradient')).toBeNull();
  });

  it('dua bintang di satu halaman memakai id gradien berbeda', () => {
    const { container } = render(
      <>
        <RatingStar filled className="h-4 w-4" />
        <RatingStar filled perfect className="h-4 w-4" />
      </>,
    );
    const gradients = container.querySelectorAll('linearGradient');
    expect(gradients).toHaveLength(2);
    expect(gradients[0]?.id).not.toBe(gradients[1]?.id);
  });
});
