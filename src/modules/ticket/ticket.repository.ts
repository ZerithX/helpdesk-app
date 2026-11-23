import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { auditLog, tickets, units, type TicketStatus } from '../../db/schema.js';
import type { TenantScope } from '../auth/auth.context.js';
import type { Transition } from './ticket.transitions.js';

// Koneksi biasa maupun transaksi.
type Executor = Pick<Db, 'select' | 'insert' | 'update'>;

// Satu-satunya aturan tenant untuk tiket, dipakai saat membaca dan mengubah.
// undefined diabaikan and(), jadi scope 'all' (staf) berarti tanpa filter unit.
const visibleTo = (scope: TenantScope) => (scope.kind === 'unit' ? eq(tickets.unitId, scope.unitId) : undefined);

// Semua pembacaan tiket lewat fungsi ini (PRD 01 §4.2). `scope` wajib diisi, sehingga
// filter tenant tidak bisa terlupa.
function selectTickets(db: Executor, scope: TenantScope, filter: { id?: number; status?: TicketStatus }) {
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
        visibleTo(scope),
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

export async function findTicket(db: Executor, scope: TenantScope, id: number): Promise<TicketRow | undefined> {
  const [row] = await selectTickets(db, scope, { id });
  return row;
}

export async function insertTicket(db: Db, values: typeof tickets.$inferInsert): Promise<number> {
  const [row] = await db.insert(tickets).values(values).returning({ id: tickets.id });
  return row.id;
}

// Status lama ikut di WHERE: kalau request lain lebih dulu mengubahnya, tidak ada baris yang
// cocok dan hasilnya undefined (aman walaupun replica > 1).
export async function moveTicket(
  db: Executor,
  scope: TenantScope,
  id: number,
  { from, to }: Transition,
  username: string,
  now: Date,
): Promise<{ unitId: number } | undefined> {
  const [row] = await db
    .update(tickets)
    .set({
      status: to,
      ...(to === 'ASSIGNED' && {
        assignee: username,
        // Respons pertama hanya dicatat sekali.
        firstResponseAt: sql`coalesce(${tickets.firstResponseAt}, ${now.toISOString()}::timestamptz)`,
      }),
      ...(to === 'RESOLVED' && { resolvedAt: now }),
      ...(to === 'CLOSED' && { closedAt: now }),
    })
    .where(and(visibleTo(scope), eq(tickets.id, id), eq(tickets.status, from)))
    .returning({ unitId: tickets.unitId });
  return row;
}

export async function insertAudit(db: Executor, values: typeof auditLog.$inferInsert): Promise<void> {
  await db.insert(auditLog).values(values);
}
