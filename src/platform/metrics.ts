import type { Context, MiddlewareHandler } from 'hono';
import { Histogram, Registry, collectDefaultMetrics } from 'prom-client';

// Registry dibuat per instance aplikasi (bukan global) supaya tes yang membuat
// beberapa app tidak bentrok karena metrik terdaftar dua kali.
export function createMetrics() {
  const register = new Registry();
  collectDefaultMetrics({ register });

  const httpDuration = new Histogram({
    name: 'http_server_requests_seconds',
    help: 'Durasi request HTTP',
    // route = pola route (misal /api/units), bukan URL mentah, supaya jumlah label tetap kecil.
    labelNames: ['method', 'route', 'status'],
    registers: [register],
  });

  const middleware: MiddlewareHandler = async (c, next) => {
    const endTimer = httpDuration.startTimer();
    await next();
    endTimer({ method: c.req.method, route: c.req.routePath, status: String(c.res.status) });
  };

  const handler = async (c: Context) =>
    c.body(await register.metrics(), 200, { 'Content-Type': register.contentType });

  return { register, middleware, handler };
}
