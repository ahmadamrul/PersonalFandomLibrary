import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import {
  createGoal,
  deleteGoal,
  goalKindLabel,
  GOAL_KINDS,
  listGoals,
  listProgress,
  listProgressHistory,
  type GoalKind,
  type Progress,
  type ProgressHistoryItem,
} from '../lib/tracking';
import type { Work } from '../lib/works';
import { Button, Card, Input, Spinner } from './ui';

/**
 * Panel Goals — dipindah dari halaman Tracker lama ke List Saya
 * (v1.8.0, Tracker diserap List Saya). Target mingguan/bulanan +
 * progres periode berjalan dari riwayat progress. Tambah/hapus goal
 * hanya di mode Edit panel ini.
 */

const selectClass =
  'rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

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

export default function GoalsPanel({ works }: { works: Work[] }) {
  const [newGoalKind, setNewGoalKind] = useState<GoalKind>('chapters_per_week');
  const [newGoalTarget, setNewGoalTarget] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const queryClient = useQueryClient();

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
  const goalsProgressQuery = useQuery({
    queryKey: ['progress', 'goals-all'],
    queryFn: () => listProgress({ sort: 'newest', page: 1, limit: 100 }),
    retry: false,
  });
  const goals = goalsQuery.data ?? [];
  const allHistory = historyQuery.data?.items ?? [];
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

  return (
    <section aria-label="Goals">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Goals</h2>
        <Button variant="ghost" onClick={() => setEditMode((prev) => !prev)}>
          {editMode ? 'Selesai' : 'Edit'}
        </Button>
      </div>
      {goalsQuery.isPending ? (
        <div className="flex items-center py-4">
          <Spinner className="h-6 w-6" />
        </div>
      ) : goals.length === 0 ? (
        <p className="text-sm text-[rgb(var(--color-text-muted))]">
          Belum ada goal. Target mingguan/bulanan ini cuma pengingat santai — bukan keharusan.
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
    </section>
  );
}
