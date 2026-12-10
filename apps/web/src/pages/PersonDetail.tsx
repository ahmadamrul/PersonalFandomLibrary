import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Users } from 'lucide-react';
import { getPerson } from '../lib/cast';
import { resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

/**
 * Halaman detail orang / pemeran (v1.7.0) — read-only di kedua mode.
 *
 * Foto, nama, biografi, dan filmografi (judul + karakter + tahun).
 * Judul yang ada di library menautkan ke karya itu; judul lain
 * hanya teks. Tidak ada tombol tambah/edit/hapus di halaman ini.
 */
export default function PersonDetail() {
  const { id } = useParams<{ id: string }>();

  const {
    data: person,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['person', id],
    queryFn: () => getPerson(id ?? ''),
    enabled: Boolean(id),
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !person) {
    return (
      <EmptyState
        icon={<Users className="h-8 w-8" />}
        title="Orang tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/library">
            <Button>Kembali ke Library</Button>
          </Link>
        }
      />
    );
  }

  const photoSrc = resolvePortraitSrc(person.profilePath);

  return (
    <div>
      <PageHeader title={person.name} />
      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        <div>
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={person.name}
              className="aspect-[3/4] w-full rounded-lg border border-[rgb(var(--color-border))] object-cover"
            />
          ) : (
            <div className="flex aspect-[3/4] w-full items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-5xl font-bold text-[rgb(var(--color-text-muted))]">
              {person.name.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <div>
          {person.biography ? (
            <p className="whitespace-pre-line leading-relaxed">{person.biography}</p>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">Belum ada biografi.</p>
          )}
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Filmografi ({person.credits.length})</h2>
        {person.credits.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada data drama/film yang pernah dimainkan.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {person.credits.map((credit) => (
              <Card key={credit.id}>
                <p className="text-sm font-medium">
                  {credit.workId ? (
                    <Link to={`/library/${credit.workId}`} className="text-accent hover:underline">
                      {credit.title}
                    </Link>
                  ) : (
                    credit.title
                  )}
                </p>
                <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
                  {credit.character ? `sebagai ${credit.character}` : '—'}
                  {credit.year ? ` · ${credit.year}` : ''}
                </p>
                <div className="mt-2 flex gap-1.5">
                  <Badge>{credit.mediaType === 'movie' ? 'Film' : 'Drama'}</Badge>
                  <Badge>{credit.source === 'mydramalist' ? 'MyDramaList' : 'TMDB'}</Badge>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
