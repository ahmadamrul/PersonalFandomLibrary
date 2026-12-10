import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { GitBranch, Pencil, Trash2, Users } from 'lucide-react';
import AttachmentsSection from '../components/AttachmentsSection';
import {
  appearanceWorkTitle,
  deleteCharacter,
  getCharacter,
  linkedWorkTitle,
  relationshipTarget,
  removeCharacterPortrait,
  setCharacterPortraitFromUrl,
  uploadCharacterPortrait,
  useWorkOptions,
} from '../lib/knowledge';
import { resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

function formatLabel(value: string): string {
  return value.replaceAll('_', ' ');
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function CharacterDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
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
            <Button>Kembali ke Characters</Button>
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
  // resolvePortraitSrc, bukan dipakai mentah sebagai src (sebelumnya
  // foto yang sudah tersimpan tidak akan tampil).
  const portraitSrc = resolvePortraitSrc(character.portraitPath);
  const portraitBusy = portraitUrlMutation.isPending || portraitFileMutation.isPending;

  return (
    <div>
      <PageHeader
        title={character.name}
        description={character.altNames?.join(' · ') || undefined}
        actions={
          <>
            <Link to={`/graph?character=${character.id}`}>
              <Button variant="ghost">
                <GitBranch className="h-4 w-4" /> Lihat di Graph
              </Button>
            </Link>
            {/* Mode publik: tidak ada tombol Edit/Hapus. */}
            {!IS_PUBLIC_BUILD && (
              <>
                <Link to={`/characters/${character.id}/edit`}>
                  <Button variant="ghost">
                    <Pencil className="h-4 w-4" /> Edit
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
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus karakter. Coba lagi.</p>
      ) : null}

      <div className="mb-6 flex flex-wrap items-start gap-4">
        <div className="flex flex-col items-center gap-2">
          {portraitSrc ? (
            <img
              src={portraitSrc}
              alt={`Potret ${character.name}`}
              className="h-24 w-24 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-full bg-muted text-3xl font-bold text-[rgb(var(--color-text-muted))]">
              {initials(character.name)}
            </div>
          )}
          {/* Mode publik: foto karakter tidak bisa diganti/dihapus. */}
          {!IS_PUBLIC_BUILD && (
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
                <div className="w-64 rounded-lg border border-[rgb(var(--color-border))] bg-surface p-3">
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
          <p className="text-sm leading-relaxed">
            {character.description || 'Belum ada deskripsi.'}
          </p>
          {character.firstAppearance ? (
            <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
              Pertama muncul: {character.firstAppearance}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold">Kepribadian</h2>
          <p className="text-sm leading-relaxed">
            {character.personality || 'Belum ada catatan kepribadian.'}
          </p>
          <h2 className="mb-3 mt-6 text-base font-semibold">Abilities</h2>
          {character.abilities && character.abilities.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {character.abilities.map((ability) => (
                <Badge key={ability}>{ability}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada abilities tercatat.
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
          <h2 className="mb-3 text-base font-semibold">Relationships</h2>
          {relationships.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada relasi tercatat.
            </p>
          ) : (
            <ul className="space-y-3">
              {relationships.map((rel) => {
                const target = relationshipTarget(rel, character.id);
                return (
                  <li key={rel.id} className="text-sm">
                    <Badge className="mr-2 capitalize">{formatLabel(rel.type)}</Badge>
                    {target ? (
                      <Link
                        to={`/characters/${target.id}`}
                        className="font-medium text-accent underline underline-offset-2"
                      >
                        {target.title}
                      </Link>
                    ) : (
                      <span className="font-medium">Karakter tidak diketahui</span>
                    )}
                    {rel.description ? (
                      <p className="mt-1 text-[rgb(var(--color-text-muted))]">{rel.description}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <h2 className="mb-3 mt-6 text-base font-semibold">Appearances</h2>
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
                      · {appearance.role}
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

      {/* Mode publik: lampiran (upload/hapus file) tidak ditampilkan. */}
      {!IS_PUBLIC_BUILD && (
        <div className="mt-4">
          <AttachmentsSection entityType="character" entityId={character.id} />
        </div>
      )}
    </div>
  );
}
