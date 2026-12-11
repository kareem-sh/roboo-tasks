-- Archived tasks come back to the board, then the archive, notes, description and repetition columns go away.
UPDATE "roboo_tasks" SET "published_at" = coalesce("published_at", "created_at", now()) WHERE "deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "description";--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "notes";--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "responsibility";--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "series_id";--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "occurrence";--> statement-breakpoint
ALTER TABLE "roboo_tasks" DROP COLUMN IF EXISTS "archived_at";--> statement-breakpoint
ALTER TABLE "roboo_templates" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "roboo_series" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS "roboo_series" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "roboo_templates" CASCADE;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."roboo_responsibility";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."roboo_frequency";
