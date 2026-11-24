import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bearer, createTestApp, signToken, tokens } from './helpers.js';

// Jam tetap: digeser manual, tidak pernah memakai waktu nyata.
const T0 = Date.parse('2026-11-25T02:00:00Z');
let clock = T0;
const atMinute = (m: number) => (clock = T0 + m * 60_000);
const { app, pool, close } = createTestApp({ now: () => new Date(clock) });
afterAll(close);
beforeEach(async () => {
  await pool.query('TRUNCATE tickets, audit_log');
  atMinute(0);
});

const send = (token: string, path: string, body?: unknown) =>
  app.request(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function create(who: 'usera' | 'userb' = 'usera', priority = 'KRITIS'): Promise<number> {
  const res = await send(await tokens[who](), '/api/tickets', { title: 'SLA', description: 'Tes', category: 'AKUN', priority });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}
async function assign(id: number) {
  expect((await send(await tokens.operator(), `/api/tickets/${id}/assign`)).status).toBe(200);
}
async function report(token: string, query = '') {
  const res = await app.request(`/api/reports/sla${query}`, bearer(token));
  expect(res.status).toBe(200);
  return res.json();
}
const row = (unit: string, ticketCount: number, avg: number | null, breached: number, pct: number | null) => ({
  unit,
  ticketCount,
  avgFirstResponseMinutes: avg,
  responseBreachedCount: breached,
  responseWithinSlaPercent: pct,
});
const emptyB = row('tenant-b', 0, null, 0, null);

describe('BE-6: breach respons pertama (QS2)', () => {
  it('KRITIS belum di-assign: menit 30 belum breach, menit 31 breach', async () => {
    await create();
    atMinute(30);
    expect(await report(await tokens.usera())).toEqual([row('tenant-a', 1, null, 0, null)]);
    atMinute(31);
    expect(await report(await tokens.usera())).toEqual([row('tenant-a', 1, null, 1, 0)]);
  });

  it('di-assign tepat di tenggat: sesuai SLA, dan tetap begitu jauh sesudahnya', async () => {
    const id = await create();
    atMinute(30);
    await assign(id);
    atMinute(5000);
    expect(await report(await tokens.usera())).toEqual([row('tenant-a', 1, 30, 0, 100)]);
  });

  it('di-assign terlambat: tetap breach', async () => {
    const id = await create();
    atMinute(31);
    await assign(id);
    expect(await report(await tokens.usera())).toEqual([row('tenant-a', 1, 31, 1, 0)]);
  });
});

describe('BE-6: GET /api/reports/sla', () => {
  // tenant-a: direspons menit 10 dan 20 (sesuai), 40 (terlambat), dan RENDAH yang belum direspons (belum
  // ada hasil). Rata-rata (10+20+40)/3 = 23,3; sesuai SLA 2/3 = 66,7%. tenant-b: satu tiket menunggu 40 menit.
  it('angka cocok dengan hitungan manual, per unit', async () => {
    const [a, b, c] = [await create(), await create(), await create()];
    await create('usera', 'RENDAH');
    await create('userb');
    atMinute(10);
    await assign(a);
    atMinute(20);
    await assign(b);
    atMinute(40);
    await assign(c);
    expect(await report(await tokens.appadmin())).toEqual([row('tenant-a', 4, 23.3, 1, 66.7), row('tenant-b', 1, null, 1, 0)]);
  });

  it('user hanya melihat unitnya; unit di query diabaikan', async () => {
    await create('userb');
    expect(await report(await tokens.usera(), '?unit=tenant-b&unitId=2')).toEqual([row('tenant-a', 0, null, 0, null)]);
    expect(await report(await tokens.userb())).toEqual([row('tenant-b', 1, null, 0, null)]);
  });

  it('unit tanpa tiket tetap tampil untuk admin', async () => {
    expect(await report(await tokens.appadmin())).toEqual([row('tenant-a', 0, null, 0, null), emptyB]);
  });

  it('operator → 403; operator yang juga admin → 200', async () => {
    expect((await app.request('/api/reports/sla', bearer(await tokens.operator()))).status).toBe(403);
    const both = await signToken({ username: 'kepala', roles: ['operator', 'admin'] });
    expect((await app.request('/api/reports/sla', bearer(both))).status).toBe(200);
  });

  it('tanpa token → 401', async () => {
    expect((await app.request('/api/reports/sla')).status).toBe(401);
  });
});
