-- Tasks become personal drafts until they are shared with the team.
-- Existing active tasks are marked as already shared so nothing disappears from anyone's board.
ALTER TABLE "roboo_tasks" ADD COLUMN IF NOT EXISTS "published_at" timestamp with time zone;--> statement-breakpoint
UPDATE "roboo_tasks" SET "published_at" = coalesce("created_at", now()) WHERE "published_at" IS NULL AND "archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roboo_tasks_published_at_index" ON "roboo_tasks" USING btree ("published_at");
