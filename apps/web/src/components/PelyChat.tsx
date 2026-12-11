import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Eraser, Send, TriangleAlert } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button, Spinner } from './ui';
import { confirmAction, deleteConversation, getConversation, sendChat } from '../lib/pely';
import type { PelyMessage, PelyPendingConfirmation } from '../lib/pely';

export const SUGGESTED_PROMPTS = [
  'Cari Overgeared',
  'Apa yang lagi gue baca?',
  'Manhwa harem ongoing yang belum gue baca',
  'Rekomendasi drama romance yang belum gue tonton',
  'Periksa library gue',
  'Ada teori yang belum terjawab?',
];

export const PELY_HONESTY_NOTE = 'PELY saat ini asisten lokal — jawabannya dari data library kamu.';

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

interface PelyChatProps {
  conversationId: string | null;
  onConversationCreated?: (id: string) => void;
  onConversationCleared?: () => void;
  className?: string;
}

export default function PelyChat({
  conversationId,
  onConversationCreated,
  onConversationCleared,
  className,
}: PelyChatProps) {
  const [messages, setMessages] = useState<PelyMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [pending, setPending] = useState<PelyPendingConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Muat riwayat saat percakapan aktif berubah.
  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setPending(null);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setError(null);
    getConversation(conversationId)
      .then(({ messages: history }) => {
        if (!cancelled) setMessages(history);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Gagal memuat percakapan.');
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  // Gulir ke pesan terbaru.
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages, sending, pending]);

  async function handleSend(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setInput('');
    setError(null);
    const userMessage: PelyMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setSending(true);
    try {
      const res = await sendChat(conversationId, trimmed);
      setMessages((prev) => [...prev, res.message]);
      setPending(res.pendingConfirmation ?? null);
      if (!conversationId) onConversationCreated?.(res.conversationId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  }

  async function handleConfirm(confirmed: boolean) {
    if (!pending || !conversationId) return;
    const action = pending;
    setPending(null);
    setError(null);
    setSending(true);
    try {
      const res = await confirmAction(conversationId, action.actionId, confirmed);
      setMessages((prev) => [...prev, res.message]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengonfirmasi aksi.');
      setPending(action);
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    if (messages.length === 0 && !conversationId) return;
    if (!window.confirm('Hapus percakapan ini?')) return;
    setError(null);
    try {
      if (conversationId) await deleteConversation(conversationId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus percakapan.');
      return;
    }
    setMessages([]);
    setPending(null);
    onConversationCleared?.();
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      {/* Banner jujur soal kemampuan PELY */}
      <div className="flex items-start gap-2 rounded-md border border-[rgb(var(--color-border))] bg-muted px-3 py-2 text-xs text-[rgb(var(--color-text-muted))]">
        <Bot className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{PELY_HONESTY_NOTE}</p>
      </div>

      {/* Daftar pesan */}
      <div
        className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
        aria-live="polite"
      >
        {loadingHistory ? (
          <div className="flex items-center justify-center py-10">
            <Spinner className="h-6 w-6" />
          </div>
        ) : messages.length === 0 && !sending ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-8 text-center">
            <Bot className="h-10 w-10 text-accent" />
            <div>
              <p className="text-base font-medium">Halo, aku PELY 📚</p>
              <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
                Tanya apa aja soal library kamu — judul, karakter, progres baca, teori, atau
                catatan.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setInput(prompt)}
                  className="rounded-full border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) => {
              const isUser = message.role === 'user';
              return (
                <div
                  key={message.id}
                  className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}
                >
                  <div
                    className={cn(
                      'max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm leading-relaxed',
                      isUser ? 'bg-accent text-white' : 'bg-muted',
                    )}
                  >
                    <p>{message.content}</p>
                    {message.links && message.links.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {message.links.map((link) => (
                          <Link
                            key={`${link.href}-${link.label}`}
                            to={link.href}
                            className={cn(
                              'rounded-full border px-2.5 py-1 text-xs font-medium',
                              isUser
                                ? 'border-white/40 text-white hover:bg-white/10'
                                : 'border-[rgb(var(--color-border))] bg-surface text-accent hover:bg-muted',
                            )}
                          >
                            {link.label}
                          </Link>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-[rgb(var(--color-text-muted))]">
                    {isUser ? 'Kamu' : 'PELY'} · {formatTime(message.createdAt)}
                  </span>
                </div>
              );
            })}

            {/* Kartu konfirmasi aksi */}
            {pending ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
              >
                <div className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-medium">PELY mau menjalankan aksi ini:</p>
                    <p className="mt-1">{pending.summary}</p>
                    {pending.danger ? (
                      <p className="mt-1 font-medium text-amber-700 dark:text-amber-400">
                        Aksi ini tidak bisa dibatalkan setelah dijalankan.
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={pending.danger ? 'danger' : 'primary'}
                    onClick={() => void handleConfirm(true)}
                    disabled={sending}
                  >
                    Ya, jalankan
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void handleConfirm(false)}
                    disabled={sending}
                  >
                    Batal
                  </Button>
                </div>
              </div>
            ) : null}

            {sending ? (
              <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
                <span className="flex gap-1" aria-hidden="true">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-accent [animation-delay:-0.3s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-accent [animation-delay:-0.15s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-accent" />
                </span>
                PELY sedang mengetik...
              </div>
            ) : null}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {/* Input */}
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSend(input);
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Tanya PELY soal library kamu…"
          aria-label="Tulis pesan untuk PELY"
          className="w-full flex-1 rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
        />
        <Button
          type="submit"
          disabled={sending || input.trim().length === 0}
          aria-label="Kirim pesan"
        >
          <Send className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setEditMode((prev) => !prev)}
        >
          {editMode ? 'Selesai' : 'Edit'}
        </Button>
        {editMode && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => void handleClear()}
          disabled={sending || (messages.length === 0 && !conversationId)}
          aria-label="Hapus percakapan"
          title="Hapus percakapan"
        >
          <Eraser className="h-4 w-4" />
        </Button>
        )}
      </form>
    </div>
  );
}
