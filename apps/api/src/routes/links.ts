// Cek kesehatan link (v1.7.6).
//
//   POST /api/links/check { urls: string[] } -> { results: [{ url,
//     status: 'alive' | 'dead' | 'unknown', reason }] }
//
// Dipakai tombol "Cek link" di bagian Link baca halaman karya.
// Klasifikasi ada di lib/link-health.ts: 403/bot-check = 'unknown'
// ("tidak bisa dicek"), BUKAN mati; yang mati hanya kegagalan jelas
// (404/410/5xx/DNS/timeout). Privat: non-GET sudah 404 di mode
// publik oleh guard global.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { formatZodError, sendError } from '../lib/errors.js';
import { checkLinksHealth } from '../lib/link-health.js';

const checkLinksSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(20),
});

export function linksRoutes(app: FastifyInstance): void {
  app.post('/api/links/check', async (request, reply) => {
    const parsed = checkLinksSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const health = await checkLinksHealth(parsed.data.urls);
    return {
      results: parsed.data.urls.map((url) => {
        const entry = health.get(url);
        return {
          url,
          status: entry?.status ?? 'unknown',
          reason: entry?.reason ?? 'tidak bisa dicek',
        };
      }),
    };
  });
}
