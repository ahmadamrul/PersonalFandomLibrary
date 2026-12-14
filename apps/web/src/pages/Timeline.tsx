import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { History, Users } from 'lucide-react';
import {
  importanceLabel,
  listEvents,
  listUniverses,
  participantName,
  useWorkOptions,
} from '../lib/knowledge';
import { resolvePortraitSrc } from '../lib/covers';
import { formatLabel } from '../lib/labels';
import { SpoilerBadge, SpoilerContent, VerificationBadge } from '../components/Spoiler';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const TIMELINE_FILTER_DEFAULTS = { universe: '', work: '', page: '1' };

const PAGE_LIMIT = 20;

const selectClass =
  'min-h-10 max-w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function Timeline() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(TIMELINE_FILTER_DEFAULTS);
  const universeId = urlFilters.universe;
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
    queryKey: ['events', debouncedSearch, universeId, workId, page],
    queryFn: () =>
      listEvents({
        q: debouncedSearch || undefined,
        universeId: universeId || undefined,
        workId: workId || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const universesQuery = useQuery({
    queryKey: ['universes', 'options'],
    queryFn: () => listUniverses({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const universes = universesQuery.data?.items ?? [];

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  // Kronologi: urutkan berdasarkan sortOrder dari API (paling kecil = paling awal).
  const events = [...(data?.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl">
      <PageHeader
        title="Linimasa"
        description="Kronologi peristiwa lintas judul dan semesta, dari yang paling awal ke paling akhir."
      />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="min-w-52 flex-1">
          <label htmlFor="cari-peristiwa" className="mb-1 block text-sm font-medium">
            Cari
          </label>
          <Input
            id="cari-peristiwa"
            type="search"
            placeholder="Cari peristiwa…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="filter-semesta-linimasa" className="mb-1 block text-sm font-medium">
            Semesta
          </label>
          <select
            id="filter-semesta-linimasa"
            className={selectClass}
            value={universeId}
            onChange={(event) => {
              setFilters({ universe: event.target.value, page: '1' });
            }}
          >
            <option value="">Semua semesta</option>
            {universes.map((universe) => (
              <option key={universe.id} value={universe.id}>
                {universe.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-karya-linimasa" className="mb-1 block text-sm font-medium">
            Karya
          </label>
          <select
            id="filter-karya-linimasa"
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
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16" aria-busy="true">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat linimasa"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<History className="h-8 w-8" />}
          title="Belum ada peristiwa"
          description={
            debouncedSearch || universeId || workId
              ? 'Tidak ada peristiwa yang cocok dengan filter ini. Coba kata kunci lain atau hapus filter.'
              : 'Belum ada peristiwa yang tercatat di linimasa.'
          }
        />
      ) : (
        <>
          <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
            Menampilkan {events.length} dari {data?.total ?? events.length} peristiwa · urut
            kronologis dari yang paling awal.
          </p>
          <ol className="relative ml-2 space-y-5 border-l-2 border-[rgb(var(--color-border))] pl-6 sm:ml-4 sm:pl-8">
            {events.map((event) => {
              const participants = event.participants ?? [];
              const marker =
                event.dateText ||
                (event.sourceChapter
                  ? `Chapter ${event.sourceChapter}`
                  : event.sourceEpisode
                    ? `Episode ${event.sourceEpisode}`
                    : `Urutan #${event.sortOrder}`);
              const importance = importanceLabel(event.importance);
              return (
                <li key={event.id} className="relative min-w-0">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[33px] top-5 h-4 w-4 rounded-full border-[3px] border-accent bg-surface sm:-left-[41px]"
                  />
                  <Card className="p-4 sm:p-5">
                    {/* Penanda waktu menonjol di atas judul. */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex max-w-full items-center break-words rounded-md bg-accent px-2.5 py-1 text-xs font-bold text-white">
                        {marker}
                      </span>
                      {event.sourceChapter && event.dateText ? (
                        <Badge>Chapter {event.sourceChapter}</Badge>
                      ) : null}
                      {event.sourceEpisode && event.dateText ? (
                        <Badge>Episode {event.sourceEpisode}</Badge>
                      ) : null}
                      {importance !== '—' ? <Badge>Kepentingan: {importance}</Badge> : null}
                      <SpoilerBadge level={event.spoilerLevel} />
                      {event.sourceVerification && event.sourceVerification !== 'unverified' ? (
                        <VerificationBadge verification={event.sourceVerification} />
                      ) : null}
                    </div>

                    <h2 className="mt-2.5 break-words text-base font-semibold leading-snug">
                      <Link
                        to={`/events/${event.id}`}
                        className="text-accent underline-offset-2 hover:underline"
                      >
                        {event.title}
                      </Link>
                    </h2>

                    {event.workTitle || event.universeName ? (
                      <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-[rgb(var(--color-text-muted))]">
                        {event.workTitle && event.workId ? (
                          <Link
                            to={`/library/${event.workId}`}
                            className="font-medium hover:underline"
                          >
                            {event.workTitle}
                          </Link>
                        ) : null}
                        {event.universeName && event.universeId ? (
                          <Link
                            to={`/universes/${event.universeId}`}
                            className="font-medium hover:underline"
                          >
                            {event.universeName}
                          </Link>
                        ) : null}
                      </p>
                    ) : null}

                    {event.description ? (
                      <SpoilerContent level={event.spoilerLevel}>
                        <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed">
                          {event.description}
                        </p>
                      </SpoilerContent>
                    ) : null}

                    {participants.length > 0 ? (
                      <div className="mt-3 border-t border-[rgb(var(--color-border))] pt-3">
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" /> Peserta (
                          {participants.length})
                        </p>
                        <ul className="flex flex-wrap gap-1.5">
                          {participants.map((participant) => {
                            const name = participantName(participant);
                            const portraitSrc = resolvePortraitSrc(participant.portraitPath);
                            const chip = (
                              <>
                                {portraitSrc ? (
                                  <img
                                    src={portraitSrc}
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className="aspect-[3/4] w-5 shrink-0 rounded-md object-cover object-top"
                                  />
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className="flex aspect-[3/4] w-5 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-bold text-[rgb(var(--color-text-muted))]"
                                  >
                                    {initials(name)}
                                  </span>
                                )}
                                <span className="break-words">
                                  {name}
                                  {participant.role ? (
                                    <span className="text-[rgb(var(--color-text-muted))]">
                                      {' '}
                                      · {formatLabel(participant.role)}
                                    </span>
                                  ) : null}
                                </span>
                              </>
                            );
                            const chipClass =
                              'inline-flex max-w-full items-center gap-1.5 rounded-full border border-[rgb(var(--color-border))] py-0.5 pl-0.5 pr-2.5 text-xs font-medium';
                            return (
                              <li key={participant.id}>
                                {participant.detailImportant === false ? (
                                  <span className={chipClass}>{chip}</span>
                                ) : (
                                  <Link
                                    to={`/characters/${participant.characterId}`}
                                    className={`${chipClass} hover:bg-muted`}
                                  >
                                    {chip}
                                  </Link>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ol>
          {data ? (
            <Pagination
              page={data.page}
              totalPages={data.totalPages ?? 1}
              total={data.total}
              label="peristiwa"
              onPageChange={(next) => setFilter('page', String(next))}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
