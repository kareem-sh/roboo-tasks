import { createHmac } from "node:crypto";
import { getTableColumns, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { assets, assignments, comments, events, loginAttempts, notices, projects, scheduleAssignments, scheduleGroups, schedulePlaces, scheduleTrainers, sessions, settings, subscriptions, subtasks, tags, tasks, taskTags, timeEntries, types, users } from "@/db/schema";
import { fileType, maxFile } from "./file-service";
import { AppError, safeEqual } from "./http";

export const tables = { settings, users, types, tags, projects, tasks, assignments, taskTags, subtasks, comments, assets, timeEntries, events, scheduleGroups, schedulePlaces, scheduleTrainers, scheduleAssignments, notices };
type TableName = keyof typeof tables;
const keys = Object.keys(tables) as TableName[];
const tasksTable = tables.tasks;
const secret = () => {
  const key = process.env.BACKUP_SECRET;
  if (!key || key.length < 32) throw new AppError(503, "أضف مفتاح النسخ الاحتياطي الآمن إلى إعدادات الخادم.", "Configure a secure BACKUP_SECRET on the server.");
  return key;
};
const fail = () => new AppError(422, "النسخة غير صالحة أو لم تُوقّع باستخدام مفتاح هذه المساحة.", "The backup is invalid or was not signed with this workspace's key.");
const mac = (key: string, payload: string) => createHmac("sha256", key).update(payload).digest("hex");
export const backupLimit = () => Math.max(8, Math.min(512, Number(process.env.BACKUP_MAX_MB || "100") || 100)) * 1024 * 1024;
const tooLarge = () => new AppError(413, "النسخة أكبر من الحد المسموح؛ راجع تعليمات النسخ بواسطة PostgreSQL.", "The backup exceeds the limit; see the PostgreSQL backup instructions.");
export async function exportBackup() {
  const key = secret();
  return db.transaction(async tx => {
    const result = await tx.select({ total: sql<number>`coalesce(sum(${assets.size}), 0)`.mapWith(Number) }).from(assets);
    if (result[0].total * 1.36 > backupLimit()) throw tooLarge();
    const createdAt = new Date();
    const rows: Record<string, unknown[]> = {};
    for (const name of keys) {
      const table: PgTable = tables[name]; const data = await tx.select().from(table);
      rows[name] = name === "assets" ? data.map(row => ({ ...row, content: (row.content as Buffer).toString("base64") }))
        : name === "timeEntries" ? data.map(row => row.startedAt instanceof Date ? { ...row, startedAt: null, seconds: Math.min(43200, Math.max(0, Math.floor((createdAt.getTime() - row.startedAt.getTime()) / 1000))) } : row)
        : data;
    }
    const payload = JSON.stringify({ createdAt: createdAt.toISOString(), rows });
    const output = JSON.stringify({ format: "roboo-backup", version: 1, payload, signature: mac(key, payload) });
    if (Buffer.byteLength(output) > backupLimit()) throw tooLarge();
    return output;
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
const gone = new Set(["description", "notes", "responsibility", "seriesId", "occurrence", "recurrence"]);
function cleanTasks(rows: unknown[], assigned: Set<unknown>) {
  return rows.map(original => {
    if (!original || typeof original !== "object" || Array.isArray(original)) throw fail();
    const source = original as Record<string, unknown>;
    const row = Object.fromEntries(Object.entries(source).filter(([column]) => !gone.has(column)));
    // Files from before personal drafts existed lack the column: keep every task that already had an
    // assignee shared, and turn the rest into the private draft it effectively was. An explicit null stays a draft.
    if (!("publishedAt" in row)) row.publishedAt = assigned.has(row.id) ? (typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString()) : null;
    // Backups from before completion tracking lack completedAt; mirror the migration backfill from updatedAt.
    // A legacy archivedAt that is not a real timestamp is dropped rather than failing the restore.
    if ("archivedAt" in row && row.archivedAt !== null && (typeof row.archivedAt !== "string" || Number.isNaN(Date.parse(row.archivedAt)))) delete row.archivedAt;
    if (!("completedAt" in row)) row.completedAt = row.status === "completed" ? (typeof row.updatedAt === "string" ? row.updatedAt : null) : null;
    return row;
  });
}
export async function restoreBackup(contents: string) {
  const key = secret();
  let rows: Record<string, unknown[]>;
  try {
    const envelope = JSON.parse(contents);
    if (envelope.format !== "roboo-backup" || envelope.version !== 1 || typeof envelope.payload !== "string" || typeof envelope.signature !== "string" || !safeEqual(mac(key, envelope.payload), envelope.signature)) throw fail();
    rows = JSON.parse(envelope.payload).rows;
    if (!rows || !Array.isArray(rows.tasks) || !Array.isArray(rows.users) || !Array.isArray(rows.settings)) throw fail();
    rows.tasks = cleanTasks(rows.tasks, new Set(Array.isArray(rows.assignments) ? rows.assignments.map(a => a && typeof a === "object" ? (a as Record<string, unknown>).taskId : undefined) : []));
    rows.projects = Array.isArray(rows.projects) ? rows.projects : [];
    for (const name of keys) if (!Array.isArray(rows[name])) rows[name] = [];
    if (rows.settings.length !== 1) throw fail();
    const protectedAccounts = rows.users.filter(u => !!u && typeof u === "object" && "primary" in u && u.primary);
    if (protectedAccounts.length !== 2 || protectedAccounts.some(u => { const a = u as typeof users.$inferSelect; return a.role !== "admin" || !a.active || a.deletedAt || !/^scrypt2?\$[a-f\d]{40}\$[a-f\d]{128}$/.test(a.password); })) throw fail();
  } catch { throw fail(); }
  const hydrated = new Map<string, Record<string, unknown>[]>();
  for (const name of keys) {
    const columns = getTableColumns(tables[name]);
    hydrated.set(name, rows[name].map(original => {
      if (!original || typeof original !== "object" || Array.isArray(original)) throw fail();
      const row = original as Record<string, unknown>;
      const copy = Object.fromEntries(Object.entries(columns).map(([column, descriptor]) => {
        const value = row[column];
        if (value === undefined && name === "events" && column === "endDate") return [column, null];
        if (value === undefined && name === "scheduleAssignments" && column === "curriculum") return [column, ""];
        if (value === undefined && name === "users" && column === "email") return [column, null];
        if (value === undefined && (name === "tasks" || name === "events") && column === "extraDays") return [column, []];
        if (value === undefined) throw fail();
        if (descriptor.columnType === "PgTimestamp" && value !== null) { const d = new Date(String(value)); if (!Number.isFinite(d.getTime())) throw fail(); return [column, d]; }
        if (column === "extraDays") return [column, Array.isArray(value) ? value.filter(x => typeof x === "string") : []];
        return [column, value];
      }));
      if (name === "assets") {
        if (typeof copy.content !== "string" || copy.content.length > maxFile * 1.36) throw fail();
        const data = Buffer.from(copy.content, "base64");
        if (copy.size !== data.length || data.length > maxFile || fileType(String(copy.name), data) !== copy.mime) throw fail();
        copy.content = data;
      }
      if (name === "users") copy.prefs = { ...(copy.prefs as object), push: false };
      if (name === "notices") copy.pushedAt = new Date();
      if (name === "timeEntries" && copy.startedAt instanceof Date) {
        copy.seconds = Math.min(43200, Math.max(0, Math.floor((Date.now() - copy.startedAt.getTime()) / 1000))); copy.startedAt = null;
      }
      return copy;
    }));
  }
  try {
    return await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(221936, 2)`);
      await tx.delete(sessions); await tx.delete(subscriptions); await tx.delete(loginAttempts);
      for (const name of [...keys].reverse()) await tx.delete(tables[name]);
      for (const name of keys) {
        const table: PgTable = tables[name]; const data = hydrated.get(name)!;
        const size = name === "assets" ? 5 : 250;
        for (let i=0; i<data.length; i+=size) await tx.insert(table).values(data.slice(i, i + size));
      }
      const invalid = await tx.execute(sql`select 1 from ${tasksTable} t where t.published_at is not null and not exists (select 1 from ${assignments} a where a.task_id = t.id) limit 1`);
      if (invalid.rows.length) throw fail();
      return { ok: true, tasks: rows.tasks.length, accounts: rows.users.length };
    }, { isolationLevel: "serializable" });
  } catch (error) { if ((error as { cause?: { code?: string } }).cause?.code === "40001") throw error; throw fail(); }
}
