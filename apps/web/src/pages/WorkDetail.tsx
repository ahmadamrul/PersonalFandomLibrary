import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BookOpen, Pencil, Trash2 } from "lucide-react";
import { deleteWork, getWork, uploadCover } from "../lib/works";
import AttachmentsSection from "../components/AttachmentsSection";
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

function formatLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export default function WorkDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);

  const { data: work, isPending, isError, error } = useQuery({
    queryKey: ["work", id],
    queryFn: () => getWork(id ?? ""),
    enabled: Boolean(id),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteWork(id ?? ""),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["works"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      navigate("/library");
    },
  });

  const coverMutation = useMutation({
    mutationFn: (file: File) => uploadCover(id ?? "", file),
    onSuccess: () => {
      setCoverError(null);
      void queryClient.invalidateQueries({ queryKey: ["work", id] });
      void queryClient.invalidateQueries({ queryKey: ["works"] });
    },
    onError: (mutationError) => {
      setCoverError(
        mutationError instanceof Error ? mutationError.message : "Gagal mengunggah cover.",
      );
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !work) {
    const notFound =
      error instanceof Error && error.message === "Karya tidak ditemukan";
    return (
      <div>
        <PageHeader title="Detail Karya" />
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title={notFound ? "Karya tidak ditemukan" : "Gagal memuat karya"}
          description={
            notFound
              ? "Karya ini mungkin sudah dihapus atau tautannya salah."
              : error instanceof Error
                ? error.message
                : "Terjadi kesalahan."
          }
          action={
            <Link to="/library">
              <Button>Kembali ke Library</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const metadata: Array<[string, string]> = [
    ["Tipe", formatLabel(work.mediaType)],
    ["Status", formatLabel(work.status)],
    ["Tahun rilis", work.releaseYear ? String(work.releaseYear) : "—"],
    ["Author", work.author || "—"],
    ["Artist", work.artist || "—"],
    ["Studio", work.studio || "—"],
    ["Publisher", work.publisher || "—"],
    [
      "Rating",
      work.rating !== undefined && work.rating !== null
        ? `${work.rating}/100`
        : "—",
    ],
  ];

  return (
    <div>
      <PageHeader
        title={work.title}
        description={work.originalTitle ? `Judul asli: ${work.originalTitle}` : undefined}
        actions={
          <>
            <Link to={`/library/${work.id}/edit`}>
              <Button variant="ghost">
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            </Link>
            <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
              <Trash2 className="h-4 w-4" /> Hapus
            </Button>
          </>
        }
      />

      {confirmingDelete && (
        <Card className="mb-6 border-red-600">
          <p className="font-medium">Hapus karya ini?</p>
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            “{work.title}” akan dihapus permanen dan tidak bisa dikembalikan.
          </p>
          {deleteMutation.isError && (
            <p className="mt-2 text-sm text-red-600">
              {deleteMutation.error instanceof Error
                ? deleteMutation.error.message
                : "Gagal menghapus karya."}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Menghapus…" : "Ya, hapus"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
              Batal
            </Button>
          </div>
        </Card>
      )}

      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        <div>
          {work.coverPath ? (
            <img
              src={work.coverPath}
              alt={`Cover ${work.title}`}
              className="w-full rounded-lg border border-[rgb(var(--color-border))] object-cover"
            />
          ) : (
            <div className="flex h-72 w-full items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-5xl font-bold text-[rgb(var(--color-text-muted))]">
              {initials(work.title)}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Pilih file cover"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                coverMutation.mutate(file);
              }
              // Reset supaya file yang sama bisa dipilih lagi.
              event.target.value = "";
            }}
          />
          <Button
            variant="ghost"
            className="mt-3 w-full"
            disabled={coverMutation.isPending}
            onClick={() => fileInputRef.current?.click()}
          >
            {coverMutation.isPending ? "Mengunggah…" : "Ganti Cover"}
          </Button>
          {coverError && <p className="mt-2 text-sm text-red-600">{coverError}</p>}
        </div>

        <div>
          {work.altTitles && work.altTitles.length > 0 && (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Judul lain: {work.altTitles.join(", ")}
            </p>
          )}

          {work.description && (
            <p className="mt-4 whitespace-pre-line leading-relaxed">{work.description}</p>
          )}

          <div className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {metadata.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5 border-b border-[rgb(var(--color-border))] pb-2">
                <span className="text-xs uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
                  {label}
                </span>
                <span className="text-sm font-medium">{value}</span>
              </div>
            ))}
          </div>

          {work.genres && work.genres.length > 0 && (
            <div className="mt-6">
              <h2 className="mb-2 text-sm font-semibold">Genre</h2>
              <div className="flex flex-wrap gap-1.5">
                {work.genres.map((genre) => (
                  <Badge key={genre}>{genre}</Badge>
                ))}
              </div>
            </div>
          )}

          {work.tags && work.tags.length > 0 && (
            <div className="mt-6">
              <h2 className="mb-2 text-sm font-semibold">Tag</h2>
              <div className="flex flex-wrap gap-1.5">
                {work.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6">
        <AttachmentsSection entityType="work" entityId={work.id} />
      </div>
    </div>
  );
}
