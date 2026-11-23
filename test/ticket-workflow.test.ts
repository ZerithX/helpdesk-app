import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { STATUSES } from '../src/db/schema.js';
import { createTestApp, signToken, tokens } from './helpers.js';

const { app, close } = createTestApp();
const { pool } = createDb(loadConfig().db);
afterAll(async () => {
  await pool.end();
  await close();
});

type Ticket = {
  id: number;
  status: string;
  assignee: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
};

const call = (token: string, method: string, path: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const assign = async (token: string, id: number) => call(token, 'POST', `/api/tickets/${id}/assign`);
const setStatus = async (token: string, id: number, status: string) =>
  call(token, 'POST', `/api/tickets/${id}/status`, { status });
const read = async (id: number) => (await (await call(await tokens.operator(), 'GET', `/api/tickets/${id}`)).json()) as Ticket;
const auditOf = async (id: number) =>
  (await pool.query('SELECT actor, role, action, unit_id FROM audit_log WHERE ticket_id = $1 ORDER BY id', [id])).rows;

// Tiket milik usera; status awal dipasang langsung di DB supaya setiap kasus berdiri sendiri.
async function ticketAt(status = 'OPEN'): Promise<number> {
  const res = await call(await tokens.usera(), 'POST', '/api/tickets', {
    title: 'Alur',
    description: 'Tes alur status',
    category: 'AKUN',
    priority: 'SEDANG',
  });
  const { id } = (await res.json()) as Ticket;
  if (status !== 'OPEN') await pool.query('UPDATE tickets SET status = $1 WHERE id = $2', [status, id]);
  return id;
}

describe('BE-5: transisi valid', () => {
  it('OPEN → ASSIGNED: assignee dan first_response_at terisi', async () => {
    const id = await ticketAt();
    const before = Date.now();
    const res = await assign(await tokens.operator(), id);
    expect(res.status).toBe(200);
    const t = (await res.json()) as Ticket;
    expect(t).toMatchObject({ status: 'ASSIGNED', assignee: 'operator', resolvedAt: null, closedAt: null });
    expect(Date.parse(t.firstResponseAt!)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(t.firstResponseAt!)).toBeLessThanOrEqual(Date.now());
  });

  it('first_response_at yang sudah ada tidak ditimpa', async () => {
    const id = await ticketAt();
    await pool.query("UPDATE tickets SET first_response_at = '2026-01-01T00:00:00Z' WHERE id = $1", [id]);
    await assign(await tokens.operator(), id);
    expect((await read(id)).firstResponseAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('ASSIGNED → IN_PROGRESS', async () => {
    const res = await setStatus(await tokens.operator(), await ticketAt('ASSIGNED'), 'IN_PROGRESS');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'IN_PROGRESS', resolvedAt: null, closedAt: null });
  });

  it('IN_PROGRESS → RESOLVED: resolved_at terisi', async () => {
    const res = await setStatus(await tokens.operator(), await ticketAt('IN_PROGRESS'), 'RESOLVED');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'RESOLVED', resolvedAt: expect.any(String), closedAt: null });
  });

  it('RESOLVED → CLOSED oleh operator: closed_at terisi', async () => {
    const res = await setStatus(await tokens.operator(), await ticketAt('RESOLVED'), 'CLOSED');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'CLOSED', closedAt: expect.any(String) });
  });

  it('RESOLVED → CLOSED oleh pelapor', async () => {
    const res = await setStatus(await tokens.usera(), await ticketAt('RESOLVED'), 'CLOSED');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'CLOSED', closedAt: expect.any(String) });
  });
});

describe('BE-5: transisi lain → 409', () => {
  const valid = ['ASSIGNED>IN_PROGRESS', 'IN_PROGRESS>RESOLVED', 'RESOLVED>CLOSED'];
  const invalid = STATUSES.flatMap((from) => STATUSES.map((to) => [from, to] as const)).filter(
    ([from, to]) => !valid.includes(`${from}>${to}`),
  );

  // 25 pasangan - 3 yang valid lewat /status = 22. OPEN → ASSIGNED hanya lewat /assign.
  it.each(invalid)('status %s → %s → 409, tiket dan audit tidak berubah', async (from, to) => {
    const id = await ticketAt(from);
    const res = await setStatus(await tokens.operator(), id, to);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'INVALID_TRANSITION' });
    expect((await read(id)).status).toBe(from);
    expect(await auditOf(id)).toEqual([]);
  });

  it.each(STATUSES.filter((s) => s !== 'OPEN'))('assign saat %s → 409', async (from) => {
    const id = await ticketAt(from);
    expect((await assign(await tokens.operator(), id)).status).toBe(409);
    expect(await auditOf(id)).toEqual([]);
  });

  it('pelapor menutup tiket yang belum RESOLVED → 409', async () => {
    expect((await setStatus(await tokens.usera(), await ticketAt(), 'CLOSED')).status).toBe(409);
  });

  // Dua operator menekan assign bersamaan: hanya satu yang boleh menang.
  it('dua assign bersamaan → satu 200, satu 409, satu audit', async () => {
    const id = await ticketAt();
    const [a, b] = await Promise.all(['op1', 'op2'].map((username) => signToken({ username, roles: ['operator'] })));
    // Baris tiket dikunci dulu, sehingga kedua request sama-sama membaca OPEN lalu antre di UPDATE.
    const lock = await pool.connect();
    let pending: Promise<Response[]>;
    try {
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM tickets WHERE id = $1 FOR UPDATE', [id]);
      pending = Promise.all([assign(a, id), assign(b, id)]);
      await vi.waitFor(async () => {
        const { rows } = await pool.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        expect(rows[0].n).toBe(2);
      }, 4000);
    } finally {
      await lock.query('ROLLBACK');
      lock.release();
    }
    const results = await pending;
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const audit = await auditOf(id);
    expect(audit).toHaveLength(1);
    expect((await read(id)).assignee).toBe(audit[0].actor);
  });
});

describe('BE-5: hak akses', () => {
  it.each(['usera', 'userb', 'appadmin'] as const)('%s memanggil assign → 403', async (who) => {
    const id = await ticketAt();
    expect((await assign(await tokens[who](), id)).status).toBe(403);
    expect((await read(id)).status).toBe('OPEN');
  });

  it.each([
    ['ASSIGNED', 'IN_PROGRESS'],
    ['IN_PROGRESS', 'RESOLVED'],
  ])('pelapor mengubah %s → %s → 403', async (from, to) => {
    expect((await setStatus(await tokens.usera(), await ticketAt(from), to)).status).toBe(403);
  });

  it('user satu unit tapi bukan pelapor menutup tiket → 403', async () => {
    const colleague = await signToken({ username: 'userc', roles: ['user'], groups: ['/tenant-a'] });
    expect((await setStatus(colleague, await ticketAt('RESOLVED'), 'CLOSED')).status).toBe(403);
  });

  // Username sama di unit lain bukan pelapor: filter tenant berlaku lebih dulu.
  it('username sama dari unit lain → 404', async () => {
    const twin = await signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-b'] });
    expect((await setStatus(twin, await ticketAt('RESOLVED'), 'CLOSED')).status).toBe(404);
  });

  it('userb mengubah status tiket tenant-a → 404', async () => {
    expect((await setStatus(await tokens.userb(), await ticketAt('RESOLVED'), 'CLOSED')).status).toBe(404);
  });

  it('appadmin mengubah status → 403', async () => {
    expect((await setStatus(await tokens.appadmin(), await ticketAt('RESOLVED'), 'CLOSED')).status).toBe(403);
  });
});

describe('BE-5: input', () => {
  it('tiket tidak ada → 404', async () => {
    expect((await assign(await tokens.operator(), 999999)).status).toBe(404);
    expect((await setStatus(await tokens.operator(), 999999, 'RESOLVED')).status).toBe(404);
  });

  it('status tidak dikenal atau body kosong → 400', async () => {
    const id = await ticketAt();
    expect((await setStatus(await tokens.operator(), id, 'SELESAI')).status).toBe(400);
    expect((await call(await tokens.operator(), 'POST', `/api/tickets/${id}/status`, {})).status).toBe(400);
  });

  it('id bukan angka → 400', async () => {
    expect((await call(await tokens.operator(), 'POST', '/api/tickets/abc/assign')).status).toBe(400);
  });
});

describe('BE-5: audit_log', () => {
  it('satu baris per aksi operator, dari assign sampai close', async () => {
    const id = await ticketAt();
    const op = await tokens.operator();
    expect((await assign(op, id)).status).toBe(200);
    for (const s of ['IN_PROGRESS', 'RESOLVED', 'CLOSED']) expect((await setStatus(op, id, s)).status).toBe(200);
    const { rows } = await pool.query('SELECT unit_id FROM tickets WHERE id = $1', [id]);
    const row = (action: string) => ({ actor: 'operator', role: 'operator', action, unit_id: rows[0].unit_id });
    expect(await auditOf(id)).toEqual(['ASSIGN', 'STATUS_IN_PROGRESS', 'STATUS_RESOLVED', 'STATUS_CLOSED'].map(row));
  });

  it('aksi pelapor tidak masuk audit operator', async () => {
    const id = await ticketAt('RESOLVED');
    expect((await setStatus(await tokens.usera(), id, 'CLOSED')).status).toBe(200);
    expect(await auditOf(id)).toEqual([]);
  });

  it('aksi yang ditolak tidak menambah audit', async () => {
    const id = await ticketAt();
    await assign(await tokens.usera(), id);
    expect(await auditOf(id)).toEqual([]);
  });

  // Audit digagalkan lewat trigger: perubahan tiket harus ikut batal (satu transaksi).
  it('kalau audit gagal ditulis, tiket tidak berubah', async () => {
    const id = await ticketAt();
    await pool.query(`CREATE FUNCTION tolak_audit() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''tes''; END'`);
    await pool.query('CREATE TRIGGER tolak_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION tolak_audit()');
    try {
      expect((await assign(await tokens.operator(), id)).status).toBe(500);
    } finally {
      await pool.query('DROP TRIGGER tolak_audit ON audit_log');
      await pool.query('DROP FUNCTION tolak_audit()');
    }
    expect(await read(id)).toMatchObject({ status: 'OPEN', assignee: null, firstResponseAt: null });
  });

  // Kebalikannya: COMMIT digagalkan lewat trigger tertunda, jadi audit tidak boleh tertinggal.
  it('kalau perubahan tiket batal, audit ikut batal', async () => {
    const id = await ticketAt();
    await pool.query(`CREATE FUNCTION tolak_commit() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''tes''; END'`);
    await pool.query(
      'CREATE CONSTRAINT TRIGGER tolak_commit AFTER UPDATE ON tickets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION tolak_commit()',
    );
    try {
      expect((await assign(await tokens.operator(), id)).status).toBe(500);
    } finally {
      await pool.query('DROP TRIGGER tolak_commit ON tickets');
      await pool.query('DROP FUNCTION tolak_commit()');
    }
    expect(await auditOf(id)).toEqual([]);
    expect((await read(id)).status).toBe('OPEN');
  });
});
