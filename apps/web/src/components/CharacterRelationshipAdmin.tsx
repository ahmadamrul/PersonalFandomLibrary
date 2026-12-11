import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addCharacterRelationship,
  deleteCharacterRelationship,
  updateCharacterRelationship,
} from '../lib/relationship-admin';
import { listCharacters, relationshipTarget, type CharacterRelationship } from '../lib/knowledge';
import {
  RELATIONSHIP_LABELS,
  RELATIONSHIP_LABEL_ID,
  type RelationshipLabel,
} from '../lib/relationships';
import { Button, Card, Input } from './ui';

/**
 * Panel privat relationship berlabel (v1.7.8) — hanya dirender
 * router privat lewat prop renderRelationshipAdmin di
 * CharacterDetail. Tambah relasi baru (pilih karakter + label
 * Bahasa Indonesia), edit label/deskripsi, hapus relasi.
 * Label menentukan type di server: naksir sepihak tidak pernah
 * jadi pasangan.
 */
const selectClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';
const labelClass = 'mb-1 block text-sm font-medium';

export default function CharacterRelationshipAdmin({
  characterId,
  relationships,
}: {
  characterId: string;
  relationships: CharacterRelationship[];
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toCharacterId, setToCharacterId] = useState('');
  const [label, setLabel] = useState<RelationshipLabel>('friend');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editLabels, setEditLabels] = useState<Record<string, RelationshipLabel>>({});

  const charactersQuery = useQuery({
    queryKey: ['characters', 'relationship-options'],
    queryFn: () => listCharacters({ page: 1, limit: 200 }),
    enabled: open,
  });
  const options = (charactersQuery.data?.items ?? []).filter((c) => c.id !== characterId);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['character', characterId] });
  };

  async function run(action: () => Promise<void>, success: string): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan relasi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <Button variant="ghost" onClick={() => setOpen((prev) => !prev)}>
        {open ? 'Tutup kelola relasi' : 'Kelola relasi'}
      </Button>
      {notice && <p className="mt-2 text-sm text-green-700">{notice}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {open && (
        <Card className="mt-3">
          <h3 className="mb-3 text-sm font-semibold">Tambah relasi</h3>
          <div className="space-y-3">
            <div>
              <label htmlFor="rel-target" className={labelClass}>
                Karakter lawan
              </label>
              <select
                id="rel-target"
                aria-label="Karakter lawan"
                className={selectClass}
                value={toCharacterId}
                onChange={(event) => setToCharacterId(event.target.value)}
              >
                <option value="">Pilih karakter…</option>
                {options.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rel-label" className={labelClass}>
                Label (peran karakter lawan terhadap karakter ini)
              </label>
              <select
                id="rel-label"
                aria-label="Label relasi"
                className={selectClass}
                value={label}
                onChange={(event) => setLabel(event.target.value as RelationshipLabel)}
              >
                {RELATIONSHIP_LABELS.map((value) => (
                  <option key={value} value={value}>
                    {RELATIONSHIP_LABEL_ID[value]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rel-description" className={labelClass}>
                Deskripsi (opsional, tandai [Spoiler] bila perlu)
              </label>
              <Input
                id="rel-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <Button
              disabled={busy || toCharacterId === ''}
              onClick={() =>
                void run(async () => {
                  await addCharacterRelationship(characterId, {
                    toCharacterId,
                    label,
                    description: description.trim() === '' ? null : description.trim(),
                  });
                  setToCharacterId('');
                  setDescription('');
                }, 'Relasi ditambahkan.')
              }
            >
              Tambah relasi
            </Button>
          </div>

          {relationships.length > 0 && (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-semibold">Edit / hapus relasi</h3>
              <ul className="space-y-2">
                {relationships.map((rel) => {
                  const target = relationshipTarget(rel, characterId);
                  const current = (rel.displayLabel ?? 'other') as RelationshipLabel;
                  const selected = editLabels[rel.id] ?? current;
                  return (
                    <li key={rel.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-28 font-medium">{target?.title ?? '—'}</span>
                      <select
                        aria-label={`Label relasi ke ${target?.title ?? ''}`}
                        className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-sm"
                        value={selected}
                        onChange={(event) =>
                          setEditLabels((prev) => ({
                            ...prev,
                            [rel.id]: event.target.value as RelationshipLabel,
                          }))
                        }
                      >
                        {RELATIONSHIP_LABELS.map((value) => (
                          <option key={value} value={value}>
                            {RELATIONSHIP_LABEL_ID[value]}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="ghost"
                        disabled={busy || selected === current}
                        onClick={() =>
                          void run(
                            () =>
                              updateCharacterRelationship(characterId, rel.id, {
                                label: selected,
                              }).then(() => undefined),
                            'Label relasi diperbarui.',
                          )
                        }
                      >
                        Simpan label
                      </Button>
                      <Button
                        variant="danger"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => deleteCharacterRelationship(characterId, rel.id),
                            'Relasi dihapus.',
                          )
                        }
                      >
                        Hapus
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
