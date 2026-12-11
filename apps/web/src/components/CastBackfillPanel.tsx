import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { backfillPersonDetails, type BackfillReport } from '../lib/cast-admin';
import { Button, Card } from './ui';

/**
 * Tombol backfill bio pemeran utama (v1.7.8) — PRIVAT, dirender
 * router privat di bagian Pemeran halaman karya.
 *
 * Melengkapi bio & tanggal lahir SEMUA pemeran utama/penting di
 * library dari MyDramaList (utama) / TMDB (cadangan bila key ada),
 * hanya field yang masih kosong. Pendukung yang tidak terlalu
 * penting tidak ikut. Laporan per orang ditampilkan apa adanya —
 * termasuk gagal karena MDL memblokir server (403 Cloudflare).
 */
export default function CastBackfillPanel() {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BackfillReport | null>(null);

  async function handleRun(): Promise<void> {
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      const data = await backfillPersonDetails();
      setReport(data);
      void queryClient.invalidateQueries({ queryKey: ['person'] });
      void queryClient.invalidateQueries({ queryKey: ['work-cast'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backfill gagal.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mt-4">
      <Button variant="ghost" disabled={running} onClick={() => void handleRun()}>
        {running ? 'Melengkapi bio pemeran utama…' : 'Lengkapi bio & tanggal lahir pemeran utama'}
      </Button>
      <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
        Hanya pemeran utama/penting, hanya field kosong, dari MyDramaList/TMDB.
      </p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {report && (
        <Card className="mt-3">
          <p className="text-sm font-medium">
            Selesai: {report.summary.filled} terisi, {report.summary.skipped} sudah lengkap,{' '}
            {report.summary.noData} tidak ada data, {report.summary.failed} gagal (dari{' '}
            {report.summary.total} pemeran utama/penting).
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {report.results
              .filter((result) => result.status !== 'skipped')
              .map((result) => (
                <li key={result.personId}>
                  <span className="font-medium">{result.name}</span> —{' '}
                  {result.status === 'filled' &&
                    `terisi ${result.filled.join(', ')} dari ${result.source ?? 'sumber'}`}
                  {result.status === 'no-data' && `tidak ada data${result.error ? `: ${result.error}` : ''}`}
                  {result.status === 'failed' && `gagal: ${result.error ?? 'tidak diketahui'}`}
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
