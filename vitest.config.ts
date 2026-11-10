import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Lokal: koneksi DB tes dibaca dari .env.test (tidak di-commit; contoh di .env.test.example).
// Di CI: env DB_URL/DB_USER/DB_PASSWORD diisi langsung oleh workflow.
if (existsSync('.env.test')) {
  process.loadEnvFile('.env.test');
}

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // Semua file tes memakai DB yang sama; dijalankan berurutan supaya tidak saling ganggu.
    fileParallelism: false,
  },
});
