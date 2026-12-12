import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  createNote,
  getNote,
  noteBody,
  noteEntityLabel,
  NOTE_ENTITY_TYPES,
  updateNote,
  type NoteEntityType,
  type NoteInput,
} from '../lib/tracking';
import { listCharacters, listUniverses, useWorkOptions } from '../lib/knowledge';
import { Button, EmptyState, Input, PageHeader, Spinner } from '../components/ui';
import MultiSelect from '../components/MultiSelect';
import { listTags } from '../lib/works';
import { mergeOptions } from '../lib/genreTagOptions';

interface FormState {
  title: string;
  bodyMarkdown: string;
  entityType: NoteEntityType;
  entityId: string;
  tags: string[];
}

const EMPTY_FORM: FormState = {
  title: '',
  bodyMarkdown: '',
  entityType: 'work',
  entityId: '',
  tags: [],
};

const selectClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent';

const labelClass = 'mb-1 block text-sm font-medium';
const fieldClass = 'mb-4';
const textareaClass =
  'w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 font-mono text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent';

export default function NoteForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ['note', id],
    queryFn: () => getNote(id ?? ''),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const charactersQuery = useQuery({
    queryKey: ['characters', 'options'],
    queryFn: () => listCharacters({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
    enabled: form.entityType === 'character',
  });
  const characters = charactersQuery.data?.items ?? [];

  const universesQuery = useQuery({
    queryKey: ['universes', 'options'],
    queryFn: () => listUniverses({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
    enabled: form.entityType === 'universe',
  });
  const universes = universesQuery.data?.items ?? [];
  const tagsQuery = useQuery({ queryKey: ['tags'], queryFn: listTags });
  const tagOptions = mergeOptions(
    [],
    (tagsQuery.data ?? []).map((tag) => tag.name),
    form.tags,
  );

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      const entityType = (NOTE_ENTITY_TYPES as readonly string[]).includes(existing.entityType)
        ? (existing.entityType as NoteEntityType)
        : 'work';
      setForm({
        title: existing.title,
        bodyMarkdown: noteBody(existing),
        entityType,
        entityId: existing.entityId,
        tags: existing.tags ?? [],
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: (input: NoteInput) => (isEdit ? updateNote(id ?? '', input) : createNote(input)),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['notes'] });
      navigate(`/notes/${saved.id}`);
    },
  });

  const set = (field: Exclude<keyof FormState, 'tags'>) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.title.trim()) nextErrors.title = 'Judul wajib diisi.';
    if (!form.bodyMarkdown.trim()) nextErrors.bodyMarkdown = 'Isi catatan wajib diisi.';
    if (!form.entityId) nextErrors.entityId = 'Pilih entitas yang dikaitkan.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: NoteInput = {
      title: form.title.trim(),
      bodyMarkdown: form.bodyMarkdown.trim(),
      entityType: form.entityType,
      entityId: form.entityId,
    };
    if (form.tags.length > 0) input.tags = form.tags;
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
        title="Catatan tidak ditemukan"
        action={
          <Link to="/notes">
            <Button>Kembali ke Notes</Button>
          </Link>
        }
      />
    );
  }

  const entityOptions =
    form.entityType === 'work'
      ? works.map((work) => ({ id: work.id, label: work.title }))
      : form.entityType === 'character'
        ? characters.map((character) => ({ id: character.id, label: character.name }))
        : universes.map((universe) => ({ id: universe.id, label: universe.name }));

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Edit Catatan' : 'Tambah Catatan'}
        description="Tulis catatan dalam markdown — heading, list, bold, italic, dan tautan didukung."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="note-title" className={labelClass}>
            Judul
          </label>
          <Input
            id="note-title"
            value={form.title}
            onChange={(event) => set('title')(event.target.value)}
            placeholder="Judul catatan"
          />
          {errors.title ? <p className="mt-1 text-sm text-red-600">{errors.title}</p> : null}
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="note-entity-type" className={labelClass}>
              Dikaitkan ke
            </label>
            <select
              id="note-entity-type"
              aria-label="Jenis entitas"
              className={selectClass}
              value={form.entityType}
              onChange={(event) => {
                set('entityType')(event.target.value as NoteEntityType);
                set('entityId')('');
              }}
            >
              {NOTE_ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {noteEntityLabel(type)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="note-entity" className={labelClass}>
              {noteEntityLabel(form.entityType)}
            </label>
            <select
              id="note-entity"
              aria-label={noteEntityLabel(form.entityType)}
              className={selectClass}
              value={form.entityId}
              onChange={(event) => set('entityId')(event.target.value)}
            >
              <option value="">Pilih {noteEntityLabel(form.entityType).toLowerCase()}…</option>
              {entityOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            {errors.entityId ? (
              <p className="mt-1 text-sm text-red-600">{errors.entityId}</p>
            ) : null}
          </div>
        </div>

        <div className={fieldClass}>
          <label htmlFor="note-body" className={labelClass}>
            Isi (markdown)
          </label>
          <textarea
            id="note-body"
            rows={10}
            value={form.bodyMarkdown}
            onChange={(event) => set('bodyMarkdown')(event.target.value)}
            placeholder={'# Judul bagian\n\nIsi catatan dengan **markdown**…'}
            className={textareaClass}
          />
          {errors.bodyMarkdown ? (
            <p className="mt-1 text-sm text-red-600">{errors.bodyMarkdown}</p>
          ) : null}
        </div>

        <div className={fieldClass}>
          <span className={labelClass}>Tag (opsional)</span>
          <MultiSelect
            label="Tag"
            value={form.tags}
            options={tagOptions}
            onChange={(next) => setForm((current) => ({ ...current, tags: next }))}
            placeholder="Pilih tag"
          />
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error ? mutation.error.message : 'Gagal menyimpan catatan.'}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          <Link to={isEdit ? `/notes/${id}` : '/notes'}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
