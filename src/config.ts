// Konfigurasi dibaca dari environment variable. Di cluster nilainya berasal dari
// ConfigMap (DB_URL, DB_USER) dan Secret capstone-app-secret (DB_PASSWORD).

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface AppConfig {
  port: number;
  db: DbConfig;
}

// DB_URL di ConfigMap masih berformat JDBC (warisan versi Java), misalnya
// jdbc:postgresql://postgres:5432/capstone. Prefix "jdbc:" dibuang supaya repo GitOps
// tidak perlu diubah saat migrasi ke TypeScript.
export function parseDbUrl(raw: string): Pick<DbConfig, 'host' | 'port' | 'database'> {
  const url = new URL(raw.replace(/^jdbc:/, ''));
  const database = url.pathname.replace(/^\//, '');
  if (!url.hostname || !database) {
    throw new Error(`DB_URL tidak valid: ${raw}`);
  }
  return { host: url.hostname, port: Number(url.port || 5432), database };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') {
    throw new Error(`Environment variable ${name} wajib diisi`);
  }
  return value;
}

export interface OidcConfig {
  /** Tempat app mengambil kunci publik Keycloak (JWKS). */
  jwksUrl: string;
  /** Nilai klaim `iss` yang diterima. */
  tokenIssuer: string;
  /** Klaim `azp` yang diterima: token harus dibuat untuk client ini. */
  clientId: string;
}

// ADR-012: dua URL berbeda karena pod dan laptop melihat Keycloak dari alamat berbeda.
// - OIDC_ISSUER: alamat Keycloak dari pod (http://keycloak:8080/realms/capstone) → untuk ambil JWKS.
// - OIDC_TOKEN_ISSUER: nilai `iss` di token, mengikuti URL saat token diambil
//   (http://localhost:8081/realms/capstone). Default = OIDC_ISSUER jika keduanya sama.
// Dipisah dari loadConfig() supaya tes/CI (yang memakai kunci lokal) tidak wajib mengisi variabel ini.
export function loadOidcConfig(env: NodeJS.ProcessEnv = process.env): OidcConfig {
  const trimSlash = (s: string) => s.replace(/\/+$/, '');
  const issuer = trimSlash(required(env, 'OIDC_ISSUER'));
  return {
    jwksUrl: `${issuer}/protocol/openid-connect/certs`,
    tokenIssuer: trimSlash(env.OIDC_TOKEN_ISSUER || issuer),
    clientId: env.OIDC_CLIENT_ID || 'capstone-app',
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT ?? 8080),
    db: {
      ...parseDbUrl(required(env, 'DB_URL')),
      user: required(env, 'DB_USER'),
      password: required(env, 'DB_PASSWORD'),
    },
  };
}
