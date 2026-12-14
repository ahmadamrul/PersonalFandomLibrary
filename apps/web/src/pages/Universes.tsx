import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Globe, Plus } from 'lucide-react';
import { listUniverses, linkedWorkTitle, useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const UNIVERSE_FILTER_DEFAULTS = { work: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

export default function Universes() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(UNIVERSE_FILTER_DEFAULTS);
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
    queryKey: ['universes', debouncedSearch, workId, page],
    queryFn: () =>
      listUniverses({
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
      <PageHeader
        title="Semesta"
        description="Dunia, aturan, dan lore dari setiap semesta."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/universes/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Semesta
              </Button>
            </Link>
          )
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari semesta…"
            aria-label="Cari semesta"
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
          title="Gagal memuat semesta"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-8 w-8" />}
          title="Belum ada semesta"
          description={
            debouncedSearch || workId
              ? 'Tidak ada semesta yang cocok dengan filter ini.'
              : IS_PUBLIC_BUILD
                ? 'Belum ada semesta tercatat.'
                : 'Tambahkan semesta pertama kamu dari tombol Tambah Semesta.'
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/universes/new">
                <Button>Tambah Semesta</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((universe) => {
              const workTitle = universe.workTitle ?? linkedWorkTitle(universe, works);
              return (
                <Link key={universe.id} to={`/universes/${universe.id}`}>
                  <Card className="flex h-full flex-col transition-shadow hover:shadow-md">
                    <div className="flex items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-[rgb(var(--color-text-muted))]">
                        <Globe className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <p className="min-w-0 break-words font-semibold leading-snug">
                        {universe.name}
                      </p>
                    </div>
                    <p className="mt-3 line-clamp-3 break-words text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
                      {universe.description || 'Belum ada deskripsi.'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {workTitle ? <Badge>{workTitle}</Badge> : null}
                      {universe.counts ? (
                        <>
                          <Badge>{universe.counts.locations} lokasi</Badge>
                          <Badge>{universe.counts.organizations} organisasi</Badge>
                          <Badge>{universe.counts.events} peristiwa</Badge>
                        </>
                      ) : null}
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="semesta"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
