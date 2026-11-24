import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { authErrorResponses } from '../../common/errors.js';
import type { Db } from '../../db/client.js';
import { getAuth, tenantScope, type AppEnv } from '../auth/auth.context.js';
import { slaSummary } from '../ticket/ticket.repository.js';

const SlaReportSchema = z
  .object({
    unit: z.string().openapi({ example: 'tenant-a' }),
    ticketCount: z.number().int(),
    avgFirstResponseMinutes: z.number().nullable().openapi({ description: 'null jika belum ada tiket yang direspons' }),
    responseBreachedCount: z.number().int().openapi({ description: 'Respons terlambat, atau belum ada padahal tenggat lewat' }),
    responseWithinSlaPercent: z.number().nullable().openapi({
      description: 'Dari tiket yang sudah direspons atau sudah lewat tenggat; null jika belum ada',
    }),
  })
  .openapi('SlaReport');

const slaReportRoute = createRoute({
  method: 'get',
  path: '/sla',
  tags: ['reports'],
  summary: 'Laporan SLA respons pertama per unit (user: unitnya, admin: semua)',
  responses: {
    200: { description: 'Satu baris per unit', content: { 'application/json': { schema: z.array(SlaReportSchema) } } },
    ...authErrorResponses,
  },
});

export function reportRoutes(db: Db, now: () => Date) {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(slaReportRoute, async (c) => {
    const auth = getAuth(c);
    // Kontrak PRD 01 §6: staf tanpa role admin (operator) tidak melihat laporan.
    if (auth.kind === 'staff' && !auth.roles.includes('admin')) {
      return c.json({ error: 'FORBIDDEN', message: 'Laporan hanya untuk role user dan admin' }, 403);
    }
    return c.json(await slaSummary(db, tenantScope(auth), now()), 200);
  });
  return router;
}
