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
