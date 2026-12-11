import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  createWikiPage,
  getWikiPage,
  updateWikiPage,
  useWorkOptions,
  type WikiInput,
} from "../lib/knowledge";
import {
  SOURCE_VERIFICATIONS,
  SPOILER_LEVELS,
  spoilerLabel,
  verificationLabel,
} from "../lib/spoiler";
import { Button, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

interface FormState {
  title: string;
  contentMarkdown: string;
  workId: string;
  spoilerLevel: string;
  sourceChapter: string;
  sourceEpisode: string;
  sourceUrl: string;
  sourceVerification: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  contentMarkdown: "",
  workId: "",
  spoilerLevel: "none",
  sourceChapter: "",
  sourceEpisode: "",
  sourceUrl: "",
  sourceVerification: "unverified",
};

const selectClass =
  "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

const labelClass = "mb-1 block text-sm font-medium";
const fieldClass = "mb-4";

export default function WikiForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ["wiki", id],
    queryFn: () => getWikiPage(id ?? ""),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        title: existing.title,
        contentMarkdown: existing.contentMarkdown,
        workId: existing.workId ?? "",
        spoilerLevel: existing.spoilerLevel ?? "none",
        sourceChapter: existing.sourceChapter ?? "",
        sourceEpisode: existing.sourceEpisode ?? "",
        sourceUrl: existing.sourceUrl ?? "",
        sourceVerification: existing.sourceVerification ?? "unverified",
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: (input: WikiInput) =>
      isEdit ? updateWikiPage(id ?? "", input) : createWikiPage(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["wiki"] });
      navigate(`/wiki/${saved.id}`);
    },
  });

  const set = (field: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.title.trim()) nextErrors.title = "Judul wajib diisi.";
    if (!form.contentMarkdown.trim()) {
      nextErrors.contentMarkdown = "Isi wajib diisi.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: WikiInput = {
      title: form.title.trim(),
      contentMarkdown: form.contentMarkdown,
      spoilerLevel: form.spoilerLevel,
      sourceVerification: form.sourceVerification,
    };
    if (form.workId) input.workId = form.workId;
    if (form.sourceChapter.trim()) input.sourceChapter = form.sourceChapter.trim();
    if (form.sourceEpisode.trim()) input.sourceEpisode = form.sourceEpisode.trim();
    if (form.sourceUrl.trim()) input.sourceUrl = form.sourceUrl.trim();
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
        title="Halaman wiki tidak ditemukan"
        action={
          <Link to="/wiki">
            <Button>Kembali ke Wiki</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? "Edit Halaman Wiki" : "Tambah Halaman Wiki"}
        description="Tulis konten dalam Markdown — heading, list, bold, dan link."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="wiki-title" className={labelClass}>
            Judul
          </label>
          <Input
            id="wiki-title"
            value={form.title}
            onChange={(event) => set("title")(event.target.value)}
            placeholder="Judul halaman wiki"
          />
          {errors.title ? <p className="mt-1 text-sm text-red-600">{errors.title}</p> : null}
        </div>

        <div className={fieldClass}>
          <label htmlFor="wiki-work" className={labelClass}>
            Karya terkait (opsional)
          </label>
          <select
            id="wiki-work"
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
          <label htmlFor="wiki-content" className={labelClass}>
            Isi (Markdown)
          </label>
          <textarea
            id="wiki-content"
            rows={16}
            value={form.contentMarkdown}
            onChange={(event) => set("contentMarkdown")(event.target.value)}
            placeholder={"# Heading\n\nParagraf penjelasan…\n\n- poin satu\n- poin dua"}
            className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 font-mono text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
          />
          {errors.contentMarkdown ? (
            <p className="mt-1 text-sm text-red-600">{errors.contentMarkdown}</p>
          ) : null}
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="wiki-spoiler" className={labelClass}>
              Level spoiler
            </label>
            <select
              id="wiki-spoiler"
              aria-label="Level spoiler"
              className={selectClass}
              value={form.spoilerLevel}
              onChange={(event) => set("spoilerLevel")(event.target.value)}
            >
              {SPOILER_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {spoilerLabel(level)}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
              Spoiler besar/full disembunyikan dulu di halaman detail.
            </p>
          </div>
          <div>
            <label htmlFor="wiki-verification" className={labelClass}>
              Status verifikasi sumber
            </label>
            <select
              id="wiki-verification"
              aria-label="Status verifikasi sumber"
              className={selectClass}
              value={form.sourceVerification}
              onChange={(event) => set("sourceVerification")(event.target.value)}
            >
              {SOURCE_VERIFICATIONS.map((verification) => (
                <option key={verification} value={verification}>
                  {verificationLabel(verification)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="wiki-source-chapter" className={labelClass}>
              Sumber chapter (opsional)
            </label>
            <Input
              id="wiki-source-chapter"
              value={form.sourceChapter}
              onChange={(event) => set("sourceChapter")(event.target.value)}
              placeholder="mis. ch. 1262"
            />
          </div>
          <div>
            <label htmlFor="wiki-source-episode" className={labelClass}>
              Sumber episode (opsional)
            </label>
            <Input
              id="wiki-source-episode"
              value={form.sourceEpisode}
              onChange={(event) => set("sourceEpisode")(event.target.value)}
              placeholder="mis. ep. 12"
            />
          </div>
          <div>
            <label htmlFor="wiki-source-url" className={labelClass}>
              Sumber URL (opsional)
            </label>
            <Input
              id="wiki-source-url"
              value={form.sourceUrl}
              onChange={(event) => set("sourceUrl")(event.target.value)}
              placeholder="https://…"
            />
          </div>
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error
              ? mutation.error.message
              : "Gagal menyimpan halaman wiki."}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan…" : "Simpan"}
          </Button>
          <Link to={isEdit ? `/wiki/${id}` : "/wiki"}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
