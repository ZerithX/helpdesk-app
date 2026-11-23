import { createMiddleware } from 'hono/factory';
import type { JWTPayload } from 'jose';
import type { Db } from '../../db/client.js';
import { findUnitByCode } from '../unit/unit.repository.js';
import { ROLES, type AppEnv, type AuthContext, type Role } from './auth.context.js';
import type { VerifyToken } from './token-verifier.js';

const TENANT_GROUP_PREFIX = '/tenant-';

// 401 = "kami tidak tahu siapa Anda" (token tidak ada/tidak sah).
// 403 = "kami tahu siapa Anda, tapi Anda tidak berhak" (token sah, role/tenant tidak memenuhi).
function unauthorized(message: string) {
  return new Response(JSON.stringify({ error: 'UNAUTHORIZED', message }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' },
  });
}

function forbidden(message: string) {
  return new Response(JSON.stringify({ error: 'FORBIDDEN', message }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Role HANYA dari realm_access.roles. Isi `groups` tidak pernah dibaca sebagai role (risiko PRD §9).
function rolesFrom(payload: JWTPayload): Role[] {
  const raw = (payload.realm_access as { roles?: unknown } | undefined)?.roles;
  if (!Array.isArray(raw)) return [];
  return ROLES.filter((r) => raw.includes(r));
}

// "/tenant-a" → "tenant-a" (= units.code). Grup lain (bukan tenant) diabaikan.
function tenantCodesFrom(payload: JWTPayload): string[] {
  const raw = payload.groups;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g): g is string => typeof g === 'string' && g.startsWith(TENANT_GROUP_PREFIX))
    .map((g) => g.slice(1));
}

// Dipasang di /api/*. Tenant diambil dari token, tidak pernah dari body/query/header lain.
export function requireAuth(verifyToken: VerifyToken, db: Db) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const header = c.req.header('Authorization');
    const match = header?.match(/^Bearer\s+(\S+)$/i);
    if (!match) return unauthorized('Header Authorization: Bearer <token> wajib diisi');

    let payload: JWTPayload;
    try {
      payload = await verifyToken(match[1]);
    } catch (err) {
      // Alasan dicatat tanpa isi token, supaya masalah issuer/JWKS di cluster mudah dilacak (ADR-012).
      const e = err as { code?: string; message?: string };
      console.warn(`auth: token ditolak (${e.code ?? 'INVALID'}: ${e.message ?? 'unknown'})`);
      return unauthorized('Token tidak sah atau kedaluwarsa');
    }

    const roles = rolesFrom(payload);
    const base = {
      subject: String(payload.sub),
      username: typeof payload.preferred_username === 'string' ? payload.preferred_username : String(payload.sub),
      roles,
    };

    let auth: AuthContext;
    if (roles.includes('operator') || roles.includes('admin')) {
      // Staf unit TI bekerja lintas tenant; grup tenant (jika ada) tidak membatasi mereka.
      auth = { kind: 'staff', ...base };
    } else if (roles.includes('user')) {
      const codes = tenantCodesFrom(payload);
      // Tepat satu tenant. Nol atau lebih dari satu = unit tidak bisa dipastikan → tolak.
      if (codes.length !== 1) return forbidden('Akun tidak terdaftar di tepat satu unit');
      const unit = await findUnitByCode(db, codes[0]);
      if (!unit) return forbidden(`Unit ${codes[0]} tidak dikenal`);
      auth = { kind: 'tenant', ...base, unitId: unit.id, unitCode: unit.code };
    } else {
      return forbidden('Akun tidak punya role CampusDesk');
    }

    c.set('auth', auth);
    await next();
  });
}
