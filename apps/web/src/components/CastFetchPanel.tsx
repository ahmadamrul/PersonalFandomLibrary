import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { confirmCast, fetchCastPreview } from '../lib/cast-admin';
import type { CastPreview, CastPreviewMember } from '../lib/cast';
import { Button, Card, Spinner } from './ui';
import { formatCharacterRoleLabel } from '../lib/labels';

/**
 * Panel pengambilan pemeran (v1.7.0) — PRIVAT, hanya dirender router
 * privat lewat prop renderCastAdmin di WorkDetail.
 *
 * Dua langkah: "Ambil Pemeran" -> preview (checkbox per baris) ->
 * "Simpan yang dipilih" -> confirm. Preview TIDAK menulis DB;
 * confirm hanya menyimpan yang dicentang. Foto di preview ditampilkan
 * dari URL sumber langsung (hanya preview); yang tersimpan adalah
 * file lokal di storage/portraits/ (diunduh server saat confirm).
 * Kalau satu foto gagal diunduh, confirm tetap berhasil dan nama +
 * alasannya tampil di hasil.
 */
const ROLE_LABEL: Record<string, string> = {
  main: 'Utama',
  support: 'Pendukung',
  guest: 'Tamu',
};

export default function CastFetchPanel({ workId }: { workId: string }) {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<CastPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    saved: number;
    photoFailures: { name: string; reason: string }[];
    notes: string[];
  } | null>(null);

  async function handleFetch() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await fetchCastPreview(workId);
      setPreview(data);
      setSelected(new Set(data.members.map((member) => member.order)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil pemeran.');
    } finally {
      setLoading(false);
    }
  }

  function toggleMember(order: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(order)) next.delete(order);
      else next.add(order);
      return next;
    });
  }

  async function handleConfirm() {
    if (preview === null) return;
    const members: CastPreviewMember[] = preview.members.filter((member) =>
      selected.has(member.order),
    );
    if (members.length === 0) {
      setError('Pilih minimal satu pemeran untuk disimpan.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const data = await confirmCast(workId, {
        source: preview.source,
        dramaUrl: preview.dramaUrl,
        dramaTitle: preview.dramaTitle,
        members,
      });
      setResult(data);
      setPreview(null);
      void queryClient.invalidateQueries({ queryKey: ['work-cast', workId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pemeran.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4">
      <Button onClick={handleFetch} disabled={loading}>
        {loading ? 'Mengambil…' : 'Ambil Pemeran'}
      </Button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {result && (
        <div className="mt-3 text-sm">
          <p>
            Tersimpan {result.saved} pemeran.
            {result.photoFailures.length > 0 && (
              <>
                {' '}
                Foto gagal diunduh:{' '}
                {result.photoFailures.map((f) => `${f.name} (${f.reason})`).join(', ')}.
              </>
            )}
          </p>
          {result.notes.map((note) => (
            <p key={note} className="text-[rgb(var(--color-text-muted))]">
              {note}
            </p>
          ))}
        </div>
      )}
      {preview && (
        <Card className="mt-4">
          <h3 className="mb-1 text-sm font-semibold">
            Preview pemeran — {preview.source === 'mydramalist' ? 'MyDramaList' : 'TMDB'}
          </h3>
          <p className="mb-3 text-sm text-[rgb(var(--color-text-muted))]">
            Drama yang cocok: <span className="font-medium">{preview.dramaTitle}</span>
            {preview.matchedVia === 'search'
              ? ' (ditemukan dari pencarian judul — periksa sebelum menyimpan)'
              : ' (dari link tersimpan)'}
            . Centang yang mau disimpan; yang lain diabaikan.
          </p>
          {preview.members.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Tidak ada pemeran yang ditemukan.
            </p>
          ) : (
            <ul className="space-y-2">
              {preview.members.map((member) => (
                <li key={`${member.sourcePersonId}-${member.order}`} className="flex gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(member.order)}
                    onChange={() => toggleMember(member.order)}
                    aria-label={`Pilih ${member.name} sebagai ${member.character}`}
                    className="mt-1 h-4 w-4"
                  />
                  {member.photoUrl ? (
                    <img
                      src={member.photoUrl}
                      alt=""
                      className="aspect-[3/4] w-14 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
                    />
                  ) : (
                    <div className="flex h-14 w-11 items-center justify-center rounded border border-[rgb(var(--color-border))] bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]">
                      {member.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="text-sm">
                    <p className="font-medium">{member.name}</p>
                    <p className="text-[rgb(var(--color-text-muted))]">
                      sebagai {member.character} · {ROLE_LABEL[member.role] ?? formatCharacterRoleLabel(member.role)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex gap-2">
            <Button onClick={handleConfirm} disabled={saving || selected.size === 0}>
              {saving ? 'Menyimpan…' : `Simpan yang dipilih (${selected.size})`}
            </Button>
            <Button variant="ghost" onClick={() => setPreview(null)}>
              Batal
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
