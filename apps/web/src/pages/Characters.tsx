import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Heart, Plus, Users } from 'lucide-react';
import {
  isCharacterClickable,
  listCharacters,
  linkedWorkTitle,
  setCharacterFavorite,
  setCharacterImportance,
  useWorkOptions,
  type Character,
} from '../lib/knowledge';
import {
  Badge,
  Button,
  Card,
  CardGridSkeleton,
  EmptyState,
  Input,
  PageHeader,
} from '../components/ui';
import Pagination from '../components/Pagination';
import FavoriteHeart from '../components/FavoriteHeart';
import { resolvePortraitSrc } from '../lib/covers';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { applyCharacterFavoriteOptimistic, invalidateCharacterFavorite } from '../lib/favorites';
import { MEDIA_TYPES } from '@pfl/shared';
import MediaFilter from '../components/MediaFilter';
import { mediaFilterOptionsFromCounts } from '../lib/mediaFilter';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL halaman Karakter (v1.8.10): tanpa param = semua. */
const CHARACTER_FILTER_DEFAULTS = { media: '', work: '', favorite: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function Characters() {
  const queryClient = useQueryClient();
  // Mode Edit (v1.7.9): toggle penting/tidak per karakter hanya
  // muncul di sini — nama pendukung tidak penting tidak bisa
  // diklik, jadi koreksinya harus bisa dari daftar ini.
  const [editMode, setEditMode] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan): media, karya,
  // favorit + halaman — BACK/FORWARD mengembalikan filter yang sama.
  const {
    values: urlFilters,
    setFilter,
    setFilters,
    resetFilters: resetUrlFilters,
  } = useUrlFilters(CHARACTER_FILTER_DEFAULTS);
  const workId = urlFilters.work;
  const mediaType = urlFilters.media;
  // Filter Favorit (v1.8.4, privat saja). Di build publik param
  // ?favorite= di URL sengaja diabaikan — favorit itu data pribadi.
  const favoriteOnly = !IS_PUBLIC_BUILD && urlFilters.favorite === 'true';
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
    queryKey: ['characters', debouncedSearch, workId, mediaType, favoriteOnly, page],
    queryFn: () =>
      listCharacters({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        mediaType: mediaType || undefined,
        favorite: favoriteOnly || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  async function handleToggleImportance(character: Character): Promise<void> {
    setTogglingId(character.id);
    try {
      await setCharacterImportance(character.id, character.detailImportant !== 1);
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    } finally {
      setTogglingId(null);
    }
  }

  function importanceToggle(character: Character) {
    if (!editMode || IS_PUBLIC_BUILD || character.role === 'main') return null;
    const important = character.detailImportant === 1;
    return (
      <Button
        variant="ghost"
        className="mt-2 px-2 py-1 text-xs"
        disabled={togglingId === character.id}
        onClick={(event) => {
          // Sama seperti tombol favorit: di dalam <Link> kartu (v1.8.9).
          event.preventDefault();
          event.stopPropagation();
          void handleToggleImportance(character);
        }}
      >
        {togglingId === character.id
          ? 'Menyimpan…'
          : important
            ? 'Jadikan teks biasa'
            : 'Tandai penting'}
      </Button>
    );
  }

  // Toggle favorit (v1.8.4): sekali klik, TANPA mode Edit — seperti
  // tombol +1 progress (v1.7.8). Privat saja; di build publik tombol
  // ini tidak dirender dan API tidak mengirim isFavorite.
  // v1.8.9: update cache optimistis dulu (detail + semua list karakter)
  // supaya status langsung benar di mana-mana — termasuk saat BACK dari
  // detail sebelum refetch selesai. Gagal PATCH = rollback + refetch
  // kebenaran server.
  async function handleToggleFavorite(character: Character): Promise<void> {
    const next = character.isFavorite !== 1;
    const rollback = applyCharacterFavoriteOptimistic(queryClient, character.id, next);
    setTogglingId(character.id);
    try {
      await setCharacterFavorite(character.id, next);
    } catch {
      rollback();
    } finally {
      setTogglingId(null);
      invalidateCharacterFavorite(queryClient, character.id);
    }
  }

  function favoriteToggle(character: Character) {
    if (IS_PUBLIC_BUILD) return null;
    const favorite = character.isFavorite === 1;
    return (
      <Button
        variant="ghost"
        className="mt-2 px-2 py-1 text-xs"
        aria-label={
          favorite
            ? `Hapus ${character.name} dari favorit`
            : `Tandai ${character.name} sebagai favorit`
        }
        aria-pressed={favorite}
        disabled={togglingId === character.id}
        onClick={(event) => {
          // Tombol ini berada di dalam <Link> kartu: hentikan bubbling
          // supaya klik tidak ikut menavigasi ke detail (v1.8.9).
          event.preventDefault();
          event.stopPropagation();
          void handleToggleFavorite(character);
        }}
      >
        <FavoriteHeart filled={favorite} className="h-4 w-4" />
        {togglingId === character.id ? 'Menyimpan…' : favorite ? 'Favorit' : 'Favoritkan'}
      </Button>
    );
  }

  // Hitungan chip per tipe media karya asal: total API limit=1 per
  // tipe; chip hanya untuk tipe yang ada karakternya.
  const mediaCountsQuery = useQuery({
    queryKey: ['characters', 'media-counts'],
    queryFn: async () => {
      const entries = await Promise.all(
        MEDIA_TYPES.map(async (type) => {
          const result = await listCharacters({ mediaType: type, limit: 1 });
          return [type, result.total] as const;
        }),
      );
      const all = await listCharacters({ limit: 1 });
      return { counts: new Map<string, number>(entries), total: all.total };
    },
    staleTime: 60_000,
  });

  const hasActiveFilter = Boolean(debouncedSearch || workId || mediaType || favoriteOnly);
  function resetFilters() {
    setSearch('');
    setDebouncedSearch('');
    prevSearchRef.current = '';
    resetUrlFilters();
  }

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Karakter"
        description="Semua karakter dari judul yang kamu ikuti."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => setEditMode((v) => !v)}>
                {editMode ? 'Selesai' : 'Edit'}
              </Button>
              {editMode && (
                <Link to="/characters/new">
                  <Button>
                    <Plus className="h-4 w-4" /> Tambah Karakter
                  </Button>
                </Link>
              )}
            </div>
          )
        }
      />

      <div className="mb-4">
        <MediaFilter
          options={mediaFilterOptionsFromCounts(
            mediaCountsQuery.data?.counts ?? new Map(),
            mediaCountsQuery.data?.total,
          )}
          value={mediaType}
          onChange={(next) => {
            setFilters({ media: next, page: '1' });
          }}
        />
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari karakter…"
            aria-label="Cari karakter"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <select
          aria-label="Filter karya"
          className={selectClass}
          value={workId}
          onChange={(event) => {
            setFilters({ work: event.target.value, page: '1' });
          }}
        >
          <option value="">Semua karya</option>
          {works.map((work) => (
            <option key={work.id} value={work.id}>
              {work.title}
            </option>
          ))}
        </select>
        {!IS_PUBLIC_BUILD && (
          <Button
            variant={favoriteOnly ? 'primary' : 'ghost'}
            aria-pressed={favoriteOnly}
            onClick={() => {
              setFilters({ favorite: favoriteOnly ? '' : 'true', page: '1' });
            }}
          >
            {/* Sengaja Heart polos, bukan FavoriteHeart: saat filter
                aktif tombolnya primary (hati putih di atas warna) —
                gradien merah di sini justru merusak kontras. */}
            <Heart
              className="h-4 w-4"
              fill={favoriteOnly ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            Favorit
          </Button>
        )}
        {hasActiveFilter && (
          <Button variant="ghost" onClick={resetFilters}>
            Reset filter
          </Button>
        )}
        {data && !isPending && (
          <p className="text-sm text-[rgb(var(--color-text-muted))]" role="status">
            {data.total} karakter
          </p>
        )}
      </div>

      {isPending ? (
        <CardGridSkeleton count={8} />
      ) : isError ? (
        <EmptyState
          title="Gagal memuat karakter"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="Belum ada karakter"
          description={
            hasActiveFilter
              ? 'Tidak ada karakter yang cocok dengan filter ini. Coba reset filter.'
              : IS_PUBLIC_BUILD
                ? 'Belum ada karakter tercatat.'
                : 'Tambahkan karakter pertama kamu dari tombol Tambah Karakter.'
          }
          action={
            IS_PUBLIC_BUILD ? undefined : (
              <Link to="/characters/new">
                <Button>Tambah Karakter</Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.items.map((character) => {
              const workTitle = linkedWorkTitle(character, works);
              // v1.7.3: portraitPath tersimpan relatif ("portraits/<file>")
              // — harus lewat resolvePortraitSrc supaya tampil.
              const portraitSrc = resolvePortraitSrc(character.portraitPath);
              // Pendukung yang tidak terlalu penting (v1.7.8): cukup
              // nama teks biasa, tidak bisa diklik, tanpa detail.
              if (!isCharacterClickable(character)) {
                return (
                  <Card key={character.id} className="h-full">
                    <p className="break-words font-medium leading-snug">{character.name}</p>
                    {workTitle ? (
                      <div className="mt-2">
                        <Badge>{workTitle}</Badge>
                      </div>
                    ) : null}
                    {favoriteToggle(character)}
                    {importanceToggle(character)}
                  </Card>
                );
              }
              return (
                <Link key={character.id} to={`/characters/${character.id}`}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <div className="flex items-start gap-3">
                      {portraitSrc ? (
                        <img
                          src={portraitSrc}
                          alt={`Potret ${character.name}`}
                          loading="lazy"
                          decoding="async"
                          className="aspect-[3/4] w-16 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                        />
                      ) : (
                        <div className="flex aspect-[3/4] w-16 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                          {initials(character.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="break-words font-medium leading-snug">{character.name}</p>
                        {character.altNames && character.altNames.length > 0 ? (
                          <p className="mt-0.5 truncate text-xs text-[rgb(var(--color-text-muted))]">
                            {character.altNames.join(', ')}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    {workTitle ? (
                      <div className="mt-3">
                        <Badge>{workTitle}</Badge>
                      </div>
                    ) : null}
                    <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {character.description || 'Belum ada deskripsi.'}
                    </p>
                    {favoriteToggle(character)}
                    {importanceToggle(character)}
                  </Card>
                </Link>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="karakter"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
