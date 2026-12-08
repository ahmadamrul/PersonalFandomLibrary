import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Building2 } from "lucide-react";
import { listOrganizations, linkedWorkTitle, useWorkOptions } from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";

const PAGE_LIMIT = 12;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

export default function Organizations() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [workId, setWorkId] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["organizations", debouncedSearch, workId, page],
    queryFn: () =>
      listOrganizations({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Organizations"
        description="Kelompok, guild, faksi, dan organisasi di dalam ceritamu."
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari organisasi…"
            aria-label="Cari organisasi"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          aria-label="Filter karya"
          className={selectClass}
          value={workId}
          onChange={(event) => {
            setWorkId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua karya</option>
          {works.map((work) => (
            <option key={work.id} value={work.id}>
              {work.title}
            </option>
          ))}
        </select>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat organisasi"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-8 w-8" />}
          title="Belum ada organisasi"
          description={
            debouncedSearch || workId
              ? "Tidak ada organisasi yang cocok dengan filter ini."
              : "Belum ada organisasi yang tercatat."
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((organization) => {
              const workTitle = linkedWorkTitle(organization, works);
              return (
                <Card key={organization.id} className="h-full">
                  <Link
                    to={`/organizations/${organization.id}`}
                    className="font-medium text-accent hover:underline"
                  >
                    {organization.name}
                  </Link>
                  {organization.description ? (
                    <p className="mt-1 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {organization.description}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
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
                  </div>
                </Card>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="organisasi"
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
