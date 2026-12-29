import { useId } from 'react';
import { Star } from 'lucide-react';

/**
 * Bintang rating bersama — satu tampilan di semua tempat bintang
 * terisi: gradien emas + glow halus, bukan flat amber polos.
 * Bintang kosong tetap outline abu-abu.
 *
 * `perfect` (rating 100/100): gradien lebih terang + glow lebih kuat,
 * supaya skor penuh langsung kelihatan istimewa di antara bintang
 * terisi biasa.
 *
 * Dipakai StarRating (Ranking + List Saya), kartu Rating Tertinggi
 * Dashboard, kartu karya Library, dan editor rating personal
 * RatingsPanel. DIKECUALIKAN: kartu Pemeran (aktor) — itu foto aktor,
 * bukan rating karya.
 *
 * Dekoratif saja (aria-hidden): tombol/bungkusnya yang membawa
 * aria-label / aria-pressed — fungsi klik dan state tidak berubah.
 */
export default function RatingStar({
  filled,
  perfect = false,
  className = '',
}: {
  /** true = bintang terisi; false = outline kosong. */
  filled: boolean;
  /** true = rating 100/100 — gradien lebih terang + glow lebih kuat. */
  perfect?: boolean;
  /** Kelas ukuran, mis. "h-4 w-4" — warna diatur komponen ini. */
  className?: string;
}) {
  // useId bisa mengandung ':' — dibersihkan supaya aman dipakai
  // sebagai id gradien di fill="url(#...)" (pola FavoriteHeart).
  const gradientId = `rating-star-${useId().replace(/:/g, '')}`;

  if (!filled) {
    return <Star className={`text-gray-400 ${className}`} fill="none" aria-hidden="true" />;
  }

  // Emas biasa: amber-300 → amber-500. Perfect: kuning terang →
  // amber-400, glow lebih besar dan lebih pekat.
  const stops = perfect ? { from: '#fef08a', to: '#fbbf24' } : { from: '#fcd34d', to: '#f59e0b' };
  const glow = perfect
    ? 'drop-shadow(0 1px 4px rgba(251, 191, 36, 0.65))'
    : 'drop-shadow(0 1px 2px rgba(245, 158, 11, 0.35))';

  return (
    <>
      <svg width="0" height="0" aria-hidden="true" className="h-0 w-0">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={stops.from} />
            <stop offset="100%" stopColor={stops.to} />
          </linearGradient>
        </defs>
      </svg>
      <Star
        className={`text-amber-500 ${className}`}
        fill={`url(#${gradientId})`}
        aria-hidden="true"
        style={{ filter: glow }}
      />
    </>
  );
}
