import type { Db } from '../../db/client.js';
import type { TicketStatus } from '../../db/schema.js';
import { tenantScope, type AuthContext } from '../auth/auth.context.js';
import { findTicket, insertAudit, moveTicket, type TicketRow } from './ticket.repository.js';
import { TRANSITIONS, type Endpoint, type TransitionActor } from './ticket.transitions.js';

export type TransitionResult =
  | { kind: 'ok'; ticket: TicketRow }
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'conflict'; from: TicketStatus };

function actorOf(auth: AuthContext, ticket: TicketRow): TransitionActor | undefined {
  if (auth.kind === 'staff') return auth.roles.includes('operator') ? 'operator' : undefined;
  return auth.username === ticket.reporter ? 'reporter' : undefined;
}

// Urutan pemeriksaan: terlihat (404) → berhak (403) → transisi sah (409).
// 404 lebih dulu supaya tiket unit lain tidak bocor lewat 403/409.
export async function changeStatus(
  db: Db,
  auth: AuthContext,
  id: number,
  to: TicketStatus,
  via: Endpoint,
  now: Date,
): Promise<TransitionResult> {
  const scope = tenantScope(auth);

  // Satu transaksi: perubahan tiket dan baris audit berhasil bersama atau batal bersama.
  return db.transaction(async (tx): Promise<TransitionResult> => {
    const ticket = await findTicket(tx, scope, id);
    if (!ticket) return { kind: 'not_found' };

    const actor = actorOf(auth, ticket);
    const candidates = TRANSITIONS.filter((t) => t.to === to && t.via === via);
    const permitted = candidates.filter((t) => actor && t.by.includes(actor));
    // Pelaku tanpa hak apa pun atas tiket ini, atau target ini khusus pelaku lain → 403.
    if (!actor || (candidates.length > 0 && permitted.length === 0)) return { kind: 'forbidden' };

    const transition = permitted.find((t) => t.from === ticket.status);
    if (!transition) return { kind: 'conflict', from: ticket.status };

    const moved = await moveTicket(tx, scope, id, transition, auth.username, now);
    // Status berubah oleh request lain di antara baca dan tulis.
    if (!moved) return { kind: 'conflict', from: ticket.status };

    if (actor === 'operator') {
      await insertAudit(tx, {
        actor: auth.username,
        role: actor,
        action: transition.action,
        ticketId: id,
        unitId: moved.unitId,
        at: now,
      });
    }

    const updated = await findTicket(tx, scope, id);
    if (!updated) throw new Error(`tiket ${id} hilang setelah diubah`);
    return { kind: 'ok', ticket: updated };
  });
}
