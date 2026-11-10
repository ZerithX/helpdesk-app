import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Db } from '../../db/client.js';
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
  summary: 'Daftar unit (tenant)',
  responses: {
    200: {
      description: 'Semua unit, diurutkan berdasarkan code',
      content: { 'application/json': { schema: z.array(UnitSchema) } },
    },
  },
});

// Skeleton: belum ada auth. Di R2 endpoint ini dilindungi OIDC dan
// hasilnya dibatasi sesuai tenant/role.
export function unitRoutes(db: Db) {
  const router = new OpenAPIHono();
  router.openapi(listUnitsRoute, async (c) => c.json(await listUnits(db), 200));
  return router;
}
