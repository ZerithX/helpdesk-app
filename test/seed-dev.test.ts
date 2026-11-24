import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo } from '../scripts/seed-dev.js';
import { bearer, createTestApp, tokens } from './helpers.js';

const now = new Date('2026-11-25T02:00:00Z');
const { app, db, pool, close } = createTestApp({ now: () => now });
afterAll(close);
beforeAll(async () => {
  await pool.query('TRUNCATE tickets, audit_log');
});

describe('BE-9: seed data demo', () => {
  it('20 tiket, dan dijalankan dua kali tidak menggandakan', async () => {
    expect(await seedDemo(db, now)).toBe(20);
    expect(await seedDemo(db, now)).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM tickets')).rows[0].n).toBe(20);
  });

  it('kedua unit punya semua status dan prioritas', async () => {
    const { rows } = await pool.query(
      'SELECT unit_id, count(DISTINCT status)::int AS s, count(DISTINCT priority)::int AS p FROM tickets GROUP BY 1 ORDER BY 1',
    );
    expect(rows.map((r) => [r.s, r.p])).toEqual([[5, 4], [5, 4]]);
  });

  it('tidak ada waktu di masa depan dan audit sesuai status', async () => {
    const { rows } = await pool.query(
      `SELECT t.id FROM tickets t
       WHERE greatest(t.created_at, t.first_response_at, t.resolved_at, t.closed_at) > $1
          OR (SELECT count(*) FROM audit_log a WHERE a.ticket_id = t.id)
             <> array_position(enum_range(NULL::ticket_status), t.status) - 1
          OR (t.status <> 'OPEN') <> (t.first_response_at IS NOT NULL)`,
      [now],
    );
    expect(rows).toEqual([]);
  });

  // factor > 1: KRITIS OPEN, KRITIS CLOSED, TINGGI RESOLVED, SEDANG OPEN = 4 per unit. Yang sudah punya hasil: 9.
  it('laporan SLA: 4 breach dan 5/9 sesuai SLA per unit', async () => {
    const res = await app.request('/api/reports/sla', bearer(await tokens.appadmin()));
    const expected = { ticketCount: 10, responseBreachedCount: 4, responseWithinSlaPercent: 55.6 };
    expect(await res.json()).toMatchObject([
      { unit: 'tenant-a', ...expected },
      { unit: 'tenant-b', ...expected },
    ]);
  });
});
