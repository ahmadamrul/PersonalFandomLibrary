import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Search as SearchIcon } from "lucide-react";
import {
  groupSearchResults,
  searchAll,
  searchResultLink,
  SEARCH_TYPES,
} from "../lib/tracking";
import { Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";
import { IS_PUBLIC_BUILD } from "../lib/appMode";

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

/**
 * Tipe hasil pencarian yang boleh tampil di mode publik. Notes, teori,
 * dan diskusi adalah data personal — tidak pernah ditampilkan di publik.
 * Universe, event, lokasi, dan organisasi adalah data wiki, jadi boleh
 * tampil di publik (API /api/search mengindeks 10 tipe sejak migrasi
 * 0008; mode publik di API menolak note/theory/discussion).
 */
const PUBLIC_SEARCH_TYPE_VALUES = [
  "work",
  "character",
  "wiki",
  "universe",
  "location",
  "organization",
  "event",
];

export default function Search() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParam = searchParams.get("q") ?? "";
  const typeParam = searchParams.get("type") ?? "";
  // Mode publik: paksa tipe pencarian ke entitas publik saja — tipe
  // personal di URL (mis. ?type=note) diabaikan.
  const effectiveType =
    IS_PUBLIC_BUILD && !PUBLIC_SEARCH_TYPE_VALUES.includes(typeParam) ? "" : typeParam;
  const visibleSearchTypes = IS_PUBLIC_BUILD
    ? SEARCH_TYPES.filter((type) => PUBLIC_SEARCH_TYPE_VALUES.includes(type.value))
    : SEARCH_TYPES;

  const [input, setInput] = useState(queryParam);
  const [debouncedQuery, setDebouncedQuery] = useState(queryParam.trim());

  // Sinkronkan input saat URL berubah (mis. dari kotak search di header).
  useEffect(() => {
    setInput(queryParam);
    setDebouncedQuery(queryParam.trim());
  }, [queryParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(input.trim());
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (input.trim()) next.set("q", input.trim());
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [input, setSearchParams]);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["search", debouncedQuery, effectiveType],
    queryFn: () =>
      searchAll({
        q: debouncedQuery,
        type: effectiveType || undefined,
        limit: 50,
      }),
    enabled: debouncedQuery.length > 0,
  });

  // Sabuk pengaman: hasil bertipe personal tidak pernah dirender di publik,
  // apa pun yang dikembalikan API.
  const groups = data
    ? groupSearchResults(
        IS_PUBLIC_BUILD
          ? data.results.filter((result) =>
              PUBLIC_SEARCH_TYPE_VALUES.includes(result.entityType),
            )
          : data.results,
      )
    : [];

  return (
    <div>
      <PageHeader
        title="Search"
        description={
          IS_PUBLIC_BUILD
            ? "Cari judul, karakter, halaman wiki, universe, lokasi, organisasi, dan event sekaligus."
            : "Cari judul, karakter, halaman wiki, catatan, teori, diskusi, universe, lokasi, organisasi, dan event sekaligus."
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            placeholder="Cari di seluruh library…"
            aria-label="Cari di seluruh library"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            autoFocus
          />
        </div>
        <select
          aria-label="Filter tipe"
          className={selectClass}
          value={effectiveType}
          onChange={(event) => {
            const next = new URLSearchParams(searchParams);
            if (event.target.value) next.set("type", event.target.value);
            else next.delete("type");
            setSearchParams(next, { replace: true });
          }}
        >
          <option value="">Semua tipe</option>
          {visibleSearchTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
      </div>

      {debouncedQuery.length === 0 ? (
        <EmptyState
          icon={<SearchIcon className="h-8 w-8" />}
          title="Ketik kata kunci untuk mencari"
          description={
            IS_PUBLIC_BUILD
              ? "Hasilnya dikelompokkan per tipe: karya, karakter, dan wiki."
              : "Hasilnya dikelompokkan per tipe: karya, karakter, wiki, notes, teori, diskusi, dan universe."
          }
        />
      ) : isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal mencari"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<SearchIcon className="h-8 w-8" />}
          title={`Tidak ada hasil untuk "${debouncedQuery}"`}
          description="Coba kata kunci lain atau hapus filter tipe."
        />
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.type}>
              <h2 className="mb-3 text-lg font-semibold">
                {group.label}{" "}
                <span className="text-sm font-normal text-[rgb(var(--color-text-muted))]">
                  ({group.items.length})
                </span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((result) => (
                  <Link key={`${result.entityType}-${result.id}`} to={searchResultLink(result)}>
                    <Card className="h-full transition-shadow hover:shadow-md">
                      <p className="font-medium leading-snug">{result.title}</p>
                      {result.snippet ? (
                        <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                          {result.snippet}
                        </p>
                      ) : null}
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
