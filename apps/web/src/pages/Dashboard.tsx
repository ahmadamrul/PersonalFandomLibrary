import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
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
} from "lucide-react";
import { getDashboard } from "../lib/api";
import { getProgressStats, progressStatusMeta } from "../lib/tracking";
import { PROGRESS_STATUSES } from "@pfl/shared";
import { Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

const STAT_CARDS = [
  { key: "works", label: "Works", icon: BookOpen },
  { key: "characters", label: "Characters", icon: Users },
  { key: "universes", label: "Universes", icon: Globe },
  { key: "events", label: "Events", icon: History },
  { key: "notes", label: "Notes", icon: NotebookPen },
  { key: "discussions", label: "Discussions", icon: MessagesSquare },
  { key: "theories", label: "Theories", icon: Lightbulb },
  { key: "inProgress", label: "In Progress", icon: PlayCircle },
  { key: "completed", label: "Completed", icon: CheckCircle2 },
] as const;

export default function Dashboard() {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: getDashboard,
  });

  // Statistik tracking (Fase 5) — query terpisah supaya dashboard yang lama
  // tetap jalan walau endpoint /api/progress/stats belum tersedia.
  const progressStatsQuery = useQuery({
    queryKey: ["progress-stats"],
    queryFn: getProgressStats,
    retry: false,
  });
  const progressStats = progressStatsQuery.data;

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
        <PageHeader title="Dashboard" description="Ringkasan library kamu." />
        <EmptyState
          title="Gagal memuat dashboard"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Ringkasan library kamu."
      />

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
        <h2 className="mb-3 text-lg font-semibold">Tracking</h2>
        {progressStats ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <Target className="h-4 w-4" />
                  Di-track
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.totalTracked}
                </p>
              </Card>
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <BookOpen className="h-4 w-4" />
                  Total chapter
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.totalChapters.toLocaleString("id-ID")}
                </p>
              </Card>
              <Card>
                <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                  <PlayCircle className="h-4 w-4" />
                  Total episode
                </div>
                <p className="mt-2 text-3xl font-bold tabular-nums">
                  {progressStats.totalEpisodes.toLocaleString("id-ID")}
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
                    : "—"}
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
              <Link to="/tracker" className="text-sm font-medium text-accent hover:underline">
                Lihat Tracker →
              </Link>
            </div>
          </>
        ) : progressStatsQuery.isPending ? (
          <div className="flex items-center py-4">
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Statistik tracking belum tersedia.
          </p>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Baru ditambahkan</h2>
        {data.recentlyAdded.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-8 w-8" />}
            title="Belum ada judul — tambahkan dari Library"
            description="Judul yang baru kamu tambahkan akan muncul di sini."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.recentlyAdded.slice(0, 5).map((item) => (
              <Link key={item.id} to={`/library/${item.id}`}>
                <Card className="h-full transition-shadow hover:shadow-md">
                  <p className="font-medium">{item.title}</p>
                  <p className="mt-1 text-sm capitalize text-[rgb(var(--color-text-muted))]">
                    {item.mediaType.replaceAll("_", " ")}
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
