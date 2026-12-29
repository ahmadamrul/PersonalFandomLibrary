import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { GitBranch, Pencil, Trash2, Users } from 'lucide-react';
import AttachmentsSection from '../components/AttachmentsSection';
import FavoriteHeart from '../components/FavoriteHeart';
import Gallery from '../components/Gallery';
import type { GalleryEntityType, GalleryImage } from '../lib/gallery';
import {
  appearanceWorkTitle,
  deleteCharacter,
  getCharacter,
  getCharacterDeleteImpact,
  linkedWorkTitle,
  relationshipTarget,
  removeCharacterPortrait,
  setCharacterFavorite,
  setCharacterPortraitFromUrl,
  uploadCharacterPortrait,
  useWorkOptions,
  type CharacterRelationship,
} from '../lib/knowledge';
import { relationshipGroup, relationshipLabelId } from '../lib/relationships';
import { resolveCharacterImage, resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { applyCharacterFavoriteOptimistic, invalidateCharacterFavorite } from '../lib/favorites';
import {
  formatCharacterRoleLabel,
  formatCharacterStatusLabel,
  formatRelationshipTypeLabel,
} from '../lib/labels';

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function CharacterDetail({
  renderRelationshipAdmin,
  renderGalleryAdmin,
}: {
  /** Panel privat kelola relasi berlabel (v1.7.8), hanya router privat. */
  renderRelationshipAdmin?: (
    characterId: string,
    relationships: CharacterRelationship[],
  ) => ReactNode;
  /** Kontrol unggah/hapus galeri (v1.8.0), hanya router privat. */
  renderGalleryAdmin?: (props: {
    entityType: GalleryEntityType;
    entityId: string;
    editMode: boolean;
  }) => ReactNode;
} = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): normal = baca saja; ubah/hapus/ganti foto
  // hanya setelah klik Edit.
  const [editMode, setEditMode] = useState(false);
  // Ganti Foto (v1.7.3) — panel tempel URL + upload file, pola Ganti Cover.
  const [portraitPanelOpen, setPortraitPanelOpen] = useState(false);
  const [portraitUrl, setPortraitUrl] = useState('');
  const [portraitError, setPortraitError] = useState<string | null>(null);
  const [portraitSuccess, setPortraitSuccess] = useState<string | null>(null);
  const [confirmingRemovePortrait, setConfirmingRemovePortrait] = useState(false);
  const portraitFileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    data: character,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['character', id],
    queryFn: () => getCharacter(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteCharacter(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['characters'] });
      navigate('/characters');
    },
  });

  // Dampak hapus (P1-6): diambil hanya saat konfirmasi hapus dibuka,
  // supaya angka di dialog adalah hitungan server saat itu.
  const deleteImpactQuery = useQuery({
    queryKey: ['character', id, 'delete-impact'],
    queryFn: () => getCharacterDeleteImpact(id ?? ''),
    enabled: confirmingDelete && Boolean(id) && !IS_PUBLIC_BUILD,
    retry: false,
  });
  const deleteImpact = deleteImpactQuery.data;

  // Toggle favorit (v1.8.4): sekali klik, tanpa mode Edit — seperti
  // tombol +1 progress. Privat saja.
  // v1.8.9: update cache optimistis dulu (detail + semua list karakter)
  // supaya status langsung benar di mana-mana — termasuk saat BACK ke
  // daftar sebelum refetch selesai. Gagal PATCH = rollback + refetch
  // kebenaran server.
  const favoriteMutation = useMutation({
    mutationFn: (favorite: boolean) => setCharacterFavorite(id ?? '', favorite),
    onMutate: (favorite) => ({
      rollback: applyCharacterFavoriteOptimistic(queryClient, id ?? '', favorite),
    }),
    onError: (_error, _favorite, context) => {
      context?.rollback();
    },
    onSettled: () => {
      invalidateCharacterFavorite(queryClient, id ?? '');
    },
  });

  const invalidatePortrait = () => {
    void queryClient.invalidateQueries({ queryKey: ['character', id] });
    void queryClient.invalidateQueries({ queryKey: ['characters'] });
  };

  const portraitUrlMutation = useMutation({
    mutationFn: (url: string) => setCharacterPortraitFromUrl(id ?? '', url),
    onSuccess: () => {
      setPortraitError(null);
      setPortraitSuccess('Foto karakter berhasil dipasang.');
      setPortraitUrl('');
      invalidatePortrait();
    },
    onError: (mutationError) => {
      setPortraitSuccess(null);
      setPortraitError(
        mutationError instanceof Error ? mutationError.message : 'Gagal memasang foto.',
      );
    },
  });

  const portraitFileMutation = useMutation({
    mutationFn: (file: File) => uploadCharacterPortrait(id ?? '', file),
    onSuccess: () => {
      setPortraitError(null);
      setPortraitSuccess('Foto karakter berhasil dipasang.');
      invalidatePortrait();
    },
    onError: (mutationError) => {
      setPortraitSuccess(null);
      setPortraitError(
        mutationError instanceof Error ? mutationError.message : 'Gagal mengunggah foto.',
      );
    },
  });

  const removePortraitMutation = useMutation({
    mutationFn: () => removeCharacterPortrait(id ?? ''),
    onSuccess: () => {
      setConfirmingRemovePortrait(false);
      setPortraitError(null);
      setPortraitSuccess('Foto karakter dihapus.');
      invalidatePortrait();
    },
    onError: (mutationError) => {
      setPortraitSuccess(null);
      setPortraitError(
        mutationError instanceof Error ? mutationError.message : 'Gagal menghapus foto.',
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

  if (isError || !character) {
    return (
      <EmptyState
        icon={<Users className="h-8 w-8" />}
        title="Karakter tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/characters">
            <Button>Kembali ke Karakter</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(character, works);
  const relationships = character.relationships ?? [];
  const appearances = character.appearances ?? [];
  // v1.7.3: portraitPath di DB tersimpan relatif ("portraits/<file>")
  // dan disajikan lewat GET /api/portraits/:file — harus lewat
  // resolve, bukan dipakai mentah sebagai src (sebelumnya foto yang
  // sudah tersimpan tidak akan tampil). v1.8.18: foto utama memakai
  // still pertama galeri bila ada, fallback portrait aktor — logika
  // yang sama dengan kartu tab Wiki (resolveCharacterImage).
  const portraitSrc = resolveCharacterImage(character);
  const portraitBusy = portraitUrlMutation.isPending || portraitFileMutation.isPending;
  const infobox: [string, string][] = [
    ...(character.gender ? [['Jenis kelamin', character.gender] as [string, string]] : []),
    ...(character.birthDateText
      ? [['Tanggal lahir', character.birthDateText] as [string, string]]
      : []),
    ...(character.ageText ? [['Umur', character.ageText] as [string, string]] : []),
    ...(character.status
      ? [['Status', formatCharacterStatusLabel(character.status)] as [string, string]]
      : []),
    ...(character.species ? [['Ras', character.species] as [string, string]] : []),
    ...(character.occupationTitle
      ? [['Pekerjaan/Gelar', character.occupationTitle] as [string, string]]
      : []),
    ...(character.affiliations && character.affiliations.length > 0
      ? [['Afiliasi', character.affiliations.join(', ')] as [string, string]]
      : []),
    ...(character.abilities && character.abilities.length > 0
      ? [['Kemampuan', character.abilities.join(', ')] as [string, string]]
      : []),
    ...(character.firstAppearance
      ? [['Pertama muncul', character.firstAppearance] as [string, string]]
      : []),
  ];
  const relationshipGroups: { label: string; items: CharacterRelationship[] }[] = [
    {
      label: 'Pasangan',
      items: relationships.filter(
        (rel) => relationshipGroup(rel.type, rel.displayLabel ?? rel.label) === 'partner',
      ),
    },
    {
      label: 'Keluarga',
      items: relationships.filter(
        (rel) => relationshipGroup(rel.type, rel.displayLabel ?? rel.label) === 'family',
      ),
    },
    {
      label: 'Lainnya',
      items: relationships.filter(
        (rel) => relationshipGroup(rel.type, rel.displayLabel ?? rel.label) === 'other',
      ),
    },
  ].filter((group) => group.items.length > 0);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={character.name}
        description={character.altNames?.join(' · ') || undefined}
        actions={
          <>
            <BackButton fallbackTo="/characters" />
            <Link to={`/graph?character=${character.id}`}>
              <Button variant="ghost">
                <GitBranch className="h-4 w-4" /> Lihat Grafik
              </Button>
            </Link>
            {/* Mode publik: tidak ada tombol Edit/Hapus. */}
            {!IS_PUBLIC_BUILD && !editMode && (
              <Button variant="ghost" onClick={() => setEditMode(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            )}
            {!IS_PUBLIC_BUILD && editMode && (
              <>
                <Link to={`/characters/${character.id}/edit`}>
                  <Button variant="ghost">
                    <Pencil className="h-4 w-4" /> Edit data
                  </Button>
                </Link>
                {confirmingDelete ? (
                  <>
                    <Button
                      variant="danger"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate()}
                    >
                      Ya, hapus
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
                      Batal
                    </Button>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                    <Trash2 className="h-4 w-4" /> Hapus
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditMode(false);
                    setConfirmingDelete(false);
                    setPortraitPanelOpen(false);
                  }}
                >
                  Selesai
                </Button>
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus karakter. Coba lagi.</p>
      ) : null}

      {!IS_PUBLIC_BUILD && confirmingDelete && (
        <Card className="mb-6 border-red-600">
          <p className="font-medium">Hapus karakter ini?</p>
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            “{character.name}” akan dihapus permanen dan tidak bisa dikembalikan.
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
              {deleteImpact.hasPortrait ? (
                <li>Foto portrait ikut terhapus dari storage.</li>
              ) : null}
              {deleteImpact.galleryImageCount > 0 ? (
                <li>
                  {deleteImpact.galleryImageCount} foto galeri (baris + file) ikut terhapus.
                </li>
              ) : null}
              {deleteImpact.attachmentCount > 0 ? (
                <li>
                  {deleteImpact.attachmentCount} lampiran (baris + file) ikut terhapus.
                </li>
              ) : null}
              {deleteImpact.relationshipCount > 0 ? (
                <li>{deleteImpact.relationshipCount} relasi ikut terhapus.</li>
              ) : null}
              {deleteImpact.appearanceCount > 0 ? (
                <li>{deleteImpact.appearanceCount} kemunculan ikut terhapus.</li>
              ) : null}
              {!deleteImpact.hasPortrait &&
              deleteImpact.galleryImageCount === 0 &&
              deleteImpact.attachmentCount === 0 &&
              deleteImpact.relationshipCount === 0 &&
              deleteImpact.appearanceCount === 0 ? (
                <li>Tidak ada foto, lampiran, relasi, atau kemunculan yang ikut terhapus.</li>
              ) : null}
            </ul>
          ) : null}
        </Card>
      )}

      <div className="mb-6 flex flex-wrap items-start gap-5">
        <div className="flex w-36 shrink-0 flex-col items-center gap-2 sm:w-40">
          <div className="relative w-full">
            {portraitSrc ? (
              <img
                src={portraitSrc}
                alt={`Potret ${character.name}`}
                className="aspect-[3/4] w-full rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
              />
            ) : (
              <div className="flex aspect-[3/4] w-full items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-4xl font-bold text-[rgb(var(--color-text-muted))]">
                {initials(character.name)}
              </div>
            )}
            {/* Favorit (v1.8.4, diperjelas v1.8.5): tombol hati BESAR
                menempel di pojok foto utama — kelihatan langsung tanpa
                mode Edit dan tanpa buka menu. Sekali klik untuk
                favorit/batalkan; hati merah terisi = favorit, hati
                abu-abu kosong = bukan. Privat saja; tetap memakai
                mutation + state favorit yang sama (satu sumber state). */}
            {!IS_PUBLIC_BUILD && (
              <button
                type="button"
                aria-label={
                  character.isFavorite === 1
                    ? `Hapus ${character.name} dari favorit`
                    : `Tandai ${character.name} sebagai favorit`
                }
                aria-pressed={character.isFavorite === 1}
                title={
                  character.isFavorite === 1
                    ? 'Favorit — klik untuk batalkan'
                    : 'Tandai sebagai favorit'
                }
                disabled={favoriteMutation.isPending}
                onClick={() => favoriteMutation.mutate(character.isFavorite !== 1)}
                className="absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full border border-[rgb(var(--color-border))] bg-white text-gray-400 shadow-lg transition hover:scale-105 disabled:opacity-50"
              >
                <FavoriteHeart filled={character.isFavorite === 1} className="h-6 w-6" />
              </button>
            )}
          </div>
          {!IS_PUBLIC_BUILD && character.isFavorite === 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              <FavoriteHeart filled className="h-3 w-3" />
              Favorit
            </span>
          )}
          {/* Mode publik: foto karakter tidak bisa diganti/dihapus. */}
          {!IS_PUBLIC_BUILD && editMode && (
            <>
              <Button
                variant="ghost"
                className="w-full px-2 py-1 text-xs"
                disabled={portraitBusy}
                onClick={() => setPortraitPanelOpen((open) => !open)}
              >
                {portraitBusy ? 'Memasang…' : 'Ganti Foto'}
              </Button>
              {portraitPanelOpen ? (
                <div className="w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-[rgb(var(--color-border))] bg-surface p-3">
                  <input
                    type="url"
                    value={portraitUrl}
                    onChange={(event) => setPortraitUrl(event.target.value)}
                    placeholder="Tempel URL gambar…"
                    aria-label="URL foto karakter"
                    className="w-full rounded-md border border-[rgb(var(--color-border))] bg-[rgb(var(--color-surface))] px-2 py-1.5 text-sm"
                  />
                  <Button
                    className="mt-2 w-full"
                    disabled={portraitBusy || portraitUrl.trim() === ''}
                    onClick={() => {
                      const url = portraitUrl.trim();
                      if (url === '') {
                        setPortraitError('Tempel URL gambar dulu.');
                        return;
                      }
                      portraitUrlMutation.mutate(url);
                    }}
                  >
                    Pasang Foto
                  </Button>
                  <input
                    ref={portraitFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    aria-label="Pilih file foto"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        portraitFileMutation.mutate(file);
                      }
                      // Reset supaya file yang sama bisa dipilih lagi.
                      event.target.value = '';
                    }}
                  />
                  <Button
                    variant="ghost"
                    className="mt-2 w-full"
                    disabled={portraitBusy}
                    onClick={() => portraitFileInputRef.current?.click()}
                  >
                    Pilih file…
                  </Button>
                  {character.portraitPath ? (
                    confirmingRemovePortrait ? (
                      <div className="mt-2 flex gap-2">
                        <Button
                          variant="danger"
                          className="flex-1"
                          disabled={removePortraitMutation.isPending}
                          onClick={() => removePortraitMutation.mutate()}
                        >
                          Ya, hapus foto
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirmingRemovePortrait(false)}>
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        className="mt-2 w-full"
                        onClick={() => setConfirmingRemovePortrait(true)}
                      >
                        Hapus Foto
                      </Button>
                    )
                  ) : null}
                  {portraitError && <p className="mt-2 text-sm text-red-600">{portraitError}</p>}
                  {portraitSuccess && (
                    <p className="mt-2 text-sm text-green-700">{portraitSuccess}</p>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {workTitle && character.workId ? (
            <div className="mb-2">
              <Link to={`/library/${character.workId}`}>
                <Badge>{workTitle}</Badge>
              </Link>
            </div>
          ) : null}
          <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">
            {character.description || 'Belum ada deskripsi.'}
          </p>
          {infobox.length > 0 && (
            <Card className="mt-3">
              <dl className="space-y-1.5 text-sm">
                {infobox.map(([label, value]) => (
                  <div key={label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                    <dt className="shrink-0 font-medium text-[rgb(var(--color-text-muted))] sm:w-36">
                      {label}
                    </dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold">Kepribadian</h2>
          <p className="whitespace-pre-line break-words text-sm leading-relaxed">
            {character.personality || 'Belum ada catatan kepribadian.'}
          </p>
          <h2 className="mb-3 mt-6 text-base font-semibold">Kemampuan</h2>
          {character.abilities && character.abilities.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {character.abilities.map((ability) => (
                <Badge key={ability}>{ability}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada kemampuan tercatat.
            </p>
          )}
          <h2 className="mb-3 mt-6 text-base font-semibold">Afiliasi</h2>
          {character.affiliations && character.affiliations.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {character.affiliations.map((affiliation) => (
                <Badge key={affiliation}>{affiliation}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada afiliasi tercatat.
            </p>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold">Relasi</h2>
          {relationships.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada relasi tercatat.
            </p>
          ) : (
            relationshipGroups.map((group) => (
              <div key={group.label} className="mb-4 last:mb-0">
                <h3 className="mb-2 text-sm font-semibold text-[rgb(var(--color-text-muted))]">
                  {group.label}
                </h3>
                <ul className="space-y-3">
                  {group.items.map((rel) => {
                    const target = relationshipTarget(rel, character.id);
                    const labelText =
                      rel.displayLabelId ??
                      relationshipLabelId(rel.displayLabel ?? rel.label) ??
                      formatRelationshipTypeLabel(rel.type);
                    const targetPortrait = resolvePortraitSrc(target?.portraitPath);
                    return (
                      <li key={rel.id} className="flex items-start gap-3 text-sm">
                        {targetPortrait ? (
                          <img
                            src={targetPortrait}
                            alt={`Potret ${target?.title ?? ''}`}
                            className="aspect-[3/4] w-11 shrink-0 rounded-lg border border-[rgb(var(--color-border))] object-cover object-top"
                          />
                        ) : (
                          <span className="flex aspect-[3/4] w-11 shrink-0 items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-sm font-bold text-[rgb(var(--color-text-muted))]">
                            {initials(target?.title ?? '?')}
                          </span>
                        )}
                        <div className="min-w-0 break-words">
                          <Badge className="mr-2">{labelText}</Badge>
                          {target && target.detailImportant !== false ? (
                            <Link
                              to={`/characters/${target.id}`}
                              className="font-medium text-accent underline underline-offset-2"
                            >
                              {target.title}
                            </Link>
                          ) : (
                            <span className="font-medium">
                              {target ? target.title : 'Karakter tidak diketahui'}
                            </span>
                          )}
                          {rel.description ? (
                            <p className="mt-1 whitespace-pre-line text-[rgb(var(--color-text-muted))]">
                              {rel.description}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
          {editMode && renderRelationshipAdmin?.(character.id, relationships)}

          <h2 className="mb-3 mt-6 text-base font-semibold">Kemunculan</h2>
          {appearances.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada kemunculan tercatat.
            </p>
          ) : (
            <ul className="space-y-2">
              {appearances.map((appearance) => (
                <li key={appearance.id} className="text-sm">
                  <Link
                    to={`/library/${appearance.workId}`}
                    className="font-medium text-accent underline underline-offset-2"
                  >
                    {appearanceWorkTitle(appearance)}
                  </Link>
                  {appearance.role ? (
                    <span className="text-[rgb(var(--color-text-muted))]">
                      {' '}
                      · {formatCharacterRoleLabel(appearance.role)}
                    </span>
                  ) : null}
                  {appearance.firstAppearance ? (
                    <span className="text-[rgb(var(--color-text-muted))]">
                      {' '}
                      · {appearance.firstAppearance}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Galeri foto karakter ala Fandom (v1.8.0): portrait utama +
          foto galeri (v1.8.8, dari endpoint detail — stills/art
          resmi) + foto lampiran; unggah/hapus hanya mode Edit
          (admin privat). v1.8.18: foto utama galeri ikut still
          pertama seperti foto besar di atas — Gallery mendedup by
          src, jadi still pertama tidak tampil dua kali. */}
      <div className="mt-4">
        <Gallery
          entityType="character"
          entityId={character.id}
          primaryImage={{
            path: character.firstGalleryImagePath ?? character.portraitPath,
            caption: character.name,
          }}
          extraImages={(character.gallery ?? [])
            .map((image): GalleryImage | null => {
              const src = resolvePortraitSrc(image.imagePath);
              if (!src) return null;
              return {
                id: `gallery-${image.id}`,
                kind: 'character',
                caption: image.caption ?? character.name,
                subcaption: null,
                src,
                href: null,
                attachmentId: null,
              };
            })
            .filter((image): image is GalleryImage => image !== null)}
          editMode={editMode}
          renderAdmin={renderGalleryAdmin}
        />
      </div>

      {/* Mode publik: lampiran (upload/hapus file) tidak ditampilkan. */}
      {!IS_PUBLIC_BUILD && (
        <div className="mt-4">
          <AttachmentsSection entityType="character" entityId={character.id} editable={editMode} />
        </div>
      )}
    </div>
  );
}
