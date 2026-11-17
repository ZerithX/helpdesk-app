-- Target SLA per prioritas (24x7). Struktur dibuat drizzle-kit dari src/db/schema.ts;
-- seed ditambahkan manual di bawah. Nilai awal dari rencana kerja §1.1 [USUL]:
-- respon pertama / penyelesaian dalam menit.
CREATE TYPE "public"."ticket_priority" AS ENUM('KRITIS', 'TINGGI', 'SEDANG', 'RENDAH');--> statement-breakpoint
CREATE TABLE "sla_policy" (
	"priority" "ticket_priority" PRIMARY KEY NOT NULL,
	"response_minutes" integer NOT NULL,
	"resolve_minutes" integer NOT NULL,
	CONSTRAINT "sla_policy_response_positive" CHECK ("sla_policy"."response_minutes" > 0),
	CONSTRAINT "sla_policy_resolve_after_response" CHECK ("sla_policy"."resolve_minutes" >= "sla_policy"."response_minutes")
);
--> statement-breakpoint
INSERT INTO "sla_policy" ("priority", "response_minutes", "resolve_minutes") VALUES
	('KRITIS', 30, 240),   -- 30 menit / 4 jam   (contoh: jaringan satu gedung mati saat ujian)
	('TINGGI', 60, 480),   -- 1 jam / 8 jam      (contoh: lab komputer tidak bisa login)
	('SEDANG', 240, 1440), -- 4 jam / 24 jam     (contoh: printer unit rusak)
	('RENDAH', 480, 4320); -- 8 jam / 72 jam     (contoh: permintaan instal software)
