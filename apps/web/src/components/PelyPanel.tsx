import { useState } from "react";
import { MessageCircle, X } from "lucide-react";
import PelyChat from "./PelyChat";

/**
 * Panel chat PELY mengambang di pojok kanan bawah.
 * Percakapan "quick" dilanjutkan selama panel masih terpasang;
 * menutup panel tidak menghapus percakapan, membukanya lagi melanjutkan
 * percakapan terakhir.
 */
export default function PelyPanel() {
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);

  return (
    <>
      {open ? (
        <div
          role="dialog"
          aria-label="Chat dengan PELY"
          className="fixed bottom-20 right-4 z-50 flex h-[32rem] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-lg border border-[rgb(var(--color-border))] bg-surface shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-[rgb(var(--color-border))] px-4 py-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-accent" />
              <div>
                <p className="text-sm font-semibold leading-tight">PELY</p>
                <p className="text-xs text-[rgb(var(--color-text-muted))]">
                  Asisten library kamu
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup chat PELY"
              className="rounded-md p-1.5 text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 p-3">
            <PelyChat
              conversationId={conversationId}
              onConversationCreated={setConversationId}
              onConversationCleared={() => setConversationId(null)}
            />
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Tutup panel chat PELY" : "Buka chat PELY"}
        title="Chat dengan PELY"
        className="fixed bottom-4 right-4 z-50 inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent text-white shadow-lg transition-opacity hover:opacity-90"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </>
  );
}
