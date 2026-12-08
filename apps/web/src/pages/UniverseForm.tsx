import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  createUniverse,
  getUniverse,
  updateUniverse,
  useWorkOptions,
  type UniverseInput,
} from "../lib/knowledge";
import { Button, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

interface FormState {
  name: string;
  description: string;
  workId: string;
}

const EMPTY_FORM: FormState = { name: "", description: "", workId: "" };

const selectClass =
  "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

const labelClass = "mb-1 block text-sm font-medium";
const fieldClass = "mb-4";

export default function UniverseForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ["universe", id],
    queryFn: () => getUniverse(id ?? ""),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        name: existing.name,
        description: existing.description,
        workId: existing.workId ?? "",
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: (input: UniverseInput) =>
      isEdit ? updateUniverse(id ?? "", input) : createUniverse(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["universes"] });
      navigate(`/universes/${saved.id}`);
    },
  });

  const set = (field: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.name.trim()) nextErrors.name = "Nama wajib diisi.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: UniverseInput = { name: form.name.trim() };
    if (form.description.trim()) input.description = form.description.trim();
    if (form.workId) input.workId = form.workId;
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
        title="Universe tidak ditemukan"
        action={
          <Link to="/universes">
            <Button>Kembali ke Universes</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? "Edit Universe" : "Tambah Universe"}
        description="Nama dan deskripsi dunia beserta aturan dan lore-nya."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="universe-name" className={labelClass}>
            Nama
          </label>
          <Input
            id="universe-name"
            value={form.name}
            onChange={(event) => set("name")(event.target.value)}
            placeholder="Nama universe"
          />
          {errors.name ? <p className="mt-1 text-sm text-red-600">{errors.name}</p> : null}
        </div>

        <div className={fieldClass}>
          <label htmlFor="universe-work" className={labelClass}>
            Karya terkait (opsional)
          </label>
          <select
            id="universe-work"
            aria-label="Karya terkait"
            className={selectClass}
            value={form.workId}
            onChange={(event) => set("workId")(event.target.value)}
          >
            <option value="">Tanpa karya</option>
            {works.map((work) => (
              <option key={work.id} value={work.id}>
                {work.title}
              </option>
            ))}
          </select>
        </div>

        <div className={fieldClass}>
          <label htmlFor="universe-description" className={labelClass}>
            Deskripsi
          </label>
          <textarea
            id="universe-description"
            rows={6}
            value={form.description}
            onChange={(event) => set("description")(event.target.value)}
            placeholder="Gambaran dunia ini…"
            className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
          />
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error
              ? mutation.error.message
              : "Gagal menyimpan universe."}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan…" : "Simpan"}
          </Button>
          <Link to={isEdit ? `/universes/${id}` : "/universes"}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
