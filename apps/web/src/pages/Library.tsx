import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { LayoutGrid, Library as LibraryIcon, List, Minus, Plus } from "lucide-react";
import { MEDIA_TYPES, WORK_STATUSES, type MediaType } from "@pfl/shared";
import { listGenres, listTags, listWorks, type ListWorksParams } from "../lib/works";
import { resolveCoverSrc } from "../lib/covers";
import {
  clampDensityStep,
  DENSITY_STEPS,
  gridMaxWidthPx,
  gridTemplateColumns,
  listRowMetrics,
  loadDensityStep,
  saveDensityStep,
} from "../lib/libraryDensity";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import { IS_PUBLIC_BUILD } from "../lib/appMode";

const PAGE_LIMIT = 12;

/* ------------------------------------------------------------------ */
/* Tab kategori media                                                  */
/* ------------------------------------------------------------------ */

// API GET /api/works menerima `type` koma (mis. "manga,manhwa,manhua"),
// jadi grup multi-tipe (Novel, Manga, Drama & Film) difilter + dipaginasi
// server-side seperti tab tunggal — tidak ada lagi fetch 100 + filter
// client. Hitungan tab memakai `total` dari response limit=1 per tab.

export type MediaTabId =
  | "all"
  | "novel"
  | "manga"
  | "anime"
  | "drama"
  | "game"
  | "other";

const ALL_TAB: {
  id: MediaTabId;
  label: string;
  types: MediaType[];
} = { id: "all", label: "Semua", types: [] };

export const MEDIA_TABS: ReadonlyArray<{
  id: MediaTabId;
  label: string;
  types: MediaType[];
}> = [
  ALL_TAB,
  { id: "novel", label: "Novel", types: ["novel", "light_novel"] },
  { id: "manga", label: "Manga", types: ["manga", "manhwa", "manhua"] },
  { id: "anime", label: "Anime", types: ["anime"] },
  { id: "drama", label: "Drama & Film", types: ["drama", "movie", "series"] },
  { id: "game", label: "Game", types: ["game"] },
  { id: "other", label: "Lainnya", types: ["other"] },
];

export function tabForMediaType(mediaType: string): MediaTabId {
  const tab = MEDIA_TABS.find(
    (candidate) =>
      candidate.id !== "all" &&
      (candidate.types as string[]).includes(mediaType),
  );
  return tab?.id ?? "all";
}

function parseMediaTab(value: string | null): MediaTabId {
  return MEDIA_TABS.some((candidate) => candidate.id === value)
    ? (value as MediaTabId)
    : "all";
}

// Tipe tunggal sebuah tab (Anime/Game) — "" untuk tab Semua / multi-tipe.
function singleTypeOf(tabDef: { types: MediaType[] }): string {
  return tabDef.types.length === 1 ? (tabDef.types[0] ?? "") : "";
}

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
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [type, setType] = useState("");
  // Tab aktif — diinisialisasi dari ?tab= supaya bisa di-link / di-refresh.
  const [tab, setTab] = useState<MediaTabId>(() =>
    parseMediaTab(searchParams.get("tab")),
  );
  const [status, setStatus] = useState("");
  const [tag, setTag] = useState("");
  const [genre, setGenre] = useState("");
  const [minRating, setMinRating] = useState("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState<ListWorksParams["sort"]>("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [page, setPage] = useState(1);
  // Kepadatan tampilan (v1.6.1) — satu slider untuk grid + list, tersimpan
  // di localStorage; default 0 = tampilan sekarang. Kontrolnya hanya
  // di-render di build privat (!IS_PUBLIC_BUILD): halaman Library juga
  // dipakai build publik (router-public), jadi di build publik density
  // selalu 0 dan tidak ada string fitur ini yang ikut ter-bundle.
  const [density, setDensity] = useState<number>(() =>
    IS_PUBLIC_BUILD ? 0 : loadDensityStep(),
  );
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!IS_PUBLIC_BUILD) saveDensityStep(density);
  }, [density]);

  // Ctrl + scroll mouse = gede-kecilin kepadatan (ala Windows Explorer).
  // Listener native + passive:false supaya preventDefault (mencegah zoom
  // browser) jalan; setDensity fungsional jadi tidak ada stale closure.
  // Build publik: tidak dipasang (density selalu 0).
  useEffect(() => {
    if (IS_PUBLIC_BUILD) return;
    const el = contentRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setDensity((current) =>
        clampDensityStep(current + (event.deltaY > 0 ? 1 : -1)),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const listMetrics = listRowMetrics(density);

  // Debounce input pencarian ~300ms.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const activeTab =
    MEDIA_TABS.find((candidate) => candidate.id === tab) ?? ALL_TAB;

  function syncTabParam(nextTab: MediaTabId) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === "all") next.delete("tab");
        else next.set("tab", nextTab);
        return next;
      },
      { replace: true },
    );
  }

  // Klik tab = set filter tipe server-side: tab satu tipe meneruskan
  // tipenya, grup multi-tipe mengirim `type` koma ke API.
  function applyTab(nextTab: MediaTabId) {
    const tabDef =
      MEDIA_TABS.find((candidate) => candidate.id === nextTab) ?? ALL_TAB;
    setType(singleTypeOf(tabDef));
    setTab(nextTab);
    setPage(1);
    syncTabParam(nextTab);
  }

  // Ubah filter tipe manual = tab ikut berubah bila cocok dengan satu grup,
  // atau kembali ke Semua bila tipe dikosongkan.
  function handleTypeChange(nextType: string) {
    const nextTab = nextType ? tabForMediaType(nextType) : "all";
    setType(nextType);
    setTab(nextTab);
    setPage(1);
    syncTabParam(nextTab);
  }

  // Ikut ?tab= bila URL berubah dari luar (mis. link dari Dashboard).
  useEffect(() => {
    const fromUrl = parseMediaTab(searchParams.get("tab"));
    if (fromUrl !== tab) {
      const tabDef =
        MEDIA_TABS.find((candidate) => candidate.id === fromUrl) ??
        ALL_TAB;
      setTab(fromUrl);
      setType(singleTypeOf(tabDef));
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Tipe yang dikirim ke server: tipe manual bila dipilih, kalau tidak
  // tipe(-tipe) tab aktif — grup multi-tipe sebagai string koma.
  const serverType =
    type || (activeTab.types.length > 0 ? activeTab.types.join(",") : "");

  const queryKey = [
    "works",
    debouncedSearch,
    serverType,
    status,
    tag,
    genre,
    minRating,
    year,
    sort,
    tab,
    page,
  ];
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () =>
      listWorks({
        q: debouncedSearch || undefined,
        type: serverType || undefined,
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

  // Hitungan per tab — total global (tanpa filter lain), satu fetch
  // limit=1 per tab; `total` dari response yang dipakai, bukan item.
  const tabCountsQuery = useQuery({
    queryKey: ["works", "tab-counts"],
    queryFn: async () => {
      const entries = await Promise.all(
        MEDIA_TABS.map(async (candidate) => {
          const page = await listWorks({
            type:
              candidate.types.length > 0
                ? candidate.types.join(",")
                : undefined,
            limit: 1,
          });
          return [candidate.id, page.total] as const;
        }),
      );
      return new Map<MediaTabId, number>(entries);
    },
    staleTime: 60_000,
  });
  const tabCounts = useMemo(() => {
    const counts = new Map<MediaTabId, number>(
      MEDIA_TABS.map((candidate) => [candidate.id, 0]),
    );
    for (const [tabId, total] of tabCountsQuery.data ?? []) {
      counts.set(tabId, total);
    }
    return counts;
  }, [tabCountsQuery.data]);

  // Daftar yang ditampilkan: sudah difilter + dipaginasi server-side.
  const displayItems = data?.items ?? [];
  const displayTotal = data?.total ?? 0;
  const displayTotalPages = data?.totalPages ?? 1;
  const displayPage = data?.page ?? page;

  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: listTags,
  });

  const genresQuery = useQuery({
    queryKey: ["genres"],
    queryFn: listGenres,
  });

  const selectClass =
    "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

  return (
    <div ref={contentRef}>
      <PageHeader
        title="Library"
        description="Semua judul yang kamu koleksi — novel, manga, anime, dan lainnya."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/library/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Karya
              </Button>
            </Link>
          )
        }
      />

      {/* Tab kategori media — sinkron dua arah dengan filter tipe di bawah. */}
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="tablist"
        aria-label="Kategori media"
      >
        {MEDIA_TABS.map((tabDef) => {
          const active = tabDef.id === tab;
          const count = tabCountsQuery.data
            ? tabCounts.get(tabDef.id)
            : undefined;
          return (
            <button
              key={tabDef.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => applyTab(tabDef.id)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "border-accent bg-accent text-white"
                  : "border-[rgb(var(--color-border))] bg-surface hover:bg-muted"
              }`}
            >
              {tabDef.label}
              {count !== undefined ? (
                <span
                  className={
                    active
                      ? "text-white/80"
                      : "text-[rgb(var(--color-text-muted))]"
                  }
                >
                  {" "}
                  ({count})
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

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
            handleTypeChange(event.target.value);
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
        {/* Mode publik: filter rating minimal adalah data pribadi. */}
        {!IS_PUBLIC_BUILD && (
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
        )}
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
          {/* Mode publik: urutan rating adalah data pribadi. */}
          {!IS_PUBLIC_BUILD && <option value="rating">Rating tertinggi</option>}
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
        {/* Kepadatan tampilan (v1.6.1, privat saja — lihat catatan di
            state density di atas) — slider + tombol, berlaku di grid dan
            list; geser ke kanan = makin padat (kartu/baris makin kecil).
            Ctrl + scroll mouse di area library juga mengubahnya. */}
        {!IS_PUBLIC_BUILD && (
          <div
            className="flex items-center gap-1 rounded-md border border-[rgb(var(--color-border))] p-0.5"
            role="group"
            aria-label="Kepadatan tampilan"
            title="Kepadatan tampilan — geser ke kanan untuk memperkecil, atau Ctrl + scroll mouse"
          >
            <button
              type="button"
              aria-label="Perkecil tampilan"
              disabled={density >= DENSITY_STEPS - 1}
              onClick={() =>
                setDensity((current) => clampDensityStep(current + 1))
              }
              className="rounded px-1.5 py-1.5 disabled:opacity-40"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={0}
              max={DENSITY_STEPS - 1}
              step={1}
              value={density}
              onChange={(event) =>
                setDensity(clampDensityStep(Number(event.target.value)))
              }
              aria-label="Kepadatan tampilan"
              title={`Kepadatan ${density + 1} dari ${DENSITY_STEPS} (1 = paling besar)`}
              className="w-24 cursor-pointer accent-[rgb(var(--color-accent))]"
            />
            <button
              type="button"
              aria-label="Perbesar tampilan"
              disabled={density <= 0}
              onClick={() =>
                setDensity((current) => clampDensityStep(current - 1))
              }
              className="rounded px-1.5 py-1.5 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        )}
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
      ) : displayItems.length === 0 ? (
        <EmptyState
          icon={<LibraryIcon className="h-8 w-8" />}
          title="Belum ada judul di library"
          description={
            debouncedSearch ||
            type ||
            tab !== "all" ||
            status ||
            tag ||
            genre ||
            minRating ||
            year
              ? "Tidak ada karya yang cocok dengan filter ini."
              : IS_PUBLIC_BUILD
                ? "Belum ada judul di library."
                : "Tambahkan judul pertama kamu dari tombol Tambah Karya."
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/library/new">
                <Button>Tambah Karya</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          {view === "list" ? (
            <div className="space-y-3">
              {displayItems.map((work) => (
                <Link key={work.id} to={`/library/${work.id}`}>
                  <Card
                    className="flex transition-shadow hover:shadow-md"
                    style={{
                      gap: listMetrics.gapPx,
                      padding: listMetrics.paddingPx,
                    }}
                  >
                    {work.coverPath ? (
                      <img
                        src={resolveCoverSrc(work.coverPath) ?? ""}
                        alt={`Cover ${work.title}`}
                        style={{
                          height: listMetrics.thumbHeightPx,
                          width: listMetrics.thumbWidthPx,
                        }}
                        className="shrink-0 rounded object-cover"
                      />
                    ) : (
                      <div
                        style={{
                          height: listMetrics.thumbHeightPx,
                          width: listMetrics.thumbWidthPx,
                          fontSize: listMetrics.initialsFontSizePx,
                        }}
                        className="flex shrink-0 items-center justify-center rounded bg-muted font-bold text-[rgb(var(--color-text-muted))]"
                      >
                        {initials(work.title)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate font-medium leading-snug"
                        style={{ fontSize: listMetrics.titleFontSizePx }}
                      >
                        {work.title}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge className="capitalize">{formatLabel(work.mediaType)}</Badge>
                        <Badge className="capitalize">{formatLabel(work.status)}</Badge>
                      </div>
                      <p
                        className="mt-1.5 text-[rgb(var(--color-text-muted))]"
                        style={{ fontSize: listMetrics.metaFontSizePx }}
                      >                        {work.releaseYear ?? "—"}
                        {!IS_PUBLIC_BUILD && work.rating !== undefined && work.rating !== null
                          ? ` · ★ ${work.rating}/100`
                          : ""}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          ) : (
            <div
              className="grid gap-4"
              style={{
                gridTemplateColumns: gridTemplateColumns(density),
                maxWidth: `${gridMaxWidthPx(density)}px`,
              }}
            >
              {displayItems.map((work) => (
                <Link key={work.id} to={`/library/${work.id}`}>
                  <Card className="h-full overflow-hidden p-0 transition-shadow hover:shadow-md">
                    {work.coverPath ? (
                      <img
                        src={resolveCoverSrc(work.coverPath) ?? ""}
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
                        {!IS_PUBLIC_BUILD && work.rating !== undefined && work.rating !== null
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
              Halaman {displayPage} dari {displayTotalPages} · {displayTotal}{" "}
              karya
            </p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                disabled={displayPage <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Sebelumnya
              </Button>
              <Button
                variant="ghost"
                disabled={displayPage >= displayTotalPages}
                onClick={() =>
                  setPage((current) => Math.min(displayTotalPages, current + 1))
                }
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
