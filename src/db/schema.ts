import { sql } from 'drizzle-orm';
import { bigserial, check, integer, pgEnum, pgTable, varchar } from 'drizzle-orm/pg-core';

// Skema dalam TypeScript adalah sumber tipe untuk query. Perubahan skema DB tetap
// lewat file migrasi baru di drizzle/ (npm run db:generate), tidak pernah mengedit migrasi lama.

// Unit = fakultas/unit kampus = tenant.
// code harus sama dengan nama grup tenant di Keycloak (dipakai saat isolasi tenant nanti).
export const units = pgTable('units', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 200 }).notNull(),
});

// Prioritas tiket, diurutkan dari paling mendesak. Dipakai juga oleh tabel tickets (R3/R4).
export const PRIORITIES = ['KRITIS', 'TINGGI', 'SEDANG', 'RENDAH'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const priorityEnum = pgEnum('ticket_priority', PRIORITIES);

// Target SLA per prioritas (24x7, tanpa kalender jam kerja; ADR 009).
// Disimpan di tabel, bukan konstanta di kode, supaya bisa diubah tanpa rilis
// (misalnya diperkecil saat demo agar breach terlihat). Tenggat tiket dihitung dari
// nilai ini saat tiket dibuat (ADR 005), jadi perubahan tidak mengubah tiket lama.
export const slaPolicy = pgTable(
  'sla_policy',
  {
    priority: priorityEnum('priority').primaryKey(),
    responseMinutes: integer('response_minutes').notNull(),
    resolveMinutes: integer('resolve_minutes').notNull(),
  },
  (t) => [
    check('sla_policy_response_positive', sql`${t.responseMinutes} > 0`),
    check('sla_policy_resolve_after_response', sql`${t.resolveMinutes} >= ${t.responseMinutes}`),
  ],
);
