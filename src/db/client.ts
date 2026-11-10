import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { DbConfig } from '../config.js';
import * as schema from './schema.js';

export function createDb(config: DbConfig) {
  // Satu pool koneksi per proses. Pool juga dipakai langsung oleh readiness check.
  const pool = new pg.Pool({ ...config, max: 10 });
  const db = drizzle({ client: pool, schema });
  return { pool, db };
}

export type Db = ReturnType<typeof createDb>['db'];
