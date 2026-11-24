import { OpenAPIHono } from '@hono/zod-openapi';
import { swaggerUI } from '@hono/swagger-ui';
import type pg from 'pg';
import type { Db } from './db/client.js';
import type { AppEnv } from './modules/auth/auth.context.js';
import { requireAuth } from './modules/auth/auth.middleware.js';
import type { VerifyToken } from './modules/auth/token-verifier.js';
import { reportRoutes } from './modules/report/report.routes.js';
import { slaRoutes } from './modules/sla/sla.routes.js';
import { slaSummary } from './modules/ticket/ticket.repository.js';
import { ticketRoutes } from './modules/ticket/ticket.routes.js';
import { unitRoutes } from './modules/unit/unit.routes.js';
import { healthRoutes } from './platform/health.js';
import { createMetrics } from './platform/metrics.js';

export interface AppDeps {
  db: Db;
  pool: pg.Pool;
  // Disuntikkan: index.ts memakai JWKS Keycloak, tes memakai kunci lokal.
  verifyToken: VerifyToken;
  // Jam aplikasi. Tes menggantinya dengan jam tetap (breach SLA bergantung waktu).
  now?: () => Date;
}

// App dibuat lewat fungsi (bukan langsung saat import) supaya tes bisa membuat app
// dengan koneksi DB tes dan memanggilnya lewat app.request() tanpa membuka port.
export function createApp({ db, pool, verifyToken, now = () => new Date() }: AppDeps) {
  const app = new OpenAPIHono<AppEnv>();
  const metrics = createMetrics(() => slaSummary(db, { kind: 'all' }, now()));

  // Metrik dipasang sebelum auth supaya request yang ditolak 401/403 tetap tercatat.
  app.use('*', metrics.middleware);

  // Endpoint platform (/q/...) meniru path Quarkus: probe GitOps dan scrape Prometheus tetap sama.
  // Tetap terbuka (di luar /api/*): kubelet dan Prometheus tidak membawa token.
  app.route('/q/health', healthRoutes(pool));
  app.get('/q/metrics', metrics.handler);
  // Skema bearer membuat tombol "Authorize" muncul di Swagger UI untuk menempel token.
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  app.doc('/q/openapi', {
    openapi: '3.0.0',
    info: { title: 'CampusDesk API', version: '0.1.0' },
    security: [{ bearerAuth: [] }],
  });
  // Swagger UI tetap aktif di cluster karena menjadi antarmuka demo (API-only).
  app.get('/q/swagger-ui', swaggerUI({ url: '/q/openapi' }));

  // Semua /api/* wajib token. Dipasang sebelum route supaya tidak ada endpoint bisnis yang terlewat.
  app.use('/api/*', requireAuth(verifyToken, db));

  // Modul bisnis. Satu modul = satu folder di src/modules (modular monolith).
  app.route('/api/units', unitRoutes(db));
  app.route('/api/sla-policies', slaRoutes(db));
  app.route('/api/tickets', ticketRoutes({ db, now, onCreated: metrics.ticketCreated }));
  app.route('/api/reports', reportRoutes(db, now));

  return app;
}
