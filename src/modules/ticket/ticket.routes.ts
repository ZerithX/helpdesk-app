import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { authErrorResponses, ErrorSchema, validationHook } from '../../common/errors.js';
import type { Db } from '../../db/client.js';
import { CATEGORIES, PRIORITIES, STATUSES, type Priority, type TicketStatus } from '../../db/schema.js';
import { getAuth, tenantScope, type AppEnv } from '../auth/auth.context.js';
import { findTicket, listTickets, type TicketRow } from './ticket.repository.js';
import { createTicket } from './ticket.service.js';
import { changeStatus, type TransitionResult } from './ticket.workflow.js';

const instant = () => z.string().openapi({ format: 'date-time', example: '2026-11-25T02:00:00.000Z' });

const TicketSchema = z
  .object({
    id: z.number().int(),
    unit: z.string().openapi({ example: 'tenant-a' }),
    title: z.string(),
    description: z.string(),
    category: z.enum(CATEGORIES),
    priority: z.enum(PRIORITIES),
    status: z.enum(STATUSES),
    reporter: z.string(),
    assignee: z.string().nullable(),
    createdAt: instant(),
    responseDueAt: instant(),
    resolveDueAt: instant(),
    firstResponseAt: instant().nullable(),
    resolvedAt: instant().nullable(),
    closedAt: instant().nullable(),
  })
  .openapi('Ticket');

// PostgreSQL menolak karakter NUL di kolom teks; ditolak di sini supaya menjadi 400, bukan 500.
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !s.includes('\u0000'), 'tidak boleh berisi karakter NUL');

// Sengaja tanpa unit/reporter/status: field lain di body dibuang oleh zod.
const CreateTicketSchema = z
  .object({
    title: text(200).openapi({ example: 'Wi-Fi gedung A mati' }),
    description: text(5000).openapi({ example: 'Sejak pukul 08.00, lantai 2' }),
    category: z.enum(CATEGORIES),
    priority: z.enum(PRIORITIES),
  })
  .openapi('CreateTicket');

const IdParams = z.object({
  // Maksimal 15 digit: masih tepat sebagai number JavaScript.
  id: z.string().regex(/^[1-9]\d{0,14}$/, 'harus bilangan bulat positif').openapi({ example: '1' }),
});

const badRequest = {
  400: { description: 'Input tidak valid', content: { 'application/json': { schema: ErrorSchema } } },
};

const createTicketRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['tickets'],
  summary: 'Buat tiket (role user)',
  description: 'Unit dan pelapor diambil dari token. Tenggat SLA dihitung dari prioritas.',
  // required: tanpa ini, body dengan Content-Type selain JSON melewati validasi (sekarang ditolak 415).
  request: { body: { required: true, content: { 'application/json': { schema: CreateTicketSchema } } } },
  responses: {
    201: { description: 'Tiket dibuat', content: { 'application/json': { schema: TicketSchema } } },
    ...badRequest,
    ...authErrorResponses,
  },
});

const listTicketsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['tickets'],
  summary: 'Daftar tiket yang boleh dilihat, terbaru dulu',
  request: { query: z.object({ status: z.enum(STATUSES).optional() }) },
  responses: {
    200: { description: 'Daftar tiket', content: { 'application/json': { schema: z.array(TicketSchema) } } },
    ...badRequest,
    ...authErrorResponses,
  },
});

const getTicketRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['tickets'],
  summary: 'Detail tiket',
  request: {
    params: IdParams,
  },
  responses: {
    200: { description: 'Tiket', content: { 'application/json': { schema: TicketSchema } } },
    404: { description: 'Tidak ada, atau milik unit lain', content: { 'application/json': { schema: ErrorSchema } } },
    ...badRequest,
    ...authErrorResponses,
  },
});

const transitionResponses = {
  200: { description: 'Tiket setelah diubah', content: { 'application/json': { schema: TicketSchema } } },
  404: { description: 'Tidak ada, atau milik unit lain', content: { 'application/json': { schema: ErrorSchema } } },
  409: { description: 'Transisi status tidak diizinkan', content: { 'application/json': { schema: ErrorSchema } } },
  ...badRequest,
  ...authErrorResponses,
};

const assignRoute = createRoute({
  method: 'post',
  path: '/{id}/assign',
  tags: ['tickets'],
  summary: 'Ambil tiket (operator): OPEN → ASSIGNED',
  request: { params: IdParams },
  responses: transitionResponses,
});

const statusRoute = createRoute({
  method: 'post',
  path: '/{id}/status',
  tags: ['tickets'],
  summary: 'Ubah status (operator; pelapor hanya untuk CLOSED)',
  request: {
    params: IdParams,
    body: {
      required: true,
      content: { 'application/json': { schema: z.object({ status: z.enum(STATUSES) }).openapi('ChangeStatus') } },
    },
  },
  responses: transitionResponses,
});

const notFound = { error: 'NOT_FOUND', message: 'Tiket tidak ditemukan' };

// Ditulis per field: kolom baru di tabel tidak otomatis keluar lewat API.
function toDto(t: TicketRow): z.infer<typeof TicketSchema> {
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    id: t.id,
    unit: t.unit,
    title: t.title,
    description: t.description,
    category: t.category,
    priority: t.priority,
    status: t.status,
    reporter: t.reporter,
    assignee: t.assignee,
    createdAt: t.createdAt.toISOString(),
    responseDueAt: t.responseDueAt.toISOString(),
    resolveDueAt: t.resolveDueAt.toISOString(),
    firstResponseAt: iso(t.firstResponseAt),
    resolvedAt: iso(t.resolvedAt),
    closedAt: iso(t.closedAt),
  };
}

function respond(c: Context<AppEnv>, result: TransitionResult, to: TicketStatus) {
  switch (result.kind) {
    case 'ok':
      return c.json(toDto(result.ticket), 200);
    case 'not_found':
      return c.json(notFound, 404);
    case 'forbidden':
      return c.json({ error: 'FORBIDDEN', message: 'Tidak berhak mengubah status tiket ini' }, 403);
    case 'conflict':
      return c.json({ error: 'INVALID_TRANSITION', message: `Transisi ${result.from} → ${to} tidak diizinkan di endpoint ini` }, 409);
  }
}

export interface TicketDeps {
  db: Db;
  now: () => Date;
  // Dipanggil setelah tiket tersimpan (metrik bisnis BE-8).
  onCreated: (unit: string, priority: Priority) => void;
}

export function ticketRoutes({ db, now, onCreated }: TicketDeps) {
  const router = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  router.openapi(createTicketRoute, async (c) => {
    const auth = getAuth(c);
    if (auth.kind !== 'tenant') {
      return c.json({ error: 'FORBIDDEN', message: 'Hanya role user yang boleh membuat tiket' }, 403);
    }
    const ticket = await createTicket(db, auth, c.req.valid('json'), now());
    onCreated(ticket.unit, ticket.priority);
    return c.json(toDto(ticket), 201);
  });

  router.openapi(listTicketsRoute, async (c) => {
    const rows = await listTickets(db, tenantScope(getAuth(c)), c.req.valid('query').status);
    return c.json(rows.map(toDto), 200);
  });

  router.openapi(getTicketRoute, async (c) => {
    const ticket = await findTicket(db, tenantScope(getAuth(c)), Number(c.req.valid('param').id));
    // Tiket unit lain dan tiket yang tidak ada dijawab sama (ADR 003): keberadaannya tidak bocor.
    if (!ticket) return c.json(notFound, 404);
    return c.json(toDto(ticket), 200);
  });

  router.openapi(assignRoute, async (c) => {
    const auth = getAuth(c);
    // Ditolak sebelum melihat tiket: jawabannya sama untuk tiket mana pun, jadi tidak membocorkan apa-apa.
    if (auth.kind !== 'staff' || !auth.roles.includes('operator')) {
      return c.json({ error: 'FORBIDDEN', message: 'Hanya operator yang boleh mengambil tiket' }, 403);
    }
    return respond(c, await changeStatus(db, auth, Number(c.req.valid('param').id), 'ASSIGNED', 'assign', now()), 'ASSIGNED');
  });

  router.openapi(statusRoute, async (c) => {
    const { status } = c.req.valid('json');
    return respond(c, await changeStatus(db, getAuth(c), Number(c.req.valid('param').id), status, 'status', now()), status);
  });

  return router;
}
