import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  addManualCast,
  deleteCastRow,
  parseManualCredits,
  updatePersonDetail,
} from '../lib/cast-admin';
import type { CastRole, ManualCastResult, WorkCastItem } from '../lib/cast';
import { Button, Card, Input } from './ui';

/**
 * Panel tambah pemeran manual (v1.7.1) — PRIVAT, hanya dirender
 * router privat lewat prop renderCastAdmin di WorkDetail.
 *
 * Untuk kasus fetch server-side MyDramaList diblokir Cloudflare dari
 * homelab: LYNX membaca halaman MDL lewat browser lalu mengetik
 * datanya ke sini. TIDAK ada fetch sumber di sini — semua data
 * datang dari form. Simpan langsung menulis satu baris pemeran
 * (aksi eksplisit user, bukan penerapan diam-diam).
 *
 * Filmografi: textarea, satu drama per baris,
 * "Judul — Karakter (Tahun)" — tahun dan karakter boleh kosong.
 * Baris yang tidak bisa dibaca dilewati dengan peringatan, bukan
 * gagal total.
 */
const ROLE_OPTIONS: { value: CastRole; label: string }[] = [
  { value: 'main', label: 'Utama' },
  { value: 'support', label: 'Pendukung' },
  { value: 'guest', label: 'Tamu' },
];

const inputClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

export default function CastManualPanel({ workId }: { workId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [role, setRole] = useState<CastRole>('support');
  const [photoUrl, setPhotoUrl] = useState('');
  const [mdlUrl, setMdlUrl] = useState('');
  const [creditsText, setCreditsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ManualCastResult | null>(null);
  const [skippedLines, setSkippedLines] = useState<string[]>([]);

  function resetForm(): void {
    setName('');
    setCharacterName('');
    setRole('support');
    setPhotoUrl('');
    setMdlUrl('');
    setCreditsText('');
  }

  async function handleSave(): Promise<void> {
    if (name.trim() === '' || characterName.trim() === '') {
      setError('Nama aktor dan nama karakter wajib diisi.');
      return;
    }
    const { credits, skipped } = parseManualCredits(creditsText);
    setSaving(true);
    setError(null);
    setResult(null);
    setSkippedLines(skipped);
    try {
      const data = await addManualCast(workId, {
        name: name.trim(),
        characterName: characterName.trim(),
        role,
        photoUrl: photoUrl.trim() === '' ? null : photoUrl.trim(),
        mdlUrl: mdlUrl.trim() === '' ? null : mdlUrl.trim(),
        credits: credits.length > 0 ? credits : undefined,
      });
      setResult(data);
      setOpen(false);
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ['work-cast', workId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pemeran.');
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
        {open ? 'Tutup form manual' : 'Tambah pemeran manual'}
      </Button>
      {result && (
        <div className="mt-3 text-sm">
          <p>
            Tersimpan: {result.name} sebagai {result.characterName}
            {result.photoFailed
              ? ` — foto gagal diunduh (${result.photoError ?? 'tanpa alasan'}), tersimpan tanpa foto.`
              : '.'}
            {result.creditsAdded > 0 && ` Filmografi ditambah: ${result.creditsAdded}.`}
          </p>
          {result.notes.map((note) => (
            <p key={note} className="text-[rgb(var(--color-text-muted))]">
              {note}
            </p>
          ))}
        </div>
      )}
      {skippedLines.length > 0 && (
        <p className="mt-2 text-sm text-amber-600">
          Baris filmografi yang dilewati (tidak terbaca): {skippedLines.join(' · ')}.
        </p>
      )}
      {open && (
        <Card className="mt-4">
          <h3 className="mb-3 text-sm font-semibold">Tambah pemeran manual</h3>
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Nama aktor *</span>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="mis. Yang Chaoyue"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Nama karakter *</span>
              <Input
                value={characterName}
                onChange={(event) => setCharacterName(event.target.value)}
                placeholder="mis. Zheng Yu"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Peran</span>
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as CastRole)}
                className={inputClass}
              >
                {ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">URL foto (opsional)</span>
              <Input
                value={photoUrl}
                onChange={(event) => setPhotoUrl(event.target.value)}
                placeholder="https://i.mydramalist.com/....jpg"
              />
              <span className="mt-1 block text-xs text-[rgb(var(--color-text-muted))]">
                Foto diunduh dan disimpan di server; kalau gagal, pemeran tetap tersimpan tanpa
                foto.
              </span>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Link MyDramaList orang (opsional)</span>
              <Input
                value={mdlUrl}
                onChange={(event) => setMdlUrl(event.target.value)}
                placeholder="https://mydramalist.com/people/20399-yang-chao-yue"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Filmografi (opsional)</span>
              <textarea
                value={creditsText}
                onChange={(event) => setCreditsText(event.target.value)}
                rows={4}
                placeholder={
                  'Sunshine through the Rain — Zheng Yu (2026)\nThe First Frost — Wen Yifan (2025)'
                }
                className={inputClass}
              />
              <span className="mt-1 block text-xs text-[rgb(var(--color-text-muted))]">
                Satu drama per baris: Judul — Karakter (Tahun). Tahun dan karakter boleh kosong.
                Baris yang tidak terbaca dilewati.
              </span>
            </label>
          </div>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          <div className="mt-4 flex gap-2">
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Menyimpan…' : 'Simpan pemeran'}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/**
 * Tombol hapus satu baris pemeran (v1.7.1) — PRIVAT. Konfirmasi
 * inline dua langkah (klik Hapus → klik "Ya, hapus"), bukan
 * window.confirm. Hanya baris work_cast yang dihapus; orang +
 * filmografinya tetap.
 */
export function CastDeleteButton({
  workId,
  castId,
  name,
}: {
  workId: string;
  castId: string;
  name: string;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(): Promise<void> {
    setDeleting(true);
    setError(null);
    try {
      await deleteCastRow(workId, castId);
      void queryClient.invalidateQueries({ queryKey: ['work-cast', workId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus pemeran.');
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <span className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span>Hapus {name} dari pemeran?</span>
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


/**
 * Toggle penting/tidak pemeran dari mode Edit halaman karya
 * (v1.7.9) — PRIVAT, hanya dirender router privat. Pendukung yang
 * sering muncul & penting ditandai penting (kartu foto + bisa
 * diklik + halaman detail); yang tidak penting cukup teks nama.
 * Pemeran utama selalu tampil penuh, jadi tidak ada toggle untuknya.
 * Tanpa ini user tidak bisa mempromosikan nama teks biasa karena
 * namanya memang tidak bisa diklik ke halaman detail.
 */
export function PersonImportanceToggle({
  workId,
  member,
}: {
  workId: string;
  member: WorkCastItem;
}) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (member.role === 'main') return null;
  const important = member.detailImportant === 1;

  async function handleToggle(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await updatePersonDetail(member.personId, { detailImportant: !important });
      void queryClient.invalidateQueries({ queryKey: ['work-cast', workId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah tanda penting.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <span className="mt-2 flex flex-wrap items-center gap-2">
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs"
        onClick={() => void handleToggle()}
        disabled={saving}
      >
        {saving
          ? 'Menyimpan…'
          : important
            ? 'Jadikan teks biasa'
            : 'Tandai penting'}
      </Button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
