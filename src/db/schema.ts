import { boolean, customType, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { defaultPrefs, defaultSettings, memberPermissions, priorities, statuses, type NoticeKind, type Permissions, type Prefs, type Settings } from "../lib/model";

const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const when = (name: string) => timestamp(name, { withTimezone: true });
const bytes = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
export const roles = pgEnum("roboo_role", ["admin", "member"]);
export const states = pgEnum("roboo_state", statuses);
export const urgency = pgEnum("roboo_priority", priorities);
export const assetKinds = pgEnum("roboo_asset_kind", ["task", "avatar", "logo"]);

export const settings = pgTable("roboo_settings", { id: integer("id").primaryKey().default(1), data: jsonb("data").$type<Settings>().notNull().default(defaultSettings) });
export const users = pgTable("roboo_users", {
  id: uuid("id").primaryKey().defaultRandom(), username: text("username").notNull().unique(), email: text("email").unique(), name: text("name").notNull(), title: text("title").notNull().default(""),
  bio: text("bio").notNull().default(""), avatar: text("avatar"), password: text("password").notNull(), role: roles("role").notNull().default("member"),
  primary: boolean("is_primary").notNull().default(false), active: boolean("active").notNull().default(true), deletedAt: when("deleted_at"),
  permissions: jsonb("permissions").$type<Permissions>().notNull().default(memberPermissions), prefs: jsonb("prefs").$type<Prefs>().notNull().default(defaultPrefs),
  pins: jsonb("pins").$type<string[]>().notNull().default([]), board: jsonb("board").$type<Record<string, string[]>>().notNull().default({}), createdAt: now("created_at"),
});
export const sessions = pgTable("roboo_sessions", {
  token: text("token").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), expires: timestamp("expires", { withTimezone: true }).notNull(),
}, t => [index().on(t.userId), index().on(t.expires)]);
export const passwordResets = pgTable("roboo_password_resets", {
  tokenHash: text("token_hash").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), expires: timestamp("expires", { withTimezone: true }).notNull(), createdAt: now("created_at"),
}, t => [index().on(t.userId), index().on(t.expires)]);
export const loginAttempts = pgTable("roboo_login_attempts", { key: text("key").primaryKey(), count: integer("count").notNull(), since: now("since") });
export const types = pgTable("roboo_task_types", { id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), nameEn: text("name_en").notNull().default(""), color: text("color").notNull() });
export const tags = pgTable("roboo_tags", { id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), nameEn: text("name_en").notNull().default(""), color: text("color").notNull() });
/** Kept for existing data and backups; the interface no longer creates or shows projects. */
export const projects = pgTable("roboo_projects", {
  id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull(), nameEn: text("name_en").notNull().default(""), description: text("description").notNull().default(""), color: text("color").notNull(),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }), createdAt: now("created_at"),
});
export const tasks = pgTable("roboo_tasks", {
  id: uuid("id").primaryKey().defaultRandom(), title: text("title").notNull(),
  typeId: uuid("type_id").notNull().references(() => types.id), status: states("status").notNull().default("new"), priority: urgency("priority").notNull().default("medium"),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  startDate: date("start_date"), dueDate: date("due_date").notNull(), extraDays: jsonb("extra_days").$type<string[]>().notNull().default([]), progress: integer("progress").notNull().default(0), projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  publishedAt: when("published_at"), deletedAt: when("deleted_at"), completedAt: when("completed_at"), archivedAt: when("archived_at"),
  createdAt: now("created_at"), updatedAt: now("updated_at"), revision: integer("revision").notNull().default(1),
}, t => [index().on(t.dueDate, t.status), index().on(t.creatorId), index().on(t.projectId), index().on(t.typeId), index().on(t.deletedAt), index().on(t.publishedAt), index().on(t.archivedAt)]);
export const assignments = pgTable("roboo_assignments", {
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id), position: integer("position").notNull(),
  progress: integer("progress"), assignedAt: now("assigned_at"),
}, t => [primaryKey({ columns: [t.taskId, t.userId] }), index().on(t.userId)]);
export const taskTags = pgTable("roboo_task_tags", {
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }), tagId: uuid("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, t => [primaryKey({ columns: [t.taskId, t.tagId] }), index().on(t.tagId)]);
export const subtasks = pgTable("roboo_subtasks", {
  id: uuid("id").primaryKey().defaultRandom(), taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }), title: text("title").notNull(),
  description: text("description").notNull().default(""), assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }), done: boolean("done").notNull().default(false), createdAt: now("created_at"),
}, t => [index().on(t.taskId)]);
export const comments = pgTable("roboo_comments", {
  id: uuid("id").primaryKey().defaultRandom(), taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }), text: text("text").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.taskId, t.createdAt)]);
export const assets = pgTable("roboo_assets", {
  id: uuid("id").primaryKey().defaultRandom(), kind: assetKinds("kind").notNull(), taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
  commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }), uploaderId: uuid("uploader_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(), mime: text("mime").notNull(), size: integer("size").notNull(), content: bytes("content").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.taskId)]);
export const timeEntries = pgTable("roboo_time_entries", {
  id: uuid("id").primaryKey().defaultRandom(), taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  seconds: integer("seconds").notNull().default(0), startedAt: when("started_at"), createdAt: now("created_at"),
}, t => [index().on(t.taskId), uniqueIndex().on(t.userId).where(sql`${t.startedAt} IS NOT NULL`)]);
export const events = pgTable("roboo_events", {
  id: uuid("id").primaryKey().defaultRandom(), title: text("title").notNull(), date: date("date").notNull(), endDate: date("end_date"), extraDays: jsonb("extra_days").$type<string[]>().notNull().default([]), time: text("time").notNull(), location: text("location").notNull().default(""),
  description: text("description").notNull().default(""), participants: jsonb("participants").$type<string[]>().notNull().default([]),
  typeId: uuid("type_id").references(() => types.id, { onDelete: "set null" }), projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }), color: text("color").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.date)]);
/** Trainer-distribution tabs (schools, centres, and admin-created tabs such as universities). Days: 0=Sunday … 6=Saturday. */
export const scheduleGroups = pgTable("roboo_schedule_groups", {
  id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), days: jsonb("days").$type<number[]>().notNull().default([]), sort: integer("sort").notNull().default(0), createdAt: now("created_at"),
});
export const schedulePlaces = pgTable("roboo_schedule_places", {
  id: uuid("id").primaryKey().defaultRandom(), groupId: uuid("group_id").notNull().references(() => scheduleGroups.id, { onDelete: "cascade" }),
  name: text("name").notNull(), logo: text("logo"), sort: integer("sort").notNull().default(0), createdAt: now("created_at"),
}, t => [index().on(t.groupId, t.sort), uniqueIndex().on(t.groupId, t.name)]);
/** One shared trainer dictionary so renaming a trainer updates every cell at once. */
export const scheduleTrainers = pgTable("roboo_schedule_trainers", {
  id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), createdAt: now("created_at"),
});
export const scheduleAssignments = pgTable("roboo_schedule_assignments", {
  id: uuid("id").primaryKey().defaultRandom(), placeId: uuid("place_id").notNull().references(() => schedulePlaces.id, { onDelete: "cascade" }),
  day: integer("day").notNull(), classes: text("classes").notNull().default(""), curriculum: text("curriculum").notNull().default(""), trainerIds: jsonb("trainer_ids").$type<string[]>().notNull().default([]),
  sort: integer("sort").notNull().default(0), createdAt: now("created_at"),
}, t => [index().on(t.placeId, t.day, t.sort)]);
export const notices = pgTable("roboo_notices", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<NoticeKind>().notNull(), label: text("label").notNull(), href: text("href").notNull(), dedupe: text("dedupe").notNull(), createdAt: now("created_at"),
  readAt: when("read_at"), pushedAt: when("pushed_at"), attempts: integer("attempts").notNull().default(0),
}, t => [uniqueIndex().on(t.userId, t.dedupe), index().on(t.userId, t.createdAt), index().on(t.pushedAt)]);
export const subscriptions = pgTable("roboo_push_subscriptions", {
  endpoint: text("endpoint").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  p256dh: text("p256dh").notNull(), auth: text("auth").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.userId)]);
