CREATE TYPE "public"."roboo_asset_kind" AS ENUM('task', 'avatar', 'logo');--> statement-breakpoint
CREATE TYPE "public"."roboo_frequency" AS ENUM('daily', 'weekly', 'monthly');--> statement-breakpoint
CREATE TYPE "public"."roboo_responsibility" AS ENUM('primary', 'joint');--> statement-breakpoint
CREATE TYPE "public"."roboo_role" AS ENUM('admin', 'member');--> statement-breakpoint
CREATE TYPE "public"."roboo_state" AS ENUM('new', 'in_progress', 'review', 'completed');--> statement-breakpoint
CREATE TYPE "public"."roboo_priority" AS ENUM('low', 'medium', 'high', 'urgent');--> statement-breakpoint
CREATE TABLE "roboo_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "roboo_asset_kind" NOT NULL,
	"task_id" uuid,
	"comment_id" uuid,
	"uploader_id" uuid,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_assignments" (
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_assignments_task_id_user_id_pk" PRIMARY KEY("task_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "roboo_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"author_id" uuid,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"date" date NOT NULL,
	"time" text NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"type_id" uuid,
	"project_id" uuid,
	"creator_id" uuid,
	"color" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_login_attempts" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"href" text NOT NULL,
	"dedupe" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_en" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"color" text NOT NULL,
	"creator_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid,
	"frequency" "roboo_frequency" NOT NULL,
	"next_date" date NOT NULL,
	"anchor" integer NOT NULL,
	"duration" integer NOT NULL,
	"has_start" boolean NOT NULL,
	"draft" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_sessions" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"data" jsonb DEFAULT '{"orgName":"Roboo","logo":null,"accent":"#5948e9","lang":"ar","theme":"light","timezone":"Asia/Amman","visibility":"all","retention":30,"reminderHours":[24,2],"notices":{},"recurring":true}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_push_subscriptions" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_subtasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"assignee_id" uuid,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_en" text DEFAULT '' NOT NULL,
	"color" text NOT NULL,
	CONSTRAINT "roboo_tags_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "roboo_task_tags" (
	"task_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "roboo_task_tags_task_id_tag_id_pk" PRIMARY KEY("task_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "roboo_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"type_id" uuid NOT NULL,
	"status" "roboo_state" DEFAULT 'new' NOT NULL,
	"priority" "roboo_priority" DEFAULT 'medium' NOT NULL,
	"responsibility" "roboo_responsibility" NOT NULL,
	"creator_id" uuid,
	"start_date" date,
	"due_date" date NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"project_id" uuid,
	"series_id" uuid,
	"occurrence" date,
	"archived_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"type_id" uuid NOT NULL,
	"priority" "roboo_priority" DEFAULT 'medium' NOT NULL,
	"tag_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_time_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roboo_task_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_en" text DEFAULT '' NOT NULL,
	"color" text NOT NULL,
	CONSTRAINT "roboo_task_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "roboo_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"name" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"avatar" text,
	"password" text NOT NULL,
	"role" "roboo_role" DEFAULT 'member' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"permissions" jsonb DEFAULT '{"view":true,"create":true,"editOwn":true,"editAny":false,"updateAssigned":true,"assign":true,"deleteOwn":true,"deleteAny":false,"events":true,"projects":true,"comment":true,"time":true}'::jsonb NOT NULL,
	"prefs" jsonb DEFAULT '{"lang":null,"theme":null,"notices":{},"reminderHours":null,"push":false}'::jsonb NOT NULL,
	"pins" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"board" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roboo_users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "roboo_assets" ADD CONSTRAINT "roboo_assets_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_assets" ADD CONSTRAINT "roboo_assets_comment_id_roboo_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."roboo_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_assets" ADD CONSTRAINT "roboo_assets_uploader_id_roboo_users_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_assignments" ADD CONSTRAINT "roboo_assignments_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_assignments" ADD CONSTRAINT "roboo_assignments_user_id_roboo_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."roboo_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_comments" ADD CONSTRAINT "roboo_comments_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_comments" ADD CONSTRAINT "roboo_comments_author_id_roboo_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_events" ADD CONSTRAINT "roboo_events_type_id_roboo_task_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."roboo_task_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_events" ADD CONSTRAINT "roboo_events_project_id_roboo_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."roboo_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_events" ADD CONSTRAINT "roboo_events_creator_id_roboo_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_notices" ADD CONSTRAINT "roboo_notices_user_id_roboo_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."roboo_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_projects" ADD CONSTRAINT "roboo_projects_creator_id_roboo_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_series" ADD CONSTRAINT "roboo_series_creator_id_roboo_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_sessions" ADD CONSTRAINT "roboo_sessions_user_id_roboo_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."roboo_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_push_subscriptions" ADD CONSTRAINT "roboo_push_subscriptions_user_id_roboo_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."roboo_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_subtasks" ADD CONSTRAINT "roboo_subtasks_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_subtasks" ADD CONSTRAINT "roboo_subtasks_assignee_id_roboo_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_task_tags" ADD CONSTRAINT "roboo_task_tags_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_task_tags" ADD CONSTRAINT "roboo_task_tags_tag_id_roboo_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."roboo_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD CONSTRAINT "roboo_tasks_type_id_roboo_task_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."roboo_task_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD CONSTRAINT "roboo_tasks_creator_id_roboo_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."roboo_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD CONSTRAINT "roboo_tasks_project_id_roboo_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."roboo_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_tasks" ADD CONSTRAINT "roboo_tasks_series_id_roboo_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."roboo_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_templates" ADD CONSTRAINT "roboo_templates_type_id_roboo_task_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."roboo_task_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_time_entries" ADD CONSTRAINT "roboo_time_entries_task_id_roboo_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."roboo_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roboo_time_entries" ADD CONSTRAINT "roboo_time_entries_user_id_roboo_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."roboo_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "roboo_assets_task_id_index" ON "roboo_assets" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "roboo_assignments_user_id_index" ON "roboo_assignments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roboo_comments_task_id_created_at_index" ON "roboo_comments" USING btree ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "roboo_events_date_index" ON "roboo_events" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "roboo_notices_user_id_dedupe_index" ON "roboo_notices" USING btree ("user_id","dedupe");--> statement-breakpoint
CREATE INDEX "roboo_notices_user_id_created_at_index" ON "roboo_notices" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "roboo_notices_pushed_at_index" ON "roboo_notices" USING btree ("pushed_at");--> statement-breakpoint
CREATE INDEX "roboo_series_enabled_next_date_index" ON "roboo_series" USING btree ("enabled","next_date");--> statement-breakpoint
CREATE INDEX "roboo_sessions_user_id_index" ON "roboo_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roboo_sessions_expires_index" ON "roboo_sessions" USING btree ("expires");--> statement-breakpoint
CREATE INDEX "roboo_push_subscriptions_user_id_index" ON "roboo_push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roboo_subtasks_task_id_index" ON "roboo_subtasks" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "roboo_task_tags_tag_id_index" ON "roboo_task_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "roboo_tasks_due_date_status_index" ON "roboo_tasks" USING btree ("due_date","status");--> statement-breakpoint
CREATE INDEX "roboo_tasks_creator_id_index" ON "roboo_tasks" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "roboo_tasks_project_id_index" ON "roboo_tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "roboo_tasks_type_id_index" ON "roboo_tasks" USING btree ("type_id");--> statement-breakpoint
CREATE INDEX "roboo_tasks_deleted_at_index" ON "roboo_tasks" USING btree ("deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "roboo_tasks_series_id_occurrence_index" ON "roboo_tasks" USING btree ("series_id","occurrence");--> statement-breakpoint
CREATE INDEX "roboo_time_entries_task_id_index" ON "roboo_time_entries" USING btree ("task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "roboo_time_entries_user_id_index" ON "roboo_time_entries" USING btree ("user_id") WHERE "roboo_time_entries"."started_at" IS NOT NULL;