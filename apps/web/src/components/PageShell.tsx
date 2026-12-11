import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import PageErrorBoundary from './PageErrorBoundary';

/**
 * Bungkus tiap route dengan error boundary per halaman (v1.8.0):
 * satu halaman crash tidak menjatuhkan seluruh app (sidebar/header
 * tetap hidup), dan resetKey=pathname membersihkan error lama saat
 * user pindah halaman. Dipakai router privat DAN publik — komponen
 * ini tidak mengimpor apa pun yang privat.
 */
export default function PageShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <PageErrorBoundary resetKey={location.pathname}>{children}</PageErrorBoundary>;
}
