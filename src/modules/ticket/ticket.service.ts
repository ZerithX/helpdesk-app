import type { Db } from '../../db/client.js';
import type { CATEGORIES, Priority } from '../../db/schema.js';
import { tenantScope, type AuthContext } from '../auth/auth.context.js';
import { findSlaPolicy } from '../sla/sla.repository.js';
import { findTicket, insertTicket } from './ticket.repository.js';

export interface CreateTicketInput {
  title: string;
  description: string;
  category: (typeof CATEGORIES)[number];
  priority: Priority;
}

// Hanya menerima auth 'tenant': unit dan pelapor selalu dari token, tidak pernah dari input.
export async function createTicket(db: Db, auth: Extract<AuthContext, { kind: 'tenant' }>, input: CreateTicketInput) {
  const policy = await findSlaPolicy(db, input.priority);
  if (!policy) throw new Error(`sla_policy untuk ${input.priority} tidak ada`);

  // Satu nilai waktu dipakai untuk ketiganya, supaya selisihnya tepat sebesar target SLA (ADR 005).
  const createdAt = new Date();
  const after = (minutes: number) => new Date(createdAt.getTime() + minutes * 60_000);

  const id = await insertTicket(db, {
    title: input.title,
    description: input.description,
    category: input.category,
    priority: input.priority,
    unitId: auth.unitId,
    reporter: auth.username,
    createdAt,
    responseDueAt: after(policy.responseMinutes),
    resolveDueAt: after(policy.resolveMinutes),
  });

  const ticket = await findTicket(db, tenantScope(auth), id);
  if (!ticket) throw new Error(`tiket ${id} tidak ditemukan setelah dibuat`);
  return ticket;
}
