import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, Plus } from "lucide-react";
import {
  listWikiPages,
  linkedWorkTitle,
  useWorkOptions,
} from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";
import { IS_PUBLIC_BUILD } from "../lib/appMode";

const PAGE_LIMIT = 12;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

function excerpt(markdown: string, length = 160): string {
  const plain = markdown.replace(/[#*`>\[\]()]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > length ? `${plain.slice(0, length)}…` : plain;
}

export default function Wiki() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [workId, setWorkId] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest" | "title">("newest");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["wiki", debouncedSearch, workId, sort, page],
    queryFn: () =>
      listWikiPages({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        sort,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Wiki"
        description="Halaman ensiklopedia — lore, ringkasan, dan penjelasan per judul."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/wiki/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Halaman
              </Button>
            </Link>
          )
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari halaman wiki…"
            aria-label="Cari halaman wiki"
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
        <select
          aria-label="Urutkan"
          className={selectClass}
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as "newest" | "oldest" | "title");
            setPage(1);
          }}
        >
          <option value="newest">Terbaru</option>
          <option value="oldest">Terlama</option>
          <option value="title">Judul (A–Z)</option>
        </select>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat wiki"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title="Belum ada halaman wiki"
          description={
            debouncedSearch || workId
              ? "Tidak ada halaman yang cocok dengan filter ini."
              : IS_PUBLIC_BUILD
                ? "Belum ada halaman wiki."
                : "Tambahkan halaman wiki pertama kamu dari tombol Tambah Halaman."
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/wiki/new">
                <Button>Tambah Halaman</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((wikiPage) => {
              const workTitle = linkedWorkTitle(wikiPage, works);
              return (
                <Link key={wikiPage.id} to={`/wiki/${wikiPage.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <p className="font-medium leading-snug">{wikiPage.title}</p>
                    {workTitle ? (
                      <div className="mt-2">
                        <Badge>{workTitle}</Badge>
                      </div>
                    ) : null}
                    <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
                      {excerpt(wikiPage.contentMarkdown) || "Belum ada isi."}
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
            label="halaman"
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
