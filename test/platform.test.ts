import { afterAll, describe, expect, it } from 'vitest';
import { parseDbUrl } from '../src/config.js';
import { bearer, createTestApp, tokens } from './helpers.js';

const { app, close } = createTestApp();
afterAll(close);

describe('endpoint platform (/q/...)', () => {
  it('liveness UP', async () => {
    const res = await app.request('/q/health/live');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'UP' });
  });

  it('readiness UP dan mengecek database', async () => {
    const res = await app.request('/q/health/ready');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'UP', checks: [{ name: 'database', status: 'UP' }] });
  });

  it('metrics berformat Prometheus dan mencatat request HTTP', async () => {
    await app.request('/api/units', bearer(await tokens.appadmin()));
    const res = await app.request('/q/metrics');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('http_server_requests_seconds');
    expect(text).toContain('route="/api/units"');
  });

  it('OpenAPI memuat endpoint /api/units', async () => {
    const res = await app.request('/q/openapi');
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths)).toContain('/api/units');
  });
});

describe('parseDbUrl', () => {
  it('menerima format JDBC dari ConfigMap', () => {
    expect(parseDbUrl('jdbc:postgresql://postgres:5432/capstone')).toEqual({
      host: 'postgres',
      port: 5432,
      database: 'capstone',
    });
  });

  it('menolak URL tanpa nama database', () => {
    expect(() => parseDbUrl('jdbc:postgresql://postgres:5432/')).toThrow();
  });
});
