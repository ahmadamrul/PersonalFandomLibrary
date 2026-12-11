import { Star } from 'lucide-react';
import { cn } from '../lib/utils';

/**
 * Bintang rating personal 1–5 (disimpan works.rating 0–100, ×20).
 * Mode tampil saja (Ranking) atau bisa diklik untuk mengubah
 * (List Saya) bila `onChange` diberikan. Klik bintang yang sama
 * dengan nilai sekarang = hapus rating (null).
 */
export default function StarRating({
  rating,
  onChange,
  disabled,
  workTitle,
}: {
  /** works.rating 0–100; null/0 = belum dinilai. */
  rating: number | null | undefined;
  onChange?: (rating: number | null) => void;
  disabled?: boolean;
  workTitle?: string;
}) {
  const filled =
    rating !== null && rating !== undefined && rating > 0 ? Math.round(rating / 20) : 0;
  const stars = [1, 2, 3, 4, 5];

  if (!onChange) {
    return (
      <span
        className="inline-flex items-center gap-0.5"
        role="img"
        aria-label={filled > 0 ? `Rating ${filled} dari 5 bintang` : 'Belum dinilai'}
      >
        {stars.map((value) => (
          <Star
            key={value}
            className={cn(
              'h-4 w-4',
              value <= filled
                ? 'fill-amber-400 text-amber-400'
                : 'text-[rgb(var(--color-text-muted))]',
            )}
          />
        ))}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-0.5">
      {stars.map((value) => (
        <button
          key={value}
          type="button"
          disabled={disabled}
          aria-label={`Beri rating ${value} bintang${workTitle ? ` untuk ${workTitle}` : ''}`}
          aria-pressed={value === filled}
          title={value === filled ? 'Klik lagi untuk menghapus rating' : `${value} bintang`}
          onClick={() => onChange(value === filled ? null : value * 20)}
          className="rounded p-1.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
        >
          <Star
            className={cn(
              'h-4 w-4',
              value <= filled
                ? 'fill-amber-400 text-amber-400'
                : 'text-[rgb(var(--color-text-muted))]',
            )}
          />
        </button>
      ))}
    </span>
  );
}
