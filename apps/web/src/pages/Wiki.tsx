import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BookOpen, Plus } from 'lucide-react';
import { listWikiPages, linkedWorkTitle, useWorkOptions, type WikiPage } from '../lib/knowledge';
import { resolveCoverSrc } from '../lib/covers';
import { CoverImage } from '../components/CoverImage';
import { Badge, Button, Card, EmptyState, Input, PageHeader } from '../components/ui';
import Pagination from '../components/Pagination';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { MEDIA_TYPES } from '@pfl/shared';
import MediaFilter from '../components/MediaFilter';
import { mediaFilterOptionsFromCounts } from '../lib/mediaFilter';
import { COUNTRY_OPTIONS, formatMediaTypeLabel } from '../lib/labels';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL halaman Wiki (v1.8.10): tanpa param = semua. */
const WIKI_FILTER_DEFAULTS = { media: '', work: '', country: '', sort: 'newest', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

/** Respons list/detail wiki sejak v1.8.0 ikut membawa cover karya. */
type WikiListItem = WikiPage & { workCoverPath?: string | null };

function excerpt(markdown: string, length = 160): string {
  const plain = markdown
    .replace(/[#*`>\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    // Ringkasan lama "Tipe: manhwa" tampil Title Case "Tipe: Manhwa"
    // (bulk-fix markdown-nya sendiri dikerjakan sisi API).
    .replace(
      /Tipe:\s*([a-z]+(?:_[a-z]+)*)/gi,
      (_match, type: string) => `Tipe: ${formatMediaTypeLabel(type.toLowerCase())}`,
    );
  return plain.length > length ? `${plain.slice(0, length)}…` : plain;
}

export default function Wiki() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan): media, karya,
  // negara, urutan + halaman — BACK/FORWARD mengembalikan filter
  // yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(WIKI_FILTER_DEFAULTS);
  const workId = urlFilters.work;
  const mediaType = urlFilters.media;
  const country = urlFilters.country;
  const sort: 'newest' | 'oldest' | 'title' =
    urlFilters.sort === 'oldest' || urlFilters.sort === 'title' ? urlFilters.sort : 'newest';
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
    queryKey: ['wiki', debouncedSearch, workId, mediaType, country, sort, page],
    queryFn: () =>
      listWikiPages({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        mediaType: mediaType || undefined,
        country: country || undefined,
        sort,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  // Hitungan chip per tipe media: total API limit=1 per tipe (pola
  // tab Library); chip hanya untuk tipe yang ada halaman wikinya.
  const mediaCountsQuery = useQuery({
    queryKey: ['wiki', 'media-counts'],
    queryFn: async () => {
      const entries = await Promise.all(
        MEDIA_TYPES.map(async (type) => {
          const result = await listWikiPages({ mediaType: type, limit: 1 });
          return [type, result.total] as const;
        }),
      );
      const all = await listWikiPages({ limit: 1 });
      return { counts: new Map<string, number>(entries), total: all.total };
    },
    staleTime: 60_000,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Wiki"
        description="Halaman ensiklopedia — lore, ringkasan, dan penjelasan per judul."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/wiki/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Halaman
              </Button>
            </Link>
          )
        }
      />

      <div className="mb-4">
        <MediaFilter
          options={mediaFilterOptionsFromCounts(
            mediaCountsQuery.data?.counts ?? new Map(),
            mediaCountsQuery.data?.total,
          )}
          value={mediaType}
          onChange={(next) => {
            setFilters({ media: next, page: '1' });
          }}
        />
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari halaman wiki…"
            aria-label="Cari halaman wiki"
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
          aria-label="Filter negara asal"
          className={selectClass}
          value={country}
          onChange={(event) => {
            setFilters({ country: event.target.value, page: '1' });
          }}
        >
          <option value="">Semua negara</option>
          {COUNTRY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Urutkan"
          className={selectClass}
          value={sort}
          onChange={(event) => {
            setFilters({ sort: event.target.value, page: '1' });
          }}
        >
          <option value="newest">Terbaru</option>
          <option value="oldest">Terlama</option>
          <option value="title">Judul (A–Z)</option>
        </select>
      </div>

      {isPending ? (
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-label="Memuat halaman wiki"
          aria-busy="true"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index} className="flex gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
                <div className="h-3 w-full animate-pulse rounded bg-muted" />
                <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-24 w-16 shrink-0 animate-pulse rounded-lg bg-muted" />
            </Card>
          ))}
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat wiki"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title="Belum ada halaman wiki"
          description={
            debouncedSearch || workId || mediaType || country
              ? 'Tidak ada halaman yang cocok dengan filter ini.'
              : IS_PUBLIC_BUILD
                ? 'Belum ada halaman wiki.'
                : 'Tambahkan halaman wiki pertama kamu dari tombol Tambah Halaman.'
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/wiki/new">
                <Button>Tambah Halaman</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(data.items as WikiListItem[]).map((wikiPage) => {
              const workTitle = linkedWorkTitle(wikiPage, works);
              // Cover dari respons API; fallback daftar works (data lama).
              const coverPath =
                wikiPage.workCoverPath ??
                works.find((work) => work.id === wikiPage.workId)?.coverPath ??
                null;
              const thumbTitle = workTitle ?? wikiPage.title;
              return (
                <Link
                  key={wikiPage.id}
                  to={`/wiki/${wikiPage.id}`}
                  className="rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  <Card className="flex h-full gap-3 transition-shadow hover:shadow-md">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium leading-snug">{wikiPage.title}</p>
                      {workTitle ? (
                        <div className="mt-2">
                          <Badge>{workTitle}</Badge>
                        </div>
                      ) : null}
                      <p className="mt-2 line-clamp-4 text-sm text-[rgb(var(--color-text-muted))]">
                        {excerpt(wikiPage.contentMarkdown) || 'Belum ada isi.'}
                      </p>
                    </div>
                    <CoverImage
                      src={resolveCoverSrc(coverPath)}
                      alt={workTitle ? `Cover ${workTitle}` : `Thumbnail ${wikiPage.title}`}
                      title={thumbTitle}
                      className="h-24 w-16 shrink-0 rounded-lg border border-[rgb(var(--color-border))] object-cover"
                      placeholderClassName="flex h-24 w-16 shrink-0 items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-lg font-semibold text-[rgb(var(--color-text-muted))]"
                    />
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="halaman"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
