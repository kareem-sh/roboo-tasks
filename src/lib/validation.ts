import { z } from "zod";
import { permissionLabels, noticeLabels, priorities, recurrences, statuses, type Permission, type NoticeKind } from "./model";

export const id = z.uuid();
export const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(s => !s.includes("\0"));
export const date = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s => {
  const ms = Date.parse(s); return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s && s >= "1900-01-01";
});
export const color = z.string().regex(/^#[\da-f]{6}$/i);
export const username = z.string().trim().toLowerCase().regex(/^[\p{L}\p{N}_-]{3,40}$/u);
export const password = z.string().min(12).max(200).refine(s => s.trim().length >= 12);
export const lang = z.enum(["ar", "en"]);
export const theme = z.enum(["light", "dark"]);
export const permissions = z.record(z.enum(Object.keys(permissionLabels) as [Permission, ...Permission[]]), z.boolean());
export const notices = z.partialRecord(z.enum(Object.keys(noticeLabels) as [NoticeKind, ...NoticeKind[]]), z.boolean());
export const hours = z.array(z.number().int().min(1).max(720)).max(8).transform(xs => Array.from(new Set(xs)).sort((a,b) => b-a));
export const timeZone = text(80, 1).refine(tz => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });
const ids = (max = 50, min = 0) => z.array(id).min(min).max(max).refine(a => new Set(a).size === a.length);
export const version = z.number().int().positive();
export const subDraft = z.object({ title: text(150, 1), description: text(2000), assigneeId: id.nullable() });
export const taskDraft = z.object({
  title: text(180, 1), description: text(10000), notes: text(5000), typeId: id, assignees: ids(40, 1), responsibility: z.enum(["primary", "joint"]),
  status: z.enum(statuses), priority: z.enum(priorities), startDate: date.nullable(), dueDate: date, progress: z.number().int().min(0).max(100),
  projectId: id.nullable(), tagIds: ids(40), recurrence: z.enum(recurrences), subtasks: z.array(subDraft).max(40),
}).refine(x => x.responsibility !== "joint" || x.assignees.length >= 2, { path: ["assignees"] })
  .refine(x => !x.startDate || x.startDate <= x.dueDate, { path: ["startDate"] });
export const accountDraft = z.object({
  id: id.optional(), name: text(100, 1), username, title: text(120), password: z.union([z.literal(""), password]),
  role: z.enum(["admin", "member"]), active: z.boolean(), permissions,
});
export const profileDraft = z.object({
  name: text(100, 1), title: text(120), bio: text(1000), prefs: z.object({ lang: lang.nullable(), theme: theme.nullable(), notices, reminderHours: hours.nullable(), push: z.boolean() }),
});
export const settingsDraft = z.object({
  orgName: text(60, 1), accent: color, lang, theme, timezone: timeZone, visibility: z.enum(["all", "related"]), retention: z.number().int().min(1).max(3650),
  reminderHours: hours, notices, recurring: z.boolean(),
});
export const projectDraft = z.object({ id: id.optional(), name: text(150, 1), nameEn: text(150), description: text(2500), color });
export const taxonDraft = z.object({ id: id.optional(), name: text(60, 1), nameEn: text(60), color });
export const eventDraft = z.object({
  id: id.optional(), title: text(160, 1), date, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), location: text(160), description: text(3000),
  participants: ids(100), typeId: id.nullable(), projectId: id.nullable(), color,
});
export const templateDraft = z.object({ id: id.optional(), name: text(100, 1), title: text(180, 1), description: text(10000), typeId: id, priority: z.enum(priorities), tagIds: ids(40), subtasks: z.array(subDraft).max(40) });
export const subAction = z.object({ id: id.optional(), taskId: id, ...subDraft.shape });
export const importFields = ["title", "description", "type", "assignees", "startDate", "dueDate", "status", "priority", "project", "tags", "progress"] as const;
export const importDraft = z.object({ dryRun: z.boolean(), rows: z.array(z.partialRecord(z.enum(importFields), z.string().max(10000))).min(1).max(250) });
export const pushDraft = z.object({ endpoint: z.url().max(2048), keys: z.object({ p256dh: z.string().regex(/^[a-zA-Z0-9_-]{87}$/), auth: z.string().regex(/^[a-zA-Z0-9_-]{22}$/) }) });
