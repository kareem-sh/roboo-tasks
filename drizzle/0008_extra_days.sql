ALTER TABLE "roboo_tasks" ADD COLUMN "extra_days" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "roboo_events" ADD COLUMN "extra_days" jsonb NOT NULL DEFAULT '[]'::jsonb;
