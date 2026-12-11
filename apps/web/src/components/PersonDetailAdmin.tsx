import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  backfillPersonDetails,
  updatePersonDetail,
  type BackfillReport,
} from '../lib/cast-admin';
import type { PersonDetail } from '../lib/cast';
import { Button, Card, Input } from './ui';

/**
 * Panel privat halaman orang (v1.7.8) — hanya dirender router
 * privat lewat prop renderDetailAdmin di PersonDetail.
 *
 * - Edit infobox manual: bio, tanggal lahir, tempat lahir,
 *   kewarganegaraan, pekerjaan, nama lain, tanda pemeran penting
 *   (pendukung yang perannya besar tetap detail + bisa diklik).
 * - Tombol "Lengkapi bio & tanggal lahir": backfill otomatis dari
 *   MyDramaList/TMDB, HANYA untuk pemeran utama/penting dan hanya
 *   mengisi field kosong. Laporan hasil ditampilkan apa adanya
 *   (termasuk gagal 403 Cloudflare MDL).
 */
const labelClass = 'mb-1 block text-sm font-medium';
const textareaClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

export default function PersonDetailAdmin({ person }: { person: PersonDetail }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [biography, setBiography] = useState(person.biography ?? '');
  const [birthDate, setBirthDate] = useState(person.birthDate ?? '');
  const [birthPlace, setBirthPlace] = useState(person.birthPlace ?? '');
  const [nationality, setNationality] = useState(person.nationality ?? '');
  const [occupation, setOccupation] = useState(person.occupation ?? '');
  const [altNames, setAltNames] = useState((person.altNames ?? []).join(', '));
  const [detailImportant, setDetailImportant] = useState(person.detailImportant === true);
  const [saving, setSaving] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [report, setReport] = useState<BackfillReport | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['person', person.id] });
  };

  async function handleSave(): Promise<void> {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updatePersonDetail(person.id, {
        biography: biography.trim() === '' ? null : biography.trim(),
        birthDate: birthDate.trim() === '' ? null : birthDate.trim(),
        birthPlace: birthPlace.trim() === '' ? null : birthPlace.trim(),
        nationality: nationality.trim() === '' ? null : nationality.trim(),
        occupation: occupation.trim() === '' ? null : occupation.trim(),
        altNames: altNames
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
        detailImportant,
      });
      setNotice('Detail orang tersimpan.');
      invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan detail.');
    } finally {
      setSaving(false);
    }
  }

  async function handleBackfill(): Promise<void> {
    setBackfilling(true);
    setError(null);
    setNotice(null);
    setReport(null);
    try {
      const data = await backfillPersonDetails(person.id);
      setReport(data);
      invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backfill gagal.');
    } finally {
      setBackfilling(false);
    }
  }

  const canBackfill = person.isMainCast === true || person.detailImportant === true;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => setOpen((prev) => !prev)}>
          {open ? 'Tutup form detail' : 'Edit bio & detail'}
        </Button>
        {canBackfill && (
          <Button variant="ghost" disabled={backfilling} onClick={() => void handleBackfill()}>
            {backfilling ? 'Melengkapi…' : 'Lengkapi bio & tanggal lahir'}
          </Button>
        )}
      </div>
      {!canBackfill && (
        <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
          Backfill otomatis hanya untuk pemeran utama/penting. Tandai “pemeran penting” di form
          edit kalau perannya besar.
        </p>
      )}
      {notice && <p className="mt-3 text-sm text-green-700">{notice}</p>}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {report && (
        <div className="mt-3 text-sm">
          {report.results.map((result) => (
            <p key={result.personId}>
              {result.status === 'filled' &&
                `Terisi dari ${result.source ?? 'sumber'}: ${result.filled.join(', ')}.`}
              {result.status === 'skipped' && 'Sudah lengkap, tidak ada yang perlu diisi.'}
              {result.status === 'no-data' &&
                `Tidak ada data dari sumber${result.error ? ` — ${result.error}` : ''}.`}
              {result.status === 'failed' && `Gagal: ${result.error ?? 'tidak diketahui'}`}
            </p>
          ))}
        </div>
      )}
      {open && (
        <Card className="mt-4">
          <h3 className="mb-3 text-sm font-semibold">Edit bio & detail</h3>
          <div className="space-y-3">
            <div>
              <label htmlFor="person-biography" className={labelClass}>
                Biografi
              </label>
              <textarea
                id="person-biography"
                rows={4}
                value={biography}
                onChange={(event) => setBiography(event.target.value)}
                className={textareaClass}
                placeholder="Bio singkat…"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="person-birth-date" className={labelClass}>
                  Tanggal lahir (YYYY-MM-DD)
                </label>
                <Input
                  id="person-birth-date"
                  value={birthDate}
                  onChange={(event) => setBirthDate(event.target.value)}
                  placeholder="1998-07-31"
                />
              </div>
              <div>
                <label htmlFor="person-birth-place" className={labelClass}>
                  Tempat lahir
                </label>
                <Input
                  id="person-birth-place"
                  value={birthPlace}
                  onChange={(event) => setBirthPlace(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="person-nationality" className={labelClass}>
                  Kewarganegaraan
                </label>
                <Input
                  id="person-nationality"
                  value={nationality}
                  onChange={(event) => setNationality(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="person-occupation" className={labelClass}>
                  Pekerjaan
                </label>
                <Input
                  id="person-occupation"
                  value={occupation}
                  onChange={(event) => setOccupation(event.target.value)}
                  placeholder="Aktris, penyanyi"
                />
              </div>
            </div>
            <div>
              <label htmlFor="person-alt-names" className={labelClass}>
                Nama lain (pisahkan koma)
              </label>
              <Input
                id="person-alt-names"
                value={altNames}
                onChange={(event) => setAltNames(event.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={detailImportant}
                onChange={(event) => setDetailImportant(event.target.checked)}
              />
              Pemeran penting (detail lengkap + nama bisa diklik)
            </label>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? 'Menyimpan…' : 'Simpan detail'}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
