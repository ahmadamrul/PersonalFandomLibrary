import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BookOpen, Globe, Library as LibraryIcon, Users } from 'lucide-react';
import { getDashboard } from '../lib/api';
import { listCharacters } from '../lib/knowledge';
import { listWorks } from '../lib/works';
import { Badge, Button, Card, Spinner } from '../components/ui';
import { resolveCoverSrc, resolvePortraitSrc } from '../lib/covers';
import { CoverImage } from '../components/CoverImage';
import { MEDIA_TABS } from './Library';
import {
  formatLabel,
  formatMediaTypeLabel,
  formatWorkStatusLabel,
} from '../lib/labels';

/**
 * Beranda publik (build "public") — gaya wiki Fandom, baca saja.
 *
 * Dipakai sebagai index route di router publik (router-public.tsx).
 * Semua konten dari API yang sudah ada; tidak ada data personal
 * (progress, rating pribadi, notes) yang ditampilkan di sini.
 * Semua link mengarah ke rute publik saja.
 */

function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export default function PublicHome() {
  // Karya unggulan: rating tertinggi (sort "rating" sudah didukung API).
  const featuredQuery = useQuery({
    queryKey: ['public-home', 'featured'],
    queryFn: () => listWorks({ sort: 'rating', limit: 6 }),
    staleTime: 60_000,
  });

  // Karakter populer: ambil beberapa karakter pertama (tidak ada metrik
  // popularitas di API, jadi tampilkan yang terbaru dari list).
  const charactersQuery = useQuery({
    queryKey: ['public-home', 'characters'],
    queryFn: () => listCharacters({ limit: 8, page: 1 }),
    staleTime: 60_000,
  });

  // Update terbaru + hitungan koleksi dari /api/dashboard.
  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
    staleTime: 60_000,
  });

  const featured = featuredQuery.data?.items ?? [];
  const characters = charactersQuery.data?.items ?? [];
  const recentlyAdded = dashboardQuery.data?.recentlyAdded ?? [];
  const stats = dashboardQuery.data;

  return (
    <div>
      {/* Hero */}
      <section className="mb-8 rounded-lg border border-[rgb(var(--color-border))] bg-surface px-6 py-8 text-center">
        <p className="text-4xl font-bold tracking-tight">PFL</p>
        <h1 className="mt-1 text-xl font-semibold">Personal Fandom Library</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
          Ensiklopedia pribadi — semua lore, karakter, universe, dan timeline dari judul-judul yang
          diikuti, dalam satu tempat.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Badge>Mode Publik — tampilan baca saja</Badge>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Link to="/library">
            <Button>Jelajahi Perpustakaan</Button>
          </Link>
        </div>
        {stats ? (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-[rgb(var(--color-text-muted))]">
            <span>
              <span className="font-semibold text-[rgb(var(--color-text))]">{stats.works}</span>{' '}
              karya
            </span>
            <span>
              <span className="font-semibold text-[rgb(var(--color-text))]">
                {stats.characters}
              </span>{' '}
              karakter
            </span>
            <span>
              <span className="font-semibold text-[rgb(var(--color-text))]">{stats.universes}</span>{' '}
              semesta
            </span>
            <span>
              <span className="font-semibold text-[rgb(var(--color-text))]">{stats.events}</span>{' '}
              peristiwa
            </span>
          </div>
        ) : null}
      </section>

      {/* Karya unggulan */}
      <section className="mb-8">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Karya Unggulan</h2>
          <Link to="/library" className="text-sm font-medium text-accent hover:underline">
            Lihat semua →
          </Link>
        </div>
        {featuredQuery.isPending ? (
          <div className="flex items-center justify-center py-8">
            <Spinner className="h-6 w-6" />
          </div>
        ) : featured.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">Belum ada karya di perpustakaan.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((work) => (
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
                        (v1.6.4) — sama seperti kartu grid Library. */}
                    <p
                      className="line-clamp-2 min-h-[2.75rem] font-medium leading-snug"
                      title={work.title}
                    >
                      {work.title}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge>{formatMediaTypeLabel(work.mediaType)}</Badge>
                      <Badge>{formatWorkStatusLabel(work.status)}</Badge>
                    </div>
                    {work.releaseYear ? (
                      <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
                        {work.releaseYear}
                      </p>
                    ) : null}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Jelajahi per kategori */}
      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">Jelajahi per Kategori</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {MEDIA_TABS.filter((tab) => tab.id !== 'all').map((tab) => (
            <Link key={tab.id} to={`/library?tab=${tab.id}`}>
              <Card className="flex h-full items-center gap-3 transition-shadow hover:shadow-md">
                <LibraryIcon className="h-5 w-5 shrink-0 text-accent" />
                <span className="font-medium">{tab.label}</span>
              </Card>
            </Link>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Link to="/characters">
            <Card className="flex h-full items-center gap-3 transition-shadow hover:shadow-md">
              <Users className="h-5 w-5 shrink-0 text-accent" />
              <span className="font-medium">Karakter</span>
            </Card>
          </Link>
          <Link to="/wiki">
            <Card className="flex h-full items-center gap-3 transition-shadow hover:shadow-md">
              <BookOpen className="h-5 w-5 shrink-0 text-accent" />
              <span className="font-medium">Wiki</span>
            </Card>
          </Link>
          <Link to="/timeline">
            <Card className="flex h-full items-center gap-3 transition-shadow hover:shadow-md">
              <Globe className="h-5 w-5 shrink-0 text-accent" />
              <span className="font-medium">Linimasa</span>
            </Card>
          </Link>
        </div>
      </section>

      {/* Karakter populer */}
      <section className="mb-8">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Karakter Populer</h2>
          <Link to="/characters" className="text-sm font-medium text-accent hover:underline">
            Lihat semua →
          </Link>
        </div>
        {charactersQuery.isPending ? (
          <div className="flex items-center justify-center py-8">
            <Spinner className="h-6 w-6" />
          </div>
        ) : characters.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada karakter tercatat.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {characters.map((character) => (
              <Link key={character.id} to={`/characters/${character.id}`}>
                <Card className="h-full transition-shadow hover:shadow-md">
                  <div className="flex items-start gap-3">
                    {resolvePortraitSrc(character.portraitPath) ? (
                      <img
                        src={resolvePortraitSrc(character.portraitPath) ?? undefined}
                        alt={`Potret ${character.name}
                        loading="lazy"
                        decoding="async"`}
                        className="aspect-[3/4] w-16 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                      />
                    ) : (
                      <div className="flex aspect-[3/4] w-16 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                        {initials(character.name)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-medium leading-snug">{character.name}</p>
                      {character.workTitle ? (
                        <p className="mt-0.5 truncate text-xs text-[rgb(var(--color-text-muted))]">
                          {character.workTitle}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                    {character.description || 'Belum ada deskripsi.'}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Update terbaru */}
      <section>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Pembaruan Terbaru</h2>
          <Link to="/library" className="text-sm font-medium text-accent hover:underline">
            Perpustakaan →
          </Link>
        </div>
        {dashboardQuery.isPending ? (
          <div className="flex items-center justify-center py-8">
            <Spinner className="h-6 w-6" />
          </div>
        ) : recentlyAdded.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada karya yang baru ditambahkan.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentlyAdded.slice(0, 6).map((item) => (
              <Link key={item.id} to={`/library/${item.id}`}>
                <Card className="h-full transition-shadow hover:shadow-md">
                  <p className="font-medium leading-snug">{item.title}</p>
                  <p className="mt-1 text-sm capitalize text-[rgb(var(--color-text-muted))]">
                    {formatMediaTypeLabel(item.mediaType)}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
