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
