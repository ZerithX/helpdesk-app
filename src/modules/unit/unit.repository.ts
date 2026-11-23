import { asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { units } from '../../db/schema.js';
import type { TenantScope } from '../auth/auth.context.js';

const unitColumns = { id: units.id, code: units.code, name: units.name };

// Filter tenant ada di query (WHERE), bukan di route: data unit lain tidak pernah keluar dari DB.
export function listUnits(db: Db, scope: TenantScope) {
  const query = db.select(unitColumns).from(units);
  const filtered = scope.kind === 'unit' ? query.where(eq(units.id, scope.unitId)) : query;
  return filtered.orderBy(asc(units.code));
}

// Dipakai requireAuth untuk menerjemahkan grup Keycloak (/tenant-a) ke unit.
export async function findUnitByCode(db: Db, code: string) {
  const [unit] = await db.select(unitColumns).from(units).where(eq(units.code, code)).limit(1);
  return unit;
}
