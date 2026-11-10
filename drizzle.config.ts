import { defineConfig } from 'drizzle-kit';

// Dipakai `npm run db:generate` untuk membuat file migrasi SQL dari src/db/schema.ts.
// Generate tidak butuh koneksi DB; migrasi dijalankan oleh aplikasi saat startup.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
