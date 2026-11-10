import { OpenAPIHono } from '@hono/zod-openapi';
import { swaggerUI } from '@hono/swagger-ui';
import type pg from 'pg';
import type { Db } from './db/client.js';
import { slaRoutes } from './modules/sla/sla.routes.js';
import { unitRoutes } from './modules/unit/unit.routes.js';
import { healthRoutes } from './platform/health.js';
import { createMetrics } from './platform/metrics.js';

export interface AppDeps {
  db: Db;
  pool: pg.Pool;
}

// App dibuat lewat fungsi (bukan langsung saat import) supaya tes bisa membuat app
// dengan koneksi DB tes dan memanggilnya lewat app.request() tanpa membuka port.
export function createApp({ db, pool }: AppDeps) {
  const app = new OpenAPIHono();
  const metrics = createMetrics();

  app.use('*', metrics.middleware);

  // Endpoint platform (/q/...) meniru path Quarkus: probe GitOps dan scrape Prometheus tetap sama.
  app.route('/q/health', healthRoutes(pool));
  app.get('/q/metrics', metrics.handler);
  app.doc('/q/openapi', {
    openapi: '3.0.0',
    info: { title: 'CampusDesk API', version: '0.1.0' },
  });
  // Swagger UI tetap aktif di cluster karena menjadi antarmuka demo (API-only).
  app.get('/q/swagger-ui', swaggerUI({ url: '/q/openapi' }));

  // Modul bisnis. Satu modul = satu folder di src/modules (modular monolith).
  app.route('/api/units', unitRoutes(db));
  app.route('/api/sla-policies', slaRoutes(db));

  return app;
}
