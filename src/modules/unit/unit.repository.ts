import { asc } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { units } from '../../db/schema.js';

export function listUnits(db: Db) {
  return db
    .select({ id: units.id, code: units.code, name: units.name })
    .from(units)
    .orderBy(asc(units.code));
}
