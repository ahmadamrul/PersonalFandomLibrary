import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MessagesSquare, Plus } from 'lucide-react';
import { listDiscussions } from '../lib/tracking';
import { useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const DISCUSSION_FILTER_DEFAULTS = { work: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

export default function Discussions() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(DISCUSSION_FILTER_DEFAULTS);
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
    queryKey: ['discussions', debouncedSearch, workId, page],
    queryFn: () =>
      listDiscussions({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];
  const workTitleById = new Map(works.map((work) => [work.id, work.title]));

  return (
    <div>
      <PageHeader
        title="Diskusi"
        description="Arsip topik diskusi yang kamu catat manual — rangkuman riset, tanya-jawab, dan kesimpulan."
        actions={
          <Link to="/discussions/new">
            <Button>
              <Plus className="h-4 w-4" /> Tambah Topik
            </Button>
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari diskusi…"
            aria-label="Cari diskusi"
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
          title="Gagal memuat diskusi"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<MessagesSquare className="h-8 w-8" />}
          title="Belum ada diskusi"
          description={
            debouncedSearch || workId
              ? 'Tidak ada diskusi yang cocok dengan filter ini.'
              : 'Tambahkan topik pertama kamu — arsip ini diisi manual dari diskusi yang sudah kamu lakukan.'
          }
          action={
            <Link to="/discussions/new">
              <Button>Tambah Topik</Button>
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((discussion) => {
              const workTitle =
                discussion.work?.title ??
                discussion.workTitle ??
                (discussion.workId ? workTitleById.get(discussion.workId) : undefined);
              return (
                <Link key={discussion.id} to={`/discussions/${discussion.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge>{discussion.topic}</Badge>
                      {workTitle ? <Badge>{workTitle}</Badge> : null}
                      {discussion.dateText ? <Badge>{discussion.dateText}</Badge> : null}
                    </div>
                    <p className="mt-2 font-medium leading-snug">{discussion.title}</p>
                    <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {discussion.content}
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
            label="diskusi"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
