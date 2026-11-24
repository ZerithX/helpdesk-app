import { pathToFileURL } from 'node:url';
import { like } from 'drizzle-orm';
import { loadConfig } from '../src/config.js';
import { createDb, type Db } from '../src/db/client.js';
import { auditLog, slaPolicy, STATUSES, tickets, units, type Priority, type TicketStatus } from '../src/db/schema.js';

// Data demo BE-9. Bukan migrasi, dan di luar src/ supaya tidak ikut ke image produksi.
// Hanya menambah data; kalau data demo sudah ada, tidak melakukan apa-apa.
const PREFIX = '[demo]';

interface Item {
  title: string;
  category: 'JARINGAN' | 'AKUN' | 'PERANGKAT' | 'APLIKASI' | 'LAINNYA';
  priority: Priority;
  status: TicketStatus;
  /** Respons pertama sebagai kelipatan target (> 1 = terlambat). Untuk OPEN: umur tiket, kelipatan target. */
  factor: number;
}

// Dipakai untuk setiap unit: 10 tiket, 4 di antaranya breach (factor > 1).
export const ITEMS: readonly Item[] = [
  { title: 'Wi-Fi gedung utama mati', category: 'JARINGAN', priority: 'KRITIS', status: 'OPEN', factor: 2 },
  { title: 'Portal akademik tidak bisa dibuka', category: 'APLIKASI', priority: 'KRITIS', status: 'IN_PROGRESS', factor: 0.5 },
  { title: 'Server laboratorium mati', category: 'PERANGKAT', priority: 'KRITIS', status: 'CLOSED', factor: 1.5 },
  { title: 'Reset password email dosen', category: 'AKUN', priority: 'TINGGI', status: 'OPEN', factor: 0.1 },
  { title: 'Akun mahasiswa baru belum aktif', category: 'AKUN', priority: 'TINGGI', status: 'ASSIGNED', factor: 0.7 },
  { title: 'Proyektor ruang sidang rusak', category: 'PERANGKAT', priority: 'TINGGI', status: 'RESOLVED', factor: 1.4 },
  { title: 'Printer fakultas macet', category: 'PERANGKAT', priority: 'SEDANG', status: 'OPEN', factor: 1.2 },
  { title: 'Instalasi aplikasi statistik', category: 'APLIKASI', priority: 'SEDANG', status: 'CLOSED', factor: 0.3 },
  { title: 'Permintaan kabel LAN tambahan', category: 'JARINGAN', priority: 'RENDAH', status: 'ASSIGNED', factor: 0.4 },
  { title: 'Pertanyaan lisensi perangkat lunak', category: 'LAINNYA', priority: 'RENDAH', status: 'RESOLVED', factor: 0.2 },
];

const ACTIONS = ['ASSIGN', 'STATUS_IN_PROGRESS', 'STATUS_RESOLVED', 'STATUS_CLOSED'];

export async function seedDemo(db: Db, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: tickets.id }).from(tickets).where(like(tickets.title, `${PREFIX}%`)).limit(1);
    if (existing.length > 0) return 0;

    const policies = new Map((await tx.select().from(slaPolicy)).map((p) => [p.priority, p]));
    const unitRows = await tx.select().from(units);
    const minutes = (from: Date, n: number) => new Date(from.getTime() + n * 60_000);
    let count = 0;

    for (const unit of unitRows) {
      for (const item of ITEMS) {
        const policy = policies.get(item.priority);
        if (!policy) throw new Error(`sla_policy untuk ${item.priority} tidak ada`);
        const { responseMinutes, resolveMinutes } = policy;
        const step = STATUSES.indexOf(item.status); // 0 = OPEN ... 4 = CLOSED
        const responseAfter = Math.round(responseMinutes * item.factor);
        // Langkah 1..step berjarak 10 menit; tiket dimulai cukup lama supaya semuanya di masa lalu.
        const createdAt = minutes(now, -(step === 0 ? responseAfter : responseAfter + 60));
        const stepAt = (n: number) => minutes(createdAt, responseAfter + (n - 1) * 10);

        const [row] = await tx
          .insert(tickets)
          .values({
            unitId: unit.id,
            title: `${PREFIX} ${item.title}`,
            description: 'Data contoh untuk demo, dibuat oleh npm run db:seed:dev',
            category: item.category,
            priority: item.priority,
            status: item.status,
            // Akun lab: tenant-a → usera, tenant-b → userb.
            reporter: unit.code.replace(/^tenant-/, 'user'),
            assignee: step >= 1 ? 'operator' : null,
            createdAt,
            responseDueAt: minutes(createdAt, responseMinutes),
            resolveDueAt: minutes(createdAt, resolveMinutes),
            firstResponseAt: step >= 1 ? stepAt(1) : null,
            resolvedAt: step >= 3 ? stepAt(3) : null,
            closedAt: step >= 4 ? stepAt(4) : null,
          })
          .returning({ id: tickets.id });

        for (let n = 1; n <= step; n++) {
          await tx
            .insert(auditLog)
            .values({ actor: 'operator', role: 'operator', action: ACTIONS[n - 1], ticketId: row.id, unitId: unit.id, at: stepAt(n) });
        }
        count++;
      }
    }
    return count;
  });
}

// Hanya berjalan saat dipanggil langsung, tidak saat diimpor tes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig().db;
  // DB selain lokal/tes (misalnya `capstone` milik cluster) harus disebut eksplisit supaya tidak terisi karena salah .env.
  if (!/_(local|test)$/.test(config.database) && process.env.SEED_CONFIRM !== config.database) {
    console.error(`Menolak mengisi "${config.database}". Kalau memang dimaksud: set SEED_CONFIRM=${config.database}`);
    process.exit(1);
  }
  const { pool, db } = createDb(config);
  try {
    const n = await seedDemo(db, new Date());
    console.log(n ? `${n} tiket demo dibuat di ${config.database}` : `Data demo sudah ada di ${config.database}; tidak ada perubahan`);
  } finally {
    await pool.end();
  }
}
