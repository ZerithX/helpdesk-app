import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signToken, tokens } from './helpers.js';

const { app, close } = createTestApp();
afterAll(close);

type Ticket = {
  id: number;
  unit: string;
  title: string;
  status: string;
  reporter: string;
  assignee: string | null;
  createdAt: string;
  responseDueAt: string;
  resolveDueAt: string;
};

const valid = { title: 'Wi-Fi mati', description: 'Gedung A lantai 2', category: 'JARINGAN', priority: 'KRITIS' };

const post = (token: string, body: unknown) =>
  app.request('/api/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const get = (token: string, path: string) => app.request(path, { headers: { Authorization: `Bearer ${token}` } });
const list = async (token: string, query = '') => {
  const res = await get(token, `/api/tickets${query}`);
  expect(res.status).toBe(200);
  return (await res.json()) as Ticket[];
};

let ticketA: Ticket;
let ticketB: Ticket;
beforeAll(async () => {
  ticketA = (await (await post(await tokens.usera(), valid)).json()) as Ticket;
  ticketB = (await (await post(await tokens.userb(), { ...valid, title: 'Tiket B' })).json()) as Ticket;
});

describe('BE-4: POST /api/tickets', () => {
  it.each([
    ['KRITIS', 30, 240],
    ['TINGGI', 60, 480],
    ['SEDANG', 240, 1440],
    ['RENDAH', 480, 4320],
  ])('%s → 201, tenggat +%i / +%i menit', async (priority, response, resolve) => {
    const res = await post(await tokens.usera(), { ...valid, priority });
    expect(res.status).toBe(201);
    const t = (await res.json()) as Ticket;
    expect(t).toMatchObject({ unit: 'tenant-a', status: 'OPEN', reporter: 'usera', assignee: null, priority });
    const minutes = (iso: string) => (Date.parse(iso) - Date.parse(t.createdAt)) / 60_000;
    expect(minutes(t.responseDueAt)).toBe(response);
    expect(minutes(t.resolveDueAt)).toBe(resolve);
  });

  // Tenant, pelapor, dan status hanya dari server; nilai di body tidak berpengaruh.
  it('mengabaikan unit, reporter, dan status dari body', async () => {
    const res = await post(await tokens.usera(), {
      ...valid,
      unit: 'tenant-b',
      unitId: 2,
      unit_id: 2,
      tenant_id: 'tenant-b',
      reporter: 'userb',
      status: 'CLOSED',
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ unit: 'tenant-a', reporter: 'usera', status: 'OPEN' });
  });

  it.each([
    ['prioritas SUPER', { ...valid, priority: 'SUPER' }],
    ['kategori tidak dikenal', { ...valid, category: 'DAPUR' }],
    ['judul kosong', { ...valid, title: '' }],
    ['judul hanya spasi', { ...valid, title: '   ' }],
    ['judul > 200 karakter', { ...valid, title: 'x'.repeat(201) }],
    ['tanpa deskripsi', { ...valid, description: undefined }],
    ['karakter NUL (ditolak PostgreSQL)', { ...valid, title: 'a\u0000b' }],
    ['JSON rusak', '{"title":'],
  ])('body tidak valid: %s → 400', async (_nama, body) => {
    const res = await post(await tokens.usera(), body);
    expect(res.status).toBe(400);
  });

  it('body dengan Content-Type selain JSON → 415', async () => {
    const res = await app.request('/api/tickets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await tokens.usera()}`, 'Content-Type': 'text/plain' },
      body: JSON.stringify(valid),
    });
    expect(res.status).toBe(415);
  });

  it.each(['operator', 'appadmin'] as const)('%s tidak boleh membuat tiket → 403', async (who) => {
    expect((await post(await tokens[who](), valid)).status).toBe(403);
  });

  it('tanpa token → 401', async () => {
    const res = await app.request('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(valid),
    });
    expect(res.status).toBe(401);
  });

  it('user tanpa grup → 403', async () => {
    expect((await post(await signToken({ roles: ['user'] }), valid)).status).toBe(403);
  });
});

describe('BE-4: GET /api/tickets', () => {
  it('usera melihat tiketnya dan nol tiket tenant-b', async () => {
    const result = await list(await tokens.usera());
    expect(result.map((t) => t.id)).toContain(ticketA.id);
    expect(result.filter((t) => t.unit !== 'tenant-a')).toEqual([]);
  });

  it('userb melihat tiketnya dan nol tiket tenant-a', async () => {
    const result = await list(await tokens.userb());
    expect(result.map((t) => t.id)).toContain(ticketB.id);
    expect(result.filter((t) => t.unit !== 'tenant-b')).toEqual([]);
  });

  it.each(['operator', 'appadmin'] as const)('%s melihat tiket kedua unit', async (who) => {
    const ids = (await list(await tokens[who]())).map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([ticketA.id, ticketB.id]));
  });

  // Filter status tidak boleh menggantikan filter tenant.
  it('filter status tetap dibatasi tenant', async () => {
    const open = await list(await tokens.usera(), '?status=OPEN');
    expect(open.map((t) => t.id)).toContain(ticketA.id);
    expect(open.filter((t) => t.unit !== 'tenant-a')).toEqual([]);
    expect(open.filter((t) => t.status !== 'OPEN')).toEqual([]);
    const closed = await list(await tokens.usera(), '?status=CLOSED');
    expect(closed.map((t) => t.id)).not.toContain(ticketA.id);
    expect(closed.filter((t) => t.unit !== 'tenant-a' || t.status !== 'CLOSED')).toEqual([]);
  });

  it('tenant di query diabaikan', async () => {
    const result = await list(await tokens.usera(), '?unit=tenant-b&unitId=2');
    expect(result.filter((t) => t.unit !== 'tenant-a')).toEqual([]);
  });

  it('status tidak dikenal → 400', async () => {
    expect((await get(await tokens.usera(), '/api/tickets?status=SELESAI')).status).toBe(400);
  });

  it('tanpa token → 401', async () => {
    expect((await app.request('/api/tickets')).status).toBe(401);
  });
});

describe('BE-4: GET /api/tickets/{id}', () => {
  it('usera membuka tiketnya → 200', async () => {
    const res = await get(await tokens.usera(), `/api/tickets/${ticketA.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ticketA);
  });

  it('tiket unit lain → 404, sama persis dengan tiket yang tidak ada (ADR-003)', async () => {
    const other = await get(await tokens.usera(), `/api/tickets/${ticketB.id}`);
    const missing = await get(await tokens.usera(), '/api/tickets/999999');
    expect([other.status, missing.status]).toEqual([404, 404]);
    expect(await other.json()).toEqual(await missing.json());
  });

  it('userb membuka tiket tenant-a → 404', async () => {
    expect((await get(await tokens.userb(), `/api/tickets/${ticketA.id}`)).status).toBe(404);
  });

  it.each(['operator', 'appadmin'] as const)('%s membuka tiket kedua unit → 200', async (who) => {
    for (const t of [ticketA, ticketB]) {
      expect((await get(await tokens[who](), `/api/tickets/${t.id}`)).status).toBe(200);
    }
  });

  it.each(['abc', '0', '-1', '1.5', '99999999999999999999'])('id "%s" → 400', async (id) => {
    expect((await get(await tokens.usera(), `/api/tickets/${id}`)).status).toBe(400);
  });

  it('tanpa token → 401', async () => {
    expect((await app.request(`/api/tickets/${ticketA.id}`)).status).toBe(401);
  });
});
