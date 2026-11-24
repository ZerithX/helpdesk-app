import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { DbConfig } from '../config.js';
import * as schema from './schema.js';

export function createDb(config: DbConfig) {
  // Satu pool koneksi per proses. Pool juga dipakai langsung oleh readiness check.
  const pool = new pg.Pool({ ...config, max: 10 });
  // Tanpa listener ini, koneksi idle yang diputus (Postgres restart) menjadi 'error' tak tertangani dan
  // proses Node mati. Pool membuang koneksi rusak itu sendiri; readiness yang melaporkan DB DOWN.
  pool.on('error', (err) => console.warn(`db: koneksi idle terputus (${err.message})`));
  const db = drizzle({ client: pool, schema });
  return { pool, db };
}

export type Db = ReturnType<typeof createDb>['db'];
