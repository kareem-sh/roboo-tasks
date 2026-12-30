import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, assignments, comments, events, notices, subtasks, tags, tasks, taskTags, timeEntries, types, users } from "@/db/schema";
import { type Actor, type Db, getSettings, isDemo } from "./auth";
import { notFound } from "./http";
import { readSchedules } from "./schedule-service";
import { defaultPrefs, getDay, memberPermissions, permitted, type Me, type Person, type Settings, type Task, type TaskDetail, type Workspace } from "./model";

export const iso = (date: Date | null) => date?.toISOString() ?? null;
export function person(row: Actor, withPermissions = false): Person {
  return { id: row.id, name: row.name, username: row.deletedAt ? "" : row.username, email: row.email ?? null, title: row.title, avatar: row.avatar, role: row.role, active: row.active && !row.deletedAt, primary: row.primary,
    ...(withPermissions ? { permissions: { ...memberPermissions, ...row.permissions }, calendarFollow: Array.isArray(row.board?.calendarFollow) ? row.board.calendarFollow.filter(x => typeof x === "string") : [] } : {}) };
}
export function me(row: Actor): Me {
  return { ...person(row), permissions: { ...memberPermissions, ...row.permissions }, prefs: { ...defaultPrefs, ...row.prefs }, bio: row.bio, board: row.board, pins: row.pins };
}
/** Personal drafts stay with their creator until they are assigned to the team. */
const shared = () => isNotNull(tasks.publishedAt);
export function taskScope(actor: Actor, settings: Settings) {
  if (actor.role === "admin") return undefined;
  if (!permitted(actor, "view")) return sql`false`;
  // A member's own tasks are those they are responsible for (assigned to them, or a subtask
  // assigned to them) plus their own unpublished drafts. A published task they created for other
  // people belongs to its assignees, so it never appears in the creator-member's board.
  const mine = or(and(isNull(tasks.publishedAt), eq(tasks.creatorId, actor.id)),
    exists(db.select({ value: sql`1` }).from(assignments).where(and(eq(assignments.taskId, tasks.id), eq(assignments.userId, actor.id)))),
    exists(db.select({ value: sql`1` }).from(subtasks).where(and(eq(subtasks.taskId, tasks.id), eq(subtasks.assigneeId, actor.id)))));
  // Published tasks of people an admin linked this member to are included in the payload so the
  // member can switch them on (the board hides them by default; the choice persists per member).
  const linkedIds = [...new Set((Array.isArray(actor.board?.calendarFollow) ? actor.board.calendarFollow.filter(x => typeof x === "string" && x !== actor.id) : []))];
  const linked = linkedIds.length ? and(isNotNull(tasks.publishedAt), or(
    inArray(tasks.creatorId, linkedIds),
    exists(db.select({ value: sql`1` }).from(assignments).where(and(eq(assignments.taskId, tasks.id), inArray(assignments.userId, linkedIds)))),
    exists(db.select({ value: sql`1` }).from(subtasks).where(and(eq(subtasks.taskId, tasks.id), inArray(subtasks.assigneeId, linkedIds)))))) : undefined;
  return and(isNull(tasks.deletedAt), or(mine, linked));
}
export async function taskPeople(client: Db, taskId: string) {
  return (await client.select({ id: assignments.userId }).from(assignments).where(eq(assignments.taskId, taskId)).orderBy(asc(assignments.position))).map(x => x.id);
}
export async function loadTask(actor: Actor, settings: Settings, taskId: string, client: Db = db, includeTrash = false) {
  const [task] = await client.select().from(tasks).where(and(eq(tasks.id, taskId), taskScope(actor, settings), includeTrash && actor.role === "admin" ? undefined : isNull(tasks.deletedAt))).limit(1);
  if (!task) notFound();
  const [assignees, sub] = await Promise.all([taskPeople(client, task.id), client.select({ id: subtasks.assigneeId }).from(subtasks).where(eq(subtasks.taskId, task.id))]);
  return { ...task, assignees, subAssignees: Array.from(new Set(sub.flatMap(x => x.id ? [x.id] : []))) };
}
function group<T>(rows: T[], key: (row: T) => string) {
  const map = new Map<string, T[]>();
  for (const row of rows) { const k = key(row); const list = map.get(k); if (list) list.push(row); else map.set(k, [row]); }
  return map;
}
async function presentTasks(rows: (typeof tasks.$inferSelect)[], client: Db): Promise<{ items: Task[]; timeByPerson: Workspace["timeByPerson"] }> {
  if (!rows.length) return { items: [], timeByPerson: [] };
  const ids = rows.map(t => t.id);
  const [people, labels, subs, chat, files, time] = await Promise.all([
    client.select().from(assignments).where(inArray(assignments.taskId, ids)).orderBy(asc(assignments.position)),
    client.select().from(taskTags).where(inArray(taskTags.taskId, ids)),
    client.select({ taskId: subtasks.taskId, total: sql<number>`count(*)`.mapWith(Number), done: sql<number>`count(*) filter (where ${subtasks.done})`.mapWith(Number), assignees: sql<string[]>`coalesce(array_agg(distinct ${subtasks.assigneeId}) filter (where ${subtasks.assigneeId} is not null), '{}')` }).from(subtasks).where(inArray(subtasks.taskId, ids)).groupBy(subtasks.taskId),
    client.select({ taskId: comments.taskId, total: sql<number>`count(*)`.mapWith(Number) }).from(comments).where(inArray(comments.taskId, ids)).groupBy(comments.taskId),
    client.select({ taskId: assets.taskId, total: sql<number>`count(*)`.mapWith(Number) }).from(assets).where(inArray(assets.taskId, ids)).groupBy(assets.taskId),
    client.select({
      taskId: timeEntries.taskId,
      userId: timeEntries.userId,
      seconds: sql<number>`sum(${timeEntries.seconds} + case when ${timeEntries.startedAt} is not null then least(43200, greatest(0, floor(extract(epoch from (now() - ${timeEntries.startedAt}))))) else 0 end)`.mapWith(Number),
    }).from(timeEntries).where(inArray(timeEntries.taskId, ids)).groupBy(timeEntries.taskId, timeEntries.userId),
  ]);
  const byPerson = group(people, x => x.taskId), byTag = group(labels, x => x.taskId), byTime = group(time, x => x.taskId);
  const bySub = new Map(subs.map(s => [s.taskId, s])), byChat = new Map(chat.map(s => [s.taskId, s.total])), byFile = new Map(files.map(s => [s.taskId, s.total]));
  return { items: rows.map(row => ({
    id: row.id, title: row.title, typeId: row.typeId, status: row.status, priority: row.priority,
    creatorId: row.creatorId, startDate: row.startDate, dueDate: row.dueDate, extraDays: row.extraDays ?? [], progress: row.progress, projectId: row.projectId, publishedAt: iso(row.publishedAt),
    deletedAt: iso(row.deletedAt), completedAt: iso(row.completedAt), archivedAt: iso(row.archivedAt), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), revision: row.revision,
    assignees: (byPerson.get(row.id) ?? []).map(p => p.userId), assignmentDates: Object.fromEntries((byPerson.get(row.id) ?? []).map(p => [p.userId,p.assignedAt.toISOString()])), tagIds: (byTag.get(row.id) ?? []).map(t => t.tagId),
    personProgress: Object.fromEntries((byPerson.get(row.id) ?? []).filter(p => p.progress !== null).map(p => [p.userId, p.progress as number])),
    subCount: bySub.get(row.id)?.total ?? 0, subAssignees: bySub.get(row.id)?.assignees ?? [], subDone: bySub.get(row.id)?.done ?? 0, commentCount: byChat.get(row.id) ?? 0, assetCount: byFile.get(row.id) ?? 0,
    seconds: (byTime.get(row.id) ?? []).reduce((sum, t) => sum + t.seconds, 0),
  })), timeByPerson: time };
}
export async function readWorkspace(actor: Actor): Promise<Workspace> {
  const config = await getSettings(); const admin = actor.role === "admin";
  const followIds = [...new Set([actor.id, ...(Array.isArray(actor.board?.calendarFollow) ? actor.board.calendarFollow.filter(x => typeof x === "string") : [])])];
  const linkedIds = followIds.filter(id => id !== actor.id);
  const linkedRelated = linkedIds.length ? [inArray(tasks.creatorId, linkedIds),
    exists(db.select({ value: sql`1` }).from(assignments).where(and(eq(assignments.taskId, tasks.id), inArray(assignments.userId, linkedIds)))),
    exists(db.select({ value: sql`1` }).from(subtasks).where(and(eq(subtasks.taskId, tasks.id), inArray(subtasks.assigneeId, linkedIds))))] : [];
  // Member calendar: own drafts, published tasks assigned to the member, and published tasks of
  // people an admin linked them to. Published tasks the member merely created for others are excluded.
  const memberCalendarScope = and(isNull(tasks.deletedAt), or(
    and(isNull(tasks.publishedAt), eq(tasks.creatorId, actor.id)),
    and(isNotNull(tasks.publishedAt), or(
      exists(db.select({ value: sql`1` }).from(assignments).where(and(eq(assignments.taskId, tasks.id), eq(assignments.userId, actor.id)))),
      exists(db.select({ value: sql`1` }).from(subtasks).where(and(eq(subtasks.taskId, tasks.id), eq(subtasks.assigneeId, actor.id)))),
      ...linkedRelated))));
  const [people, taskRows, calendarRows, allTypes, allTags, allEvents, allNotices, schedules] = await Promise.all([
    db.select().from(users).orderBy(asc(users.createdAt), asc(users.name)),
    db.select().from(tasks).where(taskScope(actor, config)).orderBy(desc(tasks.createdAt), desc(tasks.id)),
    admin ? db.select().from(tasks).orderBy(desc(tasks.createdAt), desc(tasks.id))
      : db.select().from(tasks).where(memberCalendarScope).orderBy(desc(tasks.createdAt), desc(tasks.id)),
    db.select().from(types).orderBy(asc(types.name)), db.select().from(tags).orderBy(asc(tags.name)),
    db.select().from(events).orderBy(asc(events.date), asc(events.time)),
    db.select({ id: notices.id, kind: notices.kind, label: notices.label, href: notices.href, readAt: notices.readAt, createdAt: notices.createdAt }).from(notices).where(eq(notices.userId, actor.id)).orderBy(desc(notices.createdAt)).limit(150),
    admin ? readSchedules(db) : Promise.resolve({ groups: [], places: [], trainers: [], assignments: [] }),
  ]);
  const { items, timeByPerson } = await presentTasks(taskRows, db);
  const { items: calendarTasks } = admin ? { items } : await presentTasks(calendarRows, db);
  const visibleTasks = new Set(items.filter(x => !x.deletedAt).map(x => x.id)); const visibleEvents = new Set(allEvents.map(x => x.id));
  return { me: me(actor), people: people.map(row => person(row, admin && !row.deletedAt)), tasks: items, calendarTasks, types: allTypes, tags: allTags, schedules,
    events: allEvents.map(({ id, title, date, endDate, extraDays, time, location, description, participants, typeId, projectId, creatorId, color }) => ({ id, title, date, endDate, extraDays: extraDays ?? [], time, location, description, participants, typeId, projectId, creatorId, color })),
    notices: allNotices.filter(n => !n.href || (n.href.startsWith("task:") ? visibleTasks.has(n.href.slice(5)) : visibleEvents.has(n.href.slice(6))))
      .map(n => ({ ...n, readAt: iso(n.readAt), createdAt: n.createdAt.toISOString() })),
    settings: config, timeByPerson: admin ? timeByPerson : [], today: getDay(new Date(), config.timezone),
    pushKey: process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT ? process.env.VAPID_PUBLIC_KEY : null, demo: isDemo() && !!config.demoSeed,
  };
}
export async function readDetail(actor: Actor, id: string): Promise<TaskDetail> {
  return db.transaction(async tx => {
    const config = await getSettings(tx);
    const row = await loadTask(actor, config, id, tx, true);
    const [{ items }, sub, chat, files, time] = await Promise.all([
      presentTasks([row], tx),
      tx.select({ id: subtasks.id, title: subtasks.title, description: subtasks.description, done: subtasks.done, assigneeId: subtasks.assigneeId }).from(subtasks).where(eq(subtasks.taskId, id)).orderBy(asc(subtasks.createdAt), asc(subtasks.id)),
      tx.select({ id: comments.id, text: comments.text, authorId: comments.authorId, createdAt: comments.createdAt }).from(comments).where(eq(comments.taskId, id)).orderBy(asc(comments.createdAt)),
      tx.select({ id: assets.id, name: assets.name, mime: assets.mime, size: assets.size, commentId: assets.commentId, uploaderId: assets.uploaderId }).from(assets).where(eq(assets.taskId, id)).orderBy(asc(assets.createdAt)),
      tx.select({ id: timeEntries.id, userId: timeEntries.userId, seconds: timeEntries.seconds, createdAt: timeEntries.createdAt, startedAt: timeEntries.startedAt }).from(timeEntries).where(eq(timeEntries.taskId, id)).orderBy(desc(timeEntries.createdAt)),
    ]);
    return { task: items[0], subtasks: sub, comments: chat.map(c => ({ ...c, createdAt: c.createdAt.toISOString() })), assets: files,
      time: time.map(t => ({ ...t, createdAt: t.createdAt.toISOString(), startedAt: iso(t.startedAt) })) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
