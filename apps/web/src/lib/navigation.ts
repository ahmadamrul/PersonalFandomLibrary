/**
 * Ada tidaknya entri history sebelum halaman ini (v1.8.11).
 *
 * react-router v6 menyimpan indeks entri di `window.history.state.idx`
 * (0 = entri pertama sesi ini). Selama indeks > 0, navigate(-1) aman
 * dan mengembalikan URL sebelumnya beserta query-nya — penting untuk
 * filter list yang tersimpan di URL sejak v1.8.10. Bila state tidak
 * punya idx (bukan BrowserRouter / history dari luar), anggap tidak
 * ada entri sebelumnya supaya pemanggil jatuh ke fallback.
 */
export function hasPreviousHistoryEntry(): boolean {
  if (typeof window === 'undefined') return false;
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === 'number' && state.idx > 0;
}
