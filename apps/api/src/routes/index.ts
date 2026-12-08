import type { FastifyInstance } from 'fastify';
import { collectionsRoutes } from './collections.js';
import { healthRoutes } from './health.js';
import { worksRoutes } from './works.js';

export function registerRoutes(app: FastifyInstance): void {
  healthRoutes(app);
  worksRoutes(app);
  collectionsRoutes(app);
}
