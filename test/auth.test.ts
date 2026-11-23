import { afterAll, describe, expect, it } from 'vitest';
import { loadOidcConfig } from '../src/config.js';
import { bearer, createTestApp, signToken, TEST_ISSUER, tokens } from './helpers.js';

const { app, close } = createTestApp();
afterAll(close);

type Unit = { id: number; code: string; name: string };
const unitCodes = async (res: Response) => ((await res.json()) as Unit[]).map((u) => u.code);

// Tabel kasus BE-2 (docs/prd/01-backend.md): setiap baris punya tes di file ini.

describe('BE-2: token tidak sah → 401', () => {
  it('tanpa header Authorization', async () => {
    const res = await app.request('/api/units');
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toBe('Bearer');
    expect(await res.json()).toMatchObject({ error: 'UNAUTHORIZED' });
  });

  it('skema bukan Bearer', async () => {
    const res = await app.request('/api/units', { headers: { Authorization: 'Basic dXNlcmE6dXNlcmE=' } });
    expect(res.status).toBe(401);
  });

  it('token rusak (bukan JWT)', async () => {
    const res = await app.request('/api/units', bearer('bukan.token.jwt'));
    expect(res.status).toBe(401);
  });

  it('token ditandatangani kunci yang tidak dikenal (palsu)', async () => {
    const token = await signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-a'], signWithForeignKey: true });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(401);
  });

  it('token kedaluwarsa', async () => {
    const token = await signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-a'], expiresIn: -60 });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(401);
  });

  // ADR-012: token yang diambil lewat 127.0.0.1 punya iss berbeda dan harus ditolak.
  it('issuer lain', async () => {
    const token = await signToken({
      username: 'usera',
      roles: ['user'],
      groups: ['/tenant-a'],
      issuer: 'http://127.0.0.1:8081/realms/capstone',
    });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(401);
  });

  it('token untuk client lain (azp bukan capstone-app)', async () => {
    const token = await signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-a'], azp: 'account-console' });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(401);
  });

  // ID token juga ditandatangani Keycloak dengan azp yang sama, tapi bukan untuk memanggil API.
  it('ID token (bukan access token)', async () => {
    const token = await signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-a'], typ: 'ID' });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(401);
  });

  it('endpoint /api lain juga dilindungi', async () => {
    const res = await app.request('/api/sla-policies');
    expect(res.status).toBe(401);
  });
});

describe('BE-2: sudah login tapi tidak berhak → 403', () => {
  it('role user tanpa grup tenant', async () => {
    const token = await signToken({ username: 'nogroup', roles: ['user'] });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'FORBIDDEN' });
  });

  it('role user dengan grup yang tidak punya unit', async () => {
    const token = await signToken({ username: 'userz', roles: ['user'], groups: ['/tenant-z'] });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(403);
  });

  // Satu user hanya boleh punya satu tenant; kalau dua, unit mana yang benar tidak bisa dipastikan.
  it('role user dengan dua grup tenant', async () => {
    const token = await signToken({ username: 'userab', roles: ['user'], groups: ['/tenant-a', '/tenant-b'] });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(403);
  });

  // Risiko PRD §9: role hanya dari realm_access.roles, tidak pernah dari groups.
  it('nama role di groups tidak dianggap role', async () => {
    const token = await signToken({ username: 'sneaky', roles: [], groups: ['/tenant-a', '/admin', 'admin'] });
    const res = await app.request('/api/units', bearer(token));
    expect(res.status).toBe(403);
  });
});

describe('BE-2: GET /api/units sesuai tenant dan role', () => {
  it('usera hanya melihat tenant-a', async () => {
    const res = await app.request('/api/units', bearer(await tokens.usera()));
    expect(res.status).toBe(200);
    expect(await unitCodes(res)).toEqual(['tenant-a']);
  });

  it('userb hanya melihat tenant-b', async () => {
    const res = await app.request('/api/units', bearer(await tokens.userb()));
    expect(res.status).toBe(200);
    expect(await unitCodes(res)).toEqual(['tenant-b']);
  });

  it('appadmin melihat 2 unit', async () => {
    const res = await app.request('/api/units', bearer(await tokens.appadmin()));
    expect(res.status).toBe(200);
    expect(await unitCodes(res)).toEqual(['tenant-a', 'tenant-b']);
  });

  it('operator melihat 2 unit', async () => {
    const res = await app.request('/api/units', bearer(await tokens.operator()));
    expect(res.status).toBe(200);
    expect(await unitCodes(res)).toEqual(['tenant-a', 'tenant-b']);
  });
});

describe('BE-2: endpoint platform tetap terbuka', () => {
  it.each(['/q/health/live', '/q/health/ready', '/q/metrics', '/q/openapi', '/q/swagger-ui'])('%s tanpa token → 200', async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(200);
  });

  it('OpenAPI mendeklarasikan bearerAuth supaya tombol Authorize muncul di Swagger', async () => {
    const spec = (await (await app.request('/q/openapi')).json()) as {
      components: { securitySchemes: Record<string, unknown> };
      security: unknown[];
    };
    expect(spec.components.securitySchemes.bearerAuth).toEqual({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });
    expect(spec.security).toEqual([{ bearerAuth: [] }]);
  });
});

describe('loadOidcConfig (ADR-012)', () => {
  it('memisahkan URL JWKS dan issuer yang diterima', () => {
    const cfg = loadOidcConfig({
      OIDC_ISSUER: 'http://keycloak:8080/realms/capstone',
      OIDC_TOKEN_ISSUER: TEST_ISSUER,
    });
    expect(cfg).toEqual({
      jwksUrl: 'http://keycloak:8080/realms/capstone/protocol/openid-connect/certs',
      tokenIssuer: TEST_ISSUER,
      clientId: 'capstone-app',
    });
  });

  it('OIDC_TOKEN_ISSUER default sama dengan OIDC_ISSUER', () => {
    const cfg = loadOidcConfig({ OIDC_ISSUER: 'http://localhost:8081/realms/capstone/' });
    expect(cfg.tokenIssuer).toBe('http://localhost:8081/realms/capstone');
  });

  it('menolak start tanpa OIDC_ISSUER', () => {
    expect(() => loadOidcConfig({})).toThrow(/OIDC_ISSUER/);
  });
});
