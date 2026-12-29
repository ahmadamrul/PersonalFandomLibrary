import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BellRing, BookOpen, Pencil, Trash2 } from 'lucide-react';
import { deleteWork, getWork, getWorkDeleteImpact, removeCover, uploadCover } from '../lib/works';
import {
  isCharacterClickable,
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
} from '../lib/tracking';
import type { ProgressStatus } from '@pfl/shared';
import AttachmentsSection from '../components/AttachmentsSection';
import ProgressPanel from '../components/ProgressPanel';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
import WorkWikiTab from '../components/WorkWikiTab';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { isCastClickable, listWorkCast } from '../lib/cast';
import type { CastRole, WorkCastItem } from '../lib/cast';
import { resolveCoverSrc, resolvePortraitSrc } from '../lib/covers';
import { WORK_DETAIL_CONTENT_GRID_CLASS } from '../lib/workDetailLayout';
import { CoverImage } from '../components/CoverImage';
import {
  formatCharacterRoleLabel,
  formatCountryLabel,
  formatLabel,
  formatMediaCountryLabel,
} from '../lib/labels';

export type WorkDetailTab = 'overview' | 'wiki';

/**
 * Tab aktif dari ?tab=: hanya 'wiki' yang diakui — nilai lain
 * (termasuk tidak ada) kembali ke Ringkasan, supaya link lama
 * tanpa param dan param salah ketik tetap membuka Ringkasan.
 */
export function parseWorkDetailTab(value: string | null): WorkDetailTab {
  return value === 'wiki' ? 'wiki' : 'overview';
}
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
  renderRatingsSection?: (workId: string, editable: boolean) => ReactNode;
  renderLinksSection?: (workId: string, editable: boolean) => ReactNode;
}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingRemoveCover, setConfirmingRemoveCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // Tab aktif tersimpan di URL (?tab=wiki) — bukan state lokal saja:
  // tombol back browser / BackButton (navigate(-1)) dari halaman
  // karakter kembali ke entri history karya ini beserta tab asalnya
  // (Wiki → karakter → back → Wiki; Ringkasan → karakter → back →
  // Ringkasan). Klik tab memakai replace supaya satu klik tab tidak
  // menambah satu langkah back ekstra. Pola yang sama dengan
  // Library (?tab= media) — param lain di URL dipertahankan.
  const [activeTab, setActiveTabState] = useState<WorkDetailTab>(() =>
    parseWorkDetailTab(searchParams.get('tab')),
  );
  useEffect(() => {
    const fromUrl = parseWorkDetailTab(searchParams.get('tab'));
    if (fromUrl !== activeTab) setActiveTabState(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  function setActiveTab(tab: WorkDetailTab) {
    setActiveTabState(tab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'overview') next.delete('tab');
        else next.set('tab', tab);
        return next;
      },
      { replace: true },
    );
  }
  // Mode Edit (v1.7.8): tampilan normal bersih buat membaca; semua
  // aksi ubah/hapus (cover, cast, rating, link, lampiran, hapus
  // karya) hanya muncul setelah klik Edit. Progress dikecualikan
  // (tracker harian, tetap ringkas).
  const [editMode, setEditMode] = useState(false);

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

  // Dampak hapus (P1-6): diambil hanya saat dialog konfirmasi dibuka,
  // supaya angka di dialog adalah hitungan server saat itu — bukan
  // tebakan dari cache halaman.
  const deleteImpactQuery = useQuery({
    queryKey: ['work', id, 'delete-impact'],
    queryFn: () => getWorkDeleteImpact(id ?? ''),
    enabled: confirmingDelete && Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const deleteImpact = deleteImpactQuery.data;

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
              <Button>Kembali ke Perpustakaan</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const metadata: Array<[string, string]> = [
    ['Tipe', formatMediaCountryLabel(work.mediaType, work.country)],
    ...(work.country
      ? [['Negara asal', formatCountryLabel(work.country)] as [string, string]]
      : []),
    // Label status sama persis dengan panel Progress (v1.7.9):
    // Bahasa Indonesia, bukan nilai mentah "completed".
    ['Status', progressStatusMeta(work.status as ProgressStatus).label],
    ['Tahun rilis', work.releaseYear ? String(work.releaseYear) : '—'],
    // Total konten (v1.8.6): hanya tampil bila diketahui di DB —
    // NULL = belum diketahui, jangan ditebak. Satu baris per total
    // yang ada, apa pun tipe medianya (drama/series/anime → episode
    // + season; manga/manhwa/manhua/webtoon → chapter + volume;
    // novel/buku → halaman). Urutan: episode, season, chapter,
    // volume, halaman — sama seperti infobox WikiDetail.
    ...(work.totalEpisode
      ? [['Total Episode', String(work.totalEpisode)] as [string, string]]
      : []),
    ...(work.totalSeason ? [['Total Season', String(work.totalSeason)] as [string, string]] : []),
    ...(work.totalChapter
      ? [['Total Chapter', String(work.totalChapter)] as [string, string]]
      : []),
    ...(work.totalVolume ? [['Total Volume', String(work.totalVolume)] as [string, string]] : []),
    ...(work.totalPage ? [['Total Halaman', String(work.totalPage)] as [string, string]] : []),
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
        // Pendukung tidak terlalu penting: nama teks biasa (v1.7.8).
        href: isCharacterClickable(item) ? `/characters/${item.id}` : null,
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
      label: 'Peristiwa',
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
            label: 'Catatan',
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

  // Rating + Terkait berdampingan dua kolom (v1.8.8): Rating di kiri,
  // Terkait di kanan. Di build publik renderRatingsSection tidak ada —
  // Terkait tampil full-width seperti sebelumnya. renderRatingsSection
  // dipanggil sekali di sini supaya tidak dirender dua kali; rating
  // progress TIDAK lagi ditampilkan di kartu Pribadi (rating personal
  // sudah ada di seksi Rating).
  const ratingsSection = renderRatingsSection?.(work.id, editMode) ?? null;
  const terkaitSection = (
    <div className="min-w-0">
      <h2 className="mb-3 text-lg font-semibold">Terkait</h2>
      {relatedGroups.every((group) => group.items.length === 0) ? (
        <p className="text-sm text-[rgb(var(--color-text-muted))]">
          {IS_PUBLIC_BUILD
            ? 'Belum ada karakter, wiki, event, lokasi, atau organisasi yang terkait dengan karya ini.'
            : 'Belum ada karakter, wiki, event, teori, note, diskusi, lokasi, atau organisasi yang terkait dengan karya ini.'}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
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
                      {item.href ? (
                        <Link to={item.href} className="text-accent hover:underline">
                          {item.label}
                        </Link>
                      ) : (
                        <span>{item.label}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl">
      <PageHeader
        title={work.title}
        description={work.originalTitle ? `Judul asli: ${work.originalTitle}` : undefined}
        actions={
          <>
            <BackButton fallbackTo="/library" />
            {!IS_PUBLIC_BUILD && (
              <>
                <Link to={`/updates?work=${work.id}`}>
                  <Button variant="ghost">
                    <BellRing className="h-4 w-4" /> Pantau
                  </Button>
                </Link>
                {!editMode ? (
                  <Button variant="ghost" onClick={() => setEditMode(true)}>
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                ) : (
                  <>
                    <Link to={`/library/${work.id}/edit`}>
                      <Button variant="ghost">
                        <Pencil className="h-4 w-4" /> Edit data
                      </Button>
                    </Link>
                    <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                      <Trash2 className="h-4 w-4" /> Hapus
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditMode(false);
                        setConfirmingDelete(false);
                        setConfirmingRemoveCover(false);
                      }}
                    >
                      Selesai
                    </Button>
                  </>
                )}
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && confirmingDelete && (
        <Card className="mb-6 border-red-600">
          <p className="font-medium">Hapus karya ini?</p>
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            “{work.title}” akan dihapus permanen dan tidak bisa dikembalikan.
          </p>
          {deleteImpactQuery.isPending ? (
            <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
              Memuat dampak penghapusan…
            </p>
          ) : deleteImpactQuery.isError ? (
            <p className="mt-2 text-sm text-amber-700">
              Dampak penghapusan tidak bisa dimuat — hapus tetap jalan, efek di bawah belum
              tentu lengkap.
            </p>
          ) : deleteImpact ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[rgb(var(--color-text-muted))]">
              {deleteImpact.characterCount > 0 ? (
                <li>
                  {deleteImpact.characterCount} karakter akan menjadi tanpa karya (tetap ada di
                  library, tanpa karya asal).
                </li>
              ) : null}
              {deleteImpact.hasCover ? <li>Cover karya ikut terhapus dari storage.</li> : null}
              {deleteImpact.attachmentCount > 0 ? (
                <li>
                  {deleteImpact.attachmentCount} lampiran karya (baris + file) ikut terhapus.
                </li>
              ) : null}
              {deleteImpact.characterCount === 0 &&
              !deleteImpact.hasCover &&
              deleteImpact.attachmentCount === 0 ? (
                <li>Tidak ada karakter, cover, atau lampiran yang ikut terhapus.</li>
              ) : null}
            </ul>
          ) : null}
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
          Ringkasan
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
          <div className={WORK_DETAIL_CONTENT_GRID_CLASS}>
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
              {!IS_PUBLIC_BUILD && editMode && (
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
                <p className="mt-4 whitespace-pre-line break-words leading-relaxed">
                  {work.description}
                </p>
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
                    <span className="min-w-0 break-words text-sm font-medium">{value}</span>
                  </div>
                ))}
              </div>

              {work.genres && work.genres.length > 0 && (
                <div className="mt-6">
                  <h2 className="mb-2 text-sm font-semibold">Genre</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {work.genres.map((genre) => (
                      <Badge key={genre}>{formatLabel(genre)}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {work.tags && work.tags.length > 0 && (
                <div className="mt-6">
                  <h2 className="mb-2 text-sm font-semibold">Tag</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {work.tags.map((tag) => (
                      <Badge key={tag}>{formatLabel(tag)}</Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mode publik: kartu Progress + Personal adalah data pribadi. */}
          {!IS_PUBLIC_BUILD && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <ProgressPanel
                key={`${progress?.id ?? 'none'}-${progress?.updatedAt ?? ''}`}
                work={work}
                progress={progress}
                isPending={progressQuery.isPending}
                history={historyQuery.data?.items ?? []}
              />

              <Card>
                <h2 className="mb-3 text-base font-semibold">Pribadi</h2>
                <p className="text-sm">
                  Rating karya:{' '}
                  <span className="font-medium">
                    {work.rating !== undefined && work.rating !== null
                      ? `${work.rating}/100`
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

          {/* Rating multi-sumber (privat) + Terkait — dua kolom di layar
              lebar (v1.8.8); di build publik hanya Terkait full-width. */}
          {ratingsSection !== null ? (
            <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
              {ratingsSection}
              {terkaitSection}
            </div>
          ) : (
            <div className="mt-6">{terkaitSection}</div>
          )}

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
              <>
                {/* Pemeran utama/penting: kartu foto kecil, grid rapat
                    (v1.7.8 — sebelumnya foto raksasa 4 kolom). */}
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                  {castItems.filter(isCastClickable).map((member) => {
                    const photoSrc = resolvePortraitSrc(member.profilePath);
                    return (
                      <Card key={`${member.personId}-${member.characterName}`} className="p-2">
                        <Link to={`/persons/${member.personId}`}>
                          {photoSrc ? (
                            <img
                              src={photoSrc}
                              alt={member.name}
                              loading="lazy"
                              decoding="async"
                              className="aspect-[3/4] w-full rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                            />
                          ) : (
                            <div className="flex aspect-[3/4] w-full items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-2xl font-bold text-[rgb(var(--color-text-muted))]">
                              {member.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </Link>
                        <p className="mt-1.5 break-words text-xs font-medium leading-tight">
                          <Link
                            to={`/persons/${member.personId}`}
                            className="text-accent hover:underline"
                          >
                            {member.name}
                          </Link>
                        </p>
                        <p className="break-words text-xs leading-tight text-[rgb(var(--color-text-muted))]">
                          sebagai {member.characterName} ·{' '}
                          {CAST_ROLE_LABEL[member.role] ?? formatCharacterRoleLabel(member.role)}
                        </p>
                        {editMode && renderCastRowActions?.(work.id, member)}
                      </Card>
                    );
                  })}
                </div>
                {/* Pendukung tidak terlalu penting: baris nama polos,
                    tidak bisa diklik, tanpa kartu foto. */}
                {castItems.some((member) => !isCastClickable(member)) && (
                  <ul className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                    {castItems
                      .filter((member) => !isCastClickable(member))
                      .map((member) => (
                        <li key={`${member.personId}-${member.characterName}`} className="text-sm">
                          <span className="font-medium">{member.name}</span>{' '}
                          <span className="text-[rgb(var(--color-text-muted))]">
                            sebagai {member.characterName} ·{' '}
                            {CAST_ROLE_LABEL[member.role] ?? formatCharacterRoleLabel(member.role)}
                          </span>
                          {editMode && renderCastRowActions?.(work.id, member)}
                        </li>
                      ))}
                  </ul>
                )}
              </>
            )}
            {editMode && renderCastAdmin?.(work.id)}
          </div>

          {/* Link baca (v1.7.6) — privat, disuntik router privat lewat
              prop. Rating sudah dipindah ke atas, sejajar Terkait
              (v1.8.8). */}
          {renderLinksSection?.(work.id, editMode)}

          {!IS_PUBLIC_BUILD && (
            <div className="mt-6">
              <AttachmentsSection entityType="work" entityId={work.id} editable={editMode} />
            </div>
          )}
        </>
      ) : (
        <WorkWikiTab work={work} wikiPage={relatedWikiQuery.data?.items[0] ?? null} />
      )}
    </div>
  );
}
