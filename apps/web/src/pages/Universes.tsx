import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Globe, Plus } from "lucide-react";
import {
  listUniverses,
  linkedWorkTitle,
  useWorkOptions,
} from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";
import { IS_PUBLIC_BUILD } from "../lib/appMode";

const PAGE_LIMIT = 12;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

export default function Universes() {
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
    queryKey: ["universes", debouncedSearch, workId, page],
    queryFn: () =>
      listUniverses({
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
        title="Universes"
        description="Dunia, aturan, dan lore dari setiap universe."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/universes/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Universe
              </Button>
            </Link>
          )
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari universe…"
            aria-label="Cari universe"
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
          title="Gagal memuat universe"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-8 w-8" />}
          title="Belum ada universe"
          description={
            debouncedSearch || workId
              ? "Tidak ada universe yang cocok dengan filter ini."
              : IS_PUBLIC_BUILD
                ? "Belum ada universe tercatat."
                : "Tambahkan universe pertama kamu dari tombol Tambah Universe."
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/universes/new">
                <Button>Tambah Universe</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((universe) => {
              const workTitle = linkedWorkTitle(universe, works);
              return (
                <Link key={universe.id} to={`/universes/${universe.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <p className="font-medium leading-snug">{universe.name}</p>
                    {workTitle ? (
                      <div className="mt-2">
                        <Badge>{workTitle}</Badge>
                      </div>
                    ) : null}
                    <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {universe.description || "Belum ada deskripsi."}
                    </p>
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="universe"
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
