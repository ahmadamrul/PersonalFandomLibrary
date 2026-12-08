import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { GitBranch, Pencil, Trash2, Users } from "lucide-react";
import AttachmentsSection from "../components/AttachmentsSection";
import {
  appearanceWorkTitle,
  deleteCharacter,
  getCharacter,
  linkedWorkTitle,
  relationshipTarget,
  useWorkOptions,
} from "../lib/knowledge";
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";
import { IS_PUBLIC_BUILD } from "../lib/appMode";

function formatLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export default function CharacterDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const { data: character, isPending, isError, error } = useQuery({
    queryKey: ["character", id],
    queryFn: () => getCharacter(id ?? ""),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteCharacter(id ?? ""),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["characters"] });
      navigate("/characters");
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !character) {
    return (
      <EmptyState
        icon={<Users className="h-8 w-8" />}
        title="Karakter tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/characters">
            <Button>Kembali ke Characters</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(character, works);
  const relationships = character.relationships ?? [];
  const appearances = character.appearances ?? [];

  return (
    <div>
      <PageHeader
        title={character.name}
        description={character.altNames?.join(" · ") || undefined}
        actions={
          <>
            <Link to={`/graph?character=${character.id}`}>
              <Button variant="ghost">
                <GitBranch className="h-4 w-4" /> Lihat di Graph
              </Button>
            </Link>
            {/* Mode publik: tidak ada tombol Edit/Hapus. */}
            {!IS_PUBLIC_BUILD && (
              <>
                <Link to={`/characters/${character.id}/edit`}>
                  <Button variant="ghost">
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                </Link>
                {confirmingDelete ? (
                  <>
                    <Button
                      variant="danger"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate()}
                    >
                      Ya, hapus
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
                      Batal
                    </Button>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                    <Trash2 className="h-4 w-4" /> Hapus
                  </Button>
                )}
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus karakter. Coba lagi.</p>
      ) : null}

      <div className="mb-6 flex flex-wrap items-start gap-4">
        {character.portraitPath ? (
          <img
            src={character.portraitPath}
            alt={`Potret ${character.name}`}
            className="h-24 w-24 rounded-full object-cover"
          />
        ) : (
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-muted text-3xl font-bold text-[rgb(var(--color-text-muted))]">
            {initials(character.name)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          {workTitle && character.workId ? (
            <div className="mb-2">
              <Link to={`/library/${character.workId}`}>
                <Badge>{workTitle}</Badge>
              </Link>
            </div>
          ) : null}
          <p className="text-sm leading-relaxed">
            {character.description || "Belum ada deskripsi."}
          </p>
          {character.firstAppearance ? (
            <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
              Pertama muncul: {character.firstAppearance}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold">Kepribadian</h2>
          <p className="text-sm leading-relaxed">
            {character.personality || "Belum ada catatan kepribadian."}
          </p>
          <h2 className="mb-3 mt-6 text-base font-semibold">Abilities</h2>
          {character.abilities && character.abilities.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {character.abilities.map((ability) => (
                <Badge key={ability}>{ability}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada abilities tercatat.
            </p>
          )}
          <h2 className="mb-3 mt-6 text-base font-semibold">Afiliasi</h2>
          {character.affiliations && character.affiliations.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {character.affiliations.map((affiliation) => (
                <Badge key={affiliation}>{affiliation}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada afiliasi tercatat.
            </p>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold">Relationships</h2>
          {relationships.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada relasi tercatat.
            </p>
          ) : (
            <ul className="space-y-3">
              {relationships.map((rel) => {
                const target = relationshipTarget(rel, character.id);
                return (
                  <li key={rel.id} className="text-sm">
                    <Badge className="mr-2 capitalize">{formatLabel(rel.type)}</Badge>
                    {target ? (
                      <Link
                        to={`/characters/${target.id}`}
                        className="font-medium text-accent underline underline-offset-2"
                      >
                        {target.title}
                      </Link>
                    ) : (
                      <span className="font-medium">Karakter tidak diketahui</span>
                    )}
                    {rel.description ? (
                      <p className="mt-1 text-[rgb(var(--color-text-muted))]">
                        {rel.description}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <h2 className="mb-3 mt-6 text-base font-semibold">Appearances</h2>
          {appearances.length === 0 ? (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada kemunculan tercatat.
            </p>
          ) : (
            <ul className="space-y-2">
              {appearances.map((appearance) => (
                <li key={appearance.id} className="text-sm">
                  <Link
                    to={`/library/${appearance.workId}`}
                    className="font-medium text-accent underline underline-offset-2"
                  >
                    {appearanceWorkTitle(appearance)}
                  </Link>
                  {appearance.role ? (
                    <span className="text-[rgb(var(--color-text-muted))]">
                      {" "}
                      · {appearance.role}
                    </span>
                  ) : null}
                  {appearance.firstAppearance ? (
                    <span className="text-[rgb(var(--color-text-muted))]">
                      {" "}
                      · {appearance.firstAppearance}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Mode publik: lampiran (upload/hapus file) tidak ditampilkan. */}
      {!IS_PUBLIC_BUILD && (
        <div className="mt-4">
          <AttachmentsSection entityType="character" entityId={character.id} />
        </div>
      )}
    </div>
  );
}
