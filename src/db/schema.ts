import { boolean, customType, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { defaultPrefs, defaultSettings, memberPermissions, priorities, statuses, type NoticeKind, type Permissions, type Prefs, type Settings, type SubDraft, type TaskDraft } from "../lib/model";

const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const when = (name: string) => timestamp(name, { withTimezone: true });
const bytes = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
export const roles = pgEnum("roboo_role", ["admin", "member"]);
export const states = pgEnum("roboo_state", statuses);
export const urgency = pgEnum("roboo_priority", priorities);
export const responsibility = pgEnum("roboo_responsibility", ["primary", "joint"]);
export const frequency = pgEnum("roboo_frequency", ["daily", "weekly", "monthly"]);
export const assetKinds = pgEnum("roboo_asset_kind", ["task", "avatar", "logo"]);

export const settings = pgTable("roboo_settings", { id: integer("id").primaryKey().default(1), data: jsonb("data").$type<Settings>().notNull().default(defaultSettings) });
export const users = pgTable("roboo_users", {
  id: uuid("id").primaryKey().defaultRandom(), username: text("username").notNull().unique(), name: text("name").notNull(), title: text("title").notNull().default(""),
  bio: text("bio").notNull().default(""), avatar: text("avatar"), password: text("password").notNull(), role: roles("role").notNull().default("member"),
  primary: boolean("is_primary").notNull().default(false), active: boolean("active").notNull().default(true), deletedAt: when("deleted_at"),
  permissions: jsonb("permissions").$type<Permissions>().notNull().default(memberPermissions), prefs: jsonb("prefs").$type<Prefs>().notNull().default(defaultPrefs),
  pins: jsonb("pins").$type<string[]>().notNull().default([]), board: jsonb("board").$type<Record<string, string[]>>().notNull().default({}), createdAt: now("created_at"),
});
export const sessions = pgTable("roboo_sessions", {
  token: text("token").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), expires: timestamp("expires", { withTimezone: true }).notNull(),
}, t => [index().on(t.userId), index().on(t.expires)]);
export const loginAttempts = pgTable("roboo_login_attempts", { key: text("key").primaryKey(), count: integer("count").notNull(), since: now("since") });
export const types = pgTable("roboo_task_types", { id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), nameEn: text("name_en").notNull().default(""), color: text("color").notNull() });
export const tags = pgTable("roboo_tags", { id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull().unique(), nameEn: text("name_en").notNull().default(""), color: text("color").notNull() });
export const projects = pgTable("roboo_projects", {
  id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull(), nameEn: text("name_en").notNull().default(""), description: text("description").notNull().default(""), color: text("color").notNull(),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }), createdAt: now("created_at"),
});
export const series = pgTable("roboo_series", {
  id: uuid("id").primaryKey().defaultRandom(), creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  frequency: frequency("frequency").notNull(), nextDate: date("next_date").notNull(), anchor: integer("anchor").notNull(), duration: integer("duration").notNull(), hasStart: boolean("has_start").notNull(),
  draft: jsonb("draft").$type<TaskDraft>().notNull(), enabled: boolean("enabled").notNull().default(true), createdAt: now("created_at"),
}, t => [index().on(t.enabled, t.nextDate)]);
export const tasks = pgTable("roboo_tasks", {
  id: uuid("id").primaryKey().defaultRandom(), title: text("title").notNull(), description: text("description").notNull().default(""), notes: text("notes").notNull().default(""),
  typeId: uuid("type_id").notNull().references(() => types.id), status: states("status").notNull().default("new"), priority: urgency("priority").notNull().default("medium"),
  responsibility: responsibility("responsibility").notNull(), creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }),
  startDate: date("start_date"), dueDate: date("due_date").notNull(), progress: integer("progress").notNull().default(0), projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  seriesId: uuid("series_id").references(() => series.id, { onDelete: "set null" }), occurrence: date("occurrence"), archivedAt: when("archived_at"), deletedAt: when("deleted_at"),
  createdAt: now("created_at"), updatedAt: now("updated_at"), revision: integer("revision").notNull().default(1),
}, t => [index().on(t.dueDate, t.status), index().on(t.creatorId), index().on(t.projectId), index().on(t.typeId), index().on(t.deletedAt), uniqueIndex().on(t.seriesId, t.occurrence)]);
export const assignments = pgTable("roboo_assignments", {
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id), position: integer("position").notNull(),
  assignedAt: now("assigned_at"),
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
  id: uuid("id").primaryKey().defaultRandom(), title: text("title").notNull(), date: date("date").notNull(), time: text("time").notNull(), location: text("location").notNull().default(""),
  description: text("description").notNull().default(""), participants: jsonb("participants").$type<string[]>().notNull().default([]),
  typeId: uuid("type_id").references(() => types.id, { onDelete: "set null" }), projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  creatorId: uuid("creator_id").references(() => users.id, { onDelete: "set null" }), color: text("color").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.date)]);
export const templates = pgTable("roboo_templates", {
  id: uuid("id").primaryKey().defaultRandom(), name: text("name").notNull(), title: text("title").notNull(), description: text("description").notNull().default(""),
  typeId: uuid("type_id").notNull().references(() => types.id), priority: urgency("priority").notNull().default("medium"),
  tagIds: jsonb("tag_ids").$type<string[]>().notNull().default([]), subtasks: jsonb("subtasks").$type<SubDraft[]>().notNull().default([]), createdAt: now("created_at"),
});
export const notices = pgTable("roboo_notices", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<NoticeKind>().notNull(), label: text("label").notNull(), href: text("href").notNull(), dedupe: text("dedupe").notNull(), createdAt: now("created_at"),
  readAt: when("read_at"), pushedAt: when("pushed_at"), attempts: integer("attempts").notNull().default(0),
}, t => [uniqueIndex().on(t.userId, t.dedupe), index().on(t.userId, t.createdAt), index().on(t.pushedAt)]);
export const subscriptions = pgTable("roboo_push_subscriptions", {
  endpoint: text("endpoint").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  p256dh: text("p256dh").notNull(), auth: text("auth").notNull(), createdAt: now("created_at"),
}, t => [index().on(t.userId)]);
