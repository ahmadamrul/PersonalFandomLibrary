import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { MEDIA_TYPES, WORK_STATUSES, type MediaType, type WorkStatus } from "@pfl/shared";
import { createWork, getWork, updateWork, type WorkInput } from "../lib/works";
import { Button, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

function formatLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

interface FormState {
  title: string;
  originalTitle: string;
  description: string;
  mediaType: MediaType;
  status: WorkStatus;
  releaseYear: string;
  author: string;
  artist: string;
  studio: string;
  publisher: string;
  rating: string;
  genres: string;
  tags: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  originalTitle: "",
  description: "",
  mediaType: "novel",
  status: "planned",
  releaseYear: "",
  author: "",
  artist: "",
  studio: "",
  publisher: "",
  rating: "",
  genres: "",
  tags: "",
};

function validate(form: FormState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.title.trim()) {
    errors.title = "Judul wajib diisi.";
  }
  if (form.rating.trim() !== "") {
    const rating = Number(form.rating);
    if (!Number.isInteger(rating) || rating < 0 || rating > 100) {
      errors.rating = "Rating harus angka 0–100.";
    }
  }
  if (form.releaseYear.trim() !== "") {
    const year = Number(form.releaseYear);
    if (!Number.isInteger(year) || year < 1800 || year > 2100) {
      errors.releaseYear = "Tahun rilis harus antara 1800–2100.";
    }
  }
  return errors;
}

function toInput(form: FormState): WorkInput {
  const input: WorkInput = {
    title: form.title.trim(),
    mediaType: form.mediaType,
    status: form.status,
  };
  if (form.originalTitle.trim()) input.originalTitle = form.originalTitle.trim();
  if (form.description.trim()) input.description = form.description.trim();
  if (form.releaseYear.trim()) input.releaseYear = Number(form.releaseYear);
  if (form.author.trim()) input.author = form.author.trim();
  if (form.artist.trim()) input.artist = form.artist.trim();
  if (form.studio.trim()) input.studio = form.studio.trim();
  if (form.publisher.trim()) input.publisher = form.publisher.trim();
  if (form.rating.trim()) input.rating = Number(form.rating);
  const genres = parseList(form.genres);
  if (genres.length > 0) input.genres = genres;
  const tags = parseList(form.tags);
  if (tags.length > 0) input.tags = tags;
  return input;
}

export default function WorkForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState(false);

  const existingQuery = useQuery({
    queryKey: ["work", id],
    queryFn: () => getWork(id ?? ""),
    enabled: isEdit,
  });

  // Prefill sekali saat data edit berhasil dimuat.
  useEffect(() => {
    const work = existingQuery.data;
    if (isEdit && work && !prefilled) {
      setForm({
        title: work.title,
        originalTitle: work.originalTitle ?? "",
        description: work.description ?? "",
        mediaType: work.mediaType,
        status: work.status,
        releaseYear: work.releaseYear ? String(work.releaseYear) : "",
        author: work.author ?? "",
        artist: work.artist ?? "",
        studio: work.studio ?? "",
        publisher: work.publisher ?? "",
        rating:
          work.rating !== undefined && work.rating !== null
            ? String(work.rating)
            : "",
        genres: (work.genres ?? []).join(", "),
        tags: (work.tags ?? []).join(", "),
      });
      setPrefilled(true);
    }
  }, [isEdit, existingQuery.data, prefilled]);

  const saveMutation = useMutation({
    mutationFn: async (input: WorkInput) => {
      if (isEdit) return updateWork(id ?? "", input);
      return createWork(input);
    },
    onSuccess: (work) => {
      void queryClient.invalidateQueries({ queryKey: ["works"] });
      void queryClient.invalidateQueries({ queryKey: ["work", work.id] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      navigate(`/library/${work.id}`);
    },
    onError: (mutationError) => {
      setApiError(
        mutationError instanceof Error
          ? mutationError.message
          : "Gagal menyimpan karya.",
      );
    },
  });

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setApiError(null);
    saveMutation.mutate(toInput(form));
  }

  if (isEdit && existingQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isEdit && (existingQuery.isError || !existingQuery.data)) {
    return (
      <div>
        <PageHeader title="Edit Karya" />
        <EmptyState
          title="Karya tidak ditemukan"
          description="Karya ini mungkin sudah dihapus atau tautannya salah."
        />
      </div>
    );
  }

  const inputClass =
    "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent";
  const selectClass = inputClass;

  const field = (
    label: string,
    errorKey: string,
    control: ReactNode,
    hint?: string,
  ) => (
    <div>
      <label className="mb-1 block text-sm font-medium">{label}</label>
      {control}
      {fieldErrors[errorKey] ? (
        <p className="mt-1 text-sm text-red-600">{fieldErrors[errorKey]}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">{hint}</p>
      ) : null}
    </div>
  );

  return (
    <div>
      <PageHeader
        title={isEdit ? "Edit Karya" : "Tambah Karya"}
        description={
          isEdit
            ? "Ubah detail karya ini."
            : "Tambahkan judul baru ke library kamu."
        }
      />

      <form onSubmit={handleSubmit} className="max-w-2xl space-y-5" noValidate>
        {field(
          "Judul *",
          "title",
          <Input
            id="title"
            value={form.title}
            onChange={(event) => set("title", event.target.value)}
            placeholder="Judul karya"
          />,
        )}

        {field(
          "Judul asli",
          "originalTitle",
          <Input
            value={form.originalTitle}
            onChange={(event) => set("originalTitle", event.target.value)}
            placeholder="Judul dalam bahasa aslinya"
          />,
        )}

        {field(
          "Deskripsi",
          "description",
          <textarea
            rows={5}
            value={form.description}
            onChange={(event) => set("description", event.target.value)}
            placeholder="Sinopsis atau deskripsi singkat"
            className={inputClass}
          />,
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          {field(
            "Tipe media",
            "mediaType",
            <select
              value={form.mediaType}
              onChange={(event) => set("mediaType", event.target.value as MediaType)}
              className={selectClass}
            >
              {MEDIA_TYPES.map((mediaType) => (
                <option key={mediaType} value={mediaType}>
                  {formatLabel(mediaType)}
                </option>
              ))}
            </select>,
          )}

          {field(
            "Status",
            "status",
            <select
              value={form.status}
              onChange={(event) => set("status", event.target.value as WorkStatus)}
              className={selectClass}
            >
              {WORK_STATUSES.map((workStatus) => (
                <option key={workStatus} value={workStatus}>
                  {formatLabel(workStatus)}
                </option>
              ))}
            </select>,
          )}

          {field(
            "Tahun rilis",
            "releaseYear",
            <Input
              type="number"
              min={1800}
              max={2100}
              value={form.releaseYear}
              onChange={(event) => set("releaseYear", event.target.value)}
              placeholder="Contoh: 2024"
            />,
          )}

          {field(
            "Rating (0–100)",
            "rating",
            <Input
              type="number"
              min={0}
              max={100}
              value={form.rating}
              onChange={(event) => set("rating", event.target.value)}
              placeholder="Contoh: 85"
            />,
          )}

          {field(
            "Author",
            "author",
            <Input
              value={form.author}
              onChange={(event) => set("author", event.target.value)}
              placeholder="Penulis"
            />,
          )}

          {field(
            "Artist",
            "artist",
            <Input
              value={form.artist}
              onChange={(event) => set("artist", event.target.value)}
              placeholder="Ilustrator / artist"
            />,
          )}

          {field(
            "Studio",
            "studio",
            <Input
              value={form.studio}
              onChange={(event) => set("studio", event.target.value)}
              placeholder="Studio"
            />,
          )}

          {field(
            "Publisher",
            "publisher",
            <Input
              value={form.publisher}
              onChange={(event) => set("publisher", event.target.value)}
              placeholder="Penerbit"
            />,
          )}
        </div>

        {field(
          "Genre",
          "genres",
          <Input
            value={form.genres}
            onChange={(event) => set("genres", event.target.value)}
            placeholder="Fantasy, Romance, Action"
          />,
          "Pisahkan dengan koma.",
        )}

        {field(
          "Tag",
          "tags",
          <Input
            value={form.tags}
            onChange={(event) => set("tags", event.target.value)}
            placeholder="isekai, overpowered"
          />,
          "Pisahkan dengan koma.",
        )}

        {apiError && (
          <p role="alert" className="text-sm text-red-600">
            {apiError}
          </p>
        )}

        <div className="flex gap-2">
          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Menyimpan…" : "Simpan"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => navigate(isEdit ? `/library/${id}` : "/library")}
          >
            Batal
          </Button>
        </div>
      </form>
    </div>
  );
}
