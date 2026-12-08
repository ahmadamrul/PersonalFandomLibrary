import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Minus, Plus, Target } from "lucide-react";
import { PROGRESS_STATUSES, type ProgressStatus } from "@pfl/shared";
import {
  listProgress,
  progressStatusMeta,
  progressWorkTitle,
  progressNotes,
  updateProgress,
  type Progress,
} from "../lib/tracking";
import { useWorkOptions } from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";
import Pagination from "../components/Pagination";

const PAGE_LIMIT = 12;

const selectClass =
  "rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

function formatPosition(progress: Progress): string {
  const parts: string[] = [];
  if (progress.currentChapter !== null && progress.currentChapter !== undefined) {
    parts.push(`Ch. ${progress.currentChapter}`);
  }
  if (progress.currentEpisode !== null && progress.currentEpisode !== undefined) {
    parts.push(`Ep. ${progress.currentEpisode}`);
  }
  if (progress.currentVolume !== null && progress.currentVolume !== undefined) {
    parts.push(`Vol. ${progress.currentVolume}`);
  }
  if (progress.currentSeason !== null && progress.currentSeason !== undefined) {
    parts.push(`S${progress.currentSeason}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Belum mulai";
}

export default function Tracker() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["progress", status, page],
    queryFn: () =>
      listProgress({
        status: status || undefined,
        sort: "newest",
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const bumpMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: { currentChapter?: number; currentEpisode?: number };
    }) => updateProgress(id, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["progress"] });
    },
  });

  // Reset ke halaman 1 saat filter status berubah.
  useEffect(() => {
    setPage(1);
  }, [status]);

  return (
    <div>
      <PageHeader
        title="Tracker"
        description="Lacak progres baca dan tonton kamu — satu karya, satu progress."
        actions={
          <Link to="/tracker/new">
            <Button>
              <Plus className="h-4 w-4" /> Tambah Progress
            </Button>
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter status"
          className={selectClass}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">Semua status</option>
          {PROGRESS_STATUSES.map((progressStatus: ProgressStatus) => (
            <option key={progressStatus} value={progressStatus}>
              {progressStatusMeta(progressStatus).label}
            </option>
          ))}
        </select>
        {bumpMutation.isError ? (
          <p className="text-sm text-red-600">Gagal memperbarui progress. Coba lagi.</p>
        ) : null}
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat tracker"
          description={error instanceof Error ? error.message : "Terjadi kesalahan."}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Target className="h-8 w-8" />}
          title="Belum ada progress"
          description={
            status
              ? "Tidak ada progress dengan status ini."
              : "Tambahkan progress pertama kamu — pilih karya, lalu catat chapter/episode terakhir."
          }
          action={
            <Link to="/tracker/new">
              <Button>Tambah Progress</Button>
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((progress) => {
              const meta = progressStatusMeta(progress.status);
              const workTitle = progressWorkTitle(progress, works);
              const notes = progressNotes(progress);
              const chapter = progress.currentChapter ?? 0;
              const episode = progress.currentEpisode ?? 0;
              return (
                <Card key={progress.id} className="flex flex-col">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge className={meta.badgeClass}>{meta.label}</Badge>
                    {progress.rating !== null && progress.rating !== undefined ? (
                      <Badge>{progress.rating}/100</Badge>
                    ) : null}
                  </div>
                  <Link
                    to={`/library/${progress.workId}`}
                    className="mt-2 font-medium leading-snug hover:underline"
                  >
                    {workTitle}
                  </Link>
                  <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
                    {formatPosition(progress)}
                  </p>
                  {notes ? (
                    <p className="mt-2 line-clamp-3 text-sm text-[rgb(var(--color-text-muted))]">
                      {notes}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={bumpMutation.isPending}
                      onClick={() =>
                        bumpMutation.mutate({
                          id: progress.id,
                          patch: { currentChapter: chapter + 1 },
                        })
                      }
                    >
                      <Plus className="h-3 w-3" /> Ch.
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={bumpMutation.isPending || chapter <= 0}
                      onClick={() =>
                        bumpMutation.mutate({
                          id: progress.id,
                          patch: { currentChapter: Math.max(0, chapter - 1) },
                        })
                      }
                    >
                      <Minus className="h-3 w-3" /> Ch.
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={bumpMutation.isPending}
                      onClick={() =>
                        bumpMutation.mutate({
                          id: progress.id,
                          patch: { currentEpisode: episode + 1 },
                        })
                      }
                    >
                      <Plus className="h-3 w-3" /> Ep.
                    </Button>
                    <Link to={`/tracker/${progress.id}/edit`} className="ml-auto">
                      <Button variant="ghost" className="px-3 py-1 text-xs">
                        Update
                      </Button>
                    </Link>
                  </div>
                </Card>
              );
            })}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages ?? 1}
            total={data.total}
            label="progress"
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
