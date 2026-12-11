import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, Pencil, Trash2 } from 'lucide-react';
import { deleteWikiPage, getWikiPage, linkedWorkTitle, useWorkOptions } from '../lib/knowledge';
import { SourceInfo, SpoilerBadge, SpoilerContent } from '../components/Spoiler';
import Markdown from '../components/Markdown';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

export default function WikiDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: wikiPage,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['wiki', id],
    queryFn: () => getWikiPage(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteWikiPage(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['wiki'] });
      navigate('/wiki');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !wikiPage) {
    return (
      <EmptyState
        icon={<BookOpen className="h-8 w-8" />}
        title="Halaman wiki tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/wiki">
            <Button>Kembali ke Wiki</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(wikiPage, works);

  return (
    <div>
      <PageHeader
        title={wikiPage.title}
        description={workTitle ? `Terkait: ${workTitle}` : undefined}
        actions={
          IS_PUBLIC_BUILD ? undefined : (
            <>
              {!editMode ? (
                <Button variant="ghost" onClick={() => setEditMode(true)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              ) : (
                <>
                  <Link to={`/wiki/${wikiPage.id}/edit`}>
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
          )
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus halaman wiki. Coba lagi.</p>
      ) : null}

      {workTitle && wikiPage.workId ? (
        <div className="mb-4">
          <Link to={`/library/${wikiPage.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1.5">
        <SpoilerBadge level={wikiPage.spoilerLevel} />
      </div>

      <Card>
        <SpoilerContent level={wikiPage.spoilerLevel}>
          <Markdown content={wikiPage.contentMarkdown} />
        </SpoilerContent>
        <SourceInfo source={wikiPage} />
      </Card>
    </div>
  );
}
