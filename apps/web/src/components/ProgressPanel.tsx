import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProgressStatus } from '@pfl/shared';
import {
  createProgress,
  progressStatusMeta,
  progressStatusesForMedia,
  progressUnitForMedia,
  PROGRESS_UNIT_LABEL,
  updateProgress,
  workProgressPercent,
  type Progress,
  type ProgressHistoryItem,
  type ProgressInput,
} from '../lib/tracking';
import type { Work } from '../lib/works';
import { Badge, Button, Card, Input, Spinner } from './ui';

/**
 * Panel Progress halaman karya (v1.7.8) — menonjol + update cepat.
 *
 * Pengecualian mode Edit: progress adalah fungsi tracker harian,
 * jadi status + posisi bisa diubah langsung tanpa masuk mode Edit,
 * tapi tampilannya ringkas. Status menyesuaikan media (drama =
 * Lagi Ditonton, manhwa/buku = Lagi Dibaca); posisi menyesuaikan
 * media juga (episode+season, chapter, halaman+volume). Tombol +1
 * langsung menyimpan; input angka + Simpan untuk lompat jauh.
 * Riwayat progress tetap ditampilkan.
 */
const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent';

export default function ProgressPanel({
  work,
  progress,
  isPending,
  history,
}: {
  work: Work;
  progress: Progress | undefined;
  isPending: boolean;
  history: ProgressHistoryItem[];
}) {
  const queryClient = useQueryClient();
  const unit = progressUnitForMedia(work.mediaType);
  const unitLabel = PROGRESS_UNIT_LABEL[unit];
  const unitField =
    unit === 'episode' ? 'currentEpisode' : unit === 'page' ? 'currentPage' : 'currentChapter';
  const secondaryField = unit === 'episode' ? 'currentSeason' : 'currentVolume';
  const secondaryLabel = unit === 'episode' ? 'Season' : 'Volume';

  const statuses = progressStatusesForMedia(work.mediaType);
  const currentStatus: ProgressStatus = progress?.status ?? 'planned';
  const statusOptions = statuses.includes(currentStatus)
    ? statuses
    : [currentStatus, ...statuses];

  const [status, setStatus] = useState<ProgressStatus>(currentStatus);
  const [unitValue, setUnitValue] = useState<string>(
    progress?.[unitField] !== null && progress?.[unitField] !== undefined
      ? String(progress[unitField])
      : '',
  );
  const [secondaryValue, setSecondaryValue] = useState<string>(
    progress?.[secondaryField] !== null && progress?.[secondaryField] !== undefined
      ? String(progress[secondaryField])
      : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Bug v1.7.8: state di atas diinisialisasi saat progress belum
  // ter-load (default Rencana/kosong) dan tidak pernah sinkron saat
  // data datang — Simpan lalu menimpa status Selesai jadi Rencana.
  // Sinkronkan ulang setiap baris progress ter-load/berubah di
  // server (id + updatedAt); ketikan user tidak ditimpa selama
  // updatedAt tidak berubah.
  const progressSyncKey = progress ? `${progress.id}:${progress.updatedAt ?? ''}` : 'none';
  useEffect(() => {
    setStatus(progress?.status ?? 'planned');
    setUnitValue(
      progress?.[unitField] !== null && progress?.[unitField] !== undefined
        ? String(progress[unitField])
        : '',
    );
    setSecondaryValue(
      progress?.[secondaryField] !== null && progress?.[secondaryField] !== undefined
        ? String(progress[secondaryField])
        : '',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressSyncKey]);

  const mutation = useMutation({
    mutationFn: async (input: Partial<ProgressInput>) => {
      if (progress) return updateProgress(progress.id, input);
      return createProgress({
        workId: work.id,
        status: input.status ?? 'planned',
        ...(input.currentChapter !== undefined
          ? { currentChapter: input.currentChapter }
          : {}),
        ...(input.currentEpisode !== undefined
          ? { currentEpisode: input.currentEpisode }
          : {}),
        ...(input.currentPage !== undefined ? { currentPage: input.currentPage } : {}),
        ...(input.currentVolume !== undefined
          ? { currentVolume: input.currentVolume }
          : {}),
        ...(input.currentSeason !== undefined
          ? { currentSeason: input.currentSeason }
          : {}),
      });
    },
    onSuccess: () => {
      setError(null);
      setNotice('Progress tersimpan.');
      void queryClient.invalidateQueries({ queryKey: ['progress', 'work', work.id] });
      void queryClient.invalidateQueries({ queryKey: ['work', work.id] });
      void queryClient.invalidateQueries({ queryKey: ['works'] });
      void queryClient.invalidateQueries({ queryKey: ['progress-history'] });
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : 'Gagal menyimpan progress.');
    },
  });

  function buildInput(nextUnit?: number): Partial<ProgressInput> | null {
    // Status hanya dikirim bila dropdown benar-benar diubah user —
    // menyimpan episode/chapter/halaman saja tidak boleh mengubah
    // (apalagi menurunkan) status yang sudah ada.
    const input: Partial<ProgressInput> =
      !progress || status !== progress.status ? { status } : {};
    const unitNumber =
      nextUnit ?? (unitValue.trim() === '' ? undefined : Number.parseInt(unitValue, 10));
    if (unitNumber !== undefined) {
      if (Number.isNaN(unitNumber) || unitNumber < 0) {
        setError(`${unitLabel} harus angka ≥ 0.`);
        return null;
      }
      input[unitField] = unitNumber;
    }
    if (secondaryValue.trim() !== '') {
      const secondaryNumber = Number.parseInt(secondaryValue, 10);
      if (Number.isNaN(secondaryNumber) || secondaryNumber < 0) {
        setError(`${secondaryLabel} harus angka ≥ 0.`);
        return null;
      }
      input[secondaryField] = secondaryNumber;
    }
    return input;
  }

  function handleSave(): void {
    const input = buildInput();
    if (input !== null) mutation.mutate(input);
  }

  function handlePlusOne(): void {
    const current =
      unitValue.trim() === '' ? (progress?.[unitField] ?? 0) : Number.parseInt(unitValue, 10);
    const next = (Number.isNaN(current) ? 0 : current) + 1;
    setUnitValue(String(next));
    const input = buildInput(next);
    if (input !== null) mutation.mutate(input);
  }

  const percent = progress ? workProgressPercent(progress, work) : null;
  const positionText = progress
    ? [
        progress.currentChapter != null ? `Chapter ${progress.currentChapter}` : null,
        progress.currentEpisode != null ? `Episode ${progress.currentEpisode}` : null,
        progress.currentPage != null ? `Halaman ${progress.currentPage}` : null,
        progress.currentVolume != null ? `Volume ${progress.currentVolume}` : null,
        progress.currentSeason != null ? `Season ${progress.currentSeason}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Belum mulai'
    : 'Belum di-track';

  return (
    <Card>
      <h2 className="mb-3 text-base font-semibold">Progress</h2>
      {isPending ? (
        <div className="flex items-center py-4">
          <Spinner className="h-6 w-6" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={progressStatusMeta(currentStatus).badgeClass}>
              {progressStatusMeta(currentStatus).label}
            </Badge>
            {progress?.rating != null ? <Badge>{progress.rating}/100</Badge> : null}
            <span className="text-sm">{positionText}</span>
            {percent !== null ? (
              <span className="text-sm tabular-nums text-[rgb(var(--color-text-muted))]">
                {percent}% selesai
              </span>
            ) : null}
          </div>
          {percent !== null && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="text-sm">
              <span className="mb-1 block text-xs text-[rgb(var(--color-text-muted))]">
                Status
              </span>
              <select
                aria-label="Status progress"
                className={selectClass}
                value={status}
                onChange={(event) => setStatus(event.target.value as ProgressStatus)}
              >
                {statusOptions.map((value) => (
                  <option key={value} value={value}>
                    {progressStatusMeta(value).label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-[rgb(var(--color-text-muted))]">
                {unitLabel}
              </span>
              <Input
                aria-label={`${unitLabel} saat ini`}
                type="number"
                min={0}
                className="w-24"
                value={unitValue}
                onChange={(event) => setUnitValue(event.target.value)}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-[rgb(var(--color-text-muted))]">
                {secondaryLabel} (opsional)
              </span>
              <Input
                aria-label={`${secondaryLabel} saat ini`}
                type="number"
                min={0}
                className="w-20"
                value={secondaryValue}
                onChange={(event) => setSecondaryValue(event.target.value)}
              />
            </label>
            <Button
              variant="ghost"
              disabled={mutation.isPending || isPending}
              onClick={handlePlusOne}
              aria-label={`Tambah 1 ${unitLabel.toLowerCase()}`}
            >
              +1 {unitLabel}
            </Button>
            <Button disabled={mutation.isPending || isPending} onClick={handleSave}>
              {mutation.isPending ? 'Menyimpan…' : progress ? 'Simpan' : 'Mulai track'}
            </Button>
          </div>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          {notice && <p className="mt-2 text-sm text-green-700">{notice}</p>}
          {progress?.updatedAt ? (
            <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
              Terakhir update: {new Date(Number(progress.updatedAt)).toLocaleString('id-ID')}
            </p>
          ) : null}

          {history.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-semibold">Riwayat progress</h3>
              <ul className="space-y-1 text-sm text-[rgb(var(--color-text-muted))]">
                {history.map((entry) => (
                  <li key={entry.id}>
                    {new Date(Number(entry.createdAt)).toLocaleDateString('id-ID')}
                    {' — '}
                    {[
                      entry.chapter != null ? `Ch. ${entry.chapter}` : null,
                      entry.episode != null ? `Ep. ${entry.episode}` : null,
                      entry.page != null ? `Hal. ${entry.page}` : null,
                      entry.volume != null ? `Vol. ${entry.volume}` : null,
                      entry.season != null ? `S${entry.season}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                    {` (${progressStatusMeta(entry.status as ProgressStatus).label})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
