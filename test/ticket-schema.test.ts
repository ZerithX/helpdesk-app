import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';

// BE-3: membuktikan migrasi 0002 membuat tabel beserta aturan di level database.
const { pool } = createDb(loadConfig().db);
afterAll(() => pool.end());

const columnsOf = async (table: string) => {
  const { rows } = await pool.query<{ column_name: string }>(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
    ['public', table],
  );
  return rows.map((r) => r.column_name).sort();
};

const insertTicket = (over: Record<string, unknown> = {}) => {
  const row = {
    unit_id: 1,
    title: 'Skema',
    description: 'Tes skema',
    category: 'JARINGAN',
    priority: 'KRITIS',
    status: 'OPEN',
    reporter: 'skema',
    created_at: '2026-11-23T00:00:00Z',
    response_due_at: '2026-11-23T00:30:00Z',
    resolve_due_at: '2026-11-23T04:00:00Z',
    ...over,
  };
  const keys = Object.keys(row);
  return pool.query(
    `INSERT INTO tickets (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(row),
  );
};

describe('BE-3: tabel tickets dan audit_log', () => {
  it('tickets punya semua kolom di PRD', async () => {
    expect(await columnsOf('tickets')).toEqual(
      [
        'id', 'unit_id', 'title', 'description', 'category', 'priority', 'status', 'reporter', 'assignee', 'created_at',
        'response_due_at', 'resolve_due_at', 'first_response_at', 'resolved_at', 'closed_at',
      ].sort(),
    );
  });

  it('audit_log punya semua kolom di PRD', async () => {
    expect(await columnsOf('audit_log')).toEqual(['id', 'actor', 'role', 'action', 'ticket_id', 'unit_id', 'at'].sort());
  });

  it('tickets punya index (unit_id, status)', async () => {
    const { rows } = await pool.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE tablename = 'tickets'");
    expect(rows.some((r) => /\(unit_id, status\)/.test(r.indexdef))).toBe(true);
  });

  it('menerima tiket valid', async () => {
    const { rows } = await insertTicket();
    await pool.query('DELETE FROM tickets WHERE id = $1', [rows[0].id]);
  });

  // Kode error PostgreSQL: 23502 NOT NULL, 23503 foreign key, 22P02 nilai enum salah, 23514 CHECK.
  it.each([
    ['unit_id kosong', { unit_id: null }, '23502'],
    ['unit_id tidak dikenal', { unit_id: 9999 }, '23503'],
    ['kategori tidak dikenal', { category: 'LAIN' }, '22P02'],
    ['status tidak dikenal', { status: 'SELESAI' }, '22P02'],
    ['tenggat selesai sebelum tenggat respons', { resolve_due_at: '2026-11-23T00:10:00Z' }, '23514'],
  ])('menolak %s', async (_nama, over, code) => {
    await expect(insertTicket(over)).rejects.toMatchObject({ code });
  });
});
