import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  createDiscussion,
  getDiscussion,
  updateDiscussion,
  type DiscussionInput,
} from "../lib/tracking";
import { useWorkOptions } from "../lib/knowledge";
import { Button, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

interface FormState {
  title: string;
  topic: string;
  content: string;
  workId: string;
  dateText: string;
  conclusions: string;
  unresolved: string;
  source: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  topic: "",
  content: "",
  workId: "",
  dateText: "",
  conclusions: "",
  unresolved: "",
  source: "",
};

const selectClass =
  "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent";

const labelClass = "mb-1 block text-sm font-medium";
const fieldClass = "mb-4";
const textareaClass =
  "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent";

export default function DiscussionForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ["discussion", id],
    queryFn: () => getDiscussion(id ?? ""),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        title: existing.title,
        topic: existing.topic,
        content: existing.content,
        workId: existing.workId ?? "",
        dateText: existing.dateText ?? "",
        conclusions: existing.conclusions ?? "",
        unresolved: existing.unresolved ?? "",
        source: existing.source ?? "",
      });
      setLoadedId(existing.id);
    }
  }, [existing, loadedId]);

  const mutation = useMutation({
    mutationFn: (input: DiscussionInput) =>
      isEdit ? updateDiscussion(id ?? "", input) : createDiscussion(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["discussions"] });
      navigate(`/discussions/${saved.id}`);
    },
  });

  const set = (field: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.title.trim()) nextErrors.title = "Judul wajib diisi.";
    if (!form.topic.trim()) nextErrors.topic = "Topik wajib diisi.";
    if (!form.content.trim()) nextErrors.content = "Isi diskusi wajib diisi.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: DiscussionInput = {
      title: form.title.trim(),
      topic: form.topic.trim(),
      content: form.content.trim(),
    };
    if (form.workId) input.workId = form.workId;
    if (form.dateText.trim()) input.dateText = form.dateText.trim();
    if (form.conclusions.trim()) input.conclusions = form.conclusions.trim();
    if (form.unresolved.trim()) input.unresolved = form.unresolved.trim();
    if (form.source.trim()) input.source = form.source.trim();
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
        title="Diskusi tidak ditemukan"
        action={
          <Link to="/discussions">
            <Button>Kembali ke Discussions</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? "Edit Diskusi" : "Tambah Topik Diskusi"}
        description="Arsip ini diisi manual — tulis rangkuman diskusi yang sudah kamu lakukan, lengkap dengan kesimpulan dan hal yang belum terjawab."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="discussion-title" className={labelClass}>
            Judul
          </label>
          <Input
            id="discussion-title"
            value={form.title}
            onChange={(event) => set("title")(event.target.value)}
            placeholder="Judul topik diskusi"
          />
          {errors.title ? <p className="mt-1 text-sm text-red-600">{errors.title}</p> : null}
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="discussion-topic" className={labelClass}>
              Topik
            </label>
            <Input
              id="discussion-topic"
              value={form.topic}
              onChange={(event) => set("topic")(event.target.value)}
              placeholder="mis. Riset web, Teori, Q&A"
            />
            {errors.topic ? <p className="mt-1 text-sm text-red-600">{errors.topic}</p> : null}
          </div>
          <div>
            <label htmlFor="discussion-date" className={labelClass}>
              Tanggal (opsional)
            </label>
            <Input
              id="discussion-date"
              value={form.dateText}
              onChange={(event) => set("dateText")(event.target.value)}
              placeholder="mis. 8 Des 2026"
            />
          </div>
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="discussion-work" className={labelClass}>
              Karya terkait (opsional)
            </label>
            <select
              id="discussion-work"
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
          <div>
            <label htmlFor="discussion-source" className={labelClass}>
              Sumber (opsional)
            </label>
            <Input
              id="discussion-source"
              value={form.source}
              onChange={(event) => set("source")(event.target.value)}
              placeholder="mis. Namu Wiki, MADNovels"
            />
          </div>
        </div>

        <div className={fieldClass}>
          <label htmlFor="discussion-content" className={labelClass}>
            Isi diskusi
          </label>
          <textarea
            id="discussion-content"
            rows={6}
            value={form.content}
            onChange={(event) => set("content")(event.target.value)}
            placeholder="Rangkuman isi diskusinya…"
            className={textareaClass}
          />
          {errors.content ? <p className="mt-1 text-sm text-red-600">{errors.content}</p> : null}
        </div>

        <div className={fieldClass}>
          <label htmlFor="discussion-conclusions" className={labelClass}>
            Kesimpulan (opsional)
          </label>
          <textarea
            id="discussion-conclusions"
            rows={3}
            value={form.conclusions}
            onChange={(event) => set("conclusions")(event.target.value)}
            placeholder="Apa kesimpulannya…"
            className={textareaClass}
          />
        </div>

        <div className={fieldClass}>
          <label htmlFor="discussion-unresolved" className={labelClass}>
            Belum terjawab (opsional)
          </label>
          <textarea
            id="discussion-unresolved"
            rows={3}
            value={form.unresolved}
            onChange={(event) => set("unresolved")(event.target.value)}
            placeholder="Apa yang masih belum terjawab…"
            className={textareaClass}
          />
        </div>

        {mutation.isError ? (
          <p className="mb-4 text-sm text-red-600">
            {mutation.error instanceof Error
              ? mutation.error.message
              : "Gagal menyimpan diskusi."}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan…" : "Simpan"}
          </Button>
          <Link to={isEdit ? `/discussions/${id}` : "/discussions"}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
