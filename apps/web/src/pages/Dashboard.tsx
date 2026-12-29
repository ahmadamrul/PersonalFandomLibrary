import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Inbox, Plus } from 'lucide-react';
import type { ProgressStatus } from '@pfl/shared';
import { getDashboard } from '../lib/api';
import { getInsights, totalInsights } from '../lib/insights';
import { listCharacters, listWikiPages } from '../lib/knowledge';
import { listPersons } from '../lib/cast';
import {
  listNotes,
  progressStatusMeta,
  progressStatusesForMedia,
  updateProgress,
  type Progress,
} from '../lib/tracking';
import {
  listAllProgress,
  listAllWorks,
  positionLabel,
  positionPercent,
  progressPositionField,
} from '../lib/personalList';
import { resolveCoverSrc } from '../lib/covers';
import type { Work } from '../lib/works';
import { CoverImage } from '../components/CoverImage';
import FavoriteHeart from '../components/FavoriteHeart';
import RatingStar from '../components/RatingStar';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import {
  formatMediaCountryLabel,
  formatMediaTypeLabel,
  formatWorkStatusLabel,
} from '../lib/labels';

/**
 * Dasbor (redesain v1.8.1, seksi lanjut dipecah v1.8.6, dua kolom
 * v1.8.8) — yang penting duluan, efektif tanpa scroll jauh:
 * 1. Lanjut Baca/Tonton (2 progress aktif terbaru, +1 cepat) — di
 *    kolom kiri, berdampingan dengan seksi 2 di layar lebar
 * 2. Sedang Dibaca/Ditonton (sisa progress aktif, maks 4, +1 cepat) —
 *    kolom kanan; bila tidak ada sisa, seksi ini jadi Rencana
 *    Berikutnya (maks 3, tombol Mulai Baca/Tonton) dan seksi Rencana
 *    lama tidak tampil lagi supaya Rencana tidak muncul dua kali
 * 3. Ringkasan status ringkas (klik -> List Saya terfilter)
 * 4. Rencana Berikutnya (status Rencana siap dimulai, tombol mulai) —
 *    hanya bila seksi 2 menampilkan sisa progress aktif
 * 5. Breakdown media terpisah + hitungan (klik -> Perpustakaan)
 * 6. Karakter Favorit (v1.8.4) — hanya bila ada yang difavoritkan
 * 6b. Pemeran Favorit (v1.8.6) — hanya bila ada yang difavoritkan
 * 7. Mini: rating tertinggi, aktivitas terakhir, baru ditambahkan
 * Statistik Karakter/Semesta/Peristiwa/dll bukan kartu besar lagi —
 * satu baris ringkas kecil di paling bawah.
 *
 * Data dari endpoint yang ada: /dashboard (counts + recentlyAdded),
 * /works + /progress (semua halaman, pola List Saya/Ranking).
 * Halaman ini hanya ada di router privat — progress personal tidak
 * masuk bundle/rute publik.
 */

const MEDIA_BREAKDOWN_ORDER = [
  'manga',
  'manhwa',
  'manhua',
  'webtoon',
  'light_novel',
  'novel',
  'drama',
  'anime',
  'movie',
  'series',
  'game',
  'other',
] as const;

/** Tab Perpustakaan untuk tiap tipe (light novel masuk tab Novel,
 *  film/series masuk tab Drama & Film). */
const LIBRARY_TAB_FOR_MEDIA: Record<string, string> = {
  manga: 'manga',
  manhwa: 'manhwa',
  manhua: 'manhua',
  webtoon: 'webtoon',
  light_novel: 'novel',
  novel: 'novel',
  drama: 'drama',
  anime: 'anime',
  movie: 'drama',
  series: 'drama',
  game: 'game',
  other: 'other',
};

const STATUS_SUMMARY = [
  'reading',
  'watching',
  'planned',
  'completed',
  'on_hold',
  'dropped',
] as const;

function updatedTime(progress: Progress): number {
  const value = progress.updatedAt ?? progress.createdAt;
  if (!value) return 0;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : Date.parse(value) || 0;
}

function updatedLabel(progress: Progress): string | null {
  const time = updatedTime(progress);
  if (!time) return null;
  return new Date(time).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function WorkRow({
  work,
  subtitle,
  percent,
  action,
}: {
  work: Work;
  subtitle: string;
  percent?: number | null;
  action?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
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
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[rgb(var(--color-text-muted))]">
          <Badge>{formatMediaCountryLabel(work.mediaType, work.country)}</Badge>
          <span>{subtitle}</span>
        </p>
        {percent !== null && percent !== undefined ? (
          <div
            className="mt-1.5 h-1.5 max-w-56 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progress ${work.title} ${percent}%`}
          >
            <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
      </div>
      {action}
    </li>
  );
}

/** Baris Rencana dengan tombol mulai sekali klik (tanpa mode Edit):
 * status aktif dari progressStatusesForMedia — drama/anime/series/film
 * jadi 'watching' ("Mulai Tonton"), sisanya 'reading' ("Mulai Baca").
 * Dipakai di seksi Rencana, baik sebagai fallback seksi 2 maupun
 * seksi Rencana lama di bawah, supaya perilakunya konsisten. */
function PlannedRow({
  progress,
  work,
  onStart,
  disabled,
}: {
  progress: Progress;
  work: Work;
  onStart: (progress: Progress, status: ProgressStatus) => void;
  disabled: boolean;
}) {
  const activeStatus = progressStatusesForMedia(work.mediaType)[1] ?? 'reading';
  const label = activeStatus === 'watching' ? 'Mulai Tonton' : 'Mulai Baca';
  return (
    <WorkRow
      work={work}
      subtitle={formatWorkStatusLabel('planned')}
      action={
        <Button
          variant="ghost"
          className="min-h-11 shrink-0 px-3 py-2 text-xs"
          aria-label={`${label} ${work.title}`}
          disabled={disabled}
          onClick={() => onStart(progress, activeStatus)}
        >
          {label}
        </Button>
      }
    />
  );
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
  });
  const worksQuery = useQuery({ queryKey: ['works', 'all'], queryFn: listAllWorks, retry: false });
  const progressQuery = useQuery({
    queryKey: ['progress', 'all'],
    queryFn: listAllProgress,
    retry: false,
  });

  const recentCharactersQuery = useQuery({
    queryKey: ['characters', 'recent'],
    queryFn: () => listCharacters({ page: 1, limit: 5 }),
    retry: false,
  });
  // Karakter favorit (v1.8.4): seksi kecil, hanya bila ada favorit.
  // Halaman ini hanya ada di router privat — favorit tidak masuk
  // bundle/rute publik.
  const favoritesQuery = useQuery({
    queryKey: ['characters', 'favorites'],
    queryFn: () => listCharacters({ favorite: true, page: 1, limit: 8 }),
    retry: false,
  });
  // Pemeran favorit (v1.8.6): seksi kecil, hanya bila ada favorit.
  // Halaman ini hanya ada di router privat — favorit tidak masuk
  // bundle/rute publik.
  const personFavoritesQuery = useQuery({
    queryKey: ['persons', 'favorites'],
    queryFn: () => listPersons({ favorite: true, page: 1, limit: 8 }),
    retry: false,
  });
  const recentWikiQuery = useQuery({
    queryKey: ['wiki', 'recent'],
    queryFn: () => listWikiPages({ sort: 'newest', page: 1, limit: 5 }),
    retry: false,
  });
  const recentNotesQuery = useQuery({
    queryKey: ['notes', 'recent'],
    queryFn: () => listNotes({ page: 1, limit: 5 }),
    retry: false,
  });
  const insightsQuery = useQuery({ queryKey: ['insights'], queryFn: getInsights, retry: false });

  const bumpMutation = useMutation({
    mutationFn: ({ progress, work }: { progress: Progress; work: Work }) => {
      const field = progressPositionField(progress, work);
      return updateProgress(progress.id, { [field]: (progress[field] ?? 0) + 1 });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
    },
  });

  const startMutation = useMutation({
    mutationFn: ({ progress, status }: { progress: Progress; status: ProgressStatus }) =>
      updateProgress(progress.id, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
    },
  });

  const works = useMemo(() => worksQuery.data ?? [], [worksQuery.data]);
  const worksById = useMemo(() => new Map(works.map((work) => [work.id, work])), [works]);
  const progresses = useMemo(() => progressQuery.data ?? [], [progressQuery.data]);

  const continuing = useMemo(
    () =>
      progresses
        .filter((item) => item.status === 'reading' || item.status === 'watching')
        .filter((item) => worksById.has(item.workId))
        .sort((a, b) => updatedTime(b) - updatedTime(a))
        .slice(0, 6),
    [progresses, worksById],
  );
  // Seksi 1: 2 teratas; seksi 2: sisanya (maks 4, total tetap maks 6).
  const continuingTop = continuing.slice(0, 2);
  const continuingRest = continuing.slice(2, 6);
  const planned = useMemo(
    () =>
      progresses
        .filter((item) => item.status === 'planned')
        .filter((item) => worksById.has(item.workId))
        .sort((a, b) => updatedTime(b) - updatedTime(a))
        .slice(0, 5),
    [progresses, worksById],
  );
  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of progresses) {
      const key = item.status === 'paused' ? 'on_hold' : item.status;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [progresses]);
  const mediaCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const work of works) counts.set(work.mediaType, (counts.get(work.mediaType) ?? 0) + 1);
    return counts;
  }, [works]);
  const topRated = useMemo(
    () =>
      works
        .filter((work) => work.rating !== null && work.rating !== undefined && work.rating > 0)
        .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title, 'id'))
        .slice(0, 5),
    [works],
  );

  const recentlyUpdated = [
    ...(recentCharactersQuery.data?.items ?? []).map((item) => ({
      id: item.id,
      label: item.name,
      kind: 'Karakter',
      href: `/characters/${item.id}`,
      updatedAt: Number(item.updatedAt ?? item.createdAt ?? 0),
    })),
    ...(recentWikiQuery.data?.items ?? []).map((item) => ({
      id: item.id,
      label: item.title,
      kind: 'Wiki',
      href: `/wiki/${item.id}`,
      updatedAt: Number(item.updatedAt ?? item.createdAt ?? 0),
    })),
    ...(recentNotesQuery.data?.items ?? []).map((item) => ({
      id: item.id,
      label: item.title,
      kind: 'Catatan',
      href: `/notes/${item.id}`,
      updatedAt: Number(item.updatedAt ?? item.createdAt ?? 0),
    })),
  ]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);

  const insightsTotal = insightsQuery.data ? totalInsights(insightsQuery.data) : 0;

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div>
        <PageHeader title="Dasbor" description="Ringkasan perpustakaan kamu." />
        <EmptyState
          title="Gagal memuat dasbor"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Dasbor" description="Yang lagi kamu baca/tonton, dan berikutnya." />

      {/* 1+2. Lanjut + Sedang — dua kolom berdampingan di layar lebar
          (v1.8.8). Urutan DOM tetap (Lanjut dulu, Sedang sesudahnya)
          dan logika slice tidak berubah: seksi 1 maks 2, seksi 2
          sisanya maks 4. */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. Lanjut Baca/Tonton */}
        <section aria-label="Lanjut Baca/Tonton" className="min-w-0">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Lanjut Baca/Tonton</h2>
            <Link to="/list" className="text-sm font-medium text-accent hover:underline">
              List Saya →
            </Link>
          </div>
          {progressQuery.isPending || worksQuery.isPending ? (
            <div className="flex items-center py-4">
              <Spinner className="h-6 w-6" />
            </div>
          ) : continuing.length === 0 ? (
            <Card>
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Belum ada yang lagi dibaca/ditonton — mulai dari Rencana di bawah atau List Saya.
              </p>
            </Card>
          ) : (
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {continuingTop.map((progress) => {
                  const work = worksById.get(progress.workId);
                  if (!work) return null;
                  const updated = updatedLabel(progress);
                  return (
                    <WorkRow
                      key={progress.id}
                      work={work}
                      subtitle={`${positionLabel(progress, work)} · ${progressStatusMeta(progress.status).label}${updated ? ` · update ${updated}` : ''}`}
                      percent={positionPercent(progress, work)}
                      action={
                        <Button
                          variant="ghost"
                          className="min-h-11 shrink-0 px-3 py-2 text-xs"
                          aria-label={`Tambah progress ${work.title} +1`}
                          disabled={bumpMutation.isPending}
                          onClick={() => bumpMutation.mutate({ progress, work })}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" /> +1
                        </Button>
                      }
                    />
                  );
                })}
              </ul>
            </Card>
          )}
          {bumpMutation.isError ? (
            <p className="mt-2 text-sm text-red-600" role="alert">
              Gagal memperbarui progress. Coba lagi.
            </p>
          ) : null}
        </section>

        {/* 2. Sedang Dibaca/Ditonton (sisa) — atau Rencana Berikutnya
          sebagai fallback bila tidak ada sisa. */}
        {!progressQuery.isPending && !worksQuery.isPending && continuingRest.length > 0 ? (
          <section aria-label="Sedang Dibaca/Ditonton" className="min-w-0">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Sedang Dibaca/Ditonton</h2>
              <Link to="/list" className="text-sm font-medium text-accent hover:underline">
                List Saya →
              </Link>
            </div>
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {continuingRest.map((progress) => {
                  const work = worksById.get(progress.workId);
                  if (!work) return null;
                  const updated = updatedLabel(progress);
                  return (
                    <WorkRow
                      key={progress.id}
                      work={work}
                      subtitle={`${positionLabel(progress, work)} · ${progressStatusMeta(progress.status).label}${updated ? ` · update ${updated}` : ''}`}
                      percent={positionPercent(progress, work)}
                      action={
                        <Button
                          variant="ghost"
                          className="min-h-11 shrink-0 px-3 py-2 text-xs"
                          aria-label={`Tambah progress ${work.title} +1`}
                          disabled={bumpMutation.isPending}
                          onClick={() => bumpMutation.mutate({ progress, work })}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" /> +1
                        </Button>
                      }
                    />
                  );
                })}
              </ul>
            </Card>
            {bumpMutation.isError ? (
              <p className="mt-2 text-sm text-red-600" role="alert">
                Gagal memperbarui progress. Coba lagi.
              </p>
            ) : null}
          </section>
        ) : !progressQuery.isPending && !worksQuery.isPending && planned.length > 0 ? (
          <section aria-label="Rencana Berikutnya" className="min-w-0">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Rencana Berikutnya</h2>
              <Link
                to="/list?status=planned"
                className="text-sm font-medium text-accent hover:underline"
              >
                Semua Rencana →
              </Link>
            </div>
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {planned.slice(0, 3).map((progress) => {
                  const work = worksById.get(progress.workId);
                  if (!work) return null;
                  return (
                    <PlannedRow
                      key={progress.id}
                      progress={progress}
                      work={work}
                      disabled={startMutation.isPending}
                      onStart={(item, status) => startMutation.mutate({ progress: item, status })}
                    />
                  );
                })}
              </ul>
            </Card>
            {startMutation.isError ? (
              <p className="mt-2 text-sm text-red-600" role="alert">
                Gagal memulai. Coba lagi.
              </p>
            ) : null}
          </section>
        ) : null}
      </div>

      {/* 3. Ringkasan status ringkas */}
      <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Ringkasan status">
        {STATUS_SUMMARY.map((status) => {
          const count = statusCounts.get(status) ?? 0;
          if (count === 0) return null;
          return (
            <Link
              key={status}
              to={`/list?status=${status}`}
              className="inline-flex min-h-9 items-center rounded-full bg-muted px-3 py-1 text-xs font-medium hover:underline"
            >
              {formatWorkStatusLabel(status)}: {count}
            </Link>
          );
        })}
      </div>

      {/* 4. Rencana Berikutnya — hanya bila seksi 2 menampilkan sisa
          progress aktif; bila seksi 2 sudah jadi fallback Rencana,
          seksi ini disembunyikan supaya Rencana tidak muncul dua kali.
          Tombol mulai sama seperti fallback (konsisten). */}
      {continuingRest.length > 0 && planned.length > 0 && (
        <section aria-label="Rencana Berikutnya" className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Rencana Berikutnya</h2>
            <Link
              to="/list?status=planned"
              className="text-sm font-medium text-accent hover:underline"
            >
              Semua Rencana →
            </Link>
          </div>
          <Card className="p-0">
            <ul className="divide-y divide-[rgb(var(--color-border))]">
              {planned.map((progress) => {
                const work = worksById.get(progress.workId);
                if (!work) return null;
                return (
                  <PlannedRow
                    key={progress.id}
                    progress={progress}
                    work={work}
                    disabled={startMutation.isPending}
                    onStart={(item, status) => startMutation.mutate({ progress: item, status })}
                  />
                );
              })}
            </ul>
          </Card>
          {startMutation.isError ? (
            <p className="mt-2 text-sm text-red-600" role="alert">
              Gagal memulai. Coba lagi.
            </p>
          ) : null}
        </section>
      )}

      {/* 5. Breakdown media terpisah + hitungan */}
      <section aria-label="Perpustakaan berdasarkan media" className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Perpustakaan berdasarkan media</h2>
        <div className="flex flex-wrap gap-2">
          {MEDIA_BREAKDOWN_ORDER.map((type) => {
            const count = mediaCounts.get(type) ?? 0;
            if (count === 0) return null;
            return (
              <Link
                key={type}
                to={`/library?tab=${LIBRARY_TAB_FOR_MEDIA[type] ?? 'all'}`}
                className="inline-flex min-h-9 items-center rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                {formatMediaTypeLabel(type)} ({count})
              </Link>
            );
          })}
          <Link
            to="/library"
            className="inline-flex min-h-9 items-center rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Semua ({works.length || data.works})
          </Link>
        </div>
      </section>

      {/* 6. Karakter Favorit (v1.8.4) — hanya bila ada yang difavoritkan. */}
      {(favoritesQuery.data?.items ?? []).length > 0 && (
        <section aria-label="Karakter Favorit" className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <FavoriteHeart filled className="h-5 w-5" />
              Karakter Favorit
            </h2>
            <Link to="/characters" className="text-sm font-medium text-accent hover:underline">
              Semua Karakter →
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {(favoritesQuery.data?.items ?? []).map((character) => (
              <Link
                key={character.id}
                to={`/characters/${character.id}`}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                {character.name}
                {character.workTitle ? (
                  <span className="text-xs text-[rgb(var(--color-text-muted))]">
                    {character.workTitle}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 6b. Pemeran Favorit (v1.8.6) — hanya bila ada yang difavoritkan. */}
      {(personFavoritesQuery.data?.items ?? []).length > 0 && (
        <section aria-label="Pemeran Favorit" className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <FavoriteHeart filled className="h-5 w-5" />
              Pemeran Favorit
            </h2>
            <Link to="/persons" className="text-sm font-medium text-accent hover:underline">
              Semua Pemeran →
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {(personFavoritesQuery.data?.items ?? []).map((person) => (
              <Link
                key={person.id}
                to={`/persons/${person.id}`}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                {person.name}
                {person.occupation ? (
                  <span className="text-xs text-[rgb(var(--color-text-muted))]">
                    {person.occupation}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 7. Mini: rating tertinggi + aktivitas + baru ditambahkan */}
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        {topRated.length > 0 && (
          <section aria-label="Rating tertinggi">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">Rating Tertinggi</h2>
              <Link to="/ranking" className="text-sm font-medium text-accent hover:underline">
                Ranking →
              </Link>
            </div>
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {topRated.map((work) => (
                  <li key={work.id} className="flex items-center gap-2 px-3 py-2">
                    <Link
                      to={`/library/${work.id}`}
                      className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
                    >
                      {work.title}
                    </Link>
                    <span className="flex shrink-0 items-center gap-1 text-sm text-[rgb(var(--color-text-muted))]">
                      <RatingStar filled perfect={work.rating === 100} className="h-3.5 w-3.5" />
                      {work.rating}/100
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        <section aria-label="Aktivitas terakhir">
          <h2 className="mb-3 text-base font-semibold">Aktivitas Terakhir</h2>
          {recentlyUpdated.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada karakter, wiki, atau catatan terbaru.
            </p>
          ) : (
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {recentlyUpdated.map((item) => (
                  <li key={`${item.kind}-${item.id}`} className="px-3 py-2">
                    <Link to={item.href} className="block hover:underline">
                      <span className="text-xs text-[rgb(var(--color-text-muted))]">
                        {item.kind}
                      </span>
                      <span className="block truncate text-sm font-medium">{item.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!insightsQuery.isError && insightsQuery.data ? (
            <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
              {insightsTotal === 0 ? (
                'Data bersih — tidak ada temuan kualitas data.'
              ) : (
                <>
                  Wawasan PELY: {insightsTotal} temuan kualitas data.{' '}
                  <Link
                    to="/settings?tab=kesehatan"
                    className="font-medium text-accent hover:underline"
                  >
                    Lihat →
                  </Link>
                </>
              )}
            </p>
          ) : null}
        </section>

        <section aria-label="Baru ditambahkan">
          <h2 className="mb-3 text-base font-semibold">Baru Ditambahkan</h2>
          {data.recentlyAdded.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-8 w-8" />}
              title="Belum ada judul — tambahkan dari Perpustakaan"
              description="Judul yang baru kamu tambahkan akan muncul di sini."
            />
          ) : (
            <Card className="p-0">
              <ul className="divide-y divide-[rgb(var(--color-border))]">
                {data.recentlyAdded.slice(0, 5).map((item) => (
                  <li key={item.id} className="px-3 py-2">
                    <Link to={`/library/${item.id}`} className="block hover:underline">
                      <span className="block truncate text-sm font-medium">{item.title}</span>
                      <span className="text-xs text-[rgb(var(--color-text-muted))]">
                        {formatMediaTypeLabel(item.mediaType)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>

      {/* Statistik lain: satu baris ringkas kecil, bukan kartu besar. */}
      <p className="mt-8 text-xs text-[rgb(var(--color-text-muted))]">
        Karya {data.works} · Wiki {data.wikiPages} · Karakter {data.characters} · Semesta{' '}
        {data.universes} · Peristiwa {data.events} · Catatan {data.notes} · Diskusi{' '}
        {data.discussions} · Teori {data.theories}
      </p>
    </div>
  );
}
