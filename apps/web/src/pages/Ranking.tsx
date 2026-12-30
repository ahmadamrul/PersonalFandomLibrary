import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Trophy, X } from 'lucide-react';
import {
  filterWorksByMedia,
  groupExternalByWork,
  groupRankedByScore,
  listAllProgress,
  listAllWorks,
  mediaFilterOptions,
  mediaTypeLabel,
  personalRating,
  rankWorks,
  type RankGroup,
  type RankingSort,
} from '../lib/personalList';
import { progressStatusMeta } from '../lib/tracking';
import { listExternalRatings, RATING_SOURCE_LABELS } from '../lib/ratings';
import { resolveCoverSrc } from '../lib/covers';
import type { Work } from '../lib/works';
import { CoverImage } from '../components/CoverImage';
import MediaFilter from '../components/MediaFilter';
import { formatMediaCountryLabel } from '../lib/labels';
import StarRating from '../components/StarRating';
import Pagination from '../components/Pagination';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';
import { cn } from '../lib/utils';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/**
 * Ranking (v1.8.0, privat) — peringkat karya dari rating personal
 * (bintang 1–5), bisa diganti urutan rating eksternal (rata-rata
 * semua sumber, ternormalisasi 0–100). Karya yang belum dinilai /
 * belum punya rating eksternal tampil di bagian terpisah, bukan
 * dicampur sebagai nilai 0. Podium 3 teratas + list berperingkat dan
 * belum dinilai dipaginasi 20/halaman (v1.8.19). Podium dikelompokkan
 * per skor (v1.8.21): satu slot = semua karya dengan skor sama,
 * tampil menumpuk; klik slot membuka daftar grup itu.
 */

function WorkRow({
  work,
  rank,
  statusLabel,
  statusClass,
  externalText,
  sort,
}: {
  work: Work;
  rank: number | null;
  statusLabel: string | null;
  statusClass: string | null;
  externalText: string | null;
  sort: RankingSort;
}) {
  const rating = personalRating(work);
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <span
        className={cn(
          'w-8 shrink-0 text-center text-lg font-bold tabular-nums',
          rank !== null && rank <= 3 ? 'text-amber-500' : 'text-[rgb(var(--color-text-muted))]',
        )}
        aria-label={rank !== null ? `Peringkat ${rank}` : undefined}
      >
        {rank ?? '—'}
      </span>
      <Link to={`/library/${work.id}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
        <CoverImage
          src={resolveCoverSrc(work.coverPath)}
          alt={`Cover ${work.title}`}
          title={work.title}
          className="aspect-[2/3] w-11 rounded object-cover"
          placeholderClassName="flex aspect-[2/3] w-11 items-center justify-center rounded bg-muted text-xs font-semibold text-[rgb(var(--color-text-muted))]"
        />
      </Link>
      <div className="min-w-0 flex-1">
        <Link
          to={`/library/${work.id}`}
          className="block truncate font-medium leading-snug hover:underline"
        >
          {work.title}
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[rgb(var(--color-text-muted))]">
          <span>{formatMediaCountryLabel(work.mediaType, work.country)}</span>
          {work.releaseYear ? <span>{work.releaseYear}</span> : null}
          {statusLabel ? <Badge className={statusClass ?? undefined}>{statusLabel}</Badge> : null}
        </p>
        {externalText ? (
          <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">{externalText}</p>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <StarRating rating={rating} />
        <p className="mt-0.5 text-xs tabular-nums text-[rgb(var(--color-text-muted))]">
          {rating !== null
            ? `${Math.round(rating / 20)}/5 · ${rating}/100`
            : sort === 'personal'
              ? 'belum dinilai'
              : '—'}
        </p>
      </div>
    </li>
  );
}

/** Kartu podium per GRUP skor (v1.8.21) — satu slot = semua karya dengan
 * skor sama. Grup berisi 1 karya = link langsung ke halaman karya;
 * grup berisi banyak karya = tombol yang membuka dialog daftar grup.
 * Sampul tampil menumpuk (sampul ke-2/3 mengintip di belakang) + badge
 * jumlah karya, supaya kelihatan itu satu grup, bukan satu karya. */
function PodiumGroupCard({
  group,
  position,
  onOpen,
}: {
  group: RankGroup;
  position: number;
  onOpen: (group: RankGroup) => void;
}) {
  const { rank, score, works } = group;
  const representative = works[0];
  // Grup selalu berisi ≥1 karya (dibangun groupRankedByScore); guard ini
  // hanya supaya typecheck tahu wakilnya ada.
  if (!representative) return null;
  const count = works.length;
  const second = works[1];
  const third = works[2];
  const scoreText = `${Math.round(score / 20)}/5 · ${Math.round(score)}/100`;

  const medalClass =
    rank === 1
      ? 'bg-amber-400 text-amber-950'
      : rank === 2
        ? 'bg-slate-300 text-slate-800'
        : 'bg-amber-700 text-white';
  // Layout podium klasik di md+: urutan visual 2–1–3 (DOM tetap
  // 1, 2, 3 demi aksesibilitas); peringkat 1 di tengah, naik.
  const orderClass =
    position === 0 ? 'md:order-2 md:-mt-4' : position === 1 ? 'md:order-1' : 'md:order-3';
  const coverWidth = rank === 1 ? 'w-28' : 'w-24';

  const inner = (
    <>
      <span
        aria-label={`Peringkat ${rank}`}
        className={cn(
          'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold',
          medalClass,
        )}
      >
        #{rank}
      </span>
      {/* Tumpukan sampul: sampul wakil di atas, sampul ke-2/3 mengintip
          di belakang (offset + miring sedikit). Grup 1 karya = 1 sampul. */}
      <span className={cn('relative block aspect-[2/3]', coverWidth)} aria-hidden={count > 1}>
        {third ? (
          <span className="absolute inset-0 translate-x-2.5 rotate-3 overflow-hidden rounded shadow-sm">
            <CoverImage
              src={resolveCoverSrc(third.coverPath)}
              alt=""
              title={third.title}
              className="h-full w-full object-cover"
              placeholderClassName="flex h-full w-full items-center justify-center bg-muted text-sm font-semibold text-[rgb(var(--color-text-muted))]"
            />
          </span>
        ) : null}
        {second ? (
          <span className="absolute inset-0 translate-x-1.5 -rotate-2 overflow-hidden rounded shadow-sm">
            <CoverImage
              src={resolveCoverSrc(second.coverPath)}
              alt=""
              title={second.title}
              className="h-full w-full object-cover"
              placeholderClassName="flex h-full w-full items-center justify-center bg-muted text-sm font-semibold text-[rgb(var(--color-text-muted))]"
            />
          </span>
        ) : null}
        <span className="absolute inset-0 overflow-hidden rounded shadow">
          <CoverImage
            src={resolveCoverSrc(representative.coverPath)}
            alt={count > 1 ? '' : `Cover ${representative.title}`}
            title={representative.title}
            className="h-full w-full object-cover"
            placeholderClassName="flex h-full w-full items-center justify-center bg-muted text-sm font-semibold text-[rgb(var(--color-text-muted))]"
          />
        </span>
      </span>
      {count > 1 ? (
        <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
          {count} karya
        </span>
      ) : (
        <span className="line-clamp-2 font-semibold leading-snug">{representative.title}</span>
      )}
      <StarRating rating={score} />
      <span className="text-xs tabular-nums text-[rgb(var(--color-text-muted))]">{scoreText}</span>
    </>
  );

  const cardClass = cn(
    'flex flex-col items-center gap-2 rounded-lg border border-[rgb(var(--color-border))] bg-surface p-4 text-center shadow-sm transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
    orderClass,
  );

  if (count === 1) {
    return (
      <Link to={`/library/${representative.id}`} className={cardClass}>
        {inner}
      </Link>
    );
  }
  return (
    <button
      type="button"
      aria-label={`Lihat semua karya peringkat ${rank} (${count} karya)`}
      onClick={() => onOpen(group)}
      className={cn(cardClass, 'w-full cursor-pointer')}
    >
      {inner}
    </button>
  );
}

/** Dialog daftar semua karya di satu grup peringkat (pola lightbox
 * Galeri: overlay + Escape + klik backdrop menutup, fokus kembali ke
 * pemicu). Klik satu karya → halaman karya. */
function PodiumGroupDialog({ group, onClose }: { group: RankGroup; onClose: () => void }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Fokus masuk ke tombol tutup saat dialog dibuka dan kembali ke
  // elemen pemicu saat ditutup (keyboard/screen reader tidak hilang).
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Peringkat ${group.rank} — ${group.works.length} karya`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-lg bg-surface p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Peringkat {group.rank}</h2>
            <p className="text-sm tabular-nums text-[rgb(var(--color-text-muted))]">
              {group.works.length} karya · {Math.round(group.score / 20)}/5 ·{' '}
              {Math.round(group.score)}/100
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Tutup daftar peringkat"
            className="shrink-0 rounded-full p-2 text-[rgb(var(--color-text-muted))] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="mt-3 divide-y divide-[rgb(var(--color-border))]">
          {group.works.map((work) => (
            <li key={work.id}>
              <Link
                to={`/library/${work.id}`}
                className="flex items-center gap-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <CoverImage
                  src={resolveCoverSrc(work.coverPath)}
                  alt={`Cover ${work.title}`}
                  title={work.title}
                  className="aspect-[2/3] w-11 shrink-0 rounded object-cover"
                  placeholderClassName="flex aspect-[2/3] w-11 shrink-0 items-center justify-center rounded bg-muted text-xs font-semibold text-[rgb(var(--color-text-muted))]"
                />
                <span className="min-w-0 flex-1 truncate font-medium leading-snug hover:underline">
                  {work.title}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-[rgb(var(--color-text-muted))]">
                  {Math.round(group.score)}/100
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Ukuran halaman list berperingkat + belum dinilai. */
const PAGE_SIZE = 20;

/** Default filter URL Ranking (v1.8.10): tanpa param = semua. */
const RANKING_FILTER_DEFAULTS = { media: '', sort: 'personal', page: '1', upage: '1' };

export default function Ranking() {
  // Filter media + urutan di URL (v1.8.10, pola tab Perpustakaan) —
  // BACK/FORWARD mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(RANKING_FILTER_DEFAULTS);
  const media = urlFilters.media;
  const sort: RankingSort = urlFilters.sort === 'external' ? 'external' : 'personal';
  const page = parsePageParam(urlFilters.page);
  const upage = parsePageParam(urlFilters.upage);

  const worksQuery = useQuery({
    queryKey: ['works', 'all'],
    queryFn: listAllWorks,
  });
  const progressQuery = useQuery({
    queryKey: ['progress', 'all'],
    queryFn: listAllProgress,
    retry: false,
  });
  const externalQuery = useQuery({
    queryKey: ['ratings', 'external'],
    queryFn: listExternalRatings,
    retry: false,
  });

  const works = useMemo(() => worksQuery.data ?? [], [worksQuery.data]);
  const externalByWork = useMemo(
    () => groupExternalByWork(externalQuery.data?.items ?? []),
    [externalQuery.data],
  );
  const statusByWork = useMemo(() => {
    const map = new Map<string, ReturnType<typeof progressStatusMeta>>();
    for (const progress of progressQuery.data ?? []) {
      map.set(progress.workId, progressStatusMeta(progress.status));
    }
    return map;
  }, [progressQuery.data]);

  const filtered = useMemo(() => filterWorksByMedia(works, media), [works, media]);
  const { ranked, unranked } = useMemo(
    () => rankWorks(filtered, externalByWork, sort),
    [filtered, externalByWork, sort],
  );

  // Podium = 3 GRUP skor tertinggi (menghormati sort + filter media
  // yang aktif); belum dinilai tidak pernah masuk podium. Satu grup =
  // semua karya dengan skor sama (mis. 11 karya skor 100 semuanya #1).
  // List tetap menampilkan SEMUA ranked — podium hanya highlight.
  const podiumGroups = useMemo(() => groupRankedByScore(ranked).slice(0, 3), [ranked]);
  const [openGroup, setOpenGroup] = useState<RankGroup | null>(null);

  const rankedTotalPages = Math.max(1, Math.ceil(ranked.length / PAGE_SIZE));
  const unrankedTotalPages = Math.max(1, Math.ceil(unranked.length / PAGE_SIZE));
  const rankedPage = ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const unrankedPage = unranked.slice((upage - 1) * PAGE_SIZE, upage * PAGE_SIZE);

  // Jepit halaman ke halaman terakhir kalau total menyusut (pola
  // Library.tsx) — mis. filter berubah saat halaman ini masih tampil.
  useEffect(() => {
    if (page > rankedTotalPages) setFilters({ page: String(rankedTotalPages) });
  }, [page, rankedTotalPages, setFilters]);
  useEffect(() => {
    if (upage > unrankedTotalPages) setFilters({ upage: String(unrankedTotalPages) });
  }, [upage, unrankedTotalPages, setFilters]);

  // Ganti media/sort kembali ke halaman 1 di kedua list.
  const handleMediaChange = (next: string) => setFilters({ media: next, page: '1', upage: '1' });
  const handleSortChange = (next: RankingSort) => setFilters({ sort: next, page: '1', upage: '1' });

  const externalTextFor = (work: Work): string | null => {
    const ratings = externalByWork.get(work.id);
    if (!ratings || ratings.length === 0) return null;
    return ratings
      .map(
        (rating) =>
          `${RATING_SOURCE_LABELS[rating.source] ?? rating.source} ${rating.value}/${rating.scale}`,
      )
      .join(' · ');
  };

  return (
    <div>
      <PageHeader
        title="Ranking"
        description="Peringkat karya menurut rating kamu — atau menurut rating eksternal."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <MediaFilter
          options={mediaFilterOptions(works)}
          value={media}
          onChange={handleMediaChange}
        />
        <div className="ml-auto flex gap-2" role="group" aria-label="Urutan ranking">
          {(
            [
              { value: 'personal', label: 'Rating Saya' },
              { value: 'external', label: 'Rating Eksternal' },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={sort === option.value}
              onClick={() => handleSortChange(option.value)}
              className={cn(
                'min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                sort === option.value
                  ? 'border-accent bg-accent text-white'
                  : 'border-[rgb(var(--color-border))] text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {sort === 'external' && externalQuery.isError ? (
        <p className="mb-4 text-sm text-red-600" role="alert">
          Rating eksternal gagal dimuat — urutan eksternal tidak tersedia saat ini.
        </p>
      ) : null}

      {worksQuery.isPending ? (
        <div aria-busy="true" aria-label="Memuat ranking">
          <Card className="p-0">
            <ul className="divide-y divide-[rgb(var(--color-border))]">
              {[0, 1, 2, 3, 4].map((row) => (
                <li key={row} className="flex animate-pulse items-center gap-3 px-3 py-2.5">
                  <span className="h-5 w-8 rounded bg-muted" />
                  <span className="aspect-[2/3] w-11 rounded bg-muted" />
                  <span className="flex-1">
                    <span className="block h-4 w-1/2 rounded bg-muted" />
                    <span className="mt-2 block h-3 w-1/4 rounded bg-muted" />
                  </span>
                  <span className="h-4 w-20 rounded bg-muted" />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : worksQuery.isError ? (
        <EmptyState
          title="Gagal memuat ranking"
          description={
            worksQuery.error instanceof Error ? worksQuery.error.message : 'Terjadi kesalahan.'
          }
          action={<Button onClick={() => void worksQuery.refetch()}>Coba lagi</Button>}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Trophy className="h-8 w-8" />}
          title="Tidak ada karya"
          description="Tidak ada karya untuk filter media ini."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {podiumGroups.length > 0 ? (
            <section aria-label="Podium peringkat teratas">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {podiumGroups.map((group, index) => (
                  <PodiumGroupCard
                    key={group.rank}
                    group={group}
                    position={index}
                    onOpen={setOpenGroup}
                  />
                ))}
              </div>
              {openGroup ? (
                <PodiumGroupDialog group={openGroup} onClose={() => setOpenGroup(null)} />
              ) : null}
            </section>
          ) : null}

          <div>
            <Card className="p-0">
              {ranked.length === 0 ? (
                <p className="px-4 py-6 text-sm text-[rgb(var(--color-text-muted))]">
                  {sort === 'personal'
                    ? 'Belum ada karya yang dinilai. Beri bintang dari List Saya atau halaman karya.'
                    : 'Belum ada rating eksternal tersimpan. Refresh rating dari halaman karya dulu.'}
                </p>
              ) : (
                <ol className="divide-y divide-[rgb(var(--color-border))]">
                  {rankedPage.map(({ work, rank }) => (
                    <WorkRow
                      key={work.id}
                      work={work}
                      rank={rank}
                      sort={sort}
                      statusLabel={statusByWork.get(work.id)?.label ?? null}
                      statusClass={statusByWork.get(work.id)?.badgeClass ?? null}
                      externalText={externalTextFor(work)}
                    />
                  ))}
                </ol>
              )}
            </Card>
            {ranked.length > 0 ? (
              <Pagination
                page={page}
                totalPages={rankedTotalPages}
                total={ranked.length}
                label="karya"
                onPageChange={(next) => setFilter('page', String(next))}
              />
            ) : null}
          </div>

          {unranked.length > 0 ? (
            <section
              aria-label={sort === 'personal' ? 'Belum dinilai' : 'Belum ada rating eksternal'}
            >
              <h2 className="mb-3 text-lg font-semibold">
                {sort === 'personal' ? 'Belum dinilai' : 'Belum ada rating eksternal'}{' '}
                <span className="text-sm font-normal text-[rgb(var(--color-text-muted))]">
                  ({unranked.length})
                </span>
              </h2>
              <Card className="p-0">
                <ul className="divide-y divide-[rgb(var(--color-border))]">
                  {unrankedPage.map((work) => (
                    <WorkRow
                      key={work.id}
                      work={work}
                      rank={null}
                      sort={sort}
                      statusLabel={statusByWork.get(work.id)?.label ?? null}
                      statusClass={statusByWork.get(work.id)?.badgeClass ?? null}
                      externalText={externalTextFor(work)}
                    />
                  ))}
                </ul>
              </Card>
              <Pagination
                page={upage}
                totalPages={unrankedTotalPages}
                total={unranked.length}
                label="karya belum dinilai"
                onPageChange={(next) => setFilter('upage', String(next))}
              />
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
