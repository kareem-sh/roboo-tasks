import { z } from "zod";
import { permissionLabels, noticeLabels, priorities, statuses, type Permission, type NoticeKind } from "./model";


export const id = z.uuid();
export const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(s => !s.includes("\0"));
export const date = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s => {
  const ms = Date.parse(s); return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s && s >= "1900-01-01";
});
export const color = z.string().regex(/^#[\da-f]{6}$/i);
export const username = z.string().trim().toLowerCase().regex(/^[\p{L}\p{N}_-]{3,40}$/u);
export const password = z.string().min(8).max(200).refine(s => s.trim().length >= 8);
export const lang = z.enum(["ar", "en"]);
export const theme = z.enum(["light", "dark"]);
export const permissions = z.record(z.enum(Object.keys(permissionLabels) as [Permission, ...Permission[]]), z.boolean());
export const notices = z.partialRecord(z.enum(Object.keys(noticeLabels) as [NoticeKind, ...NoticeKind[]]), z.boolean());
export const hours = z.array(z.number().int().min(1).max(720)).max(8).transform(xs => Array.from(new Set(xs)).sort((a,b) => b-a));
export const timeZone = text(80, 1).refine(tz => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });
const ids = (max = 50, min = 0) => z.array(id).min(min).max(max).refine(a => new Set(a).size === a.length);
export const version = z.number().int().positive();
export const cardFrame = z.object({
  width: z.number().int().min(0).max(8),
  colors: z.record(z.enum(priorities), color),
  titleSize: z.number().int().min(13).max(24).optional(),
});
export const calendarPrefs = z.object({
  people: z.array(id).max(100).nullable(),
  types: z.array(id).max(100),
  scope: z.enum(["all", "mine", "events"]),
  search: text(120),
  highlightPast: z.boolean(),
  showLinked: z.boolean().default(false),
  // Accepts the legacy bare date list too, upgrading each day to the default tint.
  marked: z.union([z.array(date).max(1000), z.record(date, color)]).transform(v => Array.isArray(v) ? Object.fromEntries(v.map(d => [d, "#38bdf8"])) : v),
});
export const subDraft = z.object({ title: text(150, 1), description: text(2000), assigneeId: id.nullable() });
/** A new task is always created as a personal draft: no assignees, no status chosen by the user. */
export const taskDraft = z.object({
  title: text(180, 1), typeId: id, status: z.enum(statuses), priority: z.enum(priorities),
  startDate: date.nullable(), dueDate: date, extraDays: z.array(date).max(366).default([]).transform(xs => [...new Set(xs)].sort()), progress: z.number().int().min(0).max(100),
  tagIds: ids(40), subtasks: z.array(subDraft).max(40).refine(rows => rows.every(row => !row.assigneeId), { path: [0, "assigneeId"] }),
}).refine(x => !x.startDate || x.startDate <= x.dueDate, { path: ["startDate"] });
/** A shared task additionally needs at least one assignee. */
export const ownership = z.object({ assignees: ids(40) });
export const accountDraft = z.object({
  id: id.optional(), name: text(100, 1), username, email: z.union([z.literal(""), z.email().max(160)]).transform(v => v === "" ? null : v.toLowerCase()), title: text(120), password: z.union([z.literal(""), password]),
  role: z.enum(["admin", "member"]), active: z.boolean(), permissions,
  /** People whose tasks/events this member follows in the calendar. Set by admins only. */
  calendarFollow: z.array(id).max(50).optional().default([]),
});
export const profileDraft = z.object({
  name: text(100, 1), title: text(120), bio: text(1000), prefs: z.object({ lang: lang.nullable(), theme: theme.nullable(), notices, reminderHours: hours.nullable(), push: z.boolean(), calendar: calendarPrefs.optional() }),
});
export const settingsDraft = z.object({
  orgName: text(60, 1), accent: color, lang, theme, timezone: timeZone, visibility: z.enum(["all", "related"]), retention: z.number().int().min(1).max(3650),
  reminderHours: hours, notices, cardFrame: cardFrame.optional(),
});
export const taxonDraft = z.object({ id: id.optional(), name: text(60, 1), nameEn: text(60), color });
export const eventDraft = z.object({
  id: id.optional(), title: text(160, 1), date, endDate: date.nullable(), extraDays: z.array(date).max(366).default([]).transform(xs => [...new Set(xs)].sort()), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), location: text(160), description: text(3000),
  participants: ids(100), typeId: id.nullable(), color,
}).refine(x => !x.endDate || x.endDate >= x.date, { path: ["endDate"] }).refine(x => !x.endDate || (Date.parse(x.endDate) - Date.parse(x.date)) / 86400000 <= 366, { path: ["endDate"], message: "event range too long" });
export const subAction = z.object({ id: id.optional(), taskId: id, ...subDraft.shape });
export const importFields = ["title", "type", "dueDate", "status", "priority", "tags", "progress"] as const;
export const importDraft = z.object({ dryRun: z.boolean(), rows: z.array(z.partialRecord(z.enum(importFields), z.string().max(10000))).min(1).max(250) });
export const pushDraft = z.object({ endpoint: z.url().max(2048), keys: z.object({ p256dh: z.string().regex(/^[a-zA-Z0-9_-]{87}$/), auth: z.string().regex(/^[a-zA-Z0-9_-]{22}$/) }) });
const weekDays = z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(a => new Set(a).size === a.length);
export const scheduleGroupDraft = z.object({ id: id.optional(), name: text(80, 1), days: weekDays });
export const schedulePlaceDraft = z.object({ id: id.optional(), groupId: id, name: text(100, 1) });
export const scheduleTrainerDraft = z.object({ id: id.optional(), name: text(80, 1) });
export const scheduleAssignmentDraft = z.object({
  id: id.optional(), placeId: id, days: weekDays, classes: text(120), curriculum: text(200).optional().default(""),
  trainerIds: z.array(id).max(20), trainerNames: z.array(text(80, 1)).max(20),
});
export const scheduleImportDraft = z.object({
  dryRun: z.boolean(), groupName: text(80, 1), days: weekDays.optional(),
  places: z.array(z.object({
    name: text(100, 1),
    assignments: z.array(z.object({ days: weekDays, classes: text(120), curriculum: text(200).optional().default(""), trainerNames: z.array(text(80, 1)).min(1).max(20) })).min(1).max(200),
  })).min(1).max(200),
});
