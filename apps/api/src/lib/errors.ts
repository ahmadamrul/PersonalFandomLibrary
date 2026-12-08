import type { FastifyReply } from 'fastify';
import type { z } from 'zod';

// Consistent error envelope for every API error response:
// { "error": { "code": "NOT_FOUND", "message": "..." } }
// Internal details (stack traces, SQL errors, ...) must never leak to the
// client; handlers map them to a generic code/message first.
export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
): void {
  void reply.status(status).send({ error: { code, message } });
}

// True when a Drizzle/node:sqlite failure is a UNIQUE constraint
// violation (e.g. a second wiki page for the same work, or a duplicate
// event participant). Callers map it to 409 CONFLICT instead of 500.
// Drizzle wraps the driver error in a DrizzleQueryError whose message is
// the SQL text, so the check walks `cause` (recursively) to reach the
// raw node:sqlite error ("UNIQUE constraint failed: ...").
export function isUniqueConstraintError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current !== null && current !== undefined; depth++) {
    if (
      typeof current === 'object' &&
      'message' in current &&
      typeof current.message === 'string' &&
      current.message.includes('UNIQUE constraint failed')
    ) {
      return true;
    }
    if (typeof current !== 'object' || !('cause' in current)) return false;
    current = current.cause;
  }
  return false;
}

// Flatten a Zod validation failure into one readable message:
// "title: Required; rating: Number must be less than or equal to 100".
export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join('.');
      return path === '' ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
}
