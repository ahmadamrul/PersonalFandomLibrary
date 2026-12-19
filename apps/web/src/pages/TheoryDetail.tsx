import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Lightbulb, Pencil, Trash2 } from 'lucide-react';
import {
  deleteTheory,
  getTheory,
  linkedWorkTitle,
  theoryStatusMeta,
  useWorkOptions,
} from '../lib/knowledge';
import { SourceInfo, SpoilerBadge, SpoilerContent } from '../components/Spoiler';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';

export default function TheoryDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: theory,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['theory', id],
    queryFn: () => getTheory(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteTheory(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['theories'] });
      navigate('/theories');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !theory) {
    return (
      <EmptyState
        icon={<Lightbulb className="h-8 w-8" />}
        title="Teori tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/theories">
            <Button>Kembali ke Theories</Button>
          </Link>
        }
      />
    );
  }

  const meta = theoryStatusMeta(theory.status);
  const workTitle = linkedWorkTitle(theory, works);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={theory.title}
        actions={
          <>
            <BackButton fallbackTo="/theories" />
            {!editMode ? (
              <Button variant="ghost" onClick={() => setEditMode(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            ) : (
              <>
                <Link to={`/theories/${theory.id}/edit`}>
                  <Button variant="ghost">
                    <Pencil className="h-4 w-4" /> Edit data
                  </Button>
                </Link>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditMode(false);
                    setConfirmingDelete(false);
                  }}
                >
                  Selesai
                </Button>
              </>
            )}
            {editMode && (confirmingDelete ? (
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
            ))}
          </>
        }
      />

      {deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus teori. Coba lagi.</p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge className={meta.badgeClass}>{meta.label}</Badge>
        <SpoilerBadge level={theory.spoilerLevel} />
        {workTitle && theory.workId ? (
          <Link to={`/library/${theory.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
      </div>

      <SpoilerContent level={theory.spoilerLevel}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="mb-3 text-base font-semibold">Teori</h2>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{theory.body}</p>
          </Card>
          <div className="space-y-4">
            <Card>
              <h2 className="mb-3 text-base font-semibold">Bukti pendukung</h2>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                {theory.evidence || 'Belum ada bukti tercatat.'}
              </p>
            </Card>
            <Card>
              <h2 className="mb-3 text-base font-semibold">Argumen penentang</h2>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                {theory.counterarguments || 'Belum ada argumen penentang tercatat.'}
              </p>
            </Card>
          </div>
        </div>
      </SpoilerContent>

      {theory.sourceChapter ||
      theory.sourceEpisode ||
      theory.sourceUrl ||
      (theory.sourceVerification && theory.sourceVerification !== 'unverified') ? (
        <Card className="mt-4">
          <SourceInfo source={theory} />
        </Card>
      ) : null}
    </div>
  );
}
