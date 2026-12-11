import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin } from 'lucide-react';
import { getLocation, linkedWorkTitle, listLocations, useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

export default function LocationDetail() {
  const { id } = useParams<{ id: string }>();

  const {
    data: location,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['location', id],
    queryFn: () => getLocation(id ?? ''),
    enabled: Boolean(id),
  });

  // Induk (bila ada) + anak-anak lokasi ini.
  const parentQuery = useQuery({
    queryKey: ['location', location?.parentId],
    queryFn: () => getLocation(location?.parentId ?? ''),
    enabled: Boolean(location?.parentId),
    retry: false,
  });
  const childrenQuery = useQuery({
    queryKey: ['locations', 'children', id],
    queryFn: () => listLocations({ parentId: id ?? '', limit: 100 }),
    enabled: Boolean(id),
    retry: false,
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

  if (isError || !location) {
    return (
      <EmptyState
        icon={<MapPin className="h-8 w-8" />}
        title="Lokasi tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/locations">
            <Button>Kembali ke Lokasi</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = location.workTitle ?? linkedWorkTitle(location, works);
  const children = childrenQuery.data?.items ?? [];
  const parent = parentQuery.data;

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={location.name}
        actions={
          <Link to="/locations">
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" /> Semua Lokasi
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {workTitle && location.workId ? (
          <Link to={`/library/${location.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {location.universeId ? (
          <Link to={`/universes/${location.universeId}`}>
            <Badge>{location.universeName || 'Semesta'}</Badge>
          </Link>
        ) : null}
        {parent ? (
          <Link to={`/locations/${parent.id}`}>
            <Badge>Bagian dari: {parent.name}</Badge>
          </Link>
        ) : null}
      </div>

      <Card className="mb-4">
        <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">
          {location.description || 'Belum ada deskripsi.'}
        </p>
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold">Lokasi di dalamnya</h2>
        {children.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Tidak ada sub-lokasi tercatat di dalam lokasi ini.
          </p>
        ) : (
          <ul className="space-y-3">
            {children.map((child) => (
              <li key={child.id} className="text-sm">
                <Link
                  to={`/locations/${child.id}`}
                  className="font-medium text-accent underline underline-offset-2"
                >
                  {child.name}
                </Link>
                {child.description ? (
                  <p className="mt-1 break-words text-[rgb(var(--color-text-muted))]">{child.description}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
