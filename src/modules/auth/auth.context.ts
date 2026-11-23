import type { Context } from 'hono';

export const ROLES = ['user', 'operator', 'admin'] as const;
export type Role = (typeof ROLES)[number];

// Siapa yang sedang memanggil API. Dibuat sekali oleh requireAuth, lalu dibaca route lewat getAuth(c).
// Dua bentuk yang tidak bisa tertukar:
// - 'tenant': pengguna unit (role user), selalu terikat ke satu unit dari token;
// - 'staff' : operator/admin unit TI, lintas tenant.
export type AuthContext =
  | { kind: 'tenant'; subject: string; username: string; roles: Role[]; unitId: number; unitCode: string }
  | { kind: 'staff'; subject: string; username: string; roles: Role[] };

// Tipe environment Hono: c.set('auth', ...) / c.get('auth') jadi bertipe.
export type AppEnv = { Variables: { auth: AuthContext } };

// Cakupan data yang boleh dibaca. Repository menerima ini (bukan unitId opsional) supaya
// "semua tenant" harus ditulis eksplisit dan tidak bisa terjadi karena nilai lupa diisi.
export type TenantScope = { kind: 'all' } | { kind: 'unit'; unitId: number };

export function getAuth(c: Context<AppEnv>): AuthContext {
  const auth = c.get('auth');
  if (!auth) throw new Error('getAuth dipanggil di route tanpa requireAuth');
  return auth;
}

export function isCrossTenant(auth: AuthContext): boolean {
  return auth.kind === 'staff';
}

export function tenantScope(auth: AuthContext): TenantScope {
  return auth.kind === 'staff' ? { kind: 'all' } : { kind: 'unit', unitId: auth.unitId };
}
