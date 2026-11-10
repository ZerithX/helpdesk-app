import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';

// App lengkap dengan koneksi ke DB tes. Panggil close() di afterAll.
export function createTestApp() {
  const { pool, db } = createDb(loadConfig().db);
  const app = createApp({ db, pool });
  return { app, close: () => pool.end() };
}
