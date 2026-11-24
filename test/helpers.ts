import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { createTokenVerifier } from '../src/modules/auth/token-verifier.js';

// Tes tidak memanggil Keycloak sungguhan (PRD 01 aturan 6). Sebagai gantinya, tes membuat
// pasangan kunci RSA sendiri: kunci publik diberikan ke app sebagai JWKS lokal, kunci privat
// dipakai menandatangani token tes. Bagi app, token ini sama dengan token Keycloak.
export const TEST_ISSUER = 'http://localhost:8081/realms/capstone';
export const TEST_CLIENT_ID = 'capstone-app';

const KID = 'test-key';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const publicJwk = { ...(await exportJWK(publicKey)), kid: KID, alg: 'RS256' };

// Kunci kedua yang TIDAK dikenal app: untuk mensimulasikan token palsu/rusak.
const { privateKey: foreignKey } = await generateKeyPair('RS256');

export interface TokenOptions {
  username?: string;
  roles?: string[];
  groups?: string[];
  issuer?: string;
  azp?: string;
  /** Klaim typ Keycloak: 'Bearer' (access token, default) atau 'ID' (ID token). */
  typ?: string;
  /** Detik relatif terhadap sekarang; negatif = sudah kedaluwarsa. */
  expiresIn?: number;
  /** Tandatangani dengan kunci yang tidak dikenal app. */
  signWithForeignKey?: boolean;
}

// Bentuk klaim meniru token Keycloak realm capstone (lihat 06-security/BE-1_keycloak-groups-mapper.md).
export async function signToken(opts: TokenOptions = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    typ: opts.typ ?? 'Bearer',
    azp: opts.azp ?? TEST_CLIENT_ID,
    preferred_username: opts.username ?? 'tester',
    realm_access: { roles: opts.roles ?? [] },
  };
  if (opts.groups) claims.groups = opts.groups;

  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setIssuer(opts.issuer ?? TEST_ISSUER)
    .setSubject(`sub-${opts.username ?? 'tester'}`)
    .setIssuedAt(now - 10)
    .setExpirationTime(now + (opts.expiresIn ?? 300))
    .sign(opts.signWithForeignKey ? foreignKey : privateKey);
}

// Token untuk akun lab (realm-capstone.json): role dari realm_access, tenant dari groups.
export const tokens = {
  usera: () => signToken({ username: 'usera', roles: ['user'], groups: ['/tenant-a'] }),
  userb: () => signToken({ username: 'userb', roles: ['user'], groups: ['/tenant-b'] }),
  operator: () => signToken({ username: 'operator', roles: ['operator'] }),
  appadmin: () => signToken({ username: 'appadmin', roles: ['admin'] }),
};

export const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

// App lengkap dengan koneksi ke DB tes dan verifikasi token berbasis kunci lokal. Panggil close() di afterAll.
export function createTestApp(opts: { now?: () => Date } = {}) {
  const { pool, db } = createDb(loadConfig().db);
  const verifyToken = createTokenVerifier({
    keys: createLocalJWKSet({ keys: [publicJwk] }),
    issuer: TEST_ISSUER,
    clientId: TEST_CLIENT_ID,
  });
  const app = createApp({ db, pool, verifyToken, now: opts.now });
  return { app, db, pool, close: () => pool.end() };
}
