import type { FastifyReply } from 'fastify';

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
