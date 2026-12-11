import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { THEORY_STATUSES, type TheoryStatus } from "@pfl/shared";
import {
  createTheory,
  getTheory,
  theoryStatusMeta,
  updateTheory,
  useWorkOptions,
  type TheoryInput,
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
  body: string;
  status: TheoryStatus;
  workId: string;
  evidence: string;
  counterarguments: string;
  spoilerLevel: string;
  sourceChapter: string;
  sourceEpisode: string;
  sourceUrl: string;
  sourceVerification: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  body: "",
  status: "open",
  workId: "",
  evidence: "",
  counterarguments: "",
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
const textareaClass =
  "w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent";

export default function TheoryForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing, isPending: isLoadingExisting } = useQuery({
    queryKey: ["theory", id],
    queryFn: () => getTheory(id ?? ""),
    enabled: isEdit,
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  useEffect(() => {
    if (existing && loadedId !== existing.id) {
      setForm({
        title: existing.title,
        body: existing.body,
        status: existing.status,
        workId: existing.workId ?? "",
        evidence: existing.evidence ?? "",
        counterarguments: existing.counterarguments ?? "",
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
    mutationFn: (input: TheoryInput) =>
      isEdit ? updateTheory(id ?? "", input) : createTheory(input),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["theories"] });
      navigate(`/theories/${saved.id}`);
    },
  });

  const set = (field: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!form.title.trim()) nextErrors.title = "Judul wajib diisi.";
    if (!form.body.trim()) nextErrors.body = "Isi teori wajib diisi.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: TheoryInput = {
      title: form.title.trim(),
      body: form.body.trim(),
      status: form.status,
      spoilerLevel: form.spoilerLevel,
      sourceVerification: form.sourceVerification,
    };
    if (form.workId) input.workId = form.workId;
    if (form.evidence.trim()) input.evidence = form.evidence.trim();
    if (form.counterarguments.trim()) {
      input.counterarguments = form.counterarguments.trim();
    }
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
        title="Teori tidak ditemukan"
        action={
          <Link to="/theories">
            <Button>Kembali ke Theories</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? "Edit Teori" : "Tambah Teori"}
        description="Tulis teorinya beserta bukti dan argumen penentang — statusnya jujur: spekulasi tetap spekulasi."
      />
      <form onSubmit={handleSubmit} className="max-w-3xl">
        <div className={fieldClass}>
          <label htmlFor="theory-title" className={labelClass}>
            Judul
          </label>
          <Input
            id="theory-title"
            value={form.title}
            onChange={(event) => set("title")(event.target.value)}
            placeholder="Judul teori"
          />
          {errors.title ? <p className="mt-1 text-sm text-red-600">{errors.title}</p> : null}
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="theory-work" className={labelClass}>
              Karya terkait (opsional)
            </label>
            <select
              id="theory-work"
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
            <label htmlFor="theory-status" className={labelClass}>
              Status
            </label>
            <select
              id="theory-status"
              aria-label="Status teori"
              className={selectClass}
              value={form.status}
              onChange={(event) => set("status")(event.target.value as TheoryStatus)}
            >
              {THEORY_STATUSES.map((theoryStatus) => (
                <option key={theoryStatus} value={theoryStatus}>
                  {theoryStatusMeta(theoryStatus).label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={fieldClass}>
          <label htmlFor="theory-body" className={labelClass}>
            Isi teori
          </label>
          <textarea
            id="theory-body"
            rows={6}
            value={form.body}
            onChange={(event) => set("body")(event.target.value)}
            placeholder="Apa teorinya…"
            className={textareaClass}
          />
          {errors.body ? <p className="mt-1 text-sm text-red-600">{errors.body}</p> : null}
        </div>

        <div className={fieldClass}>
          <label htmlFor="theory-evidence" className={labelClass}>
            Bukti pendukung
          </label>
          <textarea
            id="theory-evidence"
            rows={4}
            value={form.evidence}
            onChange={(event) => set("evidence")(event.target.value)}
            placeholder="Bukti yang mendukung teori ini…"
            className={textareaClass}
          />
        </div>

        <div className={fieldClass}>
          <label htmlFor="theory-counterarguments" className={labelClass}>
            Argumen penentang
          </label>
          <textarea
            id="theory-counterarguments"
            rows={4}
            value={form.counterarguments}
            onChange={(event) => set("counterarguments")(event.target.value)}
            placeholder="Apa yang melemahkan teori ini…"
            className={textareaClass}
          />
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="theory-spoiler" className={labelClass}>
              Level spoiler
            </label>
            <select
              id="theory-spoiler"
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
            <label htmlFor="theory-verification" className={labelClass}>
              Status verifikasi sumber
            </label>
            <select
              id="theory-verification"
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
            <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
              Spekulasi tetap spekulasi — jangan tandai sebagai canon kalau belum
              terbukti.
            </p>
          </div>
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="theory-source-chapter" className={labelClass}>
              Sumber chapter (opsional)
            </label>
            <Input
              id="theory-source-chapter"
              value={form.sourceChapter}
              onChange={(event) => set("sourceChapter")(event.target.value)}
              placeholder="mis. ch. 1262"
            />
          </div>
          <div>
            <label htmlFor="theory-source-episode" className={labelClass}>
              Sumber episode (opsional)
            </label>
            <Input
              id="theory-source-episode"
              value={form.sourceEpisode}
              onChange={(event) => set("sourceEpisode")(event.target.value)}
              placeholder="mis. ep. 12"
            />
          </div>
          <div>
            <label htmlFor="theory-source-url" className={labelClass}>
              Sumber URL (opsional)
            </label>
            <Input
              id="theory-source-url"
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
              : "Gagal menyimpan teori."}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan…" : "Simpan"}
          </Button>
          <Link to={isEdit ? `/theories/${id}` : "/theories"}>
            <Button type="button" variant="ghost">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
