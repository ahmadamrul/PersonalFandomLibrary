import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Heart, Users } from 'lucide-react';
import {
  ageFromBirthDate,
  creditSourceLabel,
  formatBirthDateId,
  formatCreditRatings,
  getPerson,
  listPersonSocials,
  setPersonFavorite,
  socialPlatformLabel,
} from '../lib/cast';
import type { PersonDetail as PersonDetailData, PersonSocialLink } from '../lib/cast';
import { resolveCoverSrc, resolvePortraitSrc } from '../lib/covers';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { applyPersonFavoriteOptimistic, invalidatePersonFavorite } from '../lib/favorites';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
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
  const queryClient = useQueryClient();

  // Toggle favorit (v1.8.6): sekali klik, tanpa mode Edit — seperti
  // tombol hati karakter (v1.8.4). Privat saja.
  // v1.8.9: update cache optimistis dulu (detail + semua list pemeran)
  // supaya status langsung benar di mana-mana — termasuk saat BACK ke
  // daftar sebelum refetch selesai. Gagal PATCH = rollback + refetch
  // kebenaran server.
  const favoriteMutation = useMutation({
    mutationFn: (favorite: boolean) => setPersonFavorite(id ?? '', favorite),
    onMutate: (favorite) => ({
      rollback: applyPersonFavoriteOptimistic(queryClient, id ?? '', favorite),
    }),
    onError: (_error, _favorite, context) => {
      context?.rollback();
    },
    onSettled: () => {
      invalidatePersonFavorite(queryClient, id ?? '');
    },
  });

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
    ...(person.nationality ? [['Kewarganegaraan', person.nationality] as [string, string]] : []),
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
          <>
            <BackButton fallbackTo="/persons" />
            {renderDetailAdmin || renderSocialsAdmin || renderSocialRowActions ? (
              editMode ? (
                <Button variant="ghost" onClick={() => setEditMode(false)}>
                  Selesai
                </Button>
              ) : (
                <Button variant="ghost" onClick={() => setEditMode(true)}>
                  Edit
                </Button>
              )
            ) : null}
          </>
        }
      />
      <div className="grid min-w-0 gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <div>
          <div className="relative">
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
            {/* Favorit (v1.8.6, mirror CharacterDetail v1.8.4): tombol
                hati BESAR menempel di pojok foto utama — kelihatan
                langsung tanpa mode Edit. Sekali klik untuk
                favorit/batalkan; hati merah terisi = favorit.
                Privat saja. */}
            {!IS_PUBLIC_BUILD && (
              <button
                type="button"
                aria-label={
                  person.isFavorite === 1
                    ? `Hapus ${person.name} dari favorit`
                    : `Tandai ${person.name} sebagai favorit`
                }
                aria-pressed={person.isFavorite === 1}
                title={
                  person.isFavorite === 1
                    ? 'Favorit — klik untuk batalkan'
                    : 'Tandai sebagai favorit'
                }
                disabled={favoriteMutation.isPending}
                onClick={() => favoriteMutation.mutate(person.isFavorite !== 1)}
                className="absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full border border-[rgb(var(--color-border))] bg-white text-gray-400 shadow-lg transition hover:scale-105 disabled:opacity-50"
              >
                <Heart
                  className={`h-6 w-6 ${person.isFavorite === 1 ? 'text-red-500' : ''}`}
                  fill={person.isFavorite === 1 ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
          {!IS_PUBLIC_BUILD && person.isFavorite === 1 && (
            <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              <Heart className="h-3 w-3" fill="currentColor" aria-hidden="true" />
              Favorit
            </span>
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

      {/* Filmografi compact (v1.8.8): satu daftar baris dalam satu
          kartu, bukan kartu besar per judul — jumlah kredit TIDAK
          dipotong; poster/alt tetap dipertahankan. */}
      <div className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Filmografi ({person.credits.length})</h2>
        {person.credits.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada data drama/film yang pernah dimainkan.
          </p>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-[rgb(var(--color-border))]">
              {person.credits.map((credit) => {
                const posterSrc = resolveCoverSrc(credit.posterPath);
                const ratingsText = formatCreditRatings(credit.ratings);
                return (
                  <li key={credit.id} className="flex items-center gap-3 px-3 py-2.5">
                    {posterSrc ? (
                      <img
                        src={posterSrc}
                        alt={`Poster ${credit.title}`}
                        loading="lazy"
                        decoding="async"
                        className="aspect-[2/3] w-11 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[2/3] w-11 shrink-0 items-center justify-center rounded bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]">
                        {credit.title.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {credit.workId ? (
                          <Link
                            to={`/library/${credit.workId}`}
                            className="text-accent hover:underline"
                          >
                            {credit.title}
                          </Link>
                        ) : (
                          credit.title
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
                        {credit.character ? `sebagai ${credit.character}` : '—'}
                        {credit.year ? ` · ${credit.year}` : ''}
                      </p>
                      {ratingsText && (
                        <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
                          {ratingsText}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Badge>{credit.mediaType === 'movie' ? 'Film' : 'Drama'}</Badge>
                      <Badge>{creditSourceLabel(credit.source)}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
