ALTER TABLE "roboo_assignments" ADD COLUMN "progress" integer;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "roboo_tasks_archived_at_index" ON "roboo_tasks" USING btree ("archived_at");--> statement-breakpoint
UPDATE "roboo_tasks" SET "completed_at" = "updated_at" WHERE "status" = 'completed' AND "completed_at" IS NULL;
