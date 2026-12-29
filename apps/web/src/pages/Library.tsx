import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, Library as LibraryIcon, List, Minus, Plus } from 'lucide-react';
import { MEDIA_TYPES, WORK_STATUSES, type MediaType } from '@pfl/shared';
import { listGenres, listTags, listWorks, type ListWorksParams } from '../lib/works';
import { resolveCoverSrc } from '../lib/covers';
import { CoverImage } from '../components/CoverImage';
import RatingStar from '../components/RatingStar';
import {
  clampDensityStep,
  densityStepColumns,
  DENSITY_STEPS,
  gridMaxWidthPx,
  gridTemplateColumns,
  listRowMetrics,
  loadDensityStep,
  saveDensityStep,
} from '../lib/libraryDensity';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import {
  COUNTRY_OPTIONS,
  formatLabel,
  formatMediaCountryLabel,
  formatMediaTypeLabel,
  formatWorkStatusLabel,
} from '../lib/labels';

/** Baris per halaman di tampilan grid — tetap 3 (keputusan user v1.7.5). */
const GRID_ROWS_PER_PAGE = 3;
/** Ukuran halaman tampilan list — tetap 12 baris (baris list ringkas,
 *  12 baris = panjang scroll yang wajar; tidak ikut density). */
const LIST_PAGE_SIZE = 12;
/** Lebar konten fallback (px) saat lebar wadah grid tidak bisa diukur
 *  (mis. jsdom di test) — lebar konten desktop 1920, lihat
 *  libraryDensity.ts. */
const DEFAULT_CONTENT_WIDTH_PX = 1616;

/**
 * Jumlah kolom grid yang benar-benar ter-render (v1.7.5) — diukur dari
 * grid yang sudah tampil, bukan ditebak dari density:
 * - Browser: getComputedStyle(gridTemplateColumns) mengembalikan track
 *   hasil auto-fill, mis. "320px 320px 320px" → hitung track-nya.
 * - Lingkungan tanpa layout (jsdom di test): nilainya masih mentah
 *   ("repeat(auto-fill, ...)") atau lebar wadah 0 → fallback ke
 *   densityStepColumns() dengan lebar konten default.
 */
function measureGridColumns(el: HTMLElement, density: number): number {
  const computed = window.getComputedStyle(el).gridTemplateColumns;
  if (computed && !computed.includes('repeat(')) {
    const tracks = computed.split(/\s+/).filter((part) => part.endsWith('px'));
    if (tracks.length > 0) return tracks.length;
  }
  const width = el.clientWidth || DEFAULT_CONTENT_WIDTH_PX;
  return densityStepColumns(density, width);
}

/** Nomor halaman untuk kontrol pagination — 1..7 tampil semua, di atas
 *  itu dipadatkan dengan "…" di sekitar halaman aktif. */
function pageNumbers(current: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const shown = new Set<number>();
  for (const p of [1, 2, current - 1, current, current + 1, total - 1, total]) {
    if (p >= 1 && p <= total) shown.add(p);
  }
  const sorted = [...shown].sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i]! - sorted[i - 1]! > 1) out.push('…');
    out.push(sorted[i]!);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Tab kategori media                                                  */
/* ------------------------------------------------------------------ */

// API GET /api/works menerima `type` koma (mis. "novel,light_novel"),
// jadi grup multi-tipe (Novel, Drama & Film) difilter + dipaginasi
// server-side seperti tab tunggal — tidak ada lagi fetch 100 + filter
// client. Hitungan tab memakai `total` dari response limit=1 per tab.
// v1.8.1: Manga/Manhwa/Manhua tab TERPISAH (user minta pisah);
// ?tab=manga lama sekarang manga murni, bukan gabungan bertiga.

export type MediaTabId =
  | 'all'
  | 'novel'
  | 'manga'
  | 'manhwa'
  | 'manhua'
  | 'webtoon'
  | 'anime'
  | 'drama'
  | 'game'
  | 'other';

const ALL_TAB: {
  id: MediaTabId;
  label: string;
  types: MediaType[];
} = { id: 'all', label: 'Semua', types: [] };

export const MEDIA_TABS: ReadonlyArray<{
  id: MediaTabId;
  label: string;
  types: MediaType[];
}> = [
  ALL_TAB,
  { id: 'novel', label: 'Novel', types: ['novel', 'light_novel'] },
  { id: 'manga', label: 'Manga', types: ['manga'] },
  { id: 'manhwa', label: 'Manhwa', types: ['manhwa'] },
  { id: 'manhua', label: 'Manhua', types: ['manhua'] },
  { id: 'webtoon', label: 'Webtoon', types: ['webtoon'] },
  { id: 'anime', label: 'Anime', types: ['anime'] },
  { id: 'drama', label: 'Drama & Film', types: ['drama', 'movie', 'series'] },
  { id: 'game', label: 'Game', types: ['game'] },
  { id: 'other', label: 'Lainnya', types: ['other'] },
];

export function tabForMediaType(mediaType: string): MediaTabId {
  const tab = MEDIA_TABS.find(
    (candidate) => candidate.id !== 'all' && (candidate.types as string[]).includes(mediaType),
  );
  return tab?.id ?? 'all';
}

function parseMediaTab(value: string | null): MediaTabId {
  return MEDIA_TABS.some((candidate) => candidate.id === value) ? (value as MediaTabId) : 'all';
}

// Tipe tunggal sebuah tab (Anime/Game) — "" untuk tab Semua / multi-tipe.
function singleTypeOf(tabDef: { types: MediaType[] }): string {
  return tabDef.types.length === 1 ? (tabDef.types[0] ?? '') : '';
}

export default function Library() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [type, setType] = useState('');
  // Tab aktif — diinisialisasi dari ?tab= supaya bisa di-link / di-refresh.
  const [tab, setTab] = useState<MediaTabId>(() => parseMediaTab(searchParams.get('tab')));
  const [status, setStatus] = useState('');
  const [tag, setTag] = useState('');
  const [genre, setGenre] = useState('');
  const [country, setCountry] = useState('');
  const [minRating, setMinRating] = useState('');
  const [year, setYear] = useState('');
  const [sort, setSort] = useState<ListWorksParams['sort']>('newest');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  // Pagination adaptif (v1.7.5) — nomor halaman kembali, infinite scroll
  // dihapus. `page` = halaman yang tampil; effect di bawah menjepitnya
  // ke totalPages kalau total menyusut, dan me-reset ke 1 saat filter /
  // ukuran halaman / tampilan berubah.
  const [page, setPage] = useState(1);
  // Kepadatan tampilan (v1.6.1) — satu slider untuk grid + list, tersimpan
  // di localStorage; default 0 = tampilan sekarang. Kontrolnya hanya
  // di-render di build privat (!IS_PUBLIC_BUILD): halaman Library juga
  // dipakai build publik (router-public), jadi di build publik density
  // selalu 0 dan tidak ada string fitur ini yang ikut ter-bundle.
  const [density, setDensity] = useState<number>(() => (IS_PUBLIC_BUILD ? 0 : loadDensityStep()));
  const contentRef = useRef<HTMLDivElement>(null);
  // Kolom grid yang ter-render saat ini — diukur dari grid (lihat
  // gridRef di bawah); default = hitungan density awal di desktop 1920.
  const [gridColumns, setGridColumns] = useState(() =>
    densityStepColumns(density, DEFAULT_CONTENT_WIDTH_PX),
  );
  // Callback ref grid (v1.7.5): ukur kolom saat grid tampil (termasuk
  // setelah data selesai dimuat), saat density berubah (template grid
  // berubah tanpa lebar wadah ikut berubah), dan saat wadah di-resize
  // (ResizeObserver; guard untuk lingkungan tanpa observer, mis. jsdom).
  const gridObserverRef = useRef<ResizeObserver | null>(null);
  const gridRef = useCallback(
    (el: HTMLDivElement | null) => {
      gridObserverRef.current?.disconnect();
      gridObserverRef.current = null;
      if (!el) return;
      const measure = () => {
        const next = measureGridColumns(el, density);
        setGridColumns((current) => (current === next ? current : next));
      };
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        gridObserverRef.current = observer;
      }
    },
    [density],
  );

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
      setDensity((current) => clampDensityStep(current + (event.deltaY > 0 ? 1 : -1)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const listMetrics = listRowMetrics(density);

  // Debounce input pencarian ~300ms.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const activeTab = MEDIA_TABS.find((candidate) => candidate.id === tab) ?? ALL_TAB;

  function syncTabParam(nextTab: MediaTabId) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'all') next.delete('tab');
        else next.set('tab', nextTab);
        return next;
      },
      { replace: true },
    );
  }

  // Klik tab = set filter tipe server-side: tab satu tipe meneruskan
  // tipenya, grup multi-tipe mengirim `type` koma ke API.
  function applyTab(nextTab: MediaTabId) {
    const tabDef = MEDIA_TABS.find((candidate) => candidate.id === nextTab) ?? ALL_TAB;
    setType(singleTypeOf(tabDef));
    setTab(nextTab);
    syncTabParam(nextTab);
  }

  // Ubah filter tipe manual = tab ikut berubah bila cocok dengan satu grup,
  // atau kembali ke Semua bila tipe dikosongkan.
  function handleTypeChange(nextType: string) {
    const nextTab = nextType ? tabForMediaType(nextType) : 'all';
    setType(nextType);
    setTab(nextTab);
    syncTabParam(nextTab);
  }

  // Ikut ?tab= bila URL berubah dari luar (mis. link dari Dashboard).
  useEffect(() => {
    const fromUrl = parseMediaTab(searchParams.get('tab'));
    if (fromUrl !== tab) {
      const tabDef = MEDIA_TABS.find((candidate) => candidate.id === fromUrl) ?? ALL_TAB;
      setTab(fromUrl);
      setType(singleTypeOf(tabDef));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Tipe yang dikirim ke server: tipe manual bila dipilih, kalau tidak
  // tipe(-tipe) tab aktif — grup multi-tipe sebagai string koma.
  const serverType = type || (activeTab.types.length > 0 ? activeTab.types.join(',') : '');

  // Pagination adaptif (v1.7.5): satu halaman di-fetch per query.
  // pageSize grid = kolom ter-render × 3 baris; list = 12 baris tetap.
  // Semantik pagination API tidak diubah (endpoint listing berbasis
  // halaman yang sama, page + limit). placeholderData: halaman lama
  // tetap tampil saat pindah halaman (tanpa spinner layar penuh).
  const pageSize = view === 'grid' ? gridColumns * GRID_ROWS_PER_PAGE : LIST_PAGE_SIZE;
  const queryKey = [
    'works',
    debouncedSearch,
    serverType,
    status,
    tag,
    genre,
    country,
    minRating,
    year,
    sort,
    tab,
    page,
    pageSize,
  ];
  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () =>
      listWorks({
        q: debouncedSearch || undefined,
        type: serverType || undefined,
        status: status || undefined,
        tag: tag || undefined,
        genre: genre || undefined,
        country: country || undefined,
        minRating: minRating ? Number(minRating) : undefined,
        year: year ? Number(year) : undefined,
        sort,
        page,
        limit: pageSize,
      }),
    placeholderData: keepPreviousData,
  });

  // Ganti filter/sort/pencarian/tab, ukuran halaman, atau tampilan
  // kembali ke halaman 1 (setPage(1) no-op kalau sudah di halaman 1).
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    serverType,
    status,
    tag,
    genre,
    country,
    minRating,
    year,
    sort,
    tab,
    pageSize,
    view,
  ]);

  // Jepit halaman ke halaman terakhir kalau total menyusut (mis. data
  // berubah saat halaman ini masih tampil) — effect terpisah dari reset
  // di atas supaya tidak saling berebut: reset jalan saat filter
  // berubah, jepit ini jalan saat totalPages dari data berubah.
  const totalPages = data?.totalPages ?? 0;
  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [totalPages, page]);

  const displayItems = data?.items ?? [];
  const displayTotal = data?.total ?? 0;
  const rangeStart = displayTotal === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, displayTotal);

  // Hitungan per tab — total global (tanpa filter lain), satu fetch
  // limit=1 per tab; `total` dari response yang dipakai, bukan item.
  const tabCountsQuery = useQuery({
    queryKey: ['works', 'tab-counts'],
    queryFn: async () => {
      const entries = await Promise.all(
        MEDIA_TABS.map(async (candidate) => {
          const page = await listWorks({
            type: candidate.types.length > 0 ? candidate.types.join(',') : undefined,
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
    const counts = new Map<MediaTabId, number>(MEDIA_TABS.map((candidate) => [candidate.id, 0]));
    for (const [tabId, total] of tabCountsQuery.data ?? []) {
      counts.set(tabId, total);
    }
    return counts;
  }, [tabCountsQuery.data]);

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: listTags,
  });

  const genresQuery = useQuery({
    queryKey: ['genres'],
    queryFn: listGenres,
  });

  const selectClass =
    'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

  return (
    <div ref={contentRef}>
      <PageHeader
        title="Perpustakaan"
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
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Kategori media">
        {MEDIA_TABS.map((tabDef) => {
          const active = tabDef.id === tab;
          const count = tabCountsQuery.data ? tabCounts.get(tabDef.id) : undefined;
          return (
            <button
              key={tabDef.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => applyTab(tabDef.id)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? 'border-accent bg-accent text-white'
                  : 'border-[rgb(var(--color-border))] bg-surface hover:bg-muted'
              }`}
            >
              {tabDef.label}
              {count !== undefined ? (
                <span className={active ? 'text-white/80' : 'text-[rgb(var(--color-text-muted))]'}>
                  {' '}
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
              {formatMediaTypeLabel(mediaType)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          className={selectClass}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
          }}
        >
          <option value="">Semua status</option>
          {WORK_STATUSES.map((workStatus) => (
            <option key={workStatus} value={workStatus}>
              {formatWorkStatusLabel(workStatus)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter tag"
          className={selectClass}
          value={tag}
          onChange={(event) => {
            setTag(event.target.value);
          }}
        >
          <option value="">Semua tag</option>
          {(tagsQuery.data ?? []).map((tagItem) => (
            <option key={tagItem.name} value={tagItem.name}>
              {formatLabel(tagItem.name)} ({tagItem.count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter genre"
          className={selectClass}
          value={genre}
          onChange={(event) => {
            setGenre(event.target.value);
          }}
        >
          <option value="">Semua genre</option>
          {(genresQuery.data ?? []).map((genreItem) => (
            <option key={genreItem.name} value={genreItem.name}>
              {formatLabel(genreItem.name)} ({genreItem.count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter negara asal"
          className={selectClass}
          value={country}
          onChange={(event) => {
            setCountry(event.target.value);
          }}
        >
          <option value="">Semua negara</option>
          {COUNTRY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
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
          }}
        />
        <select
          aria-label="Urutkan"
          className={selectClass}
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as ListWorksParams['sort']);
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
        <div
          className="flex rounded-md border border-[rgb(var(--color-border))] p-0.5"
          role="group"
          aria-label="Tampilan"
        >
          <button
            type="button"
            aria-label="Tampilan grid"
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
            className={`rounded px-2 py-1.5 ${view === 'grid' ? 'bg-muted' : ''}`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Tampilan list"
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
            className={`rounded px-2 py-1.5 ${view === 'list' ? 'bg-muted' : ''}`}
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
              onClick={() => setDensity((current) => clampDensityStep(current + 1))}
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
              onChange={(event) => setDensity(clampDensityStep(Number(event.target.value)))}
              aria-label="Kepadatan tampilan"
              title={`Kepadatan ${density + 1} dari ${DENSITY_STEPS} (1 = paling besar)`}
              className="w-24 cursor-pointer accent-[rgb(var(--color-accent))]"
            />
            <button
              type="button"
              aria-label="Perbesar tampilan"
              disabled={density <= 0}
              onClick={() => setDensity((current) => clampDensityStep(current - 1))}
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
      ) : isError && displayItems.length === 0 ? (
        // Error saat belum ada item yang tampil. Error pindah halaman
        // tidak sampai ke sini — item yang sudah tampil tetap
        // dipertahankan (placeholderData) dan errornya tampil di footer
        // pagination dengan tombol coba lagi.
        <EmptyState
          title="Gagal memuat perpustakaan"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : displayItems.length === 0 ? (
        <EmptyState
          icon={<LibraryIcon className="h-8 w-8" />}
          title="Belum ada judul di perpustakaan"
          description={
            debouncedSearch ||
            type ||
            tab !== 'all' ||
            status ||
            tag ||
            genre ||
            country ||
            minRating ||
            year
              ? 'Tidak ada karya yang cocok dengan filter ini.'
              : IS_PUBLIC_BUILD
                ? 'Belum ada judul di library.'
                : 'Tambahkan judul pertama kamu dari tombol Tambah Karya.'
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
          {view === 'list' ? (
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
                    <CoverImage
                      src={resolveCoverSrc(work.coverPath)}
                      alt={`Cover ${work.title}`}
                      title={work.title}
                      className="shrink-0 rounded object-cover"
                      style={{
                        height: listMetrics.thumbHeightPx,
                        width: listMetrics.thumbWidthPx,
                      }}
                      placeholderClassName="flex shrink-0 items-center justify-center rounded bg-muted font-bold text-[rgb(var(--color-text-muted))]"
                      placeholderStyle={{
                        height: listMetrics.thumbHeightPx,
                        width: listMetrics.thumbWidthPx,
                        fontSize: listMetrics.initialsFontSizePx,
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate font-medium leading-snug"
                        style={{ fontSize: listMetrics.titleFontSizePx }}
                      >
                        {work.title}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge>{formatMediaCountryLabel(work.mediaType, work.country)}</Badge>
                        <Badge>{formatWorkStatusLabel(work.status)}</Badge>
                      </div>
                      <p
                        className="mt-1.5 text-[rgb(var(--color-text-muted))]"
                        style={{ fontSize: listMetrics.metaFontSizePx }}
                      >
                        {' '}
                        {work.releaseYear ?? '—'}
                        {!IS_PUBLIC_BUILD && work.rating !== undefined && work.rating !== null ? (
                          <span className="inline-flex items-center gap-1">
                            {' · '}
                            <RatingStar
                              filled
                              perfect={work.rating === 100}
                              className="h-3.5 w-3.5"
                            />
                            {`${work.rating}/100`}
                          </span>
                        ) : (
                          ''
                        )}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          ) : (
            <div
              ref={gridRef}
              className="grid gap-4"
              style={{
                gridTemplateColumns: gridTemplateColumns(density),
                maxWidth: `${gridMaxWidthPx(density)}px`,
              }}
            >
              {displayItems.map((work) => (
                <Link key={work.id} to={`/library/${work.id}`}>
                  <Card className="h-full overflow-hidden p-0 transition-shadow hover:shadow-md">
                    <CoverImage
                      src={resolveCoverSrc(work.coverPath)}
                      alt={`Cover ${work.title}`}
                      title={work.title}
                      className="aspect-[3/4] w-full object-cover"
                      placeholderClassName="flex aspect-[3/4] w-full items-center justify-center bg-muted text-4xl font-bold text-[rgb(var(--color-text-muted))]"
                    />
                    <div className="p-4">
                      {/* Judul di-clamp 2 baris + area judul tinggi tetap
                          (v1.6.4): judul panjang dari Arsip tidak lagi
                          membuat tinggi kartu beda-beda dalam satu baris.
                          Teks judulnya sendiri tidak diubah (data Arsip
                          verbatim) — yang dirapikan hanya tampilannya;
                          judul lengkap tampil di tooltip. */}
                      <p
                        className="line-clamp-2 min-h-[2.75rem] font-medium leading-snug"
                        title={work.title}
                      >
                        {work.title}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge>{formatMediaCountryLabel(work.mediaType, work.country)}</Badge>
                        <Badge>{formatWorkStatusLabel(work.status)}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
                        {work.releaseYear ?? '—'}
                        {!IS_PUBLIC_BUILD && work.rating !== undefined && work.rating !== null ? (
                          <span className="inline-flex items-center gap-1">
                            {' · '}
                            <RatingStar
                              filled
                              perfect={work.rating === 100}
                              className="h-3.5 w-3.5"
                            />
                            {`${work.rating}/100`}
                          </span>
                        ) : (
                          ''
                        )}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          )}

          {/* Footer pagination (v1.7.5) — nomor halaman kembali (ganti
              infinite scroll): hitungan rentang, tombol Sebelumnya /
              Berikutnya, dan nomor halaman yang dipadatkan. Error fetch
              halaman tidak menghapus daftar yang sudah tampil — pesannya
              tampil di sini dengan tombol coba lagi. */}
          <nav className="mt-6 flex flex-col items-center gap-3" aria-label="Navigasi halaman">
            <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
              <p>
                Menampilkan {rangeStart}–{rangeEnd} dari {displayTotal} karya
              </p>
              {isFetching ? <Spinner className="h-4 w-4" /> : null}
            </div>
            {totalPages > 1 ? (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <Button
                  variant="ghost"
                  aria-label="Halaman sebelumnya"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Sebelumnya
                </Button>
                {pageNumbers(page, totalPages).map((item, index) =>
                  item === '…' ? (
                    <span
                      key={`ellipsis-${index}`}
                      aria-hidden="true"
                      className="px-1 text-sm text-[rgb(var(--color-text-muted))]"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      aria-label={`Halaman ${item}`}
                      aria-current={item === page ? 'page' : undefined}
                      onClick={() => setPage(item)}
                      className={`rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
                        item === page
                          ? 'border-accent bg-accent text-white'
                          : 'border-[rgb(var(--color-border))] bg-surface hover:bg-muted'
                      }`}
                    >
                      {item}
                    </button>
                  ),
                )}
                <Button
                  variant="ghost"
                  aria-label="Halaman berikutnya"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Berikutnya
                </Button>
              </div>
            ) : null}
            {isError ? (
              <div className="flex flex-col items-center gap-2">
                <p className="text-sm text-red-600">
                  {error instanceof Error ? error.message : 'Gagal memuat halaman.'}
                </p>
                <Button variant="ghost" onClick={() => void refetch()}>
                  Coba lagi
                </Button>
              </div>
            ) : null}
          </nav>
        </>
      )}
    </div>
  );
}
