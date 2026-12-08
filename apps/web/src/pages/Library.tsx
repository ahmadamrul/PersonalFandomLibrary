import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { LayoutGrid, Library as LibraryIcon, List, Plus } from "lucide-react";
import { MEDIA_TYPES, WORK_STATUSES } from "@pfl/shared";
import { listGenres, listTags, listWorks, type ListWorksParams } from "../lib/works";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

const PAGE_LIMIT = 12;

function formatLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export default function Library() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [tag, setTag] = useState("");
  const [genre, setGenre] = useState("");
  const [minRating, setMinRating] = useState("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState<ListWorksParams["sort"]>("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [page, setPage] = useState(1);

  // Debounce input pencarian ~300ms.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const queryKey = [
    "works",
    debouncedSearch,
    type,
    status,
    tag,
    genre,
    minRating,
    year,
    sort,
    page,
  ];
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () =>
      listWorks({
        q: debouncedSearch || undefined,
        type: type || undefined,
        status: status || undefined,
        tag: tag || undefined,
        genre: genre || undefined,
        minRating: minRating ? Number(minRating) : undefined,
        year: year ? Number(year) : undefined,
        sort,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: listTags,
  });

  const genresQuery = useQuery({
    queryKey: ["genres"],
    queryFn: listGenres,
  });

  const totalPages = data?.totalPages ?? 1;

  const selectClass =
    "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

  return (
    <div>
      <PageHeader
        title="Library"
        description="Semua judul yang kamu koleksi — novel, manga, anime, dan lainnya."
        actions={
          <Link to="/library/new">
            <Button>
              <Plus className="h-4 w-4" /> Tambah Karya
            </Button>
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari judul…"
            aria-label="Cari judul"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          aria-label="Filter tipe media"
          className={selectClass}
          value={type}
          onChange={(event) => {
            setType(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua tipe</option>
          {MEDIA_TYPES.map((mediaType) => (
            <option key={mediaType} value={mediaType}>
              {formatLabel(mediaType)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          className={selectClass}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua status</option>
          {WORK_STATUSES.map((workStatus) => (
            <option key={workStatus} value={workStatus}>
              {formatLabel(workStatus)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter tag"
          className={selectClass}
          value={tag}
          onChange={(event) => {
            setTag(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua tag</option>
          {(tagsQuery.data ?? []).map((tagItem) => (
            <option key={tagItem.name} value={tagItem.name}>
              {tagItem.name} ({tagItem.count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter genre"
          className={selectClass}
          value={genre}
          onChange={(event) => {
            setGenre(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua genre</option>
          {(genresQuery.data ?? []).map((genreItem) => (
            <option key={genreItem.name} value={genreItem.name}>
              {genreItem.name} ({genreItem.count})
            </option>
          ))}
        </select>
        <select
          aria-label="Rating minimal"
          className={selectClass}
          value={minRating}
          onChange={(event) => {
            setMinRating(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Rating apa pun</option>
          <option value="50">★ 50+</option>
          <option value="70">★ 70+</option>
          <option value="90">★ 90+</option>
        </select>
        <Input
          type="number"
          placeholder="Tahun rilis"
          aria-label="Filter tahun rilis"
          className="w-28"
          value={year}
          onChange={(event) => {
            setYear(event.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Urutkan"
          className={selectClass}
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as ListWorksParams["sort"]);
            setPage(1);
          }}
        >
          <option value="newest">Terbaru</option>
          <option value="recent">Baru ditambah</option>
          <option value="updated">Baru diperbarui</option>
          <option value="oldest">Terlama</option>
          <option value="title">Judul (A–Z)</option>
          <option value="rating">Rating tertinggi</option>
        </select>
        <div className="flex rounded-md border border-[rgb(var(--color-border))] p-0.5" role="group" aria-label="Tampilan">
          <button
            type="button"
            aria-label="Tampilan grid"
            aria-pressed={view === "grid"}
            onClick={() => setView("grid")}
            className={`rounded px-2 py-1.5 ${view === "grid" ? "bg-muted" : ""}`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Tampilan list"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
            className={`rounded px-2 py-1.5 ${view === "list" ? "bg-muted" : ""}`}
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat library"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<LibraryIcon className="h-8 w-8" />}
          title="Belum ada judul di library"
          description={
            debouncedSearch || type || status || tag || genre || minRating || year
              ? "Tidak ada karya yang cocok dengan filter ini."
              : "Tambahkan judul pertama kamu dari tombol Tambah Karya."
          }
          action={
            <Link to="/library/new">
              <Button>Tambah Karya</Button>
            </Link>
          }
        />
      ) : (
        <>
          {view === "list" ? (
            <div className="space-y-3">
              {data.items.map((work) => (
                <Link key={work.id} to={`/library/${work.id}`}>
                  <Card className="flex gap-4 p-3 transition-shadow hover:shadow-md">
                    {work.coverPath ? (
                      <img
                        src={work.coverPath}
                        alt={`Cover ${work.title}`}
                        className="h-20 w-14 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                        {initials(work.title)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium leading-snug">{work.title}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge className="capitalize">{formatLabel(work.mediaType)}</Badge>
                        <Badge className="capitalize">{formatLabel(work.status)}</Badge>
                      </div>
                      <p className="mt-1.5 text-sm text-[rgb(var(--color-text-muted))]">
                        {work.releaseYear ?? "—"}
                        {work.rating !== undefined && work.rating !== null
                          ? ` · ★ ${work.rating}/100`
                          : ""}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.items.map((work) => (
                <Link key={work.id} to={`/library/${work.id}`}>
                  <Card className="h-full overflow-hidden p-0 transition-shadow hover:shadow-md">
                    {work.coverPath ? (
                      <img
                        src={work.coverPath}
                        alt={`Cover ${work.title}`}
                        className="aspect-[3/4] w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[3/4] w-full items-center justify-center bg-muted text-4xl font-bold text-[rgb(var(--color-text-muted))]">
                        {initials(work.title)}
                      </div>
                    )}
                    <div className="p-4">
                      <p className="font-medium leading-snug">{work.title}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge className="capitalize">{formatLabel(work.mediaType)}</Badge>
                        <Badge className="capitalize">{formatLabel(work.status)}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
                        {work.releaseYear ?? "—"}
                        {work.rating !== undefined && work.rating !== null
                          ? ` · ★ ${work.rating}/100`
                          : ""}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-4">
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Halaman {data.page} dari {totalPages} · {data.total} karya
            </p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                disabled={data.page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Sebelumnya
              </Button>
              <Button
                variant="ghost"
                disabled={data.page >= totalPages}
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
