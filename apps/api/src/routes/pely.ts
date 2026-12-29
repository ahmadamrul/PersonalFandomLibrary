// ---------------------------------------------------------------------------
// PELY API — local assistant (no external AI, no API key).
// ---------------------------------------------------------------------------
// Wiring note: registerRoutes() in routes/index.ts is owned by the
// coordinator; this module only exports pelyRoutes(app).
//
// POST   /api/pely/chat                  send a message, get PELY's reply
// POST   /api/pely/chat/confirm         confirm / cancel a proposed action
// GET    /api/pely/conversations        list conversations (newest first)
// GET    /api/pely/conversations/:id    one conversation + its messages
// DELETE /api/pely/conversations/:id    delete a conversation + messages
// GET    /api/pely/provider             current provider (always 'local')
// PUT    /api/pely/provider             only 'local' is accepted
//
// Mutations are two-step by design: POST /chat only PROPOSES an action
// (stored in pely_action_logs with status 'pending'); the write happens
// only after POST /chat/confirm with confirmed: true.

import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  applicationSettings,
  pelyConversations,
  pelyMessages,
  type PelyConversation,
  type PelyMessage,
} from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';
import {
  executePendingAction,
  findActionLog,
  handlePelyMessage,
  PelyGateError,
  PelyProgressLockedError,
  setActionStatus,
} from '../lib/pely/service.js';
import type { PelyLink } from '../lib/pely/provider.js';

const chatBodySchema = z.object({
  conversationId: z.string().min(1).nullable().optional(),
  message: z.string().min(1).max(4000),
});

const confirmBodySchema = z.object({
  conversationId: z.string().min(1),
  actionId: z.string().min(1),
  confirmed: z.boolean(),
});

const providerBodySchema = z.object({
  provider: z.string().min(1),
});

function makeTitle(message: string): string {
  const clean = message.replace(/\s+/g, ' ').trim();
  if (clean.length <= 40) return clean;
  const cut = clean.slice(0, 40);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > 20 ? cut.slice(0, lastSpace) : cut}…`;
}

function parseLinks(linksJson: string | null): PelyLink[] {
  if (linksJson === null || linksJson === '') return [];
  try {
    const parsed: unknown = JSON.parse(linksJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PelyLink =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PelyLink).label === 'string' &&
        typeof (item as PelyLink).href === 'string',
    );
  } catch {
    return [];
  }
}

function serializeConversation(row: PelyConversation): {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
} {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function serializeMessage(row: PelyMessage): {
  id: string;
  role: string;
  content: string;
  links: PelyLink[];
  intent: string | null;
  createdAt: number;
} {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    links: parseLinks(row.linksJson),
    intent: row.intent,
    createdAt: row.createdAt,
  };
}

async function findConversation(id: string): Promise<PelyConversation | undefined> {
  const rows = await db
    .select()
    .from(pelyConversations)
    .where(eq(pelyConversations.id, id))
    .limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

async function insertMessage(
  conversationId: string,
  role: 'user' | 'pely',
  content: string,
  links: PelyLink[],
  intent: string | null,
): Promise<PelyMessage> {
  const id = randomUUID();
  const now = Date.now();
  await db.insert(pelyMessages).values({
    id,
    conversationId,
    role,
    content,
    linksJson: links.length > 0 ? JSON.stringify(links) : null,
    intent,
    createdAt: now,
  });
  const rows = await db.select().from(pelyMessages).where(eq(pelyMessages.id, id)).limit(1);
  const row = rows[0];
  if (row === undefined) throw new Error('pely message was not created');
  return row;
}

async function touchConversation(id: string): Promise<void> {
  await db
    .update(pelyConversations)
    .set({ updatedAt: Date.now() })
    .where(eq(pelyConversations.id, id));
}

export function pelyRoutes(app: FastifyInstance): void {
  app.post('/api/pely/chat', async (request, reply) => {
    const parsed = chatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { message } = parsed.data;
    const now = Date.now();

    let conversation: PelyConversation;
    if (parsed.data.conversationId !== undefined && parsed.data.conversationId !== null) {
      const existing = await findConversation(parsed.data.conversationId);
      if (existing === undefined) {
        sendError(reply, 404, 'NOT_FOUND', `conversation ${parsed.data.conversationId} not found`);
        return;
      }
      conversation = existing;
    } else {
      const id = randomUUID();
      await db.insert(pelyConversations).values({
        id,
        title: makeTitle(message),
        createdAt: now,
        updatedAt: now,
      });
      const created = await findConversation(id);
      if (created === undefined) {
        sendError(reply, 500, 'INTERNAL_ERROR', 'conversation was not created');
        return;
      }
      conversation = created;
    }

    await insertMessage(conversation.id, 'user', message, [], null);

    const response = await handlePelyMessage(conversation.id, message);
    const replyRow = await insertMessage(
      conversation.id,
      'pely',
      response.content,
      response.links ?? [],
      response.intent,
    );
    await touchConversation(conversation.id);

    return {
      conversationId: conversation.id,
      message: serializeMessage(replyRow),
      intent: response.intent,
      ...(response.pendingAction !== undefined && response.pendingAction !== null
        ? {
            pendingConfirmation: {
              actionId: response.pendingAction.actionId,
              summary: response.pendingAction.summary,
              danger: response.pendingAction.danger,
            },
          }
        : {}),
    };
  });

  app.post('/api/pely/chat/confirm', async (request, reply) => {
    const parsed = confirmBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { conversationId, actionId, confirmed } = parsed.data;

    const conversation = await findConversation(conversationId);
    if (conversation === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `conversation ${conversationId} not found`);
      return;
    }
    // Only a still-pending action can be confirmed or cancelled; anything
    // else (missing, already executed/cancelled) is a 404.
    const actionLog = await findActionLog(conversationId, actionId);
    if (actionLog === undefined || actionLog.status !== 'pending') {
      sendError(
        reply,
        404,
        'NOT_FOUND',
        `pending action ${actionId} not found or already resolved`,
      );
      return;
    }

    if (!confirmed) {
      await setActionStatus(actionId, 'cancelled');
      const content = 'Oke, dibatalkan. Tidak ada yang aku ubah.';
      const row = await insertMessage(conversationId, 'pely', content, [], null);
      await touchConversation(conversationId);
      return {
        actionId,
        status: 'cancelled',
        message: serializeMessage(row),
      };
    }

    let result: { content: string; links: PelyLink[] };
    try {
      result = await executePendingAction(actionLog);
    } catch (err) {
      // Penolakan gate/lock (v1.8.16, P1-1) = 422 dengan daftar
      // kekurangan, bukan 500 — aksi tetap `pending` supaya user
      // bisa melengkapi karya lalu mengonfirmasi ulang.
      if (err instanceof PelyGateError) {
        const report = err.report;
        void reply.status(422).send({
          error: { code: 'INCOMPLETE_WORK', message: err.message },
          missing: report.missing,
          accepted: report.accepted,
          warnings: report.warnings,
        });
        return;
      }
      if (err instanceof PelyProgressLockedError) {
        sendError(reply, 422, 'PROGRESS_LOCKED', err.message);
        return;
      }
      console.error('pely: pending action execution failed', err);
      sendError(reply, 500, 'INTERNAL_ERROR', 'pending action could not be executed');
      return;
    }
    await setActionStatus(actionId, 'executed');
    const row = await insertMessage(
      conversationId,
      'pely',
      result.content,
      result.links,
      actionLog.action,
    );
    await touchConversation(conversationId);
    return {
      actionId,
      status: 'executed',
      message: serializeMessage(row),
    };
  });

  app.get('/api/pely/conversations', async () => {
    const rows = await db
      .select()
      .from(pelyConversations)
      .orderBy(desc(pelyConversations.updatedAt));
    return { conversations: rows.map(serializeConversation) };
  });

  app.get('/api/pely/conversations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const conversation = await findConversation(id);
    if (conversation === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `conversation ${id} not found`);
      return;
    }
    const messages = await db
      .select()
      .from(pelyMessages)
      .where(eq(pelyMessages.conversationId, id))
      .orderBy(pelyMessages.createdAt);
    return {
      conversation: serializeConversation(conversation),
      messages: messages.map(serializeMessage),
    };
  });

  app.delete('/api/pely/conversations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const conversation = await findConversation(id);
    if (conversation === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `conversation ${id} not found`);
      return;
    }
    // Messages + pending action logs cascade via the FKs in 0005_pely.sql.
    await db.delete(pelyConversations).where(eq(pelyConversations.id, id));
    return reply.status(204).send();
  });

  app.get('/api/pely/provider', async () => {
    const rows = await db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.key, 'pely_provider'))
      .limit(1);
    return { provider: rows[0]?.value ?? 'local', available: true };
  });

  app.put('/api/pely/provider', async (request, reply) => {
    const parsed = providerBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    if (parsed.data.provider !== 'local') {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `provider '${parsed.data.provider}' belum tersedia — PELY saat ini hanya berjalan lokal, tanpa AI eksternal`,
      );
      return;
    }
    const now = Date.now();
    const existing = await db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.key, 'pely_provider'))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(applicationSettings).values({
        key: 'pely_provider',
        value: 'local',
        updatedAt: now,
      });
    } else {
      await db
        .update(applicationSettings)
        .set({ value: 'local', updatedAt: now })
        .where(eq(applicationSettings.key, 'pely_provider'));
    }
    return { provider: 'local', available: true };
  });
}
