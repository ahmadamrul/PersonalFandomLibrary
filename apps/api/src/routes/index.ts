import type { FastifyInstance } from 'fastify';
import { charactersRoutes } from './characters.js';
import { collectionsRoutes } from './collections.js';
import { healthRoutes } from './health.js';
import { storyRoutes } from './story.js';
import { theoriesRoutes } from './theories.js';
import { wikiRoutes } from './wiki.js';
import { worksRoutes } from './works.js';

export function registerRoutes(app: FastifyInstance): void {
  healthRoutes(app);
  worksRoutes(app);
  collectionsRoutes(app);
  wikiRoutes(app);
  charactersRoutes(app);
  storyRoutes(app);
  theoriesRoutes(app);
}
