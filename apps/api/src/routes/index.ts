import type { FastifyInstance } from 'fastify';
import { healthRoutes } from './health.js';

export function registerRoutes(app: FastifyInstance): void {
  healthRoutes(app);
}
