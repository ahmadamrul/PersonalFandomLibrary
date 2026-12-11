import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Users } from 'lucide-react';
import { getPerson, listPersonSocials, socialPlatformLabel } from '../lib/cast';
import type { PersonSocialLink } from '../lib/cast';
import { resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

/**
 * Halaman detail orang / pemeran (v1.7.0; media sosial v1.7.4) —
 * read-only di kedua mode, kecuali form tambah/hapus sosmed.
 *
 * Foto, nama, biografi, media sosial, dan filmografi (judul +
 * karakter + tahun). Judul yang ada di library menautkan ke karya
 * itu; judul lain hanya teks.
 *
 * `renderSocialsAdmin` (opsional, hanya diisi router privat): panel
 * tambah media sosial. `renderSocialRowActions` (opsional, hanya
 * diisi router privat): tombol hapus per tautan — modul panel
 * privat tidak masuk bundle publik. Mode publik: media sosial
 * tampil read-only.
 */
export default function PersonDetail({
  renderSocialsAdmin,
  renderSocialRowActions,
}: {
  renderSocialsAdmin?: (personId: string) => ReactNode;
  renderSocialRowActions?: (personId: string, link: PersonSocialLink) => ReactNode;
}) {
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

  const { data: socialsData } = useQuery({
    queryKey: ['person-socials', id],
    queryFn: () => listPersonSocials(id ?? ''),
    enabled: Boolean(id),
  });
  const socials = socialsData?.items ?? [];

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
        <h2 className="mb-3 text-lg font-semibold">Media Sosial ({socials.length})</h2>
        {socials.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">Belum ada media sosial.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {socials.map((link) => (
              <Card key={link.id}>
                <p className="text-sm font-medium">{socialPlatformLabel(link.platform)}</p>
                {link.handle && (
                  <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">{link.handle}</p>
                )}
                <p className="mt-1 break-all text-sm">
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent hover:underline"
                  >
                    {link.url}
                  </a>
                </p>
                <div className="mt-2 flex gap-1.5">
                  {link.verified && <Badge>Terverifikasi</Badge>}
                </div>
                {id && renderSocialRowActions?.(id, link)}
              </Card>
            ))}
          </div>
        )}
        {id && renderSocialsAdmin?.(id)}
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
