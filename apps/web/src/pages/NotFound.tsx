import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { Button, EmptyState } from '../components/ui';

/** 404 ramah (v1.8.0) — dipakai router privat & publik. */
export default function NotFound() {
  return (
    <EmptyState
      icon={<Compass className="h-8 w-8" />}
      title="Halaman tidak ditemukan"
      description="Alamat yang kamu buka tidak ada atau sudah pindah. Cek lagi tautannya, atau kembali ke beranda."
      action={
        <Link to="/">
          <Button>{IS_PUBLIC_BUILD ? 'Kembali ke Beranda' : 'Kembali ke Dashboard'}</Button>
        </Link>
      }
    />
  );
}
