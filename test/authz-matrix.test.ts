import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, tokens } from './helpers.js';

// BE-7: satu tes per sel matriks di docs/prd/01-backend.md. Nama tes = sel matriks,
// supaya SEC-2 bisa menautkannya langsung.
const { app, close } = createTestApp();
afterAll(close);

const request = async (who: keyof typeof tokens, method: string, path: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${await tokens[who]()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const ticketOf = async (who: 'usera' | 'userb') => {
  const res = await request(who, 'POST', '/api/tickets', {
    title: 'Matriks',
    description: 'Tes authz',
    category: 'LAINNYA',
    priority: 'RENDAH',
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
};

let a: number;
let b: number;
beforeEach(async () => {
  a = await ticketOf('usera');
  b = await ticketOf('userb');
});

describe('BE-7 kolom GET tiket unit lain', () => {
  it('usera × GET tiket tenant-b → 404', async () => {
    expect((await request('usera', 'GET', `/api/tickets/${b}`)).status).toBe(404);
  });
  it('userb × GET tiket tenant-a → 404', async () => {
    expect((await request('userb', 'GET', `/api/tickets/${a}`)).status).toBe(404);
  });
  it('operator × GET tiket tenant-a dan tenant-b → 200', async () => {
    expect((await request('operator', 'GET', `/api/tickets/${a}`)).status).toBe(200);
    expect((await request('operator', 'GET', `/api/tickets/${b}`)).status).toBe(200);
  });
});

describe('BE-7 kolom POST assign', () => {
  it('usera × assign tiket sendiri dan unit lain → 403', async () => {
    expect((await request('usera', 'POST', `/api/tickets/${a}/assign`)).status).toBe(403);
    expect((await request('usera', 'POST', `/api/tickets/${b}/assign`)).status).toBe(403);
  });
  it('userb × assign tiket sendiri dan unit lain → 403', async () => {
    expect((await request('userb', 'POST', `/api/tickets/${b}/assign`)).status).toBe(403);
    expect((await request('userb', 'POST', `/api/tickets/${a}/assign`)).status).toBe(403);
  });
  it('operator × assign tiket tenant-a dan tenant-b → 200', async () => {
    expect((await request('operator', 'POST', `/api/tickets/${a}/assign`)).status).toBe(200);
    expect((await request('operator', 'POST', `/api/tickets/${b}/assign`)).status).toBe(200);
  });
});

describe('BE-7 kolom tanpa token', () => {
  it.each([
    ['GET', '/api/units'],
    ['GET', '/api/sla-policies'],
    ['GET', '/api/sla-policies/KRITIS'],
    ['POST', '/api/tickets'],
    ['GET', '/api/tickets'],
    ['GET', '/api/tickets/1'],
    ['POST', '/api/tickets/1/assign'],
    ['POST', '/api/tickets/1/status'],
  ])('anonim × %s %s → 401', async (method, path) => {
    expect((await app.request(path, { method })).status).toBe(401);
  });
});
