import { useState, type CSSProperties, type ReactNode } from 'react';

/**
 * Gambar cover dengan fallback inisial (v1.6.4).
 *
 * Dipakai di semua tempat cover karya dirender (Library grid + list,
 * WorkDetail, WorkWikiTab, PublicHome, thumbnail proposal di
 * SyncArsip/Updates) supaya satu perilaku yang sama di mana-mana:
 * - `src` null/kosong → placeholder inisial (seperti sebelumnya).
 * - `src` ada tapi gagal load (file hilang/rusak, host mati) →
 *   placeholder inisial, BUKAN ikon gambar rusak + alt text.
 *
 * `placeholderClassName`/`placeholderStyle` harus membawa ukuran dan
 * aspect yang sama dengan `className`/`style` gambar, supaya kartu
 * tidak berubah ukuran saat gambar gagal load. `fallback` mengganti
 * isi placeholder (default: inisial judul, 2 kata pertama).
 */
function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

interface CoverImageProps {
  src: string | null;
  alt: string;
  title: string;
  className?: string;
  style?: CSSProperties;
  placeholderClassName?: string;
  placeholderStyle?: CSSProperties;
  fallback?: ReactNode;
}

export function CoverImage({
  src,
  alt,
  title,
  className,
  style,
  placeholderClassName,
  placeholderStyle,
  fallback,
}: CoverImageProps) {
  const [failed, setFailed] = useState(false);
  if (src === null || src === '' || failed) {
    return (
      <div
        className={placeholderClassName ?? className}
        style={placeholderStyle ?? style}
        role="img"
        aria-label={alt}
      >
        {fallback ?? initials(title)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
