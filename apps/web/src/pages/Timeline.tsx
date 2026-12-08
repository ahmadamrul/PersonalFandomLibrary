import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { History } from "lucide-react";
import { importanceLabel, listEvents, listUniverses, participantName, useWorkOptions } from "../lib/knowledge";
import { SpoilerBadge, SpoilerContent, VerificationBadge } from "../components/Spoiler";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";

const PAGE_LIMIT = 20;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

export default function Timeline() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [universeId, setUniverseId] = useState("");
  const [workId, setWorkId] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["events", debouncedSearch, universeId, workId, page],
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
    queryKey: ["universes", "options"],
    queryFn: () => listUniverses({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const universes = universesQuery.data?.items ?? [];

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  // Kronologi: urutkan berdasarkan sortOrder dari API (paling kecil = paling awal).
  const events = [...(data?.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div>
      <PageHeader
        title="Timeline"
        description="Kronologi event lintas judul dan universe, dari yang paling awal."
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari event…"
            aria-label="Cari event"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          aria-label="Filter universe"
          className={selectClass}
          value={universeId}
          onChange={(event) => {
            setUniverseId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua universe</option>
          {universes.map((universe) => (
            <option key={universe.id} value={universe.id}>
              {universe.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter karya"
          className={selectClass}
          value={workId}
          onChange={(event) => {
            setWorkId(event.target.value);
            setPage(1);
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
          title="Gagal memuat timeline"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<History className="h-8 w-8" />}
          title="Belum ada event"
          description={
            debouncedSearch || universeId || workId
              ? "Tidak ada event yang cocok dengan filter ini."
              : "Belum ada event yang tercatat di timeline."
          }
        />
      ) : (
        <>
          <ol className="relative space-y-4 border-l-2 border-[rgb(var(--color-border))] pl-6">
            {events.map((event) => {
              const participants = event.participants ?? [];
              return (
                <li key={event.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-accent bg-surface"
                  />
                  <Card>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/events/${event.id}`}
                        className="font-medium leading-snug text-accent underline underline-offset-2"
                      >
                        {event.title}
                      </Link>
                      <Badge>{importanceLabel(event.importance)}</Badge>
                      <SpoilerBadge level={event.spoilerLevel} />
                      {event.sourceVerification &&
                      event.sourceVerification !== "unverified" ? (
                        <VerificationBadge verification={event.sourceVerification} />
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
                      {event.dateText ?? `Urutan #${event.sortOrder}`}
                      {event.universeName ? ` · ${event.universeName}` : ""}
                      {event.workTitle ? ` · ${event.workTitle}` : ""}
                      {event.sourceChapter ? ` · ch. ${event.sourceChapter}` : ""}
                      {event.sourceEpisode ? ` · ep. ${event.sourceEpisode}` : ""}
                    </p>
                    <SpoilerContent level={event.spoilerLevel}>
                      <p className="mt-2 text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
                        {event.description}
                      </p>
                    </SpoilerContent>
                    {participants.length > 0 ? (
                      <p className="mt-3 text-sm">
                        <span className="font-medium">Peserta: </span>
                        {participants.map((participant, index) => (
                          <span key={participant.id}>
                            {index > 0 ? ", " : ""}
                            <Link
                              to={`/characters/${participant.characterId}`}
                              className="text-accent underline underline-offset-2"
                            >
                              {participantName(participant)}
                            </Link>
                            {participant.role ? ` (${participant.role})` : ""}
                          </span>
                        ))}
                      </p>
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
              label="event"
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
