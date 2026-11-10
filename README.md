# CampusDesk — Aplikasi

Backend REST API untuk **CampusDesk**, Multi-Tenant IT Service Desk (tenant = unit/fakultas kampus).
Portofolio evidence dan dokumen proyek ada di repo terpisah; manifest deployment ada di `helpdesk-gitops`.

**Stack:** Node.js 24 · TypeScript · [Hono](https://hono.dev) · [Drizzle ORM](https://orm.drizzle.team) · PostgreSQL 17 · Vitest · prom-client.
Arsitektur: modular monolith (satu modul bisnis = satu folder di `src/modules/`).

## Struktur

```
src/
  index.ts            startup: migrasi DB -> buka port 8080 -> shutdown rapi saat SIGTERM
  app.ts              createApp(): merangkai semua route (dipakai server dan tes)
  config.ts           baca env DB_URL / DB_USER / DB_PASSWORD / PORT
  db/                 koneksi (client.ts), skema (schema.ts), migrasi saat startup (migrate.ts)
  modules/unit/       modul Unit: route + repository
  platform/           /q/health, /q/metrics (Prometheus)
drizzle/              file migrasi SQL (berurutan, jangan edit yang sudah jalan)
test/                 tes Vitest terhadap DB tes
```

## Endpoint

| Path | Fungsi |
|---|---|
| `GET /api/units` | Daftar unit (tenant) |
| `GET /q/health/live`, `/q/health/ready` | Liveness dan readiness probe (ready mengecek DB) |
| `GET /q/metrics` | Metrik Prometheus |
| `GET /q/swagger-ui`, `/q/openapi` | Swagger UI dan spesifikasi OpenAPI |

Path `/q/...` sengaja sama dengan versi Quarkus sebelumnya, supaya probe di GitOps dan scrape Prometheus tidak berubah.

## Menjalankan di laptop

Butuh Node.js ≥ 22 dan lab dosen yang sudah menyala (Postgres di `localhost:5432`).

```powershell
npm ci
Copy-Item .env.example .env          # isi DB_PASSWORD dari Final_Project/infrastructure/.env
docker exec capstone-postgres psql -U capstone -c "CREATE DATABASE campusdesk_local;"   # sekali saja
npm run dev
```

## Tes

```powershell
Copy-Item .env.test.example .env.test   # isi DB_PASSWORD
npm run typecheck
npm test
```

Tes memakai DB `campusdesk_test`. Skemanya **dikosongkan** setiap kali tes jalan, lalu dimigrasi dari nol (`test/global-setup.ts`). Karena itu, nama DB tes wajib berakhiran `_test`.

## Mengubah skema database

1. Ubah `src/db/schema.ts`.
2. `npm run db:generate` membuat file migrasi baru di `drizzle/`.
3. Periksa SQL-nya, lalu commit bersama perubahan kode. Migrasi dijalankan otomatis saat aplikasi start.

## Environment variable

| Nama | Contoh | Sumber di cluster |
|---|---|---|
| `DB_URL` | `jdbc:postgresql://postgres:5432/capstone` | ConfigMap (format JDBC diterima; prefix `jdbc:` dibuang) |
| `DB_USER` | `capstone` | ConfigMap |
| `DB_PASSWORD` | — | Secret `capstone-app-secret` |
| `PORT` | `8080` | default |

## CI/CD

`.gitea/workflows/ci.yml`: verify (`npm ci`, `typecheck`, `test`) → build image (tag = SHA commit) → Trivy → push ke registry → update tag di repo GitOps. Build/publish hanya berjalan pada push ke `main`; pull request cukup verify.
