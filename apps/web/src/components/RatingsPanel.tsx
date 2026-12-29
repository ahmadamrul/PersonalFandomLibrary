import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import RatingStar from './RatingStar';
import {
  addManualRating,
  deleteManualRating,
  getRatingHistory,
  getWorkRatings,
  MANUAL_RATING_SOURCES,
  RATING_SOURCE_LABELS,
  refreshRatings,
  setPersonalRating,
  updateManualRating,
  type ExternalRating,
  type RatingHistoryEntry,
  type RatingRefreshSourceResult,
  type RatingSource,
} from '../lib/ratings';
import { Badge, Button, Card, Input } from './ui';

/**
 * Bagian Rating halaman karya (v1.7.6) — PRIVAT, hanya dirender
 * router privat lewat prop renderRatingsSection di WorkDetail.
 *
 * - Rating personal: bintang 1–5, bisa diedit; disimpan sebagai
 *   works.rating 0–100 (bintang × 20), satu sumber kebenaran dengan
 *   rating Arsip yang mengalir lewat Refresh. Sejak v1.8.12 bintang
 *   personal + Hapus rating SELALU bisa diklik di build privat (tanpa
 *   masuk mode Edit) dan langsung tersimpan otomatis (auto-save);
 *   hanya kontrol rating EKSTERNAL yang tetap di belakang mode Edit.
 * - Rating eksternal otomatis (TMDB/AniList/MyAnimeList/MangaDex):
 *   read-only, hanya berubah lewat tombol refresh.
 * - Rating eksternal manual (Netflix/WeTV/MyDramaList/Webtoon/
 *   lainnya): diketik user + URL sumber, boleh edit/hapus. Netflix
 *   tidak terhubung API apa pun — rating dicari user lalu diketik.
 * - Log rating: riwayat perubahan nilai di bawah daftar rating.
 */
const inputClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

function formatValue(value: number | null, scale: number | null): string {
  if (value === null) return '—';
  return scale === null ? String(value) : `${value}/${scale}`;
}

function historyLine(entry: RatingHistoryEntry): string {
  const label =
    entry.kind === 'personal'
      ? 'Rating personal'
      : `Rating ${RATING_SOURCE_LABELS[entry.source as RatingSource] ?? entry.source ?? 'eksternal'}`;
  const when = new Date(entry.createdAt).toLocaleString('id-ID');
  return `${when} — ${label}: ${formatValue(entry.oldValue, entry.scale)} → ${formatValue(entry.newValue, entry.scale)} (${entry.actor})`;
}

export default function RatingsPanel({
  workId,
  editable = true,
}: {
  workId: string;
  /** false = mode baca: rating eksternal tampil saja, tanpa ubah/hapus (v1.7.8).
   *  Bintang personal + Hapus rating TIDAK digate prop ini sejak v1.8.12 —
   *  selalu bisa diklik di build privat (auto-save). */
  editable?: boolean;
}) {
  const queryClient = useQueryClient();
  const ratingsQuery = useQuery({
    queryKey: ['work-ratings', workId],
    queryFn: () => getWorkRatings(workId),
    retry: false,
  });
  const historyQuery = useQuery({
    queryKey: ['work-rating-history', workId],
    queryFn: () => getRatingHistory(workId),
    retry: false,
  });

  const [refreshResults, setRefreshResults] = useState<RatingRefreshSourceResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formSource, setFormSource] = useState<RatingSource>('netflix');
  const [formValue, setFormValue] = useState('');
  const [formScale, setFormScale] = useState('10');
  const [formUrl, setFormUrl] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['work-ratings', workId] });
    void queryClient.invalidateQueries({ queryKey: ['work-rating-history', workId] });
    void queryClient.invalidateQueries({ queryKey: ['work', workId] });
    void queryClient.invalidateQueries({ queryKey: ['works'] });
  }

  const personalMutation = useMutation({
    mutationFn: (rating: number | null) => setPersonalRating(workId, rating),
    onSuccess: () => {
      setError(null);
      invalidate();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rating personal.'),
  });

  const refreshMutation = useMutation({
    mutationFn: () => refreshRatings(workId),
    onSuccess: (data) => {
      setError(null);
      setRefreshResults(data.results);
      invalidate();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : 'Gagal refresh rating otomatis.'),
  });

  const saveManualMutation = useMutation({
    mutationFn: () => {
      const value = Number(formValue.replace(',', '.'));
      const scale = Number(formScale.replace(',', '.'));
      if (!Number.isFinite(value) || !Number.isFinite(scale) || scale <= 0) {
        throw new Error('Nilai dan skala harus angka (skala > 0).');
      }
      if (formUrl.trim() === '') {
        throw new Error('URL sumber wajib diisi.');
      }
      if (editingId !== null) {
        return updateManualRating(workId, editingId, {
          value,
          scale,
          url: formUrl.trim(),
        });
      }
      return addManualRating(workId, {
        source: formSource,
        value,
        scale,
        url: formUrl.trim(),
      });
    },
    onSuccess: () => {
      setError(null);
      setFormOpen(false);
      setEditingId(null);
      setFormValue('');
      setFormUrl('');
      invalidate();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rating manual.'),
  });

  const deleteManualMutation = useMutation({
    mutationFn: (ratingId: string) => deleteManualRating(workId, ratingId),
    onSuccess: () => {
      setError(null);
      setConfirmDeleteId(null);
      invalidate();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : 'Gagal menghapus rating manual.'),
  });

  const personal = ratingsQuery.data?.personal ?? null;
  const external = ratingsQuery.data?.external ?? [];
  const filledStars = personal === null ? 0 : Math.round(personal / 20);

  function startEdit(rating: ExternalRating): void {
    setEditingId(rating.id);
    setFormSource(rating.source);
    setFormValue(String(rating.value));
    setFormScale(String(rating.scale));
    setFormUrl(rating.url);
    setFormOpen(true);
  }

  return (
    <div className="min-w-0">
      <h2 className="mb-3 text-lg font-semibold">Rating</h2>
      <Card>
        {/* Rating personal (bintang 1–5, disimpan ×20 sebagai 0–100). */}
        <p className="text-sm font-medium">Rating personal</p>
        <div className="mt-2 flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((stars) => (
            <button
              key={stars}
              type="button"
              aria-label={`Beri rating ${stars} bintang`}
              disabled={personalMutation.isPending}
              onClick={() => personalMutation.mutate(stars * 20)}
              className="rounded p-0.5 hover:scale-110 disabled:opacity-50"
            >
              <RatingStar
                filled={stars <= filledStars}
                perfect={personal === 100}
                className="h-6 w-6"
              />
            </button>
          ))}
          <span className="ml-2 text-sm text-[rgb(var(--color-text-muted))]">
            {personal === null ? 'belum dinilai' : `${filledStars}/5 (${personal}/100)`}
          </span>
          {personal !== null && (
            <button
              type="button"
              disabled={personalMutation.isPending}
              onClick={() => personalMutation.mutate(null)}
              className="ml-2 text-sm font-medium text-accent hover:underline disabled:opacity-50"
            >
              Hapus rating
            </button>
          )}
        </div>

        {/* Rating eksternal. */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">Rating eksternal</p>
          {editable && (
            <>
              <Button
                variant="ghost"
                disabled={refreshMutation.isPending}
                onClick={() => refreshMutation.mutate()}
              >
                <RefreshCw className="mr-1 inline h-4 w-4" />
                {refreshMutation.isPending ? 'Mengambil…' : 'Refresh rating otomatis'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditingId(null);
                  setFormOpen((open) => !open);
                }}
              >
                Tambah rating manual
              </Button>
            </>
          )}
        </div>
        <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
          Otomatis: TMDB (butuh key), AniList, MyAnimeList, MangaDex — read-only, hanya berubah
          lewat refresh. Manual: Netflix, WeTV, MyDramaList, Webtoon — diketik sendiri + URL
          sumbernya (Netflix tidak terhubung API apa pun).
        </p>

        {refreshResults !== null && (
          <ul className="mt-2 space-y-0.5 text-xs text-[rgb(var(--color-text-muted))]">
            {refreshResults.map((result, index) => (
              <li key={`${result.source}-${index}`}>
                {RATING_SOURCE_LABELS[result.source]}:{' '}
                {result.status === 'updated'
                  ? `diperbarui jadi ${result.value}/${result.scale}`
                  : result.status === 'unchanged'
                    ? `tidak berubah (${result.value}/${result.scale})`
                    : (result.message ?? result.status)}
              </li>
            ))}
          </ul>
        )}

        {external.length === 0 ? (
          <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada rating eksternal. Tekan refresh untuk mengambil dari sumber tertaut, atau
            tambah manual.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[rgb(var(--color-border))]">
            {external.map((rating) => (
              <li key={rating.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">
                  {RATING_SOURCE_LABELS[rating.source] ?? rating.source}
                </span>
                <span>
                  {rating.value}/{rating.scale}
                </span>
                <Badge>{rating.manual === 1 ? 'Manual' : 'Otomatis'}</Badge>
                <a
                  href={rating.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:underline"
                >
                  sumber
                </a>
                <span className="text-xs text-[rgb(var(--color-text-muted))]">
                  {new Date(rating.fetchedAt).toLocaleString('id-ID')}
                </span>
                {editable && rating.manual === 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => startEdit(rating)}
                      className="text-sm font-medium text-accent hover:underline"
                    >
                      Edit
                    </button>
                    {confirmDeleteId === rating.id ? (
                      <>
                        <button
                          type="button"
                          disabled={deleteManualMutation.isPending}
                          onClick={() => deleteManualMutation.mutate(rating.id)}
                          className="text-sm font-medium text-red-500 hover:underline disabled:opacity-50"
                        >
                          Yakin hapus?
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-sm font-medium text-accent hover:underline"
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(rating.id)}
                        className="text-sm font-medium text-red-500 hover:underline"
                      >
                        Hapus
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {editable && formOpen && (
          <div className="mt-4 space-y-2 rounded-md border border-[rgb(var(--color-border))] p-3">
            <p className="text-sm font-medium">
              {editingId !== null ? 'Edit rating manual' : 'Tambah rating manual'}
            </p>
            <div className="grid gap-2 sm:grid-cols-4">
              <select
                aria-label="Sumber rating manual"
                className={inputClass}
                value={formSource}
                disabled={editingId !== null}
                onChange={(event) => setFormSource(event.target.value as RatingSource)}
              >
                {MANUAL_RATING_SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {RATING_SOURCE_LABELS[source]}
                  </option>
                ))}
              </select>
              <Input
                aria-label="Nilai rating"
                placeholder="Nilai (mis. 8.6)"
                value={formValue}
                onChange={(event) => setFormValue(event.target.value)}
              />
              <Input
                aria-label="Skala rating"
                placeholder="Skala (mis. 10)"
                value={formScale}
                onChange={(event) => setFormScale(event.target.value)}
              />
              <Input
                aria-label="URL sumber rating"
                placeholder="URL sumber (wajib)"
                value={formUrl}
                onChange={(event) => setFormUrl(event.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button
                disabled={saveManualMutation.isPending}
                onClick={() => saveManualMutation.mutate()}
              >
                {saveManualMutation.isPending ? 'Menyimpan…' : 'Simpan rating'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                }}
              >
                Batal
              </Button>
            </div>
          </div>
        )}

        {error !== null && <p className="mt-3 text-sm text-red-500">{error}</p>}

        {/* Log rating per karya. */}
        <h3 className="mt-5 text-sm font-semibold">Log rating</h3>
        {(historyQuery.data?.items.length ?? 0) === 0 ? (
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada perubahan rating tercatat.
          </p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-xs text-[rgb(var(--color-text-muted))]">
            {historyQuery.data?.items.map((entry) => (
              <li key={entry.id}>{historyLine(entry)}</li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
