import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessagesSquare, Pencil, Trash2 } from 'lucide-react';
import { deleteDiscussion, getDiscussion } from '../lib/tracking';
import { useWorkOptions } from '../lib/knowledge';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';

export default function DiscussionDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: discussion,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['discussion', id],
    queryFn: () => getDiscussion(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteDiscussion(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['discussions'] });
      navigate('/discussions');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !discussion) {
    return (
      <EmptyState
        icon={<MessagesSquare className="h-8 w-8" />}
        title="Diskusi tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/discussions">
            <Button>Kembali ke Discussions</Button>
          </Link>
        }
      />
    );
  }

  const workTitle =
    discussion.work?.title ??
    discussion.workTitle ??
    (discussion.workId ? works.find((work) => work.id === discussion.workId)?.title : undefined);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={discussion.title}
        description="Arsip diskusi — dicatat manual, bukan hasil impor otomatis dari percakapan AI."
        actions={
          <>
            <BackButton fallbackTo="/discussions" />
            {!editMode ? (
              <Button variant="ghost" onClick={() => setEditMode(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            ) : (
              <>
                <Link to={`/discussions/${discussion.id}/edit`}>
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
        <p className="mb-4 text-sm text-red-600">Gagal menghapus diskusi. Coba lagi.</p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge>{discussion.topic}</Badge>
        {workTitle && discussion.workId ? (
          <Link to={`/library/${discussion.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        ) : null}
        {discussion.dateText ? <Badge>{discussion.dateText}</Badge> : null}
        {discussion.source ? <Badge>Sumber: {discussion.source}</Badge> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold">Isi diskusi</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{discussion.content}</p>
        </Card>
        <div className="space-y-4">
          <Card>
            <h2 className="mb-3 text-base font-semibold">Kesimpulan</h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">
              {discussion.conclusions || 'Belum ada kesimpulan tercatat.'}
            </p>
          </Card>
          <Card>
            <h2 className="mb-3 text-base font-semibold">Belum terjawab</h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">
              {discussion.unresolved || 'Tidak ada yang belum terjawab.'}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
