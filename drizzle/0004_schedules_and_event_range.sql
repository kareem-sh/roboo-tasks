-- Multi-day events, plus the trainer-distribution tables (tabs, places, trainer dictionary, assignments).
ALTER TABLE "roboo_events" ADD COLUMN IF NOT EXISTS "end_date" date;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roboo_schedule_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_schedule_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roboo_schedule_places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"logo" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_schedule_places_group_id_name_unique" UNIQUE("group_id","name"),
	CONSTRAINT "roboo_schedule_places_group_id_roboo_schedule_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."roboo_schedule_groups"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roboo_schedule_trainers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_schedule_trainers_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roboo_schedule_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"place_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"classes" text DEFAULT '' NOT NULL,
	"trainer_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_schedule_assignments_place_id_roboo_schedule_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."roboo_schedule_places"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roboo_schedule_places_group_id_sort_idx" ON "roboo_schedule_places" USING btree ("group_id","sort");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roboo_schedule_assignments_place_id_day_sort_idx" ON "roboo_schedule_assignments" USING btree ("place_id","day","sort");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "roboo_schedule_places_group_name_idx" ON "roboo_schedule_places" USING btree ("group_id","name");
