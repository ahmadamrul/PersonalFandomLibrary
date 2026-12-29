import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Heart, Users } from 'lucide-react';
import { listPersons, setPersonFavorite, type PersonListItem } from '../lib/cast';
import { Button, Card, CardGridSkeleton, EmptyState, Input, PageHeader } from '../components/ui';
import Pagination from '../components/Pagination';
import FavoriteHeart from '../components/FavoriteHeart';
import { resolvePortraitSrc } from '../lib/covers';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { applyPersonFavoriteOptimistic, invalidatePersonFavorite } from '../lib/favorites';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL halaman Pemeran (v1.8.10): tanpa param = semua. */
const PERSON_FILTER_DEFAULTS = { tab: '', occupation: '', page: '1' };

const PAGE_LIMIT = 12;

/** Pemisah Aktris/Aktor di tab Favorit (v1.8.6). */
type OccupationFilter = '' | 'Aktris' | 'Aktor';

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function Persons() {
  const queryClient = useQueryClient();
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Tab + pemisah di URL (v1.8.10, pola tab Perpustakaan):
  // ?tab=favorit, ?occupation=Aktris|Aktor, ?page= — BACK/FORWARD
  // mengembalikan tab yang sama.
  // Tab daftar (v1.8.6): "Semua" atau "Favorit" (privat saja).
  // Tab Favorit menggantikan chip filter Favorit — satu kontrol
  // untuk satu fungsi, dan user langsung buka tab tanpa filter
  // manual tiap kali.
  const {
    values: urlFilters,
    setFilter,
    setFilters,
    resetFilters: resetUrlFilters,
  } = useUrlFilters(PERSON_FILTER_DEFAULTS);
  const favoriteOnly = urlFilters.tab === 'favorit';
  // Pemisah Aktris/Aktor DI DALAM tab Favorit — berdasarkan kolom
  // Pekerjaan (occupation) yang memang ada; TIDAK menebak dari
  // nama. Lihat catatan di bawah kontrol.
  const occupationFilter: OccupationFilter =
    urlFilters.occupation === 'Aktris' || urlFilters.occupation === 'Aktor'
      ? urlFilters.occupation
      : '';
  const page = parsePageParam(urlFilters.page);

  const prevSearchRef = useRef('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim();
      setDebouncedSearch(next);
      // Reset halaman hanya bila kata kunci benar-benar berubah —
      // bukan saat mount (URL ?page= boleh dibawa dari link/BACK).
      if (next !== prevSearchRef.current) {
        prevSearchRef.current = next;
        setFilter('page', '1');
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, setFilter]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['persons', debouncedSearch, favoriteOnly, occupationFilter, page],
    queryFn: () =>
      listPersons({
        q: debouncedSearch || undefined,
        favorite: favoriteOnly || undefined,
        occupation: occupationFilter || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  // Toggle favorit (v1.8.6): sekali klik, TANPA mode Edit — seperti
  // tombol hati di daftar karakter (v1.8.4). Privat saja; di build
  // publik tombol ini tidak dirender dan API tidak mengirim isFavorite.
  // v1.8.9: update cache optimistis dulu (detail + semua list pemeran)
  // supaya status langsung benar di mana-mana — termasuk saat BACK dari
  // detail sebelum refetch selesai. Gagal PATCH = rollback + refetch
  // kebenaran server.
  async function handleToggleFavorite(person: PersonListItem): Promise<void> {
    const next = person.isFavorite !== 1;
    const rollback = applyPersonFavoriteOptimistic(queryClient, person.id, next);
    setTogglingId(person.id);
    try {
      await setPersonFavorite(person.id, next);
    } catch {
      rollback();
    } finally {
      setTogglingId(null);
      invalidatePersonFavorite(queryClient, person.id);
    }
  }

  function favoriteToggle(person: PersonListItem) {
    if (IS_PUBLIC_BUILD) return null;
    const favorite = person.isFavorite === 1;
    return (
      <Button
        variant="ghost"
        className="mt-2 px-2 py-1 text-xs"
        aria-label={
          favorite ? `Hapus ${person.name} dari favorit` : `Tandai ${person.name} sebagai favorit`
        }
        aria-pressed={favorite}
        disabled={togglingId === person.id}
        onClick={(event) => {
          // Tombol ini berada di dalam <Link> kartu: hentikan bubbling
          // supaya klik tidak ikut menavigasi ke detail (v1.8.9).
          event.preventDefault();
          event.stopPropagation();
          void handleToggleFavorite(person);
        }}
      >
        <FavoriteHeart filled={favorite} className="h-4 w-4" />
        {togglingId === person.id ? 'Menyimpan…' : favorite ? 'Favorit' : 'Favoritkan'}
      </Button>
    );
  }

  function switchTab(favorite: boolean) {
    setFilters({ tab: favorite ? 'favorit' : '', occupation: '', page: '1' });
  }

  const hasActiveFilter = Boolean(debouncedSearch || favoriteOnly || occupationFilter);
  function resetFilters() {
    setSearch('');
    setDebouncedSearch('');
    prevSearchRef.current = '';
    resetUrlFilters();
  }

  const tabClass = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-medium ${
      active ? 'bg-accent text-white' : 'text-[rgb(var(--color-text-muted))] hover:bg-muted'
    }`;

  return (
    <div>
      <PageHeader title="Pemeran" description="Semua pemeran dari judul yang kamu ikuti." />

      {/* Tab Semua / Favorit (v1.8.6, privat saja untuk Favorit). */}
      {!IS_PUBLIC_BUILD && (
        <div className="mb-4 flex items-center gap-2" role="tablist" aria-label="Daftar pemeran">
          <button
            type="button"
            role="tab"
            aria-selected={!favoriteOnly}
            className={tabClass(!favoriteOnly)}
            onClick={() => switchTab(false)}
          >
            Semua
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={favoriteOnly}
            className={tabClass(favoriteOnly)}
            onClick={() => switchTab(true)}
          >
            <span className="inline-flex items-center gap-1.5">
              {/* Sengaja Heart polos, bukan FavoriteHeart: tab aktif
                  berwarna aksen (hati putih di atas warna) — gradien
                  merah di sini justru merusak kontras. */}
              <Heart
                className="h-4 w-4"
                fill={favoriteOnly ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              Favorit
            </span>
          </button>
        </div>
      )}

      {/* Pemisah Aktris/Aktor — hanya di dalam tab Favorit.
          Data: kolom Pekerjaan (occupation). TMDB mengisinya
          'Aktris'/'Aktor' dari gender; MyDramaList (sumber utama)
          TIDAK mengisi Pekerjaan, jadi pemeran dari MDL tidak punya
          data ini dan hanya tampil di "Semua" — bukan ditebak dari
          nama. Bila Pekerjaan diisi manual/di-backfill TMDB, orang
          itu ikut muncul di tab yang sesuai. */}
      {favoriteOnly && !IS_PUBLIC_BUILD && (
        <div className="mb-4">
          <div
            className="flex items-center gap-2"
            role="group"
            aria-label="Pisahkan favorit Aktris / Aktor"
          >
            <button
              type="button"
              aria-pressed={occupationFilter === ''}
              className={tabClass(occupationFilter === '')}
              onClick={() => {
                setFilters({ occupation: '', page: '1' });
              }}
            >
              Semua
            </button>
            <button
              type="button"
              aria-pressed={occupationFilter === 'Aktris'}
              className={tabClass(occupationFilter === 'Aktris')}
              onClick={() => {
                setFilters({ occupation: 'Aktris', page: '1' });
              }}
            >
              Aktris
            </button>
            <button
              type="button"
              aria-pressed={occupationFilter === 'Aktor'}
              className={tabClass(occupationFilter === 'Aktor')}
              onClick={() => {
                setFilters({ occupation: 'Aktor', page: '1' });
              }}
            >
              Aktor
            </button>
          </div>
          <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
            Aktris/Aktor dibaca dari kolom Pekerjaan — pemeran dari MyDramaList belum punya data
            ini, jadi mereka hanya tampil di Semua.
          </p>
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari pemeran…"
            aria-label="Cari pemeran"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {hasActiveFilter && (
          <Button variant="ghost" onClick={resetFilters}>
            Reset filter
          </Button>
        )}
        {data && !isPending && (
          <p className="text-sm text-[rgb(var(--color-text-muted))]" role="status">
            {data.total} pemeran
          </p>
        )}
      </div>

      {isPending ? (
        <CardGridSkeleton count={8} />
      ) : isError ? (
        <EmptyState
          title="Gagal memuat pemeran"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="Belum ada pemeran"
          description={
            favoriteOnly
              ? occupationFilter === ''
                ? 'Belum ada pemeran favorit. Tandai hati di foto pemeran untuk menambahkan.'
                : `Belum ada ${occupationFilter === 'Aktris' ? 'aktris' : 'aktor'} favorit dengan data Pekerjaan terisi.`
              : hasActiveFilter
                ? 'Tidak ada pemeran yang cocok dengan filter ini. Coba reset filter.'
                : 'Belum ada pemeran tercatat.'
          }
          action={
            hasActiveFilter ? <Button onClick={resetFilters}>Reset filter</Button> : undefined
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.items.map((person) => {
              const portraitSrc = resolvePortraitSrc(person.profilePath);
              return (
                <Link key={person.id} to={`/persons/${person.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <div className="flex items-start gap-3">
                      {portraitSrc ? (
                        <img
                          src={portraitSrc}
                          alt={`Potret ${person.name}`}
                          loading="lazy"
                          decoding="async"
                          className="aspect-[3/4] w-16 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                        />
                      ) : (
                        <div className="flex aspect-[3/4] w-16 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                          {initials(person.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="break-words font-medium leading-snug">{person.name}</p>
                        {person.occupation ? (
                          <p className="mt-0.5 truncate text-xs text-[rgb(var(--color-text-muted))]">
                            {person.occupation}
                          </p>
                        ) : null}
                        {person.nationality ? (
                          <p className="mt-0.5 truncate text-xs text-[rgb(var(--color-text-muted))]">
                            {person.nationality}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    {favoriteToggle(person)}
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="pemeran"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
