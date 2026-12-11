import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2 } from 'lucide-react';
import {
  getOrganization,
  linkedWorkTitle,
  listOrganizations,
  useWorkOptions,
} from '../lib/knowledge';
import { resolvePortraitSrc } from '../lib/covers';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

export default function OrganizationDetail() {
  const { id } = useParams<{ id: string }>();

  const {
    data: organization,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['organization', id],
    queryFn: () => getOrganization(id ?? ''),
    enabled: Boolean(id),
  });

  // Induk (bila ada) + sub-organisasi di bawahnya.
  const parentQuery = useQuery({
    queryKey: ['organization', organization?.parentId],
    queryFn: () => getOrganization(organization?.parentId ?? ''),
    enabled: Boolean(organization?.parentId),
    retry: false,
  });
  const childrenQuery = useQuery({
    queryKey: ['organizations', 'children', id],
    queryFn: () => listOrganizations({ parentId: id ?? '', limit: 100 }),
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

  if (isError || !organization) {
    return (
      <EmptyState
        icon={<Building2 className="h-8 w-8" />}
        title="Organisasi tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/organizations">
            <Button>Kembali ke Organisasi</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = organization.workTitle ?? linkedWorkTitle(organization, works);
  const members = organization.members ?? [];
  const memberCount = organization.memberCount ?? members.length;
  const children = childrenQuery.data?.items ?? [];
  const parent = parentQuery.data;

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={organization.name}
        actions={
          <Link to="/organizations">
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" /> Semua Organisasi
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {workTitle && organization.workId ? (
          <Link to={`/library/${organization.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {organization.universeId ? (
          <Link to={`/universes/${organization.universeId}`}>
            <Badge>{organization.universeName || 'Semesta'}</Badge>
          </Link>
        ) : null}
        {parent ? (
          <Link to={`/organizations/${parent.id}`}>
            <Badge>Bagian dari: {parent.name}</Badge>
          </Link>
        ) : null}
      </div>

      <Card className="mb-4">
        <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">
          {organization.description || 'Belum ada deskripsi.'}
        </p>
      </Card>

      <Card className="mb-4">
        <h2 className="mb-3 text-base font-semibold">Anggota ({memberCount})</h2>
        {memberCount === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada anggota tercatat. Anggota muncul otomatis dari afiliasi yang tercatat di
            karakter.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {members.map((member) => {
              const portraitSrc = resolvePortraitSrc(member.portraitPath);
              const inner = (
                <>
                  {portraitSrc ? (
                    <img
                      src={portraitSrc}
                      alt={`Potret ${member.name}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/4] w-14 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                    />
                  ) : (
                    <span aria-hidden="true" className="flex aspect-[3/4] w-14 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]">
                      {member.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 break-words font-medium leading-snug">
                    {member.name}
                  </span>
                </>
              );
              const className =
                'flex h-full items-center gap-3 rounded-lg border border-[rgb(var(--color-border))] p-3';
              return (
                <li key={member.id}>
                  {member.detailImportant === false ? (
                    <span className={className}>{inner}</span>
                  ) : (
                    <Link
                      to={`/characters/${member.id}`}
                      className={`${className} transition-colors hover:bg-muted`}
                    >
                      {inner}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {memberCount > members.length ? (
          <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
            Menampilkan {members.length} dari {memberCount} anggota.
          </p>
        ) : null}
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold">Sub-organisasi</h2>
        {children.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Tidak ada sub-organisasi tercatat di bawah organisasi ini.
          </p>
        ) : (
          <ul className="space-y-3">
            {children.map((child) => (
              <li key={child.id} className="text-sm">
                <Link
                  to={`/organizations/${child.id}`}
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
