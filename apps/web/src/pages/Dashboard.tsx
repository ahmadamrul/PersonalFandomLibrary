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
  Users,
} from "lucide-react";
import { getDashboard } from "../lib/api";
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
                    {item.type.replaceAll("_", " ")}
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
