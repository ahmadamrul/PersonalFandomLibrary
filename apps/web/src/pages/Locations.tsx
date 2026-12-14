import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { listLocations, linkedWorkTitle, useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const LOCATION_FILTER_DEFAULTS = { work: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

export default function Locations() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(LOCATION_FILTER_DEFAULTS);
  const workId = urlFilters.work;
  const page = parsePageParam(urlFilters.page);

  const prevSearchRef = useRef('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim();
      setDebouncedSearch(next);
      // Reset halaman hanya bila kata kunci benar-benar berubah —
      // bukan saat mount (URL ?page= boleh dibawa dari link/BACK).
      if (next !== prevSearchRef.current) {
        prevSearchRef.current = next;
        setFilter('page', '1');
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, setFilter]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['locations', debouncedSearch, workId, page],
    queryFn: () =>
      listLocations({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader title="Lokasi" description="Tempat-tempat di dalam semesta dan karya kamu." />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari lokasi…"
            aria-label="Cari lokasi"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          aria-label="Filter karya"
          className={selectClass}
          value={workId}
          onChange={(event) => {
            setFilters({ work: event.target.value, page: '1' });
          }}
        >
          <option value="">Semua karya</option>
          {works.map((work) => (
            <option key={work.id} value={work.id}>
              {work.title}
            </option>
          ))}
        </select>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat lokasi"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-8 w-8" />}
          title="Belum ada lokasi"
          description={
            debouncedSearch || workId
              ? 'Tidak ada lokasi yang cocok dengan filter ini.'
              : 'Belum ada lokasi yang tercatat.'
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((location) => {
              const workTitle = location.workTitle ?? linkedWorkTitle(location, works);
              return (
                <Card
                  key={location.id}
                  className="flex h-full flex-col transition-shadow hover:shadow-md"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-[rgb(var(--color-text-muted))]">
                      <MapPin className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <Link
                        to={`/locations/${location.id}`}
                        className="break-words font-semibold leading-snug text-accent hover:underline"
                      >
                        {location.name}
                      </Link>
                      {location.parentName && location.parentId ? (
                        <p className="mt-0.5 break-words text-xs text-[rgb(var(--color-text-muted))]">
                          Bagian dari{' '}
                          <Link
                            to={`/locations/${location.parentId}`}
                            className="font-medium hover:underline"
                          >
                            {location.parentName}
                          </Link>
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-3 break-words text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
                    {location.description || 'Belum ada deskripsi.'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {workTitle && location.workId ? (
                      <Link to={`/library/${location.workId}`}>
                        <Badge>{workTitle}</Badge>
                      </Link>
                    ) : null}
                    {location.universeId ? (
                      <Link to={`/universes/${location.universeId}`}>
                        <Badge>{location.universeName || 'Semesta'}</Badge>
                      </Link>
                    ) : null}
                    {location.childCount ? <Badge>{location.childCount} sub-lokasi</Badge> : null}
                  </div>
                </Card>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="lokasi"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
