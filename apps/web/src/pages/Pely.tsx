import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import { deleteConversation, listConversations } from '../lib/pely';
import PelyChat from '../components/PelyChat';
import { Button, EmptyState, PageHeader, Spinner } from '../components/ui';

export default function Pely() {
  const [searchParams, setSearchParams] = useSearchParams();
  const conversationId = searchParams.get('c');
  const queryClient = useQueryClient();
  const [editMode, setEditMode] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const {
    data: conversations,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['pely-conversations'],
    queryFn: listConversations,
  });

  function selectConversation(id: string | null) {
    setSearchParams(id ? { c: id } : {}, { replace: true });
  }

  // Hapus percakapan (P1-8, audit-2): kegagalan API dulu gagal
  // diam-diam — tanpa try/catch, promise rejection tidak tertangani
  // dan tombol Hapus tampak "tidak ngapa-ngapain". Pola yang sama
  // seperti handleClear di PelyChat: tangkap error, tampilkan pesan,
  // jangan ubah apa pun bila gagal.
  async function handleDelete(id: string) {
    if (!window.confirm('Hapus percakapan ini?')) return;
    setDeleteError(null);
    try {
      await deleteConversation(id);
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus percakapan.');
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['pely-conversations'] });
    if (id === conversationId) selectConversation(null);
  }

  return (
    <div>
      <PageHeader
        title="PELY"
        description="Asisten library kamu — cewek kutu buku yang rapi dan kalem. Jawabannya diambil dari data library kamu sendiri."
      />

      <div className="flex flex-col gap-4 lg:flex-row">
        {/* Sidebar percakapan */}
        <aside className="w-full shrink-0 lg:w-72">
          <Button className="w-full" onClick={() => selectConversation(null)}>
            <Plus className="h-4 w-4" /> Percakapan baru
          </Button>
          <Button
            variant="ghost"
            className="mt-2 w-full"
            onClick={() => setEditMode((prev) => !prev)}
          >
            {editMode ? 'Selesai' : 'Edit'}
          </Button>
          {deleteError ? (
            <p className="mt-2 text-sm text-red-600" role="alert">
              {deleteError}
            </p>
          ) : null}

          <div className="mt-4 flex flex-col gap-1">
            {isPending ? (
              <div className="flex items-center justify-center py-8">
                <Spinner className="h-6 w-6" />
              </div>
            ) : isError ? (
              <EmptyState
                title="Gagal memuat percakapan"
                description={error instanceof Error ? error.message : 'Terjadi kesalahan.'}
                action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
              />
            ) : conversations && conversations.length === 0 ? (
              <p className="px-2 py-4 text-sm text-[rgb(var(--color-text-muted))]">
                Belum ada percakapan. Mulai ngobrol dengan PELY di sebelah kanan.
              </p>
            ) : (
              conversations?.map((conversation) => {
                const active = conversation.id === conversationId;
                return (
                  <div
                    key={conversation.id}
                    className={cn(
                      'group flex items-center gap-1 rounded-md px-2 py-1',
                      active ? 'bg-muted' : 'hover:bg-muted',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => selectConversation(conversation.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1.5 text-left text-sm font-medium"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0 text-[rgb(var(--color-text-muted))]" />
                      <span className="truncate">{conversation.title}</span>
                    </button>
                    {editMode && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(conversation.id)}
                      aria-label={`Hapus percakapan ${conversation.title}`}
                      title="Hapus percakapan"
                      className="rounded p-1.5 text-[rgb(var(--color-text-muted))] hover:bg-surface hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Area chat */}
        <section className="min-w-0 flex-1 rounded-lg border border-[rgb(var(--color-border))] bg-surface p-4">
          <PelyChat
            key={conversationId ?? 'new'}
            conversationId={conversationId}
            onConversationCreated={(id) => {
              selectConversation(id);
              void queryClient.invalidateQueries({ queryKey: ['pely-conversations'] });
            }}
            onConversationCleared={() => {
              selectConversation(null);
              void queryClient.invalidateQueries({ queryKey: ['pely-conversations'] });
            }}
            className="h-[calc(100vh-15rem)] min-h-[26rem]"
          />
        </section>
      </div>
    </div>
  );
}
