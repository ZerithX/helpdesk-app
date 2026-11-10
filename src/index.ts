import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';

const config = loadConfig();
const { pool, db } = createDb(config.db);

// Migrasi dulu, baru membuka port. Kalau migrasi gagal, proses berhenti dan pod tidak
// pernah Ready, sehingga versi baru tidak menerima trafik.
await runMigrations(pool, db);

const app = createApp({ db, pool });
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  console.log(`CampusDesk listening on http://0.0.0.0:${info.port}`);
});

// Kubernetes mengirim SIGTERM sebelum mematikan pod (rollout, scale down).
// Tutup server dulu supaya request yang sedang berjalan selesai, lalu tutup pool DB.
function shutdown(signal: string) {
  console.log(`${signal} diterima, mematikan server...`);
  server.close(() => {
    pool.end().finally(() => process.exit(0));
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
