ALTER TABLE "roboo_users" ADD COLUMN "email" text;
CREATE UNIQUE INDEX "roboo_users_email_unique" ON "roboo_users" ("email");
CREATE TABLE "roboo_password_resets" ("token_hash" text PRIMARY KEY NOT NULL, "user_id" uuid NOT NULL REFERENCES "roboo_users"("id") ON DELETE CASCADE, "expires" timestamp with time zone NOT NULL, "created_at" timestamp with time zone DEFAULT now() NOT NULL);
CREATE INDEX "roboo_password_resets_user_idx" ON "roboo_password_resets" ("user_id");
CREATE INDEX "roboo_password_resets_expires_idx" ON "roboo_password_resets" ("expires");
