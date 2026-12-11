import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PROGRESS_STATUSES, type ProgressStatus } from '@pfl/shared';
import {
  createProgress,
  getProgress,
  getProgressByWork,
  listProgress,
  progressStatusMeta,
  progressWorkTitle,
  progressNotes,
  updateProgress,
  type ProgressInput,
} from '../lib/tracking';
import { useWorkOptions } from '../lib/knowledge';
import { Button, EmptyState, Input, PageHeader, Spinner } from '../components/ui';

interface FormState {
  workId: string;
  status: ProgressStatus;
  currentChapter: string;
  currentEpisode: string;
  currentVolume: string;
  currentSeason: string;
  currentPage: string;
  rating: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  workId: '',
  status: 'reading',
  currentChapter: '',
  currentEpisode: '',
  currentVolume: '',
  currentSeason: '',
  currentPage: '',
  rating: '',
  notes: '',
};

const selectClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

const labelClass = 'mb-1 block text-sm font-medium';
const fieldClass = 'mb-4';
const textareaClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

function toNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export default function ProgressForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ['progress', id],
    queryFn: () => getProgress(id ?? ''),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];
  // Karya yang sudah di-track tidak bisa ditambah lagi (satu work = satu
  // progress, API menolak duplikat dengan 409) — sembunyikan dari dropdown.
  const { data: trackedPage } = useQuery({
    queryKey: ['progress', 'all-work-ids'],
    queryFn: () => listProgress({ limit: 100 }),
    enabled: !isEdit,
  });
  const trackedWorkIds = new Set((trackedPage?.items ?? []).map((p) => p.workId));
  const untrackedWorks = works.filter((work) => !trackedWorkIds.has(work.id));

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        workId: existing.workId,
        status: existing.status,
        currentChapter:
          existing.currentChapter !== null && existing.currentChapter !== undefined
            ? String(existing.currentChapter)
            : '',
        currentEpisode:
          existing.currentEpisode !== null && existing.currentEpisode !== undefined
            ? String(existing.currentEpisode)
            : '',
        currentVolume:
          existing.currentVolume !== null && existing.currentVolume !== undefined
            ? String(existing.currentVolume)
            : '',
        currentSeason:
          existing.currentSeason !== null && existing.currentSeason !== undefined
            ? String(existing.currentSeason)
            : '',
        currentPage:
          existing.currentPage !== null && existing.currentPage !== undefined
            ? String(existing.currentPage)
            : '',
        rating:
          existing.rating !== null && existing.rating !== undefined ? String(existing.rating) : '',
        notes: progressNotes(existing),
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: async (input: ProgressInput) => {
      if (isEdit) return updateProgress(id ?? '', input);
      // Cek duplikat dulu supaya pesan errornya jelas sebelum POST ditolak 409.
      try {
        const existingForWork = await getProgressByWork(input.workId);
        return updateProgress(existingForWork.id, input);
      } catch {
        return createProgress(input);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['progress'] });
      navigate('/tracker');
    },
  });

  const set = (field: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.workId) nextErrors.workId = 'Pilih karya dulu.';
    const rating = toNumber(form.rating);
    if (form.rating.trim() !== '' && (rating === undefined || rating < 0 || rating > 100)) {
      nextErrors.rating = 'Rating 0–100.';
    }
    if (
      form.currentChapter.trim() !== '' &&
      (toNumber(form.currentChapter) === undefined || (toNumber(form.currentChapter) ?? 0) < 0)
    ) {
      nextErrors.currentChapter = 'Chapter harus angka ≥ 0.';
    }
    if (
      form.currentEpisode.trim() !== '' &&
      (toNumber(form.currentEpisode) === undefined || (toNumber(form.currentEpisode) ?? 0) < 0)
    ) {
      nextErrors.currentEpisode = 'Episode harus angka ≥ 0.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: ProgressInput = {
      workId: form.workId,
      status: form.status,
    };
    const chapter = toNumber(form.currentChapter);
    if (chapter !== undefined) input.currentChapter = chapter;
    const episode = toNumber(form.currentEpisode);
    if (episode !== undefined) input.currentEpisode = episode;
    const volume = toNumber(form.currentVolume);
    if (volume !== undefined) input.currentVolume = volume;
    const season = toNumber(form.currentSeason);
    if (season !== undefined) input.currentSeason = season;
    const page = toNumber(form.currentPage);
    if (page !== undefined) input.currentPage = page;
    if (rating !== undefined) input.rating = rating;
    if (form.notes.trim()) input.notes = form.notes.trim();
    mutation.mutate(input);
  };

  if (isEdit && isLoadingExisting) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isEdit && !existing) {
    return (
      <EmptyState
        title="Progress tidak ditemukan"
        action={
          <Link to="/tracker">
            <Button>Kembali ke Tracker</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = isEdit
    ? progressWorkTitle(existing ?? { id: '', workId: form.workId, status: form.status }, works)
    : null;

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Update Progress' : 'Tambah Progress'}
        description={
          isEdit
            ? `Perbarui progres untuk ${workTitle ?? 'karya ini'}.`
            : 'Pilih karya yang belum di-track, lalu catat chapter/episode terakhir kamu.'
        }
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="progress-work" className={labelClass}>
            Karya
          </label>
          {isEdit ? (
            <Input id="progress-work" value={workTitle ?? form.workId} disabled />
          ) : (
            <select
              id="progress-work"
              aria-label="Pilih karya"
              className={selectClass}
              value={form.workId}
              onChange={(event) => set('workId')(event.target.value)}
            >
              <option value="">Pilih karya…</option>
              {untrackedWorks.map((work) => (
                <option key={work.id} value={work.id}>
                  {work.title}
                </option>
              ))}
            </select>
          )}
          {errors.workId ? <p className="mt-1 text-sm text-red-600">{errors.workId}</p> : null}
          {!isEdit && works.length > 0 && untrackedWorks.length === 0 ? (
            <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
              Semua karya sudah di-track.
            </p>
          ) : null}
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="progress-status" className={labelClass}>
              Status
            </label>
            <select
              id="progress-status"
              aria-label="Status progress"
              className={selectClass}
              value={form.status}
              onChange={(event) => set('status')(event.target.value as ProgressStatus)}
            >
              {PROGRESS_STATUSES.map((progressStatus) => (
                <option key={progressStatus} value={progressStatus}>
                  {progressStatusMeta(progressStatus).label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="progress-rating" className={labelClass}>
              Rating (0–100, opsional)
            </label>
            <Input
              id="progress-rating"
              type="number"
              min={0}
              max={100}
              value={form.rating}
              onChange={(event) => set('rating')(event.target.value)}
              placeholder="mis. 85"
            />
            {errors.rating ? <p className="mt-1 text-sm text-red-600">{errors.rating}</p> : null}
          </div>
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="progress-chapter" className={labelClass}>
              Chapter saat ini
            </label>
            <Input
              id="progress-chapter"
              type="number"
              min={0}
              value={form.currentChapter}
              onChange={(event) => set('currentChapter')(event.target.value)}
              placeholder="mis. 1302"
            />
            {errors.currentChapter ? (
              <p className="mt-1 text-sm text-red-600">{errors.currentChapter}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="progress-episode" className={labelClass}>
              Episode saat ini
            </label>
            <Input
              id="progress-episode"
              type="number"
              min={0}
              value={form.currentEpisode}
              onChange={(event) => set('currentEpisode')(event.target.value)}
              placeholder="mis. 24"
            />
            {errors.currentEpisode ? (
              <p className="mt-1 text-sm text-red-600">{errors.currentEpisode}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="progress-volume" className={labelClass}>
              Volume saat ini (opsional)
            </label>
            <Input
              id="progress-volume"
              type="number"
              min={0}
              value={form.currentVolume}
              onChange={(event) => set('currentVolume')(event.target.value)}
              placeholder="mis. 12"
            />
          </div>
          <div>
            <label htmlFor="progress-page" className={labelClass}>
              Halaman saat ini (buku/novel)
            </label>
            <Input
              id="progress-page"
              type="number"
              min={0}
              value={form.currentPage}
              onChange={(event) => set('currentPage')(event.target.value)}
              placeholder="mis. 250"
            />
          </div>
          <div>
            <label htmlFor="progress-season" className={labelClass}>
              Season saat ini (opsional)
            </label>
            <Input
              id="progress-season"
              type="number"
              min={0}
              value={form.currentSeason}
              onChange={(event) => set('currentSeason')(event.target.value)}
              placeholder="mis. 3"
            />
          </div>
        </div>

        <div className={fieldClass}>
          <label htmlFor="progress-notes" className={labelClass}>
            Catatan (opsional)
          </label>
          <textarea
            id="progress-notes"
            rows={3}
            value={form.notes}
            onChange={(event) => set('notes')(event.target.value)}
            placeholder="Catatan singkat tentang progres ini…"
            className={textareaClass}
          />
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error ? mutation.error.message : 'Gagal menyimpan progress.'}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          <Link to="/tracker">
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
