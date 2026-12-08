import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { MapPin } from "lucide-react";
import { listLocations, linkedWorkTitle, useWorkOptions } from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";

const PAGE_LIMIT = 12;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

export default function Locations() {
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
    queryKey: ["locations", debouncedSearch, workId, page],
    queryFn: () =>
      listLocations({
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
        title="Locations"
        description="Tempat-tempat di dalam universe dan karya kamu."
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari lokasi…"
            aria-label="Cari lokasi"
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
          title="Gagal memuat lokasi"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-8 w-8" />}
          title="Belum ada lokasi"
          description={
            debouncedSearch || workId
              ? "Tidak ada lokasi yang cocok dengan filter ini."
              : "Belum ada lokasi yang tercatat."
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((location) => {
              const workTitle = linkedWorkTitle(location, works);
              return (
                <Card key={location.id} className="h-full">
                  <Link
                    to={`/locations/${location.id}`}
                    className="font-medium text-accent hover:underline"
                  >
                    {location.name}
                  </Link>
                  {location.description ? (
                    <p className="mt-1 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {location.description}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {workTitle && location.workId ? (
                      <Link to={`/library/${location.workId}`}>
                        <Badge>{workTitle}</Badge>
                      </Link>
                    ) : null}
                    {location.universeId ? (
                      <Link to={`/universes/${location.universeId}`}>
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
            label="lokasi"
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
