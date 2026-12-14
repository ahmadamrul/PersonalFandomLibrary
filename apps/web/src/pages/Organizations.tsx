import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, Users } from 'lucide-react';
import {
  listOrganizations,
  linkedWorkTitle,
  useWorkOptions,
  type Organization,
} from '../lib/knowledge';
import { resolvePortraitSrc } from '../lib/covers';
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
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';

/** Default filter URL (v1.8.10): tanpa param = semua. */
const ORGANIZATION_FILTER_DEFAULTS = { work: '', page: '1' };

const PAGE_LIMIT = 12;

const selectClass =
  'min-h-10 max-w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

function OrganizationCard({
  organization,
  workTitle,
}: {
  organization: Organization;
  workTitle: string | null;
}) {
  const members = organization.members ?? [];
  const memberCount = organization.memberCount ?? members.length;
  return (
    <Card className="flex h-full flex-col transition-shadow hover:shadow-md">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-[rgb(var(--color-text-muted))]">
          <Building2 className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <Link
            to={`/organizations/${organization.id}`}
            className="break-words font-semibold leading-snug text-accent hover:underline"
          >
            {organization.name}
          </Link>
          {organization.parentName && organization.parentId ? (
            <p className="mt-0.5 break-words text-xs text-[rgb(var(--color-text-muted))]">
              Bagian dari{' '}
              <Link
                to={`/organizations/${organization.parentId}`}
                className="font-medium hover:underline"
              >
                {organization.parentName}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <p className="mt-3 line-clamp-3 break-words text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
        {organization.description || 'Belum ada deskripsi.'}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {workTitle && organization.workId ? (
          <Link to={`/library/${organization.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {organization.universeId ? (
          <Link to={`/universes/${organization.universeId}`}>
            <Badge>{organization.universeName || 'Semesta'}</Badge>
          </Link>
        ) : null}
        {organization.childCount ? <Badge>{organization.childCount} sub-organisasi</Badge> : null}
      </div>

      {memberCount > 0 ? (
        <div className="mt-4 border-t border-[rgb(var(--color-border))] pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
            <Users className="h-3.5 w-3.5" aria-hidden="true" /> Anggota ({memberCount})
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {members.slice(0, 5).map((member) => {
              const portraitSrc = resolvePortraitSrc(member.portraitPath);
              const chip = (
                <>
                  {portraitSrc ? (
                    <img
                      src={portraitSrc}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/4] w-5 shrink-0 rounded-md object-cover object-top"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex aspect-[3/4] w-5 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-bold text-[rgb(var(--color-text-muted))]"
                    >
                      {initials(member.name)}
                    </span>
                  )}
                  <span className="break-words">{member.name}</span>
                </>
              );
              const chipClass =
                'inline-flex max-w-full items-center gap-1.5 rounded-full border border-[rgb(var(--color-border))] py-0.5 pl-0.5 pr-2.5 text-xs font-medium';
              return (
                <li key={member.id}>
                  {member.detailImportant === false ? (
                    <span className={chipClass}>{chip}</span>
                  ) : (
                    <Link to={`/characters/${member.id}`} className={`${chipClass} hover:bg-muted`}>
                      {chip}
                    </Link>
                  )}
                </li>
              );
            })}
            {memberCount > 5 ? (
              <li>
                <Link
                  to={`/organizations/${organization.id}`}
                  className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium hover:underline"
                >
                  +{memberCount - 5} lainnya
                </Link>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

export default function Organizations() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(ORGANIZATION_FILTER_DEFAULTS);
  const workId = urlFilters.work;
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
    queryKey: ['organizations', debouncedSearch, workId, page],
    queryFn: () =>
      listOrganizations({
        q: debouncedSearch || undefined,
        workId: workId || undefined,
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  // Kelompokkan per karya (fallback semesta) supaya daftar panjang
  // gampang dipindai; urutan kelompok mengikuti kemunculan pertama.
  const groups: Array<{
    label: string;
    items: Array<{ organization: Organization; workTitle: string | null }>;
  }> = [];
  for (const organization of data?.items ?? []) {
    const workTitle = organization.workTitle ?? linkedWorkTitle(organization, works);
    const label = workTitle ?? organization.universeName ?? 'Tanpa karya terkait';
    const group = groups.find((candidate) => candidate.label === label);
    if (group) group.items.push({ organization, workTitle });
    else groups.push({ label, items: [{ organization, workTitle }] });
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl">
      <PageHeader
        title="Organisasi"
        description="Kelompok, guild, faksi, dan organisasi di dalam ceritamu — dikelompokkan per karya."
      />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="min-w-52 flex-1">
          <label htmlFor="cari-organisasi" className="mb-1 block text-sm font-medium">
            Cari
          </label>
          <Input
            id="cari-organisasi"
            type="search"
            placeholder="Cari organisasi…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="filter-karya-organisasi" className="mb-1 block text-sm font-medium">
            Karya
          </label>
          <select
            id="filter-karya-organisasi"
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
        </div>
      </div>

      {isPending ? (
        <CardGridSkeleton count={6} />
      ) : isError ? (
        <EmptyState
          title="Gagal memuat organisasi"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-8 w-8" />}
          title="Belum ada organisasi"
          description={
            debouncedSearch || workId
              ? 'Tidak ada organisasi yang cocok dengan filter ini. Coba kata kunci lain atau hapus filter karya.'
              : 'Belum ada organisasi yang tercatat.'
          }
        />
      ) : (
        <>
          <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
            Menampilkan {data.items.length} dari {data.total} organisasi.
          </p>
          <div className="space-y-8">
            {groups.map((group) => (
              <section key={group.label} aria-label={`Organisasi dari ${group.label}`}>
                {groups.length > 1 ? (
                  <h2 className="mb-3 break-words text-lg font-semibold">
                    {group.label}{' '}
                    <span className="text-sm font-normal text-[rgb(var(--color-text-muted))]">
                      ({group.items.length})
                    </span>
                  </h2>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map(({ organization, workTitle }) => (
                    <OrganizationCard
                      key={organization.id}
                      organization={organization}
                      workTitle={workTitle}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="organisasi"
            onPageChange={(next) => setFilter('page', String(next))}
          />
        </>
      )}
    </div>
  );
}
