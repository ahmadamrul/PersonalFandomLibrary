import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lightbulb, Plus } from 'lucide-react';
import { THEORY_STATUSES, type TheoryStatus } from '@pfl/shared';
import { listTheories, linkedWorkTitle, theoryStatusMeta, useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const THEORY_FILTER_DEFAULTS = { work: '', status: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

function statusLabel(status: TheoryStatus): string {
  return theoryStatusMeta(status).label;
}

export default function Theories() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(THEORY_FILTER_DEFAULTS);
  const workId = urlFilters.work;
  const status = urlFilters.status;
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
    queryKey: ['theories', debouncedSearch, workId, status, page],
    queryFn: () =>
      listTheories({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        status: status || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Teori"
        description="Teori dan prediksi — hijau berarti terkonfirmasi, kuning masih spekulasi."
        actions={
          <Link to="/theories/new">
            <Button>
              <Plus className="h-4 w-4" /> Tambah Teori
            </Button>
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari teori…"
            aria-label="Cari teori"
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
        <select
          aria-label="Filter status"
          className={selectClass}
          value={status}
          onChange={(event) => {
            setFilters({ status: event.target.value, page: '1' });
          }}
        >
          <option value="">Semua status</option>
          {THEORY_STATUSES.map((theoryStatus) => (
            <option key={theoryStatus} value={theoryStatus}>
              {statusLabel(theoryStatus)}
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
          title="Gagal memuat teori"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Lightbulb className="h-8 w-8" />}
          title="Belum ada teori"
          description={
            debouncedSearch || workId || status
              ? 'Tidak ada teori yang cocok dengan filter ini.'
              : 'Tambahkan teori pertama kamu dari tombol Tambah Teori.'
          }
          action={
            <Link to="/theories/new">
              <Button>Tambah Teori</Button>
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((theory) => {
              const meta = theoryStatusMeta(theory.status);
              const workTitle = linkedWorkTitle(theory, works);
              return (
                <Link key={theory.id} to={`/theories/${theory.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge className={meta.badgeClass}>{meta.label}</Badge>
                      {workTitle ? <Badge>{workTitle}</Badge> : null}
                    </div>
                    <p className="mt-2 font-medium leading-snug">{theory.title}</p>
                    <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {theory.body}
                    </p>
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="teori"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
