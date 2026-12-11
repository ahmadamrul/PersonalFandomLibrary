import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { applicationSettings } from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';

// ---------------------------------------------------------------------------
// Server-synced theme settings — GET/PUT /api/settings.
// ---------------------------------------------------------------------------
// The web app's theme follows the user across devices, so it lives on
// the server instead of only in localStorage. Only the 'theme' key is
// exposed, and only 'dark' | 'light' are accepted — anything else (a
// different value, a missing theme, or any extra field) is a 400.
// The key lives in the generic application_settings store (migration
// 0005), shared with PELY's 'pely_provider' key — no separate table.
// Private-only in every mode: /api/settings is not in
// PUBLIC_GET_PREFIXES (lib/mode-guard.ts), so public mode 404s it, and
// private mode with a password requires a session (same guard as every
// other private route — no new guard here). Upsert follows the
// select-then-insert-or-update pattern of routes/pely.ts
// (PUT /api/pely/provider).

const THEME_KEY = 'theme';
const THEME_VALUES = ['dark', 'light'] as const;
type Theme = (typeof THEME_VALUES)[number];
const DEFAULT_THEME: Theme = 'dark';

// .strict() rejects any field besides theme, so a PUT body with extra
// keys is a 400, never silently ignored.
const settingsBodySchema = z
  .object({
    theme: z.enum(THEME_VALUES),
  })
  .strict();

async function readTheme(): Promise<Theme> {
  const rows = await db
    .select()
    .from(applicationSettings)
    .where(eq(applicationSettings.key, THEME_KEY))
    .limit(1);
  const value = rows[0]?.value;
  // Default 'dark' when never set; also the safe fallback if a stored
  // value ever falls outside the vocabulary (never written by this
  // route, but the store is generic).
  return value === 'dark' || value === 'light' ? value : DEFAULT_THEME;
}

export function settingsRoutes(app: FastifyInstance): void {
  app.get('/api/settings', async () => {
    return { theme: await readTheme() };
  });

  app.put('/api/settings', async (request, reply) => {
    const parsed = settingsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { theme } = parsed.data;
    const now = Date.now();
    const existing = await db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.key, THEME_KEY))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(applicationSettings).values({ key: THEME_KEY, value: theme, updatedAt: now });
    } else {
      await db
        .update(applicationSettings)
        .set({ value: theme, updatedAt: now })
        .where(eq(applicationSettings.key, THEME_KEY));
    }
    return { theme };
  });
}
