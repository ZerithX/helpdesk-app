import { bigserial, pgTable, varchar } from 'drizzle-orm/pg-core';

// Skema dalam TypeScript adalah sumber tipe untuk query. Perubahan skema DB tetap
// lewat file migrasi baru di drizzle/ (npm run db:generate), tidak pernah mengedit migrasi lama.

// Unit = fakultas/unit kampus = tenant.
// code harus sama dengan nama grup tenant di Keycloak (dipakai saat isolasi tenant nanti).
export const units = pgTable('units', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 200 }).notNull(),
});
