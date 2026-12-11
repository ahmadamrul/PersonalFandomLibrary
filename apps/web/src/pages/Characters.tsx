import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus, Users } from 'lucide-react';
import {
  isCharacterClickable,
  listCharacters,
  linkedWorkTitle,
  useWorkOptions,
} from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';
import { resolvePortraitSrc } from '../lib/covers';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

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
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [workId, setWorkId] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['characters', debouncedSearch, workId, page],
    queryFn: () =>
      listCharacters({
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
        title="Characters"
        description="Semua karakter dari judul yang kamu ikuti."
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <Link to="/characters/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Karakter
              </Button>
            </Link>
          )
        }
      />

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
          title="Gagal memuat karakter"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="Belum ada karakter"
          description={
            debouncedSearch || workId
              ? 'Tidak ada karakter yang cocok dengan filter ini.'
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
                    <p className="font-medium leading-snug">{character.name}</p>
                    {workTitle ? (
                      <div className="mt-2">
                        <Badge>{workTitle}</Badge>
                      </div>
                    ) : null}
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
                          className="h-14 w-14 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]">
                          {initials(character.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-medium leading-snug">{character.name}</p>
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
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
