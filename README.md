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
  config.ts           baca env DB_* / PORT (loadConfig) dan OIDC_* (loadOidcConfig)
  db/                 koneksi (client.ts), skema (schema.ts), migrasi saat startup (migrate.ts)
  modules/auth/       verifikasi JWT Keycloak, middleware requireAuth, TenantContext
  modules/unit/       modul Unit: route + repository
  modules/sla/        target SLA per prioritas
  modules/ticket/     tiket: route, service, repository (filter tenant terpusat)
  modules/report/     laporan SLA per unit
  platform/           /q/health, /q/metrics (Prometheus)
scripts/              seed data demo (tidak ikut ke image)
drizzle/              file migrasi SQL (berurutan, jangan edit yang sudah jalan)
test/                 tes Vitest terhadap DB tes
```

## Endpoint

| Path | Fungsi |
|---|---|
| `GET /api/units` | Unit yang boleh dilihat: user hanya unitnya, operator/admin semua |
| `GET /api/sla-policies[/{priority}]` | Target SLA per prioritas |
| `POST /api/tickets` | Buat tiket (role user); unit dan pelapor dari token, tenggat SLA dihitung otomatis |
| `GET /api/tickets[?status=]` | Daftar tiket: user hanya unitnya, operator/admin semua |
| `GET /api/tickets/{id}` | Detail tiket; milik unit lain → 404 |
| `POST /api/tickets/{id}/assign` | Operator mengambil tiket (OPEN → ASSIGNED) |
| `POST /api/tickets/{id}/status` | Ubah status: operator; pelapor hanya RESOLVED → CLOSED; transisi lain → 409 |
| `GET /api/reports/sla` | Laporan SLA respons pertama per unit: user unitnya, admin semua, operator → 403 |
| `GET /q/health/live`, `/q/health/ready` | Liveness dan readiness probe (ready mengecek DB) |
| `GET /q/metrics` | Metrik Prometheus |
| `GET /q/swagger-ui`, `/q/openapi` | Swagger UI dan spesifikasi OpenAPI |

Semua `/api/*` wajib header `Authorization: Bearer <access token Keycloak>`: tanpa token atau token tidak sah → 401, role `user` tanpa grup tenant → 403. Di Swagger UI, klik **Authorize** lalu tempel token. Ambil token selalu lewat `localhost:8081`, bukan `127.0.0.1` (ADR-012):

```powershell
$r = Invoke-RestMethod -Method Post http://localhost:8081/realms/capstone/protocol/openid-connect/token `
  -Body @{grant_type="password"; client_id="capstone-app"; username="usera"; password="<password-lab>"}
$r.access_token
```

Path `/q/...` tetap terbuka (kubelet dan Prometheus tidak membawa token) dan sengaja sama dengan versi Quarkus sebelumnya, supaya probe di GitOps dan scrape Prometheus tidak berubah.

## Menjalankan di laptop

Butuh Node.js ≥ 22 dan lab dosen yang sudah menyala (Postgres di `localhost:5432`).

```powershell
npm ci
Copy-Item .env.example .env          # isi DB_PASSWORD dari Final_Project/infrastructure/.env
docker exec capstone-postgres psql -U capstone -c "CREATE DATABASE campusdesk_local;"   # sekali saja
npm run dev
```

## Data demo

`npm run db:seed:dev` menambah 20 tiket `[demo]` (10 per unit, 4 breach). Aman diulang, tidak menghapus apa pun, dan butuh skema yang sudah dimigrasi (jalankan app sekali). DB selain `*_local`/`*_test` ditolak kecuali `SEED_CONFIRM=<nama-db>` diset.

## Metrik bisnis

- `campusdesk_tickets_created_total{tenant,priority}`: counter di memori, baca dengan `sum by (tenant) (increase(...[1h]))`. Data seed tidak terhitung.
- `campusdesk_sla_breached_tickets{tenant}`: dihitung dari DB saat scrape, baca dengan `max by (tenant) (...)`. Kosong saat DB tidak terjangkau.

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
| `OIDC_ISSUER` | `http://keycloak:8080/realms/capstone` | ConfigMap. Alamat Keycloak dari pod, untuk mengambil JWKS. **Wajib.** |
| `OIDC_TOKEN_ISSUER` | `http://localhost:8081/realms/capstone` | ConfigMap. Nilai `iss` yang diterima; default = `OIDC_ISSUER` (ADR-012) |
| `OIDC_CLIENT_ID` | `capstone-app` | default; klaim `azp` yang diterima |

Tes tidak memakai variabel OIDC: token ditandatangani kunci lokal di `test/helpers.ts`, sehingga CI tidak butuh Keycloak.

## CI/CD

`.gitea/workflows/ci.yml`: verify (`npm ci`, `typecheck`, `test`) → build image (tag = SHA commit) → Trivy → push ke registry → update tag di repo GitOps. Build/publish hanya berjalan pada push ke `main`; pull request cukup verify.
