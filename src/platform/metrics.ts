import type { Context, MiddlewareHandler } from 'hono';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { PRIORITIES, type Priority } from '../db/schema.js';

export interface BreachRow {
  unit: string;
  responseBreachedCount: number;
}

const BREACH_QUERY_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('query breach melewati batas waktu')), BREACH_QUERY_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Registry dibuat per instance aplikasi (bukan global) supaya tes yang membuat
// beberapa app tidak bentrok karena metrik terdaftar dua kali.
export function createMetrics(loadBreaches: () => Promise<BreachRow[]>) {
  const register = new Registry();
  collectDefaultMetrics({ register });

  const httpDuration = new Histogram({
    name: 'http_server_requests_seconds',
    help: 'Durasi request HTTP',
    // route = pola route (misal /api/units), bukan URL mentah, supaya jumlah label tetap kecil.
    labelNames: ['method', 'route', 'status'],
    registers: [register],
  });

  // Label hanya tenant x prioritas (jumlahnya kecil); id tiket atau username sengaja tidak dipakai.
  // Counter hidup di memori: mulai dari 0 saat pod restart, jadi baca dengan increase()/rate().
  const ticketsCreated = new Counter({
    name: 'campusdesk_tickets_created_total',
    help: 'Tiket yang dibuat sejak proses mulai',
    labelNames: ['tenant', 'priority'],
    registers: [register],
  });

  // Nilai dari DB, jadi setiap pod melaporkan angka yang sama: pakai max, bukan sum, antar pod.
  new Gauge({
    name: 'campusdesk_sla_breached_tickets',
    help: 'Tiket yang respons pertamanya melewati tenggat SLA (termasuk tiket selesai)',
    labelNames: ['tenant'],
    registers: [register],
    async collect() {
      this.reset();
      try {
        for (const row of await withTimeout(loadBreaches())) {
          this.set({ tenant: row.unit }, row.responseBreachedCount);
          // Seri bernilai 0 dibuat lebih dulu supaya tiket pertama terhitung oleh increase().
          for (const priority of PRIORITIES) ticketsCreated.inc({ tenant: row.unit, priority }, 0);
        }
      } catch (err) {
        // DB mati tidak boleh mematikan /q/metrics: metrik lain justru dibutuhkan saat itu.
        // Gauge dibiarkan kosong, bukan 0 atau nilai lama yang menyesatkan.
        console.warn(`metrics: jumlah breach tidak terbaca (${(err as Error).message})`);
      }
    },
  });

  const middleware: MiddlewareHandler = async (c, next) => {
    const endTimer = httpDuration.startTimer();
    await next();
    endTimer({ method: c.req.method, route: c.req.routePath, status: String(c.res.status) });
  };

  const handler = async (c: Context) =>
    c.body(await register.metrics(), 200, { 'Content-Type': register.contentType });

  const ticketCreated = (tenant: string, priority: Priority) => ticketsCreated.inc({ tenant, priority });

  return { register, middleware, handler, ticketCreated };
}
