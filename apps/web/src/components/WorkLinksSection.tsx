import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addWorkReference,
  checkLinksHealth,
  deleteWorkReference,
  linkHealthLabel,
  listWorkReferences,
  type LinkHealth,
} from '../lib/references';
import { Badge, Button, Card, Input } from './ui';

/**
 * Bagian Link baca halaman karya (v1.7.6) — PRIVAT, hanya dirender
 * router privat lewat prop renderLinksSection di WorkDetail.
 *
 * Link baca (external_references) datang dari Arsip (Refresh /
 * resolve watchlist) atau diketik user di sini. Link user tidak
 * pernah ditimpa/dihapus otomatis. Tombol "Cek link" memeriksa
 * kesehatan semua link: mati (404/5xx/DNS/timeout) ditandai
 * "Link mati" + alasan; 403/bot-check ditandai "Tidak bisa dicek",
 * BUKAN mati.
 */
export default function WorkLinksSection({
  workId,
  editable = true,
}: {
  workId: string;
  /** false = mode baca: tanpa tombol tambah/hapus/cek (v1.7.8). */
  editable?: boolean;
}) {
  const queryClient = useQueryClient();
  const referencesQuery = useQuery({
    queryKey: ['work-references', workId],
    queryFn: () => listWorkReferences(workId),
    retry: false,
  });
  const [health, setHealth] = useState<Record<string, LinkHealth> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['work-references', workId] });
  }

  const checkMutation = useMutation({
    mutationFn: (urls: string[]) => checkLinksHealth(urls),
    onSuccess: (data) => {
      setError(null);
      setHealth(data);
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : 'Gagal mengecek kesehatan link.'),
  });

  const addMutation = useMutation({
    mutationFn: () => {
      if (label.trim() === '' || url.trim() === '') {
        throw new Error('Label dan URL wajib diisi.');
      }
      return addWorkReference(workId, { label: label.trim(), url: url.trim() });
    },
    onSuccess: () => {
      setError(null);
      setFormOpen(false);
      setLabel('');
      setUrl('');
      invalidate();
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menambah link baca.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (refId: string) => deleteWorkReference(workId, refId),
    onSuccess: () => {
      setError(null);
      setConfirmDeleteId(null);
      invalidate();
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menghapus link baca.'),
  });

  const references = referencesQuery.data?.items ?? [];

  return (
    <div className="mt-6">
      <h2 className="mb-3 text-lg font-semibold">Link baca</h2>
      <Card>
        {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            disabled={checkMutation.isPending || references.length === 0}
            onClick={() => checkMutation.mutate(references.map((ref) => ref.url))}
          >
            {checkMutation.isPending ? 'Mengecek…' : 'Cek link'}
          </Button>
          <Button variant="ghost" onClick={() => setFormOpen((open) => !open)}>
            Tambah link
          </Button>
        </div>
        )}

        {references.length === 0 ? (
          <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
            Belum ada link baca. Link dari Arsip masuk lewat Sync Arsip / resolve watchlist, atau
            tambah manual di sini.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[rgb(var(--color-border))]">
            {references.map((ref) => {
              const entry = health?.[ref.url];
              return (
                <li key={ref.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="font-medium">{ref.label}</span>
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-accent hover:underline"
                  >
                    {ref.url}
                  </a>
                  {entry !== undefined && (
                    <Badge>
                      {linkHealthLabel(entry)} — {entry.reason}
                    </Badge>
                  )}
                  {!editable ? null : confirmDeleteId === ref.id ? (
                    <>
                      <button
                        type="button"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(ref.id)}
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
                      onClick={() => setConfirmDeleteId(ref.id)}
                      className="text-sm font-medium text-red-500 hover:underline"
                    >
                      Hapus
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {editable && formOpen && (
          <div className="mt-4 space-y-2 rounded-md border border-[rgb(var(--color-border))] p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label="Label link baca"
                placeholder="Label (mis. Komiku)"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
              <Input
                aria-label="URL link baca"
                placeholder="URL link baca"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button disabled={addMutation.isPending} onClick={() => addMutation.mutate()}>
                {addMutation.isPending ? 'Menyimpan…' : 'Simpan link'}
              </Button>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                Batal
              </Button>
            </div>
          </div>
        )}

        {error !== null && <p className="mt-3 text-sm text-red-500">{error}</p>}
      </Card>
    </div>
  );
}
