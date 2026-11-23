import { sql } from 'drizzle-orm';
import { bigint, bigserial, check, index, integer, pgEnum, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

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

export const CATEGORIES = ['JARINGAN', 'AKUN', 'PERANGKAT', 'APLIKASI', 'LAINNYA'] as const;
export const categoryEnum = pgEnum('ticket_category', CATEGORIES);

export const STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof STATUSES)[number];
export const statusEnum = pgEnum('ticket_status', STATUSES);

// Semua waktu memakai timestamptz supaya tidak bergantung zona waktu server.
const instant = (name: string) => timestamp(name, { withTimezone: true });

// unit_id wajib (NOT NULL + FK): tiket tanpa tenant tidak bisa ada, walaupun kode aplikasi salah.
export const tickets = pgTable(
  'tickets',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    unitId: bigint('unit_id', { mode: 'number' }).notNull().references(() => units.id),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull(),
    category: categoryEnum('category').notNull(),
    priority: priorityEnum('priority').notNull(),
    status: statusEnum('status').notNull().default('OPEN'),
    reporter: varchar('reporter', { length: 255 }).notNull(),
    assignee: varchar('assignee', { length: 255 }),
    createdAt: instant('created_at').notNull().defaultNow(),
    // Disimpan saat tiket dibuat (ADR 005): perubahan sla_policy tidak mengubah tiket lama.
    responseDueAt: instant('response_due_at').notNull(),
    resolveDueAt: instant('resolve_due_at').notNull(),
    firstResponseAt: instant('first_response_at'),
    resolvedAt: instant('resolved_at'),
    closedAt: instant('closed_at'),
  },
  (t) => [
    // Pola query utama: tiket satu unit, opsional per status.
    index('tickets_unit_status_idx').on(t.unitId, t.status),
    check('tickets_due_order', sql`${t.responseDueAt} > ${t.createdAt} AND ${t.resolveDueAt} >= ${t.responseDueAt}`),
  ],
);

// Catatan aksi operator/admin. Tabel disiapkan di BE-3, diisi mulai BE-5.
export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  actor: varchar('actor', { length: 255 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(),
  action: varchar('action', { length: 50 }).notNull(),
  ticketId: bigint('ticket_id', { mode: 'number' }).notNull().references(() => tickets.id),
  unitId: bigint('unit_id', { mode: 'number' }).notNull().references(() => units.id),
  at: instant('at').notNull().defaultNow(),
});
