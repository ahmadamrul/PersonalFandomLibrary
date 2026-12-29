import { apiDelete, apiGet, apiPost } from './api';

/* ------------------------------------------------------------------ */
/* Tipe PELY                                                           */
/* ------------------------------------------------------------------ */

export interface PelyLink {
  label: string;
  href: string;
}

export interface PelyMessage {
  id: string;
  role: 'user' | 'pely';
  content: string;
  links?: PelyLink[];
  intent?: string;
  createdAt: string;
}

export interface PelyConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface PelyPendingConfirmation {
  actionId: string;
  summary: string;
  danger: boolean;
}

export interface PelyChatResponse {
  conversationId: string;
  message: PelyMessage;
  intent: string;
  pendingConfirmation?: PelyPendingConfirmation;
}

export interface PelyConfirmResponse {
  ok: boolean;
  message: PelyMessage;
}

/* ------------------------------------------------------------------ */
/* API PELY                                                            */
/* ------------------------------------------------------------------ */

export function sendChat(
  conversationId: string | null,
  message: string,
): Promise<PelyChatResponse> {
  return apiPost<PelyChatResponse>('/pely/chat', { conversationId, message });
}

export function confirmAction(
  conversationId: string,
  actionId: string,
  confirmed: boolean,
): Promise<PelyConfirmResponse> {
  return apiPost<PelyConfirmResponse>('/pely/chat/confirm', {
    conversationId,
    actionId,
    confirmed,
  });
}

export async function listConversations(): Promise<PelyConversation[]> {
  // API mengembalikan { conversations } (bukan { items } seperti
  // endpoint list lain) — membaca `items` di sini membuat sidebar
  // PELY selalu kosong live walau percakapan ada (ditemukan saat
  // verifikasi live Batch 3, P1-8: tombol hapus tak terjangkau bila
  // daftarnya tidak pernah tampil).
  const data = await apiGet<{ conversations: PelyConversation[] }>('/pely/conversations');
  return data.conversations;
}

export function getConversation(
  id: string,
): Promise<{ conversation: PelyConversation; messages: PelyMessage[] }> {
  return apiGet<{ conversation: PelyConversation; messages: PelyMessage[] }>(
    `/pely/conversations/${encodeURIComponent(id)}`,
  );
}

export function deleteConversation(id: string): Promise<void> {
  return apiDelete<void>(`/pely/conversations/${encodeURIComponent(id)}`);
}

/** Status provider PELY (tab PELY di Pengaturan, v1.8.0).
 *  Provider selalu 'local' — asisten lokal tanpa API AI luar. */
export function getPelyProvider(): Promise<{ provider: string; available: boolean }> {
  return apiGet<{ provider: string; available: boolean }>('/pely/provider');
}
