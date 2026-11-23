import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { tickets, units, type TicketStatus } from '../../db/schema.js';
import type { TenantScope } from '../auth/auth.context.js';

// Semua pembacaan tiket lewat fungsi ini: satu-satunya tempat aturan "siapa boleh melihat
// tiket mana" (PRD 01 §4.2). `scope` wajib diisi, sehingga filter tenant tidak bisa terlupa.
// and() mengabaikan undefined, jadi scope 'all' (staf) berarti tanpa filter unit.
function selectTickets(db: Db, scope: TenantScope, filter: { id?: number; status?: TicketStatus }) {
  return db
    .select({
      id: tickets.id,
      unit: units.code,
      title: tickets.title,
      description: tickets.description,
      category: tickets.category,
      priority: tickets.priority,
      status: tickets.status,
      reporter: tickets.reporter,
      assignee: tickets.assignee,
      createdAt: tickets.createdAt,
      responseDueAt: tickets.responseDueAt,
      resolveDueAt: tickets.resolveDueAt,
      firstResponseAt: tickets.firstResponseAt,
      resolvedAt: tickets.resolvedAt,
      closedAt: tickets.closedAt,
    })
    .from(tickets)
    .innerJoin(units, eq(units.id, tickets.unitId))
    .where(
      and(
        scope.kind === 'unit' ? eq(tickets.unitId, scope.unitId) : undefined,
        filter.id === undefined ? undefined : eq(tickets.id, filter.id),
        filter.status === undefined ? undefined : eq(tickets.status, filter.status),
      ),
    )
    .orderBy(desc(tickets.createdAt), desc(tickets.id));
}

export type TicketRow = Awaited<ReturnType<typeof selectTickets>>[number];

export function listTickets(db: Db, scope: TenantScope, status?: TicketStatus) {
  return selectTickets(db, scope, { status });
}

export async function findTicket(db: Db, scope: TenantScope, id: number): Promise<TicketRow | undefined> {
  const [row] = await selectTickets(db, scope, { id });
  return row;
}

export async function insertTicket(db: Db, values: typeof tickets.$inferInsert): Promise<number> {
  const [row] = await db.insert(tickets).values(values).returning({ id: tickets.id });
  return row.id;
}
