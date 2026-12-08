import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Building2 } from "lucide-react";
import {
  getOrganization,
  linkedWorkTitle,
  listOrganizations,
  useWorkOptions,
} from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

export default function OrganizationDetail() {
  const { id } = useParams<{ id: string }>();

  const { data: organization, isPending, isError, error } = useQuery({
    queryKey: ["organization", id],
    queryFn: () => getOrganization(id ?? ""),
    enabled: Boolean(id),
  });

  // Induk (bila ada) + sub-organisasi di bawahnya.
  const parentQuery = useQuery({
    queryKey: ["organization", organization?.parentId],
    queryFn: () => getOrganization(organization?.parentId ?? ""),
    enabled: Boolean(organization?.parentId),
    retry: false,
  });
  const childrenQuery = useQuery({
    queryKey: ["organizations", "children", id],
    queryFn: () => listOrganizations({ parentId: id ?? "", limit: 100 }),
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
            <Button>Kembali ke Organizations</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(organization, works);
  const children = childrenQuery.data?.items ?? [];
  const parent = parentQuery.data;

  return (
    <div>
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
            <Badge>Universe</Badge>
          </Link>
        ) : null}
        {parent ? (
          <Link to={`/organizations/${parent.id}`}>
            <Badge>Bagian dari: {parent.name}</Badge>
          </Link>
        ) : null}
      </div>

      <Card className="mb-4">
        <p className="text-sm leading-relaxed">
          {organization.description || "Belum ada deskripsi."}
        </p>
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
                  <p className="mt-1 text-[rgb(var(--color-text-muted))]">
                    {child.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
