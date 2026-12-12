import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, History } from 'lucide-react';
import {
  getEvent,
  importanceLabel,
  linkedWorkTitle,
  participantName,
  useWorkOptions,
} from '../lib/knowledge';
import { SpoilerBadge, SpoilerContent, VerificationBadge } from '../components/Spoiler';
import { resolvePortraitSrc } from '../lib/covers';
import { formatLabel } from '../lib/labels';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

export default function EventDetail() {
  const { id } = useParams<{ id: string }>();

  const {
    data: event,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['event', id],
    queryFn: () => getEvent(id ?? ''),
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
        title="Peristiwa tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/timeline">
            <Button>Kembali ke Linimasa</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = event.workTitle ?? linkedWorkTitle(event, works);
  const participants = event.participants ?? [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl">
      <PageHeader
        title={event.title}
        actions={
          <Link to="/timeline">
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" /> Semua Peristiwa
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {importanceLabel(event.importance) !== '—' ? (
          <Badge>Kepentingan: {importanceLabel(event.importance)}</Badge>
        ) : null}
        <SpoilerBadge level={event.spoilerLevel} />
        {event.sourceVerification && event.sourceVerification !== 'unverified' ? (
          <VerificationBadge verification={event.sourceVerification} />
        ) : null}
        {workTitle && event.workId ? (
          <Link to={`/library/${event.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {event.universeId ? (
          <Link to={`/universes/${event.universeId}`}>
            <Badge>{event.universeName || 'Semesta'}</Badge>
          </Link>
        ) : null}
      </div>

      <p className="mb-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex max-w-full items-center break-words rounded-md bg-accent px-2.5 py-1 text-xs font-bold text-white">
          {event.dateText ??
            (event.sourceChapter
              ? `Chapter ${event.sourceChapter}`
              : event.sourceEpisode
                ? `Episode ${event.sourceEpisode}`
                : `Urutan #${event.sortOrder}`)}
        </span>
        {event.sourceChapter && event.dateText ? <Badge>Chapter {event.sourceChapter}</Badge> : null}
        {event.sourceEpisode && event.dateText ? <Badge>Episode {event.sourceEpisode}</Badge> : null}
      </p>

      <Card className="mb-4">
        <SpoilerContent level={event.spoilerLevel}>
          <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">
            {event.description || 'Belum ada deskripsi.'}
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
          <ul className="grid gap-3 sm:grid-cols-2">
            {participants.map((participant) => {
              const name = participantName(participant);
              const portraitSrc = resolvePortraitSrc(participant.portraitPath);
              const inner = (
                <>
                  {portraitSrc ? (
                    <img
                      src={portraitSrc}
                      alt={`Potret ${name}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/4] w-14 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                    />
                  ) : (
                    <span aria-hidden="true" className="flex aspect-[3/4] w-14 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]">
                      {name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 break-words">
                    <span className="block font-medium leading-snug">{name}</span>
                    {participant.role ? (
                      <span className="block text-sm text-[rgb(var(--color-text-muted))]">
                        {formatLabel(participant.role)}
                      </span>
                    ) : null}
                  </span>
                </>
              );
              const className =
                'flex h-full items-center gap-3 rounded-lg border border-[rgb(var(--color-border))] p-3';
              return (
                <li key={participant.id}>
                  {participant.detailImportant === false ? (
                    <span className={className}>{inner}</span>
                  ) : (
                    <Link
                      to={`/characters/${participant.characterId}`}
                      className={`${className} transition-colors hover:bg-muted`}
                    >
                      {inner}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
