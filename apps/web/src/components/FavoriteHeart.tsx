import { useId } from 'react';
import { Heart } from 'lucide-react';

/**
 * Hati favorit bersama (v1.8.18) — satu tampilan di semua tempat
 * hati terisi: gradien merah→pink + glow halus, bukan flat hitam
 * atau merah polos. Hati kosong tetap outline abu-abu.
 *
 * Dipakai judul "Karakter/Pemeran Favorit", tombol toggle favorit
 * (karakter/pemeran, daftar + detail), dan badge "Favorit".
 * DIKECUALIKAN: tombol filter "Favorit" yang aktif (Characters,
 * Persons) — di sana hati putih di atas tombol berwarna sudah
 * disengaja, jadi tetap Heart polos currentColor.
 *
 * Dekoratif saja (aria-hidden): tombol/bungkusnya yang membawa
 * aria-label / aria-pressed — fungsi klik dan state tidak berubah.
 */
export default function FavoriteHeart({
  filled,
  className = '',
}: {
  /** true = hati terisi (favorit); false = outline kosong. */
  filled: boolean;
  /** Kelas ukuran, mis. "h-4 w-4" — warna diatur komponen ini. */
  className?: string;
}) {
  // useId bisa mengandung ':' — dibersihkan supaya aman dipakai
  // sebagai id gradien di fill="url(#...)".
  const gradientId = `favorite-heart-${useId().replace(/:/g, '')}`;

  if (!filled) {
    return <Heart className={`text-gray-400 ${className}`} fill="none" aria-hidden="true" />;
  }

  return (
    <>
      <svg width="0" height="0" aria-hidden="true" className="h-0 w-0">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f43f5e" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
        </defs>
      </svg>
      <Heart
        className={`text-rose-500 ${className}`}
        fill={`url(#${gradientId})`}
        aria-hidden="true"
        style={{ filter: 'drop-shadow(0 1px 2px rgba(244, 63, 94, 0.45))' }}
      />
    </>
  );
}
