import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from './ui';
import { hasPreviousHistoryEntry } from '../lib/navigation';

/**
 * Tombol kembali untuk halaman detail (v1.8.11, laporan user 19 Des
 * 2026: di beberapa halaman detail tidak ada tombol kembali di dalam
 * aplikasi, jadi pengguna yang membuka detail langsung dari tautan
 * tidak bisa kembali tanpa tombol BACK browser).
 *
 * Perilaku: selama ada entri history sebelumnya, kembali ke entri itu
 * (navigate(-1)) supaya URL daftar beserta query filter-nya pulih —
 * sama seperti BACK browser (v1.8.10 menulis filter list ke URL).
 * Kalau halaman dibuka langsung (tidak ada history sebelumnya),
 * jatuh ke halaman daftar induk `fallbackTo`.
 */
export default function BackButton({
  fallbackTo,
  label = 'Kembali',
}: {
  /** Rute daftar induk, dipakai bila tidak ada history sebelumnya. */
  fallbackTo: string;
  /** Label tombol (default "Kembali"). */
  label?: string;
}) {
  const navigate = useNavigate();

  return (
    <Button
      variant="ghost"
      onClick={() => {
        if (hasPreviousHistoryEntry()) {
          navigate(-1);
        } else {
          navigate(fallbackTo);
        }
      }}
    >
      <ArrowLeft className="h-4 w-4" /> {label}
    </Button>
  );
}
