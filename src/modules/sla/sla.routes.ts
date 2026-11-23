import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { authErrorResponses, ErrorSchema, validationHook } from '../../common/errors.js';
import type { Db } from '../../db/client.js';
import { PRIORITIES } from '../../db/schema.js';
import { findSlaPolicy, listSlaPolicies } from './sla.repository.js';

const SlaPolicySchema = z
  .object({
    priority: z.enum(PRIORITIES).openapi({ example: 'KRITIS' }),
    responseMinutes: z.number().int().openapi({ example: 30, description: 'Batas waktu respon pertama (menit)' }),
    resolveMinutes: z.number().int().openapi({ example: 240, description: 'Batas waktu penyelesaian (menit)' }),
  })
  .openapi('SlaPolicy');

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['sla'],
  summary: 'Daftar target SLA per prioritas',
  responses: {
    200: {
      description: 'Semua prioritas, dari paling mendesak',
      content: { 'application/json': { schema: z.array(SlaPolicySchema) } },
    },
    ...authErrorResponses,
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/{priority}',
  tags: ['sla'],
  summary: 'Target SLA untuk satu prioritas',
  request: {
    // z.enum: Swagger menampilkan pilihan yang valid; nilai lain ditolak 400 oleh validationHook.
    params: z.object({ priority: z.enum(PRIORITIES).openapi({ param: { name: 'priority', in: 'path' } }) }),
  },
  responses: {
    200: { description: 'Target SLA', content: { 'application/json': { schema: SlaPolicySchema } } },
    400: { description: 'Prioritas tidak dikenal', content: { 'application/json': { schema: ErrorSchema } } },
    404: { description: 'Prioritas valid tapi belum punya target SLA', content: { 'application/json': { schema: ErrorSchema } } },
    ...authErrorResponses,
  },
});

// Data referensi yang sama untuk semua tenant: setiap pengguna yang login boleh membaca
// (requireAuth di /api/*). Perubahan nilai lewat migrasi, bukan API (ADR-005).
export function slaRoutes(db: Db) {
  const router = new OpenAPIHono({ defaultHook: validationHook });

  router.openapi(listRoute, async (c) => c.json(await listSlaPolicies(db), 200));

  router.openapi(getRoute, async (c) => {
    const { priority } = c.req.valid('param');
    const policy = await findSlaPolicy(db, priority);
    if (!policy) {
      return c.json({ error: 'NOT_FOUND', message: `Belum ada target SLA untuk prioritas ${priority}` }, 404);
    }
    return c.json(policy, 200);
  });

  return router;
}
