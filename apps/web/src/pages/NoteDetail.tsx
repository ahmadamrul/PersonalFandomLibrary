import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { deleteNote, getNote, noteBody, noteEntityLabel, noteWorkId } from '../lib/tracking';
import { useWorkOptions } from '../lib/knowledge';
import Markdown from '../components/Markdown';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
import { formatLabel } from '../lib/labels';

export default function NoteDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: note,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['note', id],
    queryFn: () => getNote(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: () => deleteNote(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notes'] });
      navigate('/notes');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !note) {
    return (
      <EmptyState
        icon={<NotebookPen className="h-8 w-8" />}
        title="Catatan tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/notes">
            <Button>Kembali ke Notes</Button>
          </Link>
        }
      />
    );
  }

  const linkedWorkId = noteWorkId(note);
  const linkedWorkTitle =
    note.work?.title ??
    note.workTitle ??
    (linkedWorkId ? works.find((work) => work.id === linkedWorkId)?.title : undefined);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl">
      <PageHeader
        title={note.title}
        actions={
          <>
            <BackButton fallbackTo="/notes" />
            {!editMode ? (
              <Button variant="ghost" onClick={() => setEditMode(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            ) : (
              <>
                <Link to={`/notes/${note.id}/edit`}>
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
        <p className="mb-4 text-sm text-red-600">Gagal menghapus catatan. Coba lagi.</p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge>{noteEntityLabel(note.entityType)}</Badge>
        {linkedWorkTitle && linkedWorkId ? (
          <Link to={`/library/${linkedWorkId}`}>
            <Badge>{linkedWorkTitle}</Badge>
          </Link>
        ) : null}
        {note.tags?.map((tag) => (
          <Badge key={tag}>{formatLabel(tag)}</Badge>
        ))}
      </div>

      <Card>
        <Markdown content={noteBody(note)} />
      </Card>
    </div>
  );
}
