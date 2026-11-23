import { afterAll, describe, expect, it } from 'vitest';
import { bearer, createTestApp, tokens } from './helpers.js';

const { app, close } = createTestApp();
afterAll(close);

type SlaPolicy = { priority: string; responseMinutes: number; resolveMinutes: number };

describe('GET /api/sla-policies', () => {
  it('mengembalikan 4 prioritas hasil seed, dari paling mendesak', async () => {
    const res = await app.request('/api/sla-policies', bearer(await tokens.usera()));

    expect(res.status).toBe(200);
    const body = (await res.json()) as SlaPolicy[];
    expect(body).toEqual([
      { priority: 'KRITIS', responseMinutes: 30, resolveMinutes: 240 },
      { priority: 'TINGGI', responseMinutes: 60, resolveMinutes: 480 },
      { priority: 'SEDANG', responseMinutes: 240, resolveMinutes: 1440 },
      { priority: 'RENDAH', responseMinutes: 480, resolveMinutes: 4320 },
    ]);
  });
});

describe('GET /api/sla-policies/{priority}', () => {
  it('mengembalikan target SLA untuk prioritas yang valid', async () => {
    const res = await app.request('/api/sla-policies/KRITIS', bearer(await tokens.usera()));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ priority: 'KRITIS', responseMinutes: 30, resolveMinutes: 240 });
  });

  // Kasus negatif: input di luar daftar prioritas ditolak sebelum menyentuh database.
  it('menolak prioritas yang tidak dikenal dengan 400', async () => {
    const res = await app.request('/api/sla-policies/SUPER', bearer(await tokens.usera()));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  it('peka huruf besar-kecil: "kritis" bukan prioritas yang valid', async () => {
    const res = await app.request('/api/sla-policies/kritis', bearer(await tokens.usera()));

    expect(res.status).toBe(400);
  });
});

describe('OpenAPI', () => {
  it('mendokumentasikan endpoint SLA', async () => {
    const spec = (await (await app.request('/q/openapi')).json()) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining(['/api/sla-policies', '/api/sla-policies/{priority}']),
    );
  });
});
