import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { addPersonSocial, deletePersonSocial } from '../lib/person-socials-admin';
import { SOCIAL_PLATFORMS } from '../lib/cast';
import type { PersonSocialLink, SocialPlatform } from '../lib/cast';
import { Button, Card, Input } from './ui';

/**
 * Panel tambah media sosial orang (v1.7.4) — PRIVAT, hanya dirender
 * router privat lewat prop renderSocialsAdmin di PersonDetail.
 *
 * Data diketik user: platform dari daftar, handle opsional, URL
 * wajib, centang "terverifikasi" hanya untuk akun resmi yang sudah
 * dicek (bukan akun fans). TIDAK ada fetch ke platform mana pun —
 * server hanya menyimpan tautan yang diketik. Simpan langsung
 * menulis satu tautan (aksi eksplisit user, bukan penerapan
 * diam-diam). Duplikat (orang, platform, url) ditolak server 409.
 */
const inputClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

export default function PersonSocialsPanel({ personId }: { personId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<SocialPlatform>('instagram');
  const [handle, setHandle] = useState('');
  const [url, setUrl] = useState('');
  const [verified, setVerified] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PersonSocialLink | null>(null);

  function resetForm(): void {
    setPlatform('instagram');
    setHandle('');
    setUrl('');
    setVerified(false);
  }

  async function handleSave(): Promise<void> {
    if (url.trim() === '') {
      setError('URL wajib diisi.');
      return;
    }
    setSaving(true);
    setError(null);
    setResult(null);
    try {
      const data = await addPersonSocial(personId, {
        platform,
        handle: handle.trim() === '' ? null : handle.trim(),
        url: url.trim(),
        verified,
      });
      setResult(data);
      setOpen(false);
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ['person-socials', personId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan tautan.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4">
      <Button
        variant="ghost"
        onClick={() => {
          setOpen((prev) => !prev);
          setError(null);
        }}
      >
        {open ? 'Tutup form media sosial' : 'Tambah media sosial'}
      </Button>
      {result && (
        <p className="mt-3 text-sm">
          Tersimpan: tautan {result.platform}
          {result.handle ? ` (${result.handle})` : ''}
          {result.verified ? ' — terverifikasi.' : '.'}
        </p>
      )}
      {open && (
        <Card className="mt-4">
          <h3 className="mb-3 text-sm font-semibold">Tambah media sosial</h3>
          <div className="space-y-3">
            <label className="block text-sm">
              Platform
              <select
                aria-label="Platform"
                value={platform}
                onChange={(event) => setPlatform(event.target.value as SocialPlatform)}
                className={`${inputClass} mt-1`}
              >
                {SOCIAL_PLATFORMS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Handle (opsional)
              <Input
                aria-label="Handle"
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                placeholder="@username"
                className="mt-1"
              />
            </label>
            <label className="block text-sm">
              URL *
              <Input
                aria-label="URL media sosial"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://www.instagram.com/..."
                className="mt-1"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={verified}
                onChange={(event) => setVerified(event.target.checked)}
              />
              Akun terverifikasi / resmi (bukan akun fans)
            </label>
            <div className="flex gap-2">
              <Button onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan tautan'}
              </Button>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Batal
              </Button>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        </Card>
      )}
    </div>
  );
}

/** Tombol hapus satu tautan sosmed — konfirmasi inline dua langkah
 *  (bukan window.confirm), mengikuti pola CastDeleteButton. */
export function PersonSocialDeleteButton({
  personId,
  socialId,
  label,
}: {
  personId: string;
  socialId: string;
  label: string;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(): Promise<void> {
    setDeleting(true);
    setError(null);
    try {
      await deletePersonSocial(personId, socialId);
      void queryClient.invalidateQueries({ queryKey: ['person-socials', personId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus tautan.');
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <span className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span>Hapus tautan {label}?</span>
        <Button
          variant="danger"
          className="px-2 py-1 text-xs"
          onClick={() => void handleDelete()}
          disabled={deleting}
        >
          {deleting ? 'Menghapus…' : 'Ya, hapus'}
        </Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
          Batal
        </Button>
        {error && <span className="w-full text-red-600">{error}</span>}
      </span>
    );
  }

  return (
    <Button variant="ghost" className="mt-2 px-2 py-1 text-xs" onClick={() => setConfirming(true)}>
      Hapus
    </Button>
  );
}
