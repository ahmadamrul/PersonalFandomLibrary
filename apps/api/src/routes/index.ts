import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { registerApiGuards } from '../lib/mode-guard.js';
import { activityRoutes } from './activity.js';
import { arsipSyncRoutes } from './arsip-sync.js';
import { attachmentsRoutes } from './attachments.js';
import { authRoutes, authStatusRoutes } from './auth.js';
import { backupRoutes } from './backup.js';
import { castRoutes } from './cast.js';
import { charactersRoutes } from './characters.js';
import { collectionsRoutes } from './collections.js';
import { discussionsRoutes } from './discussions.js';
import { graphRoutes } from './graph.js';
import { healthRoutes } from './health.js';
import { importsRoutes } from './imports.js';
import { insightsRoutes } from './insights.js';
import { linksRoutes } from './links.js';
import { notesRoutes } from './notes.js';
import { pelyRoutes } from './pely.js';
import { progressRoutes } from './progress.js';
import { ratingsRoutes } from './ratings.js';
import { searchRoutes } from './search.js';
import { settingsRoutes } from './settings.js';
import { storyRoutes } from './story.js';
import { theoriesRoutes } from './theories.js';
import { updatesRoutes } from './updates.js';
import { wikiRoutes } from './wiki.js';
import { worksRoutes } from './works.js';

export function registerRoutes(app: FastifyInstance): void {
  // Mode/password guard runs before routing (onRequest hook).
  registerApiGuards(app);

  // Auth: in public mode only /api/auth/status exists (always
  // { passwordEnabled: false }); login/logout are private-only.
  if (config.pflMode === 'public') {
    authStatusRoutes(app);
  } else {
    authRoutes(app);
  }

  healthRoutes(app);
  worksRoutes(app);
  collectionsRoutes(app);
  wikiRoutes(app);
  charactersRoutes(app);
  storyRoutes(app);
  theoriesRoutes(app);
  progressRoutes(app);
  notesRoutes(app);
  discussionsRoutes(app);
  searchRoutes(app);
  settingsRoutes(app);
  graphRoutes(app);
  attachmentsRoutes(app);
  backupRoutes(app);
  importsRoutes(app);
  updatesRoutes(app);
  arsipSyncRoutes(app);
  castRoutes(app);
  ratingsRoutes(app);
  linksRoutes(app);
  activityRoutes(app);
  insightsRoutes(app);
  pelyRoutes(app);
}
