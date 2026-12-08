import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, History } from "lucide-react";
import {
  getEvent,
  importanceLabel,
  linkedWorkTitle,
  participantName,
  useWorkOptions,
} from "../lib/knowledge";
import { SpoilerBadge, SpoilerContent, VerificationBadge } from "../components/Spoiler";
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

export default function EventDetail() {
  const { id } = useParams<{ id: string }>();

  const { data: event, isPending, isError, error } = useQuery({
    queryKey: ["event", id],
    queryFn: () => getEvent(id ?? ""),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !event) {
    return (
      <EmptyState
        icon={<History className="h-8 w-8" />}
        title="Event tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/timeline">
            <Button>Kembali ke Timeline</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(event, works);
  const participants = event.participants ?? [];

  return (
    <div>
      <PageHeader
        title={event.title}
        actions={
          <Link to="/timeline">
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" /> Semua Event
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge>{importanceLabel(event.importance)}</Badge>
        <SpoilerBadge level={event.spoilerLevel} />
        {event.sourceVerification && event.sourceVerification !== "unverified" ? (
          <VerificationBadge verification={event.sourceVerification} />
        ) : null}
        {workTitle && event.workId ? (
          <Link to={`/library/${event.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {event.universeId ? (
          <Link to={`/universes/${event.universeId}`}>
            <Badge>Universe</Badge>
          </Link>
        ) : null}
      </div>

      <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
        {event.dateText ?? `Urutan #${event.sortOrder}`}
        {event.universeName ? ` · ${event.universeName}` : ""}
        {event.sourceChapter ? ` · ch. ${event.sourceChapter}` : ""}
        {event.sourceEpisode ? ` · ep. ${event.sourceEpisode}` : ""}
      </p>

      <Card className="mb-4">
        <SpoilerContent level={event.spoilerLevel}>
          <p className="text-sm leading-relaxed">
            {event.description || "Belum ada deskripsi."}
          </p>
        </SpoilerContent>
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold">Peserta</h2>
        {participants.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Tidak ada peserta tercatat di event ini.
          </p>
        ) : (
          <ul className="space-y-3">
            {participants.map((participant) => (
              <li key={participant.id} className="text-sm">
                <Link
                  to={`/characters/${participant.characterId}`}
                  className="font-medium text-accent underline underline-offset-2"
                >
                  {participantName(participant)}
                </Link>
                {participant.role ? (
                  <span className="text-[rgb(var(--color-text-muted))]">
                    {` (${participant.role})`}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
