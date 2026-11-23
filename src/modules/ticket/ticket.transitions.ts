import type { TicketStatus } from '../../db/schema.js';

export type TransitionActor = 'operator' | 'reporter';
export type Endpoint = 'assign' | 'status';

export interface Transition {
  from: TicketStatus;
  to: TicketStatus;
  via: Endpoint;
  by: readonly TransitionActor[];
  /** Nilai kolom audit_log.action jika pelakunya operator. */
  action: string;
}

// Seluruh alur status tiket (PRD 01 BE-5). Transisi yang tidak ada di sini → 409.
export const TRANSITIONS: readonly Transition[] = [
  { from: 'OPEN', to: 'ASSIGNED', via: 'assign', by: ['operator'], action: 'ASSIGN' },
  { from: 'ASSIGNED', to: 'IN_PROGRESS', via: 'status', by: ['operator'], action: 'STATUS_IN_PROGRESS' },
  { from: 'IN_PROGRESS', to: 'RESOLVED', via: 'status', by: ['operator'], action: 'STATUS_RESOLVED' },
  { from: 'RESOLVED', to: 'CLOSED', via: 'status', by: ['operator', 'reporter'], action: 'STATUS_CLOSED' },
];
