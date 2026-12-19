import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Globe, Pencil, Trash2 } from 'lucide-react';
import {
  deleteUniverse,
  getUniverse,
  importanceLabel,
  linkedWorkTitle,
  listEvents,
  listLocations,
  listOrganizations,
  useWorkOptions,
} from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

export default function UniverseDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: universe,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['universe', id],
    queryFn: () => getUniverse(id ?? ''),
    enabled: Boolean(id),
  });

  // Detail API meng-embed locations/organizations/events tapi hanya
  // { id, name } (tanpa deskripsi) — jadi selalu ambil juga lewat endpoint
  // list agar deskripsi tampil, dan utamakan data list itu.
  const locationsQuery = useQuery({
    queryKey: ['locations', 'universe', id],
    queryFn: () => listLocations({ universeId: id ?? '', limit: 100 }),
    enabled: Boolean(id),
  });
  const organizationsQuery = useQuery({
    queryKey: ['organizations', 'universe', id],
    queryFn: () => listOrganizations({ universeId: id ?? '', limit: 100 }),
    enabled: Boolean(id),
  });
  const eventsQuery = useQuery({
    queryKey: ['events', 'universe', id],
    queryFn: () => listEvents({ universeId: id ?? '', limit: 100 }),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteUniverse(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['universes'] });
      navigate('/universes');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !universe) {
    return (
      <EmptyState
        icon={<Globe className="h-8 w-8" />}
        title="Semesta tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/universes">
            <Button>Kembali ke Semesta</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(universe, works);
  // Utamakan data list (lengkap dengan deskripsi); embed detail hanya fallback.
  const locations = locationsQuery.data?.items ?? universe.locations ?? [];
  const organizations = organizationsQuery.data?.items ?? universe.organizations ?? [];
  const events = [...(eventsQuery.data?.items ?? universe.events ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={universe.name}
        description={workTitle ? `Terkait: ${workTitle}` : undefined}
        actions={
          <>
            <BackButton fallbackTo="/universes" />
            {!IS_PUBLIC_BUILD && (
              <>
                {!editMode ? (
                  <Button variant="ghost" onClick={() => setEditMode(true)}>
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                ) : (
                  <>
                    <Link to={`/universes/${universe.id}/edit`}>
                      <Button variant="ghost">
                        <Pencil className="h-4 w-4" /> Edit data
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditMode(false);
                        setConfirmingDelete(false);
                      }}
                    >
                      Selesai
                    </Button>
                  </>
                )}
                {editMode && (confirmingDelete ? (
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
                ))}
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus semesta. Coba lagi.</p>
      ) : null}

      {workTitle && universe.workId ? (
        <div className="mb-4">
          <Link to={`/library/${universe.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        </div>
      ) : null}

      <Card className="mb-4">
        <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">
          {universe.description || 'Belum ada deskripsi.'}
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold">Lokasi ({locations.length})</h2>
          {locations.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada lokasi tercatat.
            </p>
          ) : (
            <ul className="space-y-3">
              {locations.map((location) => (
                <li key={location.id} className="text-sm">
                  <Link
                    to={`/locations/${location.id}`}
                    className="font-medium text-accent underline underline-offset-2"
                  >
                    {location.name}
                  </Link>
                  <p className="text-[rgb(var(--color-text-muted))]">
                    {location.description || '—'}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <h2 className="mb-3 mt-6 text-base font-semibold">Organisasi ({organizations.length})</h2>
          {organizations.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada organisasi tercatat.
            </p>
          ) : (
            <ul className="space-y-3">
              {organizations.map((organization) => (
                <li key={organization.id} className="text-sm">
                  <Link
                    to={`/organizations/${organization.id}`}
                    className="font-medium text-accent underline underline-offset-2"
                  >
                    {organization.name}
                  </Link>
                  <p className="text-[rgb(var(--color-text-muted))]">
                    {organization.description || '—'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold">Peristiwa ({events.length})</h2>
          {events.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada peristiwa tercatat. Lihat{' '}
              <Link to="/timeline" className="text-accent underline underline-offset-2">
                Linimasa
              </Link>{' '}
              untuk kronologi lengkap.
            </p>
          ) : (
            <ul className="space-y-3">
              {events.map((event) => (
                <li key={event.id} className="text-sm">
                  <p className="font-medium">{event.title}</p>
                  <p className="text-[rgb(var(--color-text-muted))]">
                    {event.dateText ?? `Urutan #${event.sortOrder}`} ·{' '}
                    {importanceLabel(event.importance)}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[rgb(var(--color-text-muted))]">
                    {event.description}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
