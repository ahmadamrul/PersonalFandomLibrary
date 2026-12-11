import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Users } from 'lucide-react';
import {
  ageFromBirthDate,
  formatBirthDateId,
  getPerson,
  listPersonSocials,
  socialPlatformLabel,
} from '../lib/cast';
import type { PersonDetail as PersonDetailData, PersonSocialLink } from '../lib/cast';
import { resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import Gallery from '../components/Gallery';
import type { GalleryEntityType } from '../lib/gallery';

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
  renderDetailAdmin,
  renderGalleryAdmin,
}: {
  renderSocialsAdmin?: (personId: string) => ReactNode;
  renderSocialRowActions?: (personId: string, link: PersonSocialLink) => ReactNode;
  /** Panel privat edit infobox + backfill (v1.7.8), hanya router privat. */
  renderDetailAdmin?: (person: PersonDetailData) => ReactNode;
  /** Kontrol unggah/hapus galeri (v1.8.0), hanya router privat. */
  renderGalleryAdmin?: (props: {
    entityType: GalleryEntityType;
    entityId: string;
    editMode: boolean;
  }) => ReactNode;
}) {
  const { id } = useParams<{ id: string }>();
  // Mode Edit (v1.7.8): normal = baca saja; edit bio/sosmed hanya
  // setelah klik Edit. Panel privat hanya ada di router privat.
  const [editMode, setEditMode] = useState(false);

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
            <Button>Kembali ke Perpustakaan</Button>
          </Link>
        }
      />
    );
  }

  const photoSrc = resolvePortraitSrc(person.profilePath);
  const age = person.birthDate ? ageFromBirthDate(person.birthDate) : null;
  const infobox: [string, string][] = [
    ...(person.birthDate
      ? [
          [
            'Tanggal lahir',
            `${formatBirthDateId(person.birthDate)}${age !== null ? ` (umur ${age} tahun)` : ''}`,
          ] as [string, string],
        ]
      : []),
    ...(person.birthPlace ? [['Tempat lahir', person.birthPlace] as [string, string]] : []),
    ...(person.nationality
      ? [['Kewarganegaraan', person.nationality] as [string, string]]
      : []),
    ...(person.occupation ? [['Pekerjaan', person.occupation] as [string, string]] : []),
    ...(person.altNames && person.altNames.length > 0
      ? [['Nama lain', person.altNames.join(', ')] as [string, string]]
      : []),
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={person.name}
        actions={
          renderDetailAdmin || renderSocialsAdmin || renderSocialRowActions ? (
            editMode ? (
              <Button variant="ghost" onClick={() => setEditMode(false)}>
                Selesai
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setEditMode(true)}>
                Edit
              </Button>
            )
          ) : undefined
        }
      />
      <div className="grid min-w-0 gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <div>
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={person.name}
              className="aspect-[3/4] w-full rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
            />
          ) : (
            <div className="flex aspect-[3/4] w-full items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-5xl font-bold text-[rgb(var(--color-text-muted))]">
              {person.name.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <div>
          {infobox.length > 0 && (
            <Card className="mb-4">
              <dl className="space-y-1.5 text-sm">
                {infobox.map(([label, value]) => (
                  <div key={label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                    <dt className="shrink-0 font-medium text-[rgb(var(--color-text-muted))] sm:w-40">
                      {label}
                    </dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          {person.biography ? (
            <p className="whitespace-pre-line break-words leading-relaxed">{person.biography}</p>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">Belum ada biografi.</p>
          )}
          {editMode && renderDetailAdmin?.(person)}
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
                {editMode && id && renderSocialRowActions?.(id, link)}
              </Card>
            ))}
          </div>
        )}
        {editMode && id && renderSocialsAdmin?.(id)}
      </div>

      {/* Galeri foto aktor ala Fandom (v1.8.0). */}
      {id ? (
        <div className="mt-6">
          <Gallery
            entityType="person"
            entityId={id}
            primaryImage={{ path: person.profilePath, caption: person.name }}
            editMode={editMode}
            renderAdmin={renderGalleryAdmin}
          />
        </div>
      ) : null}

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
