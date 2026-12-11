import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BellRing, BookOpen, Pencil, Trash2 } from 'lucide-react';
import { deleteWork, getWork, removeCover, uploadCover } from '../lib/works';
import {
  listCharacters,
  listEvents,
  listLocations,
  listOrganizations,
  listTheories,
  listWikiPages,
} from '../lib/knowledge';
import {
  getProgressByWork,
  getProgressHistory,
  listDiscussions,
  listNotes,
  progressStatusMeta,
  workProgressPercent,
} from '../lib/tracking';
import AttachmentsSection from '../components/AttachmentsSection';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import WorkWikiTab from '../components/WorkWikiTab';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { listWorkCast } from '../lib/cast';
import type { CastRole, WorkCastItem } from '../lib/cast';
import { resolveCoverSrc, resolvePortraitSrc } from '../lib/covers';
import { CoverImage } from '../components/CoverImage';

function formatLabel(value: string): string {
  return value.replaceAll('_', ' ');
}

/** Label peran pemeran (v1.7.1) — data publik, tampil di kedua mode. */
const CAST_ROLE_LABEL: Record<CastRole, string> = {
  main: 'Utama',
  support: 'Pendukung',
  guest: 'Tamu',
};

/**
 * Halaman detail karya — dipakai router privat DAN publik.
 *
 * `renderCastAdmin` (opsional, hanya diisi router privat): panel
 * pengambilan pemeran (fetch preview + konfirmasi) dan panel tambah
 * pemeran manual. `renderCastRowActions` (opsional, hanya diisi
 * router privat): aksi per baris pemeran (hapus satu baris).
 * Keduanya sengaja disuntik lewat prop, bukan diimpor langsung —
 * modul panel privat (lib/cast-admin) tidak boleh masuk bundle
 * publik (lihat docs/BUILD_MODES.md). Di build publik kedua prop
 * ini kosong, jadi bagian Pemeran tampil read-only.
 */
export default function WorkDetail({
  renderCastAdmin,
  renderCastRowActions,
  renderRatingsSection,
  renderLinksSection,
}: {
  renderCastAdmin?: (workId: string) => ReactNode;
  renderCastRowActions?: (workId: string, member: WorkCastItem) => ReactNode;
  // v1.7.6: bagian Rating + Link baca (privat, disuntik router
  // privat; di build publik kosong seperti panel pemeran).
  renderRatingsSection?: (workId: string) => ReactNode;
  renderLinksSection?: (workId: string) => ReactNode;
}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingRemoveCover, setConfirmingRemoveCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'wiki'>('overview');

  const {
    data: work,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['work', id],
    queryFn: () => getWork(id ?? ''),
    enabled: Boolean(id),
  });

  // Progress + riwayat (404 = belum di-track, bukan error halaman).
  // Mode publik: data personal — tidak diambil sama sekali.
  const progressQuery = useQuery({
    queryKey: ['progress', 'work', id],
    queryFn: () => getProgressByWork(id ?? ''),
    enabled: Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const progress = progressQuery.data;
  const historyQuery = useQuery({
    queryKey: ['progress-history', progress?.id],
    queryFn: () => getProgressHistory(progress?.id ?? '', { limit: 5 }),
    enabled: Boolean(progress?.id) && !IS_PUBLIC_BUILD,
    retry: false,
  });

  // Related — semua dari endpoint list yang sudah ada (filter workId).
  const relatedCharactersQuery = useQuery({
    queryKey: ['characters', 'work', id],
    queryFn: () => listCharacters({ workId: id, page: 1, limit: 10 }),
    enabled: Boolean(id),
    retry: false,
  });
  const relatedWikiQuery = useQuery({
    queryKey: ['wiki', 'work', id],
    queryFn: () => listWikiPages({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id),
    retry: false,
  });
  const relatedEventsQuery = useQuery({
    queryKey: ['events', 'work', id],
    queryFn: () => listEvents({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id),
    retry: false,
  });
  // Mode publik: teori, note, dan diskusi adalah data personal —
  // tidak diambil dan tidak ditampilkan sama sekali.
  const relatedTheoriesQuery = useQuery({
    queryKey: ['theories', 'work', id],
    queryFn: () => listTheories({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const relatedNotesQuery = useQuery({
    queryKey: ['notes', 'work', id],
    queryFn: () => listNotes({ entityType: 'work', entityId: id, page: 1, limit: 5 }),
    enabled: Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const relatedDiscussionsQuery = useQuery({
    queryKey: ['discussions', 'work', id],
    queryFn: () => listDiscussions({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const relatedLocationsQuery = useQuery({
    queryKey: ['locations', 'work', id],
    queryFn: () => listLocations({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id),
    retry: false,
  });
  const relatedOrganizationsQuery = useQuery({
    queryKey: ['organizations', 'work', id],
    queryFn: () => listOrganizations({ workId: id, page: 1, limit: 5 }),
    enabled: Boolean(id),
    retry: false,
  });

  // Pemeran (v1.7.0) — read-only di kedua mode; pengambilan datanya
  // (fetch/confirm) hanya lewat prop renderCastAdmin (privat).
  const castQuery = useQuery({
    queryKey: ['work-cast', id],
    queryFn: () => listWorkCast(id ?? ''),
    enabled: Boolean(id),
    retry: false,
  });
  const castItems = castQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteWork(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['works'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate('/library');
    },
  });

  const coverMutation = useMutation({
    mutationFn: (file: File) => uploadCover(id ?? '', file),
    onSuccess: () => {
      setCoverError(null);
      void queryClient.invalidateQueries({ queryKey: ['work', id] });
      void queryClient.invalidateQueries({ queryKey: ['works'] });
    },
    onError: (mutationError) => {
      setCoverError(
        mutationError instanceof Error ? mutationError.message : 'Gagal mengunggah cover.',
      );
    },
  });

  const removeCoverMutation = useMutation({
    mutationFn: () => removeCover(id ?? ''),
    onSuccess: () => {
      setConfirmingRemoveCover(false);
      void queryClient.invalidateQueries({ queryKey: ['work', id] });
      void queryClient.invalidateQueries({ queryKey: ['works'] });
    },
    onError: (mutationError) => {
      setCoverError(
        mutationError instanceof Error ? mutationError.message : 'Gagal menghapus cover.',
      );
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !work) {
    const notFound = error instanceof Error && error.message === 'Karya tidak ditemukan';
    return (
      <div>
        <PageHeader title="Detail Karya" />
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title={notFound ? 'Karya tidak ditemukan' : 'Gagal memuat karya'}
          description={
            notFound
              ? 'Karya ini mungkin sudah dihapus atau tautannya salah.'
              : error instanceof Error
                ? error.message
                : 'Terjadi kesalahan.'
          }
          action={
            <Link to="/library">
              <Button>Kembali ke Library</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const metadata: Array<[string, string]> = [
    ['Tipe', formatLabel(work.mediaType)],
    ['Status', formatLabel(work.status)],
    ['Tahun rilis', work.releaseYear ? String(work.releaseYear) : '—'],
    ['Author', work.author || '—'],
    ['Artist', work.artist || '—'],
    ['Studio', work.studio || '—'],
    ['Publisher', work.publisher || '—'],
    // Rating karya adalah penilaian pribadi — sembunyikan di mode publik.
    ...(IS_PUBLIC_BUILD
      ? []
      : [
          [
            'Rating',
            work.rating !== undefined && work.rating !== null ? `${work.rating}/100` : '—',
          ] as [string, string],
        ]),
  ];

  // Grup "Terkait" — mode publik hanya menampilkan entitas publik
  // (karakter, wiki, event, lokasi, organisasi); teori, note, dan
  // diskusi adalah data personal.
  const relatedGroups = [
    {
      label: 'Karakter',
      items: (relatedCharactersQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        label: item.name,
        href: `/characters/${item.id}`,
      })),
    },
    {
      label: 'Wiki',
      items: (relatedWikiQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        label: item.title,
        href: `/wiki/${item.id}`,
      })),
    },
    {
      label: 'Event',
      items: (relatedEventsQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        label: item.title,
        href: `/events/${item.id}`,
      })),
    },
    ...(IS_PUBLIC_BUILD
      ? []
      : [
          {
            label: 'Teori',
            items: (relatedTheoriesQuery.data?.items ?? []).map((item) => ({
              id: item.id,
              label: item.title,
              href: `/theories/${item.id}`,
            })),
          },
          {
            label: 'Note',
            items: (relatedNotesQuery.data?.items ?? []).map((item) => ({
              id: item.id,
              label: item.title,
              href: `/notes/${item.id}`,
            })),
          },
          {
            label: 'Diskusi',
            items: (relatedDiscussionsQuery.data?.items ?? []).map((item) => ({
              id: item.id,
              label: item.title,
              href: `/discussions/${item.id}`,
            })),
          },
        ]),
    {
      label: 'Lokasi',
      items: (relatedLocationsQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        label: item.name,
        href: `/locations/${item.id}`,
      })),
    },
    {
      label: 'Organisasi',
      items: (relatedOrganizationsQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        label: item.name,
        href: `/organizations/${item.id}`,
      })),
    },
  ];

  return (
    <div>
      <PageHeader
        title={work.title}
        description={work.originalTitle ? `Judul asli: ${work.originalTitle}` : undefined}
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <>
              <Link to={`/updates?work=${work.id}`}>
                <Button variant="ghost">
                  <BellRing className="h-4 w-4" /> Pantau
                </Button>
              </Link>
              <Link to={`/library/${work.id}/edit`}>
                <Button variant="ghost">
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              </Link>
              <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                <Trash2 className="h-4 w-4" /> Hapus
              </Button>
            </>
          )
        }
      />

      {!IS_PUBLIC_BUILD && confirmingDelete && (
        <Card className="mb-6 border-red-600">
          <p className="font-medium">Hapus karya ini?</p>
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            “{work.title}” akan dihapus permanen dan tidak bisa dikembalikan.
          </p>
          {deleteMutation.isError && (
            <p className="mt-2 text-sm text-red-600">
              {deleteMutation.error instanceof Error
                ? deleteMutation.error.message
                : 'Gagal menghapus karya.'}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? 'Menghapus…' : 'Ya, hapus'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
              Batal
            </Button>
          </div>
        </Card>
      )}

      <div
        className="mb-6 flex gap-1 border-b border-[rgb(var(--color-border))]"
        role="tablist"
        aria-label="Detail karya"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            activeTab === 'overview'
              ? 'border-[rgb(var(--color-accent))] text-accent'
              : 'border-transparent text-[rgb(var(--color-text-muted))] hover:text-[rgb(var(--color-text))]'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wiki'}
          onClick={() => setActiveTab('wiki')}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            activeTab === 'wiki'
              ? 'border-[rgb(var(--color-accent))] text-accent'
              : 'border-transparent text-[rgb(var(--color-text-muted))] hover:text-[rgb(var(--color-text))]'
          }`}
        >
          Wiki
        </button>
      </div>

      {activeTab === 'overview' ? (
        <>
          <div className="grid gap-6 md:grid-cols-[240px_1fr]">
            <div>
              <CoverImage
                src={resolveCoverSrc(work.coverPath)}
                alt={`Cover ${work.title}`}
                title={work.title}
                className="aspect-[3/4] w-full rounded-lg border border-[rgb(var(--color-border))] object-cover"
                placeholderClassName="flex aspect-[3/4] w-full items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-5xl font-bold text-[rgb(var(--color-text-muted))]"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                aria-label="Pilih file cover"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    coverMutation.mutate(file);
                  }
                  // Reset supaya file yang sama bisa dipilih lagi.
                  event.target.value = '';
                }}
              />
              {/* Mode publik: cover tidak bisa diganti/dihapus. */}
              {!IS_PUBLIC_BUILD && (
                <>
                  <Button
                    variant="ghost"
                    className="mt-3 w-full"
                    disabled={coverMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {coverMutation.isPending ? 'Mengunggah…' : 'Ganti Cover'}
                  </Button>
                  {work.coverPath ? (
                    confirmingRemoveCover ? (
                      <div className="mt-2 flex gap-2">
                        <Button
                          variant="danger"
                          className="flex-1"
                          disabled={removeCoverMutation.isPending}
                          onClick={() => removeCoverMutation.mutate()}
                        >
                          Ya, hapus cover
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirmingRemoveCover(false)}>
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        className="mt-2 w-full"
                        onClick={() => setConfirmingRemoveCover(true)}
                      >
                        Hapus Cover
                      </Button>
                    )
                  ) : null}
                  {coverError && <p className="mt-2 text-sm text-red-600">{coverError}</p>}
                </>
              )}
            </div>

            <div>
              {work.altTitles && work.altTitles.length > 0 && (
                <p className="text-sm text-[rgb(var(--color-text-muted))]">
                  Judul lain: {work.altTitles.join(', ')}
                </p>
              )}

              {work.description && (
                <p className="mt-4 whitespace-pre-line leading-relaxed">{work.description}</p>
              )}

              <div className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {metadata.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex flex-col gap-0.5 border-b border-[rgb(var(--color-border))] pb-2"
                  >
                    <span className="text-xs uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
                      {label}
                    </span>
                    <span className="text-sm font-medium">{value}</span>
                  </div>
                ))}
              </div>

              {work.genres && work.genres.length > 0 && (
                <div className="mt-6">
                  <h2 className="mb-2 text-sm font-semibold">Genre</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {work.genres.map((genre) => (
                      <Badge key={genre}>{genre}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {work.tags && work.tags.length > 0 && (
                <div className="mt-6">
                  <h2 className="mb-2 text-sm font-semibold">Tag</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {work.tags.map((tag) => (
                      <Badge key={tag}>{tag}</Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mode publik: kartu Progress + Personal adalah data pribadi. */}
          {!IS_PUBLIC_BUILD && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <Card>
                <h2 className="mb-3 text-base font-semibold">Progress</h2>
                {progressQuery.isPending ? (
                  <div className="flex items-center py-4">
                    <Spinner className="h-6 w-6" />
                  </div>
                ) : !progress ? (
                  <p className="text-sm text-[rgb(var(--color-text-muted))]">
                    Belum di-track.{' '}
                    <Link to="/tracker/new" className="font-medium text-accent hover:underline">
                      Tambah progress →
                    </Link>
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge className={progressStatusMeta(progress.status).badgeClass}>
                        {progressStatusMeta(progress.status).label}
                      </Badge>
                      {progress.rating !== null && progress.rating !== undefined ? (
                        <Badge>{progress.rating}/100</Badge>
                      ) : null}
                    </div>
                    <p className="mt-3 text-sm">
                      {[
                        progress.currentChapter !== null && progress.currentChapter !== undefined
                          ? `Chapter ${progress.currentChapter}`
                          : null,
                        progress.currentEpisode !== null && progress.currentEpisode !== undefined
                          ? `Episode ${progress.currentEpisode}`
                          : null,
                        progress.currentVolume !== null && progress.currentVolume !== undefined
                          ? `Volume ${progress.currentVolume}`
                          : null,
                        progress.currentSeason !== null && progress.currentSeason !== undefined
                          ? `Season ${progress.currentSeason}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Belum mulai'}
                    </p>
                    {(() => {
                      const percent = workProgressPercent(progress, work);
                      if (percent === null) return null;
                      return (
                        <>
                          <p className="mt-2 text-sm tabular-nums">{percent}% selesai</p>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                        </>
                      );
                    })()}
                    {progress.updatedAt ? (
                      <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
                        Terakhir update:{' '}
                        {new Date(Number(progress.updatedAt)).toLocaleString('id-ID')}
                      </p>
                    ) : null}
                    {historyQuery.data && historyQuery.data.items.length > 0 ? (
                      <div className="mt-4">
                        <h3 className="mb-2 text-sm font-semibold">Riwayat progress</h3>
                        <ul className="space-y-1 text-sm text-[rgb(var(--color-text-muted))]">
                          {historyQuery.data.items.map((entry) => (
                            <li key={entry.id}>
                              {new Date(Number(entry.createdAt)).toLocaleDateString('id-ID')}
                              {' — '}
                              {[
                                entry.chapter !== null && entry.chapter !== undefined
                                  ? `Ch. ${entry.chapter}`
                                  : null,
                                entry.episode !== null && entry.episode !== undefined
                                  ? `Ep. ${entry.episode}`
                                  : null,
                                entry.volume !== null && entry.volume !== undefined
                                  ? `Vol. ${entry.volume}`
                                  : null,
                                entry.season !== null && entry.season !== undefined
                                  ? `S${entry.season}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                              {` (${entry.status})`}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <Link
                      to={`/tracker/${progress.id}/edit`}
                      className="mt-4 inline-block text-sm font-medium text-accent hover:underline"
                    >
                      Update progress →
                    </Link>
                  </>
                )}
              </Card>

              <Card>
                <h2 className="mb-3 text-base font-semibold">Personal</h2>
                <p className="text-sm">
                  Rating karya:{' '}
                  <span className="font-medium">
                    {work.rating !== undefined && work.rating !== null
                      ? `${work.rating}/100`
                      : 'belum dinilai'}
                  </span>
                </p>
                <p className="mt-1 text-sm">
                  Rating progress:{' '}
                  <span className="font-medium">
                    {progress?.rating !== null && progress?.rating !== undefined
                      ? `${progress.rating}/100`
                      : 'belum dinilai'}
                  </span>
                </p>
                {progress?.notes ? (
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">
                    {progress.notes}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
                    Belum ada catatan/review pribadi.
                  </p>
                )}
                <p className="mt-3 text-xs text-[rgb(var(--color-text-muted))]">
                  Tidak ada field favorit di data — rating di atas yang dipakai sebagai penanda
                  pribadi.
                </p>
              </Card>
            </div>
          )}

          <div className="mt-6">
            <h2 className="mb-3 text-lg font-semibold">Terkait</h2>
            {relatedGroups.every((group) => group.items.length === 0) ? (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                {IS_PUBLIC_BUILD
                  ? 'Belum ada karakter, wiki, event, lokasi, atau organisasi yang terkait dengan karya ini.'
                  : 'Belum ada karakter, wiki, event, teori, note, diskusi, lokasi, atau organisasi yang terkait dengan karya ini.'}
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {relatedGroups
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <Card key={group.label}>
                      <h3 className="mb-2 text-sm font-semibold">
                        {group.label} ({group.items.length})
                      </h3>
                      <ul className="space-y-1">
                        {group.items.map((item) => (
                          <li key={item.id} className="text-sm">
                            <Link to={item.href} className="text-accent hover:underline">
                              {item.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  ))}
              </div>
            )}
          </div>

          {/* Pemeran (v1.7.0) — read-only di kedua mode. Panel
              pengambilan (fetch preview + konfirmasi) hanya dirender
              router privat lewat prop renderCastAdmin. */}
          <div className="mt-6">
            <h2 className="mb-3 text-lg font-semibold">Pemeran</h2>
            {castQuery.isPending ? (
              <div className="flex items-center py-4">
                <Spinner className="h-6 w-6" />
              </div>
            ) : castItems.length === 0 ? (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Belum ada data pemeran untuk karya ini.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {castItems.map((member) => {
                  const photoSrc = resolvePortraitSrc(member.profilePath);
                  return (
                    <Card key={`${member.personId}-${member.characterName}`}>
                      <Link to={`/persons/${member.personId}`}>
                        {photoSrc ? (
                          <img
                            src={photoSrc}
                            alt={member.name}
                            className="aspect-[3/4] w-full rounded-lg border border-[rgb(var(--color-border))] object-cover"
                          />
                        ) : (
                          <div className="flex aspect-[3/4] w-full items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-4xl font-bold text-[rgb(var(--color-text-muted))]">
                            {member.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </Link>
                      <p className="mt-2 text-sm font-medium">
                        <Link
                          to={`/persons/${member.personId}`}
                          className="text-accent hover:underline"
                        >
                          {member.name}
                        </Link>
                      </p>
                      <p className="text-sm text-[rgb(var(--color-text-muted))]">
                        sebagai {member.characterName} ·{' '}
                        {CAST_ROLE_LABEL[member.role] ?? member.role}
                      </p>
                      {renderCastRowActions?.(work.id, member)}
                    </Card>
                  );
                })}
              </div>
            )}
            {renderCastAdmin?.(work.id)}
          </div>

          {/* Rating multi-sumber + Link baca (v1.7.6) — privat,
              disuntik router privat lewat prop. */}
          {renderRatingsSection?.(work.id)}
          {renderLinksSection?.(work.id)}

          {!IS_PUBLIC_BUILD && (
            <div className="mt-6">
              <AttachmentsSection entityType="work" entityId={work.id} />
            </div>
          )}
        </>
      ) : (
        <WorkWikiTab work={work} wikiPage={relatedWikiQuery.data?.items[0] ?? null} />
      )}
    </div>
  );
}
