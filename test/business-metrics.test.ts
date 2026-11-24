import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { createMetrics } from '../src/platform/metrics.js';
import { createTestApp, tokens } from './helpers.js';

const T0 = Date.parse('2026-11-25T02:00:00Z');
let clock = T0;
const { app, pool, close } = createTestApp({ now: () => new Date(clock) });
afterAll(close);
beforeEach(async () => {
  await pool.query('TRUNCATE tickets, audit_log');
  clock = T0;
});

const scrape = async () => (await app.request('/q/metrics')).text();
const post = async (body: object) =>
  app.request('/api/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokens.usera()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const valid = { title: 'Metrik', description: 'Tes', category: 'AKUN', priority: 'KRITIS' };
const series = (tenant: string, priority: string, n: number) =>
  `campusdesk_tickets_created_total{tenant="${tenant}",priority="${priority}"} ${n}\n`;

describe('BE-8: metrik bisnis', () => {
  it('counter naik hanya untuk tiket yang berhasil dibuat, berlabel unit dari token', async () => {
    await scrape(); // scrape pertama menyiapkan seri bernilai 0
    expect(await scrape()).toContain(series('tenant-a', 'KRITIS', 0));
    expect((await post(valid)).status).toBe(201);
    expect((await post({ ...valid, tenant_id: 'tenant-b' })).status).toBe(201);
    expect((await post({ ...valid, title: '' })).status).toBe(400);
    const text = await scrape();
    expect(text).toContain(series('tenant-a', 'KRITIS', 2));
    expect(text).toContain(series('tenant-b', 'KRITIS', 0));
  });

  it('gauge breach mengikuti query BE-6 saat scrape', async () => {
    await post(valid);
    expect(await scrape()).toContain('campusdesk_sla_breached_tickets{tenant="tenant-a"} 0\n');
    clock = T0 + 31 * 60_000;
    const text = await scrape();
    expect(text).toContain('campusdesk_sla_breached_tickets{tenant="tenant-a"} 1\n');
    expect(text).toContain('campusdesk_sla_breached_tickets{tenant="tenant-b"} 0\n');
  });

  it.each([
    ['gagal', () => Promise.reject(new Error('DB mati'))],
    ['menggantung', () => new Promise<never>(() => undefined)],
  ])('query breach %s: metrik lain tetap keluar, gauge kosong', async (_nama, load) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const text = await createMetrics(load).register.metrics();
    expect(text).toContain('process_cpu_seconds_total');
    expect(text).not.toContain('campusdesk_sla_breached_tickets{');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('koneksi DB terputus', () => {
  it('koneksi idle yang diputus server tidak mematikan proses dan query berikutnya berhasil', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const victim = createDb(loadConfig().db).pool;
    const { pid } = (await victim.query('SELECT pg_backend_pid() AS pid')).rows[0];
    await pool.query('SELECT pg_terminate_backend($1)', [pid]);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect((await victim.query('SELECT 1 AS ok')).rows[0].ok).toBe(1);
    await victim.end();
    warn.mockRestore();
  });
});
