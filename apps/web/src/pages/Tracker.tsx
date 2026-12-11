import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Minus, Plus, Target, Trash2 } from 'lucide-react';
import { PROGRESS_STATUSES, type ProgressStatus } from '@pfl/shared';
import {
  createGoal,
  deleteGoal,
  goalKindLabel,
  GOAL_KINDS,
  listGoals,
  listProgress,
  listProgressHistory,
  progressStatusMeta,
  progressWorkTitle,
  progressNotes,
  workProgressPercent,
  updateProgress,
  type GoalKind,
  type Progress,
  type ProgressHistoryItem,
} from '../lib/tracking';
import { useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import Pagination from '../components/Pagination';

const PAGE_LIMIT = 12;

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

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
  return parts.length > 0 ? parts.join(' · ') : 'Belum mulai';
}

function startOfWeekMs(now: Date): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Senin = awal minggu (0=Minggu -> mundur 6 hari).
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start.getTime();
}

function startOfMonthMs(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

/**
 * Kenaikan chapter/episode sejak `since`, dari riwayat progress.
 * Baseline = nilai terakhir sebelum `since`; bila tidak ada riwayat
 * sebelum itu, baseline 0 bila progress dibuat di dalam periode, kalau
 * tidak delta dihitung 0 (jujur: tidak diketahui, bukan ditebak).
 */
function periodDelta(
  history: ProgressHistoryItem[],
  progresses: Progress[],
  field: 'chapter' | 'episode',
  since: number,
): number {
  const createdAtByProgress = new Map<string, number>();
  for (const progress of progresses) {
    createdAtByProgress.set(progress.id, Number(progress.createdAt ?? 0));
  }
  const byProgress = new Map<string, ProgressHistoryItem[]>();
  for (const entry of history) {
    const list = byProgress.get(entry.progressId) ?? [];
    list.push(entry);
    byProgress.set(entry.progressId, list);
  }
  let total = 0;
  for (const [progressId, entries] of byProgress) {
    const sorted = [...entries].sort((a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0));
    const inWindow = sorted.filter((entry) => Number(entry.createdAt ?? 0) >= since);
    if (inWindow.length === 0) continue;
    const latest = inWindow[inWindow.length - 1];
    const latestValue = Number(latest?.[field] ?? 0);
    const beforeWindow = sorted.filter((entry) => Number(entry.createdAt ?? 0) < since);
    let baseline: number;
    if (beforeWindow.length > 0) {
      baseline = Number(beforeWindow[beforeWindow.length - 1]?.[field] ?? 0);
    } else if ((createdAtByProgress.get(progressId) ?? 0) >= since) {
      baseline = 0;
    } else {
      // Progress sudah ada sebelum periode tapi tanpa riwayat: tidak tahu.
      baseline = latestValue;
    }
    total += Math.max(0, latestValue - baseline);
  }
  return total;
}

function goalCurrent(
  kind: GoalKind,
  period: 'week' | 'month',
  history: ProgressHistoryItem[],
  progresses: Progress[],
  now: Date,
): number {
  const since = period === 'month' ? startOfMonthMs(now) : startOfWeekMs(now);
  if (kind === 'chapters_per_week') {
    return periodDelta(history, progresses, 'chapter', since);
  }
  if (kind === 'episodes_per_week') {
    return periodDelta(history, progresses, 'episode', since);
  }
  if (kind === 'works_per_month') {
    return progresses.filter((progress) => {
      if (progress.status !== 'completed') return false;
      const doneAt = Number(progress.completedAt ?? progress.updatedAt ?? 0);
      return doneAt >= since;
    }).length;
  }
  return 0;
}

export default function Tracker() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [newGoalKind, setNewGoalKind] = useState<GoalKind>('chapters_per_week');
  const [newGoalTarget, setNewGoalTarget] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  // Mode Edit (v1.7.8): hapus/tambah goal hanya setelah klik Edit.
  const [editMode, setEditMode] = useState(false);
  const queryClient = useQueryClient();

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['progress', status, page],
    queryFn: () =>
      listProgress({
        status: status || undefined,
        sort: 'newest',
        page,
        limit: PAGE_LIMIT,
      }),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  // Goals: target mingguan/bulanan + progres periode berjalan dari riwayat.
  const goalsQuery = useQuery({
    queryKey: ['goals'],
    queryFn: listGoals,
    retry: false,
  });
  const historyQuery = useQuery({
    queryKey: ['progress-history', 'goals'],
    queryFn: () => listProgressHistory({ limit: 100 }),
    retry: false,
  });
  const goals = goalsQuery.data ?? [];
  const allHistory = historyQuery.data?.items ?? [];
  // Semua progress (bukan cuma halaman 1) supaya hitung goal tidak kelewat.
  const goalsProgressQuery = useQuery({
    queryKey: ['progress', 'goals-all'],
    queryFn: () => listProgress({ sort: 'newest', page: 1, limit: 100 }),
    retry: false,
  });
  const allProgress = goalsProgressQuery.data?.items ?? [];

  const createGoalMutation = useMutation({
    mutationFn: () =>
      createGoal({
        kind: newGoalKind,
        targetValue: Number(newGoalTarget),
        period: GOAL_KINDS.find((entry) => entry.value === newGoalKind)?.period ?? 'week',
      }),
    onSuccess: () => {
      setGoalError(null);
      setNewGoalTarget('');
      void queryClient.invalidateQueries({ queryKey: ['goals'] });
    },
    onError: (mutationError) => {
      setGoalError(mutationError instanceof Error ? mutationError.message : 'Gagal menambah goal.');
    },
  });

  const deleteGoalMutation = useMutation({
    mutationFn: (goalId: string) => deleteGoal(goalId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['goals'] });
    },
  });

  const bumpMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: { currentChapter?: number; currentEpisode?: number };
    }) => updateProgress(id, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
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
          <>
            <Link to="/tracker/new">
              <Button>
                <Plus className="h-4 w-4" /> Tambah Progress
              </Button>
            </Link>
            <Button variant="ghost" onClick={() => setEditMode((prev) => !prev)}>
              {editMode ? 'Selesai' : 'Edit'}
            </Button>
          </>
        }
      />

      <div className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">Goals</h2>
        {goalsQuery.isPending ? (
          <div className="flex items-center py-4">
            <Spinner className="h-6 w-6" />
          </div>
        ) : goals.length === 0 ? (
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada goal. Target mingguan/bulanan di bawah ini cuma pengingat santai — bukan
            keharusan.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {goals.map((goal) => {
              const current =
                goal.kind === 'custom'
                  ? 0
                  : goalCurrent(goal.kind, goal.period, allHistory, allProgress, new Date());
              const percent =
                goal.kind === 'custom' || goal.targetValue <= 0
                  ? 0
                  : Math.min(100, Math.round((current / goal.targetValue) * 100));
              const workTitle = goal.workId
                ? works.find((work) => work.id === goal.workId)?.title
                : null;
              return (
                <Card key={goal.id}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{goalKindLabel(goal.kind)}</p>
                    {editMode && (
                    <button
                      type="button"
                      aria-label={`Hapus goal ${goalKindLabel(goal.kind)}`}
                      disabled={deleteGoalMutation.isPending}
                      onClick={() => deleteGoalMutation.mutate(goal.id)}
                      className="rounded p-1 text-[rgb(var(--color-text-muted))] hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    )}
                  </div>
                  {workTitle ? (
                    <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">{workTitle}</p>
                  ) : null}
                  {goal.kind === 'custom' ? (
                    <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
                      Target custom {goal.targetValue} per{' '}
                      {goal.period === 'month' ? 'bulan' : 'minggu'} — progres tidak dihitung
                      otomatis.
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm tabular-nums">
                        {current} / {goal.targetValue} ·{' '}
                        {goal.period === 'month' ? 'bulan ini' : 'minggu ini'}
                      </p>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
                        Dihitung dari riwayat progress.
                      </p>
                    </>
                  )}
                </Card>
              );
            })}
          </div>
        )}
        {editMode && (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const target = Number(newGoalTarget);
            if (!Number.isInteger(target) || target <= 0) {
              setGoalError('Target harus bilangan bulat lebih dari 0.');
              return;
            }
            createGoalMutation.mutate();
          }}
        >
          <div>
            <label htmlFor="goal-kind" className="mb-1 block text-sm font-medium">
              Jenis goal
            </label>
            <select
              id="goal-kind"
              aria-label="Jenis goal"
              className={selectClass}
              value={newGoalKind}
              onChange={(event) => setNewGoalKind(event.target.value as GoalKind)}
            >
              {GOAL_KINDS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="goal-target" className="mb-1 block text-sm font-medium">
              Target
            </label>
            <Input
              id="goal-target"
              type="number"
              min={1}
              placeholder="mis. 10"
              aria-label="Target goal"
              className="w-28"
              value={newGoalTarget}
              onChange={(event) => setNewGoalTarget(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={createGoalMutation.isPending}>
            {createGoalMutation.isPending ? 'Menambah…' : 'Tambah Goal'}
          </Button>
          {goalError ? <p className="text-sm text-red-600">{goalError}</p> : null}
        </form>
        )}
      </div>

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
          description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
          action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Target className="h-8 w-8" />}
          title="Belum ada progress"
          description={
            status
              ? 'Tidak ada progress dengan status ini.'
              : 'Tambahkan progress pertama kamu — pilih karya, lalu catat chapter/episode terakhir.'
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
              const work = works.find((item) => item.id === progress.workId);
              const percent = work ? workProgressPercent(progress, work) : null;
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
                    {percent !== null ? ` · ${percent}%` : ''}
                  </p>
                  {percent !== null ? (
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  ) : null}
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
