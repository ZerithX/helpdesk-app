import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

const { app, close } = createTestApp();
afterAll(close);

describe('GET /api/units', () => {
  // Membuktikan rantai lengkap: migrasi membuat tabel + seed, Drizzle membaca, Hono mengembalikan JSON.
  it('mengembalikan unit hasil seed, diurutkan berdasarkan code', async () => {
    const res = await app.request('/api/units');

    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ id: number; code: string; name: string }>;
    expect(body.map((u) => u.code)).toEqual(['tenant-a', 'tenant-b']);
    expect(body[0]).toEqual({ id: expect.any(Number), code: 'tenant-a', name: 'Fakultas A' });
  });
});
