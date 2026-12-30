-- Optional curriculum taught in a schedule cell (empty when the place does not add one).
ALTER TABLE "roboo_schedule_assignments" ADD COLUMN IF NOT EXISTS "curriculum" text DEFAULT '' NOT NULL;
