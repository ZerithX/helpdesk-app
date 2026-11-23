import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { OidcConfig } from '../../config.js';

// Fungsi verifikasi token disuntikkan ke createApp. Di produksi kuncinya diambil dari
// Keycloak (JWKS remote); di tes dari kunci lokal. Logika pemeriksaannya sama persis.
export type VerifyToken = (token: string) => Promise<JWTPayload>;

export interface VerifierOptions {
  keys: JWTVerifyGetKey;
  issuer: string;
  clientId: string;
}

export class TokenRejectedError extends Error {}

export function createTokenVerifier({ keys, issuer, clientId }: VerifierOptions): VerifyToken {
  return async (token) => {
    // jwtVerify memeriksa: tanda tangan (kunci dipilih lewat `kid`), `iss`, dan `exp`.
    // algorithms dikunci ke RS256 supaya token dengan alg lain (mis. "none"/HS256) langsung ditolak.
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub'],
    });

    // Keycloak mengisi `aud` dengan "account", bukan nama client. Yang menunjukkan untuk
    // client mana token dibuat adalah `azp` (authorized party).
    if (payload.azp !== clientId) {
      throw new TokenRejectedError(`azp "${String(payload.azp)}" bukan ${clientId}`);
    }
    // ID token (typ "ID") juga ditandatangani Keycloak dan ber-azp sama; hanya access token yang boleh dipakai.
    if (payload.typ !== 'Bearer') {
      throw new TokenRejectedError(`typ "${String(payload.typ)}" bukan access token`);
    }
    return payload;
  };
}

export function createRemoteTokenVerifier(cfg: OidcConfig): VerifyToken {
  // createRemoteJWKSet mengambil kunci saat pertama dibutuhkan lalu menyimpannya di cache;
  // kunci diambil ulang otomatis jika ada `kid` baru (rotasi kunci Keycloak).
  const keys = createRemoteJWKSet(new URL(cfg.jwksUrl));
  return createTokenVerifier({ keys, issuer: cfg.tokenIssuer, clientId: cfg.clientId });
}
