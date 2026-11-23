import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { authErrorResponses } from '../../common/errors.js';
import type { Db } from '../../db/client.js';
import { getAuth, tenantScope, type AppEnv } from '../auth/auth.context.js';
import { listUnits } from './unit.repository.js';

// Skema respons = kontrak API (DTO). Ditulis eksplisit supaya struktur tabel tidak
// otomatis bocor ke API, dan sekaligus menjadi dokumentasi di Swagger UI.
const UnitSchema = z
  .object({
    id: z.number().int(),
    code: z.string().openapi({ example: 'tenant-a' }),
    name: z.string().openapi({ example: 'Fakultas A' }),
  })
  .openapi('Unit');

const listUnitsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['units'],
  summary: 'Daftar unit (tenant) yang boleh dilihat pemanggil',
  description: 'Role user: hanya unitnya sendiri (dari grup di token). Operator/admin: semua unit.',
  responses: {
    200: {
      description: 'Unit yang terlihat, diurutkan berdasarkan code',
      content: { 'application/json': { schema: z.array(UnitSchema) } },
    },
    ...authErrorResponses,
  },
});

export function unitRoutes(db: Db) {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listUnitsRoute, async (c) => c.json(await listUnits(db, tenantScope(getAuth(c))), 200));
  return router;
}
