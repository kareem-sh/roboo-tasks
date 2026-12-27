import { and, eq, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignments, loginAttempts, sessions, tasks, users } from "@/db/schema";
import { getSettings, initialize } from "./auth";
import { getDay, moveDay } from "./model";
import { flushPush, notify } from "./notices";
import { stopTimers, taskHref } from "./task-service";

function endOfDay(day: string, timeZone: string) {
  // Find midnight of the local day after dueDate, with DST-aware zone conversion.
  const basis = Date.parse(`${moveDay(day, 1)}T00:00:00Z`);
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let current = basis;
  for (let i=0; i<4; i++) {
    const parts = Object.fromEntries(format.formatToParts(current).map(x => [x.type, Number(x.value)]));
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const delta = basis - asUtc; if (!delta) break; current += delta;
  }
  return current;
}
export async function maintain() {
  await initialize();
  const result = await db.transaction(async tx => {
    const result = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(221936, 2) as locked`);
    if (!result.rows[0]?.locked) return { trash: 0, timers: 0, archived: 0, skipped: true };
    const now = new Date(); const config = await getSettings(tx); const day = getDay(now, config.timezone);
    const people = await tx.select().from(users).where(and(eq(users.active, true), isNull(users.deletedAt)));
    const active = new Map(people.map(u => [u.id, u]));
    const admins = people.filter(u => u.role === "admin").map(u => u.id);
    // Reminder deadlines come from the task due date only; repetition was removed from the product.
    const due = await tx.select().from(tasks).where(and(isNotNull(tasks.publishedAt), isNull(tasks.deletedAt), ne(tasks.status, "completed"), lte(tasks.dueDate, moveDay(day, 30))));
    const links = due.length ? await tx.select().from(assignments).where(inArray(assignments.taskId, due.map(t => t.id))) : [];
    const assigned = new Map<string, string[]>();
    for (const link of links) { const list = assigned.get(link.taskId) ?? []; list.push(link.userId); assigned.set(link.taskId, list); }
    for (const row of due) {
      const task = { ...row, assignees: assigned.get(row.id) ?? [] };
      if (row.dueDate < day) {
        await notify(tx, config, "overdue", [...admins, ...task.assignees], task.title, taskHref(row.id), `overdue:${row.id}:${row.dueDate}`, { task });
        continue;
      }
      const remain = (endOfDay(row.dueDate, config.timezone) - now.getTime()) / 3600000;
      if (remain <= 0 || remain > 720) continue;
      for (const id of task.assignees) {
        const prefs = active.get(id)?.prefs; if (!prefs) continue;
        const hours = [...(prefs.reminderHours ?? config.reminderHours)].sort((a,b) => b-a);
        const index = hours.findLastIndex(h => h >= remain);
        if (index < 0) continue;
        const offset = hours[index]; const kind = index === 0 ? "due" : "reminder";
        await notify(tx, config, kind, [id], task.title, taskHref(row.id), `reminder:${row.id}:${row.dueDate}:${offset}`, { task });
      }
    }
    const cutoff = new Date(now.getTime() - config.retention * 86400000);
    const trash = await tx.delete(tasks).where(and(isNotNull(tasks.deletedAt), lt(tasks.deletedAt, cutoff))).returning({ id: tasks.id });
    // Completed tasks rest in the archive once their month is over; they stay reachable from the archive page.
    const archived = await tx.update(tasks).set({ archivedAt: now })
      .where(and(eq(tasks.status, "completed"), isNull(tasks.deletedAt), isNull(tasks.archivedAt), isNotNull(tasks.completedAt), lt(tasks.completedAt, new Date(`${day.slice(0, 7)}-01T00:00:00Z`))))
      .returning({ id: tasks.id });
    const timers = await stopTimers(tx, { stale: true });
    await tx.delete(sessions).where(lt(sessions.expires, now));
    await tx.delete(loginAttempts).where(lt(loginAttempts.since, new Date(now.getTime() - 86400000)));
    return { trash: trash.length, timers: timers.length, archived: archived.length };
  });
  return { ...result, pushes: await flushPush() };
}
