import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';
import type { Db } from './client.js';

// Folder drizzle/ di root repo. Path dihitung dari lokasi file ini supaya sama
// saat dijalankan dari src/ (tsx) maupun dist/ (node).
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

// Angka bebas tapi tetap: kunci yang sama dipakai semua pod CampusDesk.
const MIGRATION_LOCK_ID = 7_202_611;

// Menjalankan migrasi saat startup (setara Flyway migrate-at-start di versi Java).
// Advisory lock memastikan hanya satu pod yang bermigrasi kalau replica > 1;
// pod lain menunggu sampai lock dilepas, lalu melihat migrasi sudah tercatat.
export async function runMigrations(pool: pg.Pool, db: Db): Promise<void> {
  const lockClient = await pool.connect();
  try {
    await lockClient.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => undefined);
    lockClient.release();
  }
}
