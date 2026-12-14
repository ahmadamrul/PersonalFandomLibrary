import { parsePageParam, useUrlFilters } from '../lib/urlFilters';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import Pagination from '../components/Pagination';
import { EmptyState, PageHeader, Spinner } from '../components/ui';
import { listActivity } from '../lib/settings';

const ENTITY_TYPES = [
  'work',
  'character',
  'universe',
  'location',
  'organization',
  'event',
  'note',
  'theory',
  'discussion',
  'collection',
  'attachment',
] as const;

/** Default filter URL Log Aktivitas (v1.8.10, menempel di ?tab=aktivitas). */
const ACTIVITY_FILTER_DEFAULTS = { activityType: '', activityPage: '1' };

export default function Activity({ embedded = false }: { embedded?: boolean }) {
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(ACTIVITY_FILTER_DEFAULTS);
  const entityType = urlFilters.activityType;
  const page = parsePageParam(urlFilters.activityPage);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['activity', entityType, page],
    queryFn: () =>
      listActivity({
        entityType: entityType || undefined,
        page,
        limit: 20,
      }),
  });

  const items = data?.items ?? [];

  return (
    <div>
      {!embedded && (
        <PageHeader title="Log Aktivitas" description="Riwayat perubahan data di perpustakaan." />
      )}

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex min-w-52 flex-col gap-1 text-sm">
          <span className="font-medium">Tipe entitas</span>
          <select
            aria-label="Filter tipe entitas"
            value={entityType}
            onChange={(event) => {
              setFilters({ activityType: event.target.value, activityPage: '1' });
            }}
            className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="">Semua tipe</option>
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError || !data ? (
        <EmptyState
          icon={<History className="h-8 w-8" />}
          title="Gagal memuat log aktivitas"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<History className="h-8 w-8" />}
          title="Belum ada aktivitas"
          description="Aktivitas akan tercatat di sini setelah ada perubahan data."
        />
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-[rgb(var(--color-border))] bg-surface px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    <span className="mr-2 rounded-full bg-muted px-2 py-0.5 text-xs">
                      {entry.entityType}
                    </span>
                    {entry.action}
                  </p>
                  {entry.createdAt && (
                    <time
                      dateTime={String(entry.createdAt)}
                      className="text-xs text-[rgb(var(--color-text-muted))]"
                    >
                      {new Date(entry.createdAt).toLocaleString('id-ID')}
                    </time>
                  )}
                </div>
                {entry.description && (
                  <p className="mt-1 text-[rgb(var(--color-text-muted))]">{entry.description}</p>
                )}
              </li>
            ))}
          </ul>
          <Pagination
            page={data.page}
            totalPages={Math.max(data.totalPages, 1)}
            total={data.total}
            label="aktivitas"
            onPageChange={(next) => setFilter('activityPage', String(next))}
          />
        </>
      )}
    </div>
  );
}
