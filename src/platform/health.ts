import { Hono } from 'hono';
import type pg from 'pg';

// Path dan format meniru SmallRye Health di versi Quarkus, supaya probe di repo GitOps
// (/q/health/live dan /q/health/ready) tidak perlu diubah.
export function healthRoutes(pool: pg.Pool) {
  const router = new Hono();

  // Liveness: proses masih hidup. Sengaja TIDAK mengecek DB; kalau DB mati,
  // Kubernetes tidak perlu me-restart pod, cukup berhenti mengirim trafik (readiness).
  router.get('/live', (c) => c.json({ status: 'UP', checks: [] }));

  // Readiness: pod siap menerima trafik hanya kalau DB bisa dijangkau.
  router.get('/ready', async (c) => {
    try {
      await pool.query('SELECT 1');
      return c.json({ status: 'UP', checks: [{ name: 'database', status: 'UP' }] }, 200);
    } catch {
      return c.json({ status: 'DOWN', checks: [{ name: 'database', status: 'DOWN' }] }, 503);
    }
  });

  return router;
}
