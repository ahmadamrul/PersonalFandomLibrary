import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  createCharacter,
  getCharacter,
  updateCharacter,
  useWorkOptions,
  type CharacterInput,
} from '../lib/knowledge';
import { Button, EmptyState, Input, PageHeader, Spinner } from '../components/ui';

interface FormState {
  name: string;
  description: string;
  workId: string;
  personality: string;
  abilities: string;
  affiliations: string;
  firstAppearance: string;
  altNames: string;
  gender: string;
  birthDateText: string;
  ageText: string;
  status: string;
  species: string;
  occupationTitle: string;
  detailImportant: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  workId: '',
  personality: '',
  abilities: '',
  affiliations: '',
  firstAppearance: '',
  altNames: '',
  gender: '',
  birthDateText: '',
  ageText: '',
  status: '',
  species: '',
  occupationTitle: '',
  detailImportant: true,
};

function parseList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const selectClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

const labelClass = 'mb-1 block text-sm font-medium';
const fieldClass = 'mb-4';
const hintClass = 'mt-1 text-xs text-[rgb(var(--color-text-muted))]';

export default function CharacterForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ['character', id],
    queryFn: () => getCharacter(id ?? ''),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        name: existing.name,
        description: existing.description,
        workId: existing.workId ?? '',
        personality: existing.personality ?? '',
        abilities: (existing.abilities ?? []).join(', '),
        affiliations: (existing.affiliations ?? []).join(', '),
        firstAppearance: existing.firstAppearance ?? '',
        altNames: (existing.altNames ?? []).join(', '),
        gender: existing.gender ?? '',
        birthDateText: existing.birthDateText ?? '',
        ageText: existing.ageText ?? '',
        status: existing.status ?? '',
        species: existing.species ?? '',
        occupationTitle: existing.occupationTitle ?? '',
        detailImportant: existing.detailImportant !== 0,
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: (input: CharacterInput) =>
      isEdit ? updateCharacter(id ?? '', input) : createCharacter(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['characters'] });
      navigate(`/characters/${saved.id}`);
    },
  });

  const set = (field: Exclude<keyof FormState, 'detailImportant'>) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.name.trim()) nextErrors.name = 'Nama wajib diisi.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: CharacterInput = { name: form.name.trim() };
    if (form.description.trim()) input.description = form.description.trim();
    if (form.workId) input.workId = form.workId;
    if (form.personality.trim()) input.personality = form.personality.trim();
    const abilities = parseList(form.abilities);
    if (abilities.length > 0) input.abilities = abilities;
    const affiliations = parseList(form.affiliations);
    if (affiliations.length > 0) input.affiliations = affiliations;
    if (form.firstAppearance.trim()) {
      input.firstAppearance = form.firstAppearance.trim();
    }
    const altNames = parseList(form.altNames);
    if (altNames.length > 0) input.altNames = altNames;
    // Infobox (v1.7.8): kirim apa adanya, kosong = dikosongkan.
    input.gender = form.gender.trim() === '' ? null : form.gender.trim();
    input.birthDateText =
      form.birthDateText.trim() === '' ? null : form.birthDateText.trim();
    input.ageText = form.ageText.trim() === '' ? null : form.ageText.trim();
    input.status = form.status.trim() === '' ? null : form.status.trim();
    input.species = form.species.trim() === '' ? null : form.species.trim();
    input.occupationTitle =
      form.occupationTitle.trim() === '' ? null : form.occupationTitle.trim();
    input.detailImportant = form.detailImportant;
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
        title="Karakter tidak ditemukan"
        action={
          <Link to="/characters">
            <Button>Kembali ke Characters</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Edit Karakter' : 'Tambah Karakter'}
        description="Data dasar karakter — relasi dan kemunculan dikelola dari detail karakter."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="character-name" className={labelClass}>
            Nama
          </label>
          <Input
            id="character-name"
            value={form.name}
            onChange={(event) => set('name')(event.target.value)}
            placeholder="Nama karakter"
          />
          {errors.name ? <p className="mt-1 text-sm text-red-600">{errors.name}</p> : null}
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-work" className={labelClass}>
            Karya utama (opsional)
          </label>
          <select
            id="character-work"
            aria-label="Karya utama"
            className={selectClass}
            value={form.workId}
            onChange={(event) => set('workId')(event.target.value)}
          >
            <option value="">Tanpa karya utama</option>
            {works.map((work) => (
              <option key={work.id} value={work.id}>
                {work.title}
              </option>
            ))}
          </select>
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-description" className={labelClass}>
            Deskripsi
          </label>
          <textarea
            id="character-description"
            rows={4}
            value={form.description}
            onChange={(event) => set('description')(event.target.value)}
            placeholder="Siapa karakter ini…"
            className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
          />
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-personality" className={labelClass}>
            Kepribadian
          </label>
          <textarea
            id="character-personality"
            rows={3}
            value={form.personality}
            onChange={(event) => set('personality')(event.target.value)}
            placeholder="Sifat dan kepribadian…"
            className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
          />
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-abilities" className={labelClass}>
            Abilities
          </label>
          <Input
            id="character-abilities"
            value={form.abilities}
            onChange={(event) => set('abilities')(event.target.value)}
            placeholder="Pisahkan dengan koma"
          />
          <p className={hintClass}>Contoh: Pedang suci, Sihir api</p>
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-affiliations" className={labelClass}>
            Afiliasi
          </label>
          <Input
            id="character-affiliations"
            value={form.affiliations}
            onChange={(event) => set('affiliations')(event.target.value)}
            placeholder="Pisahkan dengan koma"
          />
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-first-appearance" className={labelClass}>
            Pertama muncul
          </label>
          <Input
            id="character-first-appearance"
            value={form.firstAppearance}
            onChange={(event) => set('firstAppearance')(event.target.value)}
            placeholder="cth. Novel ch. 1"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className={fieldClass}>
            <label htmlFor="character-gender" className={labelClass}>
              Gender
            </label>
            <Input
              id="character-gender"
              value={form.gender}
              onChange={(event) => set('gender')(event.target.value)}
              placeholder="Laki-laki / Perempuan"
            />
          </div>
          <div className={fieldClass}>
            <label htmlFor="character-birth-date" className={labelClass}>
              Tanggal lahir
            </label>
            <Input
              id="character-birth-date"
              value={form.birthDateText}
              onChange={(event) => set('birthDateText')(event.target.value)}
              placeholder="cth. 31 Juli / tahun fiksi"
            />
          </div>
          <div className={fieldClass}>
            <label htmlFor="character-age" className={labelClass}>
              Umur
            </label>
            <Input
              id="character-age"
              value={form.ageText}
              onChange={(event) => set('ageText')(event.target.value)}
              placeholder="cth. 17 tahun"
            />
          </div>
          <div className={fieldClass}>
            <label htmlFor="character-status" className={labelClass}>
              Status
            </label>
            <Input
              id="character-status"
              value={form.status}
              onChange={(event) => set('status')(event.target.value)}
              placeholder="Hidup / Mati"
            />
          </div>
          <div className={fieldClass}>
            <label htmlFor="character-species" className={labelClass}>
              Ras / Spesies
            </label>
            <Input
              id="character-species"
              value={form.species}
              onChange={(event) => set('species')(event.target.value)}
              placeholder="Manusia / Vampir / …"
            />
          </div>
          <div className={fieldClass}>
            <label htmlFor="character-occupation" className={labelClass}>
              Pekerjaan / Gelar
            </label>
            <Input
              id="character-occupation"
              value={form.occupationTitle}
              onChange={(event) => set('occupationTitle')(event.target.value)}
            />
          </div>
        </div>

        <div className={fieldClass}>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.detailImportant}
              onChange={(event) =>
                setForm((current) => ({ ...current, detailImportant: event.target.checked }))
              }
            />
            Karakter penting (detail lengkap + nama bisa diklik)
          </label>
          <p className={hintClass}>
            Matikan untuk pendukung yang tidak terlalu penting — cukup nama teks biasa.
          </p>
        </div>

        <div className={fieldClass}>
          <label htmlFor="character-alt-names" className={labelClass}>
            Nama lain
          </label>
          <Input
            id="character-alt-names"
            value={form.altNames}
            onChange={(event) => set('altNames')(event.target.value)}
            placeholder="Pisahkan dengan koma"
          />
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error ? mutation.error.message : 'Gagal menyimpan karakter.'}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          <Link to={isEdit ? `/characters/${id}` : '/characters'}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
