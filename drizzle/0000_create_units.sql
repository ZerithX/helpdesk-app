-- Unit = fakultas/unit kampus = tenant.
-- code harus sama dengan nama grup tenant di Keycloak (dipakai saat isolasi tenant nanti).
--
-- File ini dibuat oleh drizzle-kit, lalu diedit manual supaya IDEMPOTEN:
-- DB `capstone` di cluster sudah punya tabel `units` + seed dari migrasi Flyway versi Java.
-- Dengan IF NOT EXISTS dan ON CONFLICT, migrasi ini aman dijalankan di DB baru maupun DB lama.
-- Migrasi berikutnya (0001_...) TIDAK perlu idempoten; cukup migrasi awal ini.
CREATE TABLE IF NOT EXISTS "units" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"code" varchar(50) NOT NULL,
	"name" varchar(200) NOT NULL,
	CONSTRAINT "units_code_unique" UNIQUE("code")
);
--> statement-breakpoint
INSERT INTO "units" ("code", "name") VALUES
	('tenant-a', 'Fakultas A'),
	('tenant-b', 'Fakultas B')
ON CONFLICT ("code") DO NOTHING;
