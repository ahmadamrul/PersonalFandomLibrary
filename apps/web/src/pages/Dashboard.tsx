import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Globe,
  Inbox,
  Lightbulb,
  MessagesSquare,
  NotebookPen,
  PlayCircle,
  History,
  Star,
  Target,
  Users,
} from 'lucide-react';
import { getDashboard } from '../lib/api';
import { getInsights, INSIGHT_CATEGORIES, totalInsights } from '../lib/insights';
import { listCharacters, listWikiPages, useWorkOptions } from '../lib/knowledge';
import {
  getProgressStats,
  listNotes,
  listProgress,
  progressStatusMeta,
  progressWorkTitle,
} from '../lib/tracking';
import { PROGRESS_STATUSES } from '@pfl/shared';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { MEDIA_TABS } from './Library';
import { formatMediaTypeLabel } from '../lib/labels';

const STAT_CARDS = [
  { key: 'works', label: 'Karya', icon: BookOpen },
  { key: 'characters', label: 'Karakter', icon: Users },
  { key: 'wikiPages', label: 'Ensiklopedia (Wiki)', icon: BookOpen },
  { key: 'universes', label: 'Semesta', icon: Globe },
  { key: 'events', label: 'Peristiwa', icon: History },
  { key: 'notes', label: 'Catatan', icon: NotebookPen },
  { key: 'discussions', label: 'Diskusi', icon: MessagesSquare },
  { key: 'theories', label: 'Teori', icon: Lightbulb },
  { key: 'inProgress', label: 'Sedang Berjalan', icon: PlayCircle },
  { key: 'completed', label: 'Selesai', icon: CheckCircle2 },
] as const;

export default function Dashboard() {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
  });

  // Statistik tracking (Fase 5) — query terpisah supaya dashboard yang lama
  // tetap jalan walau statistik gagal dimuat (retry: false, fallback di bawah).
  const progressStatsQuery = useQuery({
    queryKey: ['progress-stats'],
    queryFn: getProgressStats,
    retry: false,
  });
  const progressStats = progressStatsQuery.data;

  // Lanjutkan: progress aktif terbaru (reading/watching) + judul karyanya.
  const continueQuery = useQuery({
    queryKey: ['progress', 'continue'],
    queryFn: () => listProgress({ sort: 'newest', page: 1, limit: 12 }),
    retry: false,
  });
  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];
  const continuing = (continueQuery.data?.items ?? [])
    .filter((item) => item.status === 'reading' || item.status === 'watching')
    .slice(0, 5);

  // Baru diperbarui: gabung karakter + wiki + note terbaru, urut updatedAt.
  const recentCharactersQuery = useQuery({
    queryKey: ['characters', 'recent'],
    queryFn: () => listCharacters({ page: 1, limit: 5 }),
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

  // PELY Insights: temuan kualitas data dari API (disembunyikan bila
  // query gagal — retry: false, seksi tidak dirender saat error).
  const insightsQuery = useQuery({
    queryKey: ['insights'],
    queryFn: getInsights,
    retry: false,
  });
  const insights = insightsQuery.data;
  const insightsTotal = insights ? totalInsights(insights) : 0;

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError) {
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
      <PageHeader title="Dasbor" description="Ringkasan perpustakaan kamu." />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-3">
        {STAT_CARDS.map(({ key, label, icon: Icon }) => (
          <Card key={key}>
            <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
              <Icon className="h-4 w-4" />
              {label}
            </div>
            <p className="mt-2 text-3xl font-bold tabular-nums">{data[key]}</p>
          </Card>
        ))}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Perpustakaan berdasarkan media</h2>
        <div className="flex flex-wrap gap-2">
          {MEDIA_TABS.map((tabDef) => (
            <Link
              key={tabDef.id}
              to={tabDef.id === 'all' ? '/library' : `/library?tab=${tabDef.id}`}
              className="rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm font-medium hover:bg-muted"
            >
              {tabDef.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Pelacakan</h2>
        {progressStats ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <Target className="h-4 w-4" />
                  Dilacak
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">{progressStats.totalTracked}</p>
              </Card>
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <BookOpen className="h-4 w-4" />
                  Total chapter
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.totalChapters.toLocaleString('id-ID')}
                </p>
              </Card>
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <PlayCircle className="h-4 w-4" />
                  Total episode
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.totalEpisodes.toLocaleString('id-ID')}
                </p>
              </Card>
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <Star className="h-4 w-4" />
                  Rata-rata rating
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.averageRating !== null
                    ? `${progressStats.averageRating}/100`
                    : '—'}
                </p>
              </Card>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {PROGRESS_STATUSES.map((status) => {
                const count = progressStats.byStatus[status] ?? 0;
                if (count === 0) return null;
                return (
                  <span
                    key={status}
                    className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium"
                  >
                    {progressStatusMeta(status).label}: {count}
                  </span>
                );
              })}
              <Link to="/list" className="text-sm font-medium text-accent hover:underline">
                Lihat List Saya →
              </Link>
            </div>
          </>
        ) : progressStatsQuery.isPending ? (
          <div className="flex items-center py-4">
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Statistik pelacakan belum tersedia.
          </p>
        )}
      </div>

      <div className="mt-8">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Lanjutkan</h2>
          <Link to="/list" className="text-sm font-medium text-accent hover:underline">
            Lihat List Saya →
          </Link>
        </div>
        {continueQuery.isPending ? (
          <div className="flex items-center py-4">
            <Spinner className="h-6 w-6" />
          </div>
        ) : continuing.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Tidak ada bacaan/tontonan aktif — mulai dari Pelacak.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {continuing.map((item) => {
              const parts: string[] = [];
              if (item.currentChapter !== null && item.currentChapter !== undefined) {
                parts.push(`Ch. ${item.currentChapter}`);
              }
              if (item.currentEpisode !== null && item.currentEpisode !== undefined) {
                parts.push(`Ep. ${item.currentEpisode}`);
              }
              if (item.currentVolume !== null && item.currentVolume !== undefined) {
                parts.push(`Vol. ${item.currentVolume}`);
              }
              if (item.currentSeason !== null && item.currentSeason !== undefined) {
                parts.push(`S${item.currentSeason}`);
              }
              return (
                <Link key={item.id} to="/list">
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <p className="font-medium">{progressWorkTitle(item, works)}</p>
                    <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
                      {parts.length > 0 ? parts.join(' · ') : 'Belum mulai'}
                      {` · ${progressStatusMeta(item.status).label}`}
                    </p>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Baru diperbarui</h2>
        {recentlyUpdated.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada karakter, wiki, atau catatan terbaru.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentlyUpdated.map((item) => (
              <Link key={`${item.kind}-${item.id}`} to={item.href}>
                <Card className="h-full transition-shadow hover:shadow-md">
                  <p className="text-xs uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
                    {item.kind}
                  </p>
                  <p className="mt-1 font-medium">{item.label}</p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>

      {insightsQuery.isError ? null : (
        <div className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Wawasan PELY</h2>
            <Link to="/settings?tab=kesehatan" className="text-sm font-medium text-accent hover:underline">
              Lihat Kualitas Data →
            </Link>
          </div>
          {insightsQuery.isPending || !insights ? (
            <div className="flex items-center py-4">
              <Spinner className="h-6 w-6" />
            </div>
          ) : insightsTotal === 0 ? (
            <Card>
              <p className="text-sm">Data bersih — tidak ada temuan kualitas data.</p>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {INSIGHT_CATEGORIES.map(({ key, label }) => {
                const count = insights.counts[key] ?? 0;
                if (count === 0) return null;
                const first = insights.items[key]?.[0];
                return (
                  <Link key={key} to="/settings?tab=kesehatan">
                    <Card className="h-full transition-shadow hover:shadow-md">
                      <p className="text-sm text-[rgb(var(--color-text-muted))]">{label}</p>
                      <p className="mt-1 text-3xl font-bold tabular-nums">{count}</p>
                      {first ? (
                        <p className="mt-1 truncate text-sm text-[rgb(var(--color-text-muted))]">
                          contoh: {first.label}
                        </p>
                      ) : null}
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Baru ditambahkan</h2>
        {data.recentlyAdded.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-8 w-8" />}
            title="Belum ada judul — tambahkan dari Perpustakaan"
            description="Judul yang baru kamu tambahkan akan muncul di sini."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.recentlyAdded.slice(0, 5).map((item) => (
              <Link key={item.id} to={`/library/${item.id}`}>
                <Card className="h-full transition-shadow hover:shadow-md">
                  <p className="font-medium">{item.title}</p>
                  <p className="mt-1 text-sm capitalize text-[rgb(var(--color-text-muted))]">
                    {formatMediaTypeLabel(item.mediaType)}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
