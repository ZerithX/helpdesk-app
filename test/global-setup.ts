import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';

// Dijalankan sekali sebelum semua tes: kosongkan DB tes lalu migrasi dari nol
// (setara %test.quarkus.flyway.clean-at-start di versi Java). Hasil tes jadi selalu sama.
export default async function setup() {
  const { db: dbConfig } = loadConfig();

  // Pengaman: skema DB dihapus, jadi hanya boleh dijalankan pada database yang namanya berakhiran _test.
  if (!dbConfig.database.endsWith('_test')) {
    throw new Error(`Menolak mengosongkan database "${dbConfig.database}": nama DB tes harus berakhiran _test`);
  }

  const { pool, db } = createDb(dbConfig);
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await runMigrations(pool, db);
  } finally {
    await pool.end();
  }
}
