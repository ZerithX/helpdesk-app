import { z } from '@hono/zod-openapi';
import type { Hook } from '@hono/zod-openapi';

// Bentuk respons error yang sama untuk semua modul, supaya klien (dan Swagger) cukup mengenal satu format.
export const ErrorSchema = z
  .object({
    error: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Data tidak ditemukan' }),
  })
  .openapi('Error');

// Dipasang sebagai defaultHook di setiap router modul. Kalau input (path, query, body)
// tidak lolos skema zod, kembalikan 400 dengan format ErrorSchema, bukan format bawaan zod.
// Tipe generik `any` karena hook yang sama dipakai untuk semua route dengan skema berbeda.
export const validationHook: Hook<any, any, any, any> = (result, c) => {
  if (!result.success) {
    const message = result.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    return c.json({ error: 'VALIDATION_ERROR', message }, 400);
  }
};
