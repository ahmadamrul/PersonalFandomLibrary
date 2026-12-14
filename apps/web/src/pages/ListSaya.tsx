import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ListChecks, Minus, Plus } from 'lucide-react';
import type { ProgressStatus } from '@pfl/shared';
import {
  groupProgressByStatus,
  listAllProgress,
  listAllWorks,
  mediaFilterOptions,
  mediaTypeLabel,
  positionLabel,
  positionPercent,
  progressPositionField,
} from '../lib/personalList';
import {
  progressNotes,
  progressStatusesForMedia,
  progressStatusMeta,
  updateProgress,
  type Progress,
} from '../lib/tracking';
import { setPersonalRating } from '../lib/ratings';
import { resolveCoverSrc } from '../lib/covers';
import type { Work } from '../lib/works';
import { CoverImage } from '../components/CoverImage';
import GoalsPanel from '../components/GoalsPanel';
import MediaFilter from '../components/MediaFilter';
import { COUNTRY_OPTIONS, formatMediaCountryLabel } from '../lib/labels';
import StarRating from '../components/StarRating';
import { Button, Card, EmptyState, PageHeader } from '../components/ui';
import { useUrlFilters } from '../lib/urlFilters';

/**
 * List Saya (v1.8.0, privat) — menyerap halaman Tracker lama:
 * karya yang di-track dikelompokkan per status progress, posisi
 * episode/chapter/halaman sesuai media, tombol +1 cepat, ganti
 * status, dan rating bintang yang bisa diubah langsung. Goals
 * Tracker lama dipertahankan sebagai panel di bawah (GoalsPanel).
 * Route lama /tracker redirect ke sini.
 */

/** Default filter URL List Saya (v1.8.10): tanpa param = semua. */
const LIST_FILTER_DEFAULTS = { media: '', country: '' };

const selectClass =
  'min-h-11 rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent';

export default function ListSaya() {
  // Filter dari URL: /list?status=reading, /list?media=manhwa
  // (klik ringkasan status/media di Dasbor). Media + negara kini
  // DITULIS ke URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama; `status` sudah dibaca dari URL
  // sejak awal dan tidak diubah halaman ini.
  const [searchParams] = useSearchParams();
  const { values: urlFilters, setFilter } = useUrlFilters(LIST_FILTER_DEFAULTS);
  const media = urlFilters.media;
  const statusFilter = searchParams.get('status') ?? '';
  const country = urlFilters.country;
  const queryClient = useQueryClient();

  const worksQuery = useQuery({
    queryKey: ['works', 'all'],
    queryFn: listAllWorks,
  });
  const progressQuery = useQuery({
    queryKey: ['progress', 'all'],
    queryFn: listAllProgress,
  });

  const works = useMemo(() => worksQuery.data ?? [], [worksQuery.data]);
  const worksById = useMemo(() => new Map(works.map((work) => [work.id, work])), [works]);
  const groups = useMemo(() => {
    const source = country
      ? (progressQuery.data ?? []).filter(
          (progress) => worksById.get(progress.workId)?.country === country,
        )
      : (progressQuery.data ?? []);
    const all = groupProgressByStatus(source, worksById, media);
    return statusFilter ? all.filter((group) => group.key === statusFilter) : all;
  }, [progressQuery.data, worksById, media, statusFilter, country]);
  const trackedCount = progressQuery.data?.length ?? 0;

  const invalidateProgress = () => {
    void queryClient.invalidateQueries({ queryKey: ['progress'] });
  };

  const bumpMutation = useMutation({
    mutationFn: ({ progress, work, delta }: { progress: Progress; work: Work; delta: number }) => {
      const field = progressPositionField(progress, work);
      const current = progress[field] ?? 0;
      return updateProgress(progress.id, {
        [field]: Math.max(0, current + delta),
      });
    },
    onSuccess: invalidateProgress,
  });

  const statusMutation = useMutation({
    mutationFn: ({ progress, status }: { progress: Progress; status: ProgressStatus }) =>
      updateProgress(progress.id, { status }),
    onSuccess: invalidateProgress,
  });

  const ratingMutation = useMutation({
    mutationFn: ({ work, rating }: { work: Work; rating: number | null }) =>
      setPersonalRating(work.id, rating),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['works'] });
    },
  });

  const mutationError = bumpMutation.isError || statusMutation.isError || ratingMutation.isError;

  return (
    <div>
      <PageHeader
        title="List Saya"
        description="Semua karya yang kamu track, dikelompokkan per status."
        actions={
          <Link to="/tracker/new">
            <Button>
              <Plus className="h-4 w-4" /> Tambah Progress
            </Button>
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <MediaFilter
          options={mediaFilterOptions(works)}
          value={media}
          onChange={(next) => setFilter('media', next)}
        />
        <select
          aria-label="Filter negara asal"
          className={selectClass}
          value={country}
          onChange={(event) => setFilter('country', event.target.value)}
        >
          <option value="">Semua negara</option>
          {COUNTRY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {mutationError ? (
        <p className="mb-4 text-sm text-red-600" role="alert">
          Gagal memperbarui. Coba lagi.
        </p>
      ) : null}

      {worksQuery.isPending || progressQuery.isPending ? (
        <div aria-busy="true" aria-label="Memuat list">
          <Card className="p-0">
            <ul className="divide-y divide-[rgb(var(--color-border))]">
              {[0, 1, 2, 3].map((row) => (
                <li key={row} className="flex animate-pulse items-center gap-3 px-3 py-2.5">
                  <span className="aspect-[2/3] w-11 rounded bg-muted" />
                  <span className="flex-1">
                    <span className="block h-4 w-1/2 rounded bg-muted" />
                    <span className="mt-2 block h-3 w-1/3 rounded bg-muted" />
                  </span>
                  <span className="h-9 w-24 rounded bg-muted" />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : worksQuery.isError || progressQuery.isError ? (
        <EmptyState
          title="Gagal memuat list"
          description="Data karya/progress tidak bisa dimuat."
          action={
            <Button
              onClick={() => {
                void worksQuery.refetch();
                void progressQuery.refetch();
              }}
            >
              Coba lagi
            </Button>
          }
        />
      ) : trackedCount === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-8 w-8" />}
          title="Belum ada progress"
          description="Tambahkan progress pertama kamu — pilih karya, lalu catat episode/chapter terakhir."
          action={
            <Link to="/tracker/new">
              <Button>Tambah Progress</Button>
            </Link>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-8 w-8" />}
          title="Tidak ada karya"
          description="Tidak ada karya ter-track untuk filter media ini."
        />
      ) : (
        <div className="flex flex-col gap-8">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <h2 className="mb-3 text-lg font-semibold">
                {group.label}{' '}
                <span className="text-sm font-normal text-[rgb(var(--color-text-muted))]">
                  ({group.items.length})
                </span>
              </h2>
              <Card className="p-0">
                <ul className="divide-y divide-[rgb(var(--color-border))]">
                  {group.items.map(({ progress, work }) => {
                    const percent = positionPercent(progress, work);
                    const notes = progressNotes(progress);
                    const statuses = progressStatusesForMedia(work.mediaType);
                    const statusOptions = statuses.includes(progress.status)
                      ? statuses
                      : [progress.status, ...statuses];
                    const unitField = progressPositionField(progress, work);
                    const current = progress[unitField] ?? 0;
                    // v1.8.6: posisi terkunci saat Selesai (di total) dan
                    // belum bermakna saat Rencana — tombol +1/−1 hanya
                    // aktif saat Lagi Dibaca/Ditonton, Ditahan, Di-drop.
                    const canBump =
                      progress.status === 'reading' ||
                      progress.status === 'watching' ||
                      progress.status === 'on_hold' ||
                      progress.status === 'paused' ||
                      progress.status === 'dropped';
                    return (
                      <li
                        key={progress.id}
                        className="flex flex-wrap items-center gap-3 px-3 py-2.5"
                      >
                        <Link
                          to={`/library/${work.id}`}
                          className="shrink-0"
                          aria-hidden="true"
                          tabIndex={-1}
                        >
                          <CoverImage
                            src={resolveCoverSrc(work.coverPath)}
                            alt={`Cover ${work.title}`}
                            title={work.title}
                            className="aspect-[2/3] w-11 rounded object-cover"
                            placeholderClassName="flex aspect-[2/3] w-11 items-center justify-center rounded bg-muted text-xs font-semibold text-[rgb(var(--color-text-muted))]"
                          />
                        </Link>
                        <div className="min-w-0 flex-1 basis-48">
                          <Link
                            to={`/library/${work.id}`}
                            className="block truncate font-medium leading-snug hover:underline"
                          >
                            {work.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
                            {formatMediaCountryLabel(work.mediaType, work.country)} ·{' '}
                            {positionLabel(progress, work)}
                            {percent !== null ? ` · ${percent}%` : ''}
                          </p>
                          {percent !== null ? (
                            <div className="mt-1.5 h-1.5 max-w-56 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                          ) : null}
                          {notes ? (
                            <p className="mt-1 line-clamp-2 text-xs text-[rgb(var(--color-text-muted))]">
                              {notes}
                            </p>
                          ) : null}
                        </div>
                        <StarRating
                          rating={work.rating}
                          workTitle={work.title}
                          disabled={ratingMutation.isPending}
                          onChange={(rating) => ratingMutation.mutate({ work, rating })}
                        />
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="ghost"
                            className="min-h-11 px-3 py-2 text-xs"
                            aria-label={`Kurangi progress ${work.title}`}
                            disabled={!canBump || bumpMutation.isPending || current <= 0}
                            onClick={() => bumpMutation.mutate({ progress, work, delta: -1 })}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            className="min-h-11 px-3 py-2 text-xs"
                            aria-label={`Tambah progress ${work.title} +1`}
                            disabled={!canBump || bumpMutation.isPending}
                            onClick={() => bumpMutation.mutate({ progress, work, delta: 1 })}
                          >
                            <Plus className="h-3 w-3" /> +1
                          </Button>
                        </div>
                        <select
                          aria-label={`Status ${work.title}`}
                          className={selectClass}
                          value={progress.status}
                          disabled={statusMutation.isPending}
                          onChange={(event) =>
                            statusMutation.mutate({
                              progress,
                              status: event.target.value as ProgressStatus,
                            })
                          }
                        >
                          {statusOptions.map((status) => (
                            <option key={status} value={status}>
                              {progressStatusMeta(status).label}
                            </option>
                          ))}
                        </select>
                        <Link to={`/tracker/${progress.id}/edit`}>
                          <Button variant="ghost" className="min-h-11 px-3 py-2 text-xs">
                            Update
                          </Button>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}

      <div className="mt-10">
        <GoalsPanel works={works} />
      </div>
    </div>
  );
}
