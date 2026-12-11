import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import { getInsights, INSIGHT_CATEGORIES, totalInsights } from '../lib/insights';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

/**
 * Halaman Data Quality — semua kategori /api/insights + penjelasan +
 * tombol ke record terkait. Sengaja TIDAK ada tombol auto-merge atau
 * hapus: duplikat dan temuan lain dicek manual satu per satu.
 */
export default function Health({ embedded = false }: { embedded?: boolean }) {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['insights'],
    queryFn: getInsights,
    retry: false,
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div>
        {!embedded && (
          <PageHeader title="Kualitas Data" description="Temuan kualitas data perpustakaan kamu." />
        )}
        <EmptyState
          icon={<HeartPulse className="h-8 w-8" />}
          title="Wawasan belum tersedia"
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      </div>
    );
  }

  const total = totalInsights(data);

  return (
    <div>
      {!embedded && (
        <PageHeader
          title="Kualitas Data"
          description="Temuan kualitas data library kamu — dihitung dari database asli, bukan karangan."
        />
      )}

      {total === 0 ? (
        <EmptyState
          icon={<HeartPulse className="h-8 w-8" />}
          title="Data bersih"
          description="Tidak ada temuan kualitas data saat ini. Semua karya punya cover, deskripsi, dan metadata; semua karakter punya relasi; tidak ada teori yang menggantung atau kemungkinan duplikat."
        />
      ) : (
        <>
          <p className="mb-6 text-sm text-[rgb(var(--color-text-muted))]">
            Total {total} temuan. Klik sebuah record untuk memperbaikinya secara manual — tidak ada
            perbaikan otomatis di halaman ini.
          </p>
          <div className="space-y-4">
            {INSIGHT_CATEGORIES.map(({ key, label, description }) => {
              const count = data.counts[key] ?? 0;
              if (count === 0) return null;
              const items = data.items[key] ?? [];
              return (
                <Card key={key}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="text-base font-semibold">{label}</h2>
                    <span className="text-2xl font-bold tabular-nums">{count}</span>
                  </div>
                  <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">{description}</p>
                  {items.length > 0 ? (
                    <ul className="mt-3 space-y-1.5">
                      {items.map((item) => (
                        <li key={item.id} className="text-sm">
                          <Link to={item.href} className="font-medium text-accent hover:underline">
                            {item.label}
                          </Link>
                          {item.duplicateOf ? (
                            <span className="text-[rgb(var(--color-text-muted))]">
                              {' '}
                              — kemungkinan duplikat dari{' '}
                              <Link
                                to={`/library/${item.duplicateOf.id}`}
                                className="text-accent hover:underline"
                              >
                                {item.duplicateOf.label}
                              </Link>
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {count > items.length ? (
                    <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
                      Menampilkan {items.length} dari {count} — sisanya bisa dicari dari halaman
                      terkait.
                    </p>
                  ) : null}
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
