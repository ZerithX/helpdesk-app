import { asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { type Priority, slaPolicy } from '../../db/schema.js';

const columns = {
  priority: slaPolicy.priority,
  responseMinutes: slaPolicy.responseMinutes,
  resolveMinutes: slaPolicy.resolveMinutes,
};

// Urut dari paling mendesak: tenggat respon terpendek = prioritas tertinggi.
export function listSlaPolicies(db: Db) {
  return db.select(columns).from(slaPolicy).orderBy(asc(slaPolicy.responseMinutes));
}

// Dipakai juga oleh modul tiket (R4) untuk menghitung response_due_at dan resolve_due_at.
export async function findSlaPolicy(db: Db, priority: Priority) {
  const [row] = await db.select(columns).from(slaPolicy).where(eq(slaPolicy.priority, priority)).limit(1);
  return row;
}
