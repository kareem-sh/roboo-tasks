import { and, asc, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignments, comments, projects, series, subtasks, tags, tasks, taskTags, timeEntries, types, users } from "@/db/schema";
import type { Actor, Db, Tx } from "./auth";
import { loadTask, taskScope } from "./data";
import { AppError, conflict, deny, notFound } from "./http";
import { canDelete, canEdit, canProgress, dayDistance, moveDay, permitted, related, type Settings, type Status, type TaskDraft } from "./model";
import { notify } from "./notices";

export const capSeconds = 12 * 3600;
export const taskHref = (id: string) => `task:${id}`;
export const taskDataError = () => new AppError(422, "تحقق من النوع والمشروع والوسوم، واختر مسؤولين نشطين.", "Check task type, project and tags, and select active assignees.");
export function nextDate(date: string, frequency: "daily" | "weekly" | "monthly", anchor: number) {
  if (frequency !== "monthly") return moveDay(date, frequency === "daily" ? 1 : 7);
  const month = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  month.setUTCMonth(month.getUTCMonth() + 1);
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  return `${month.toISOString().slice(0, 7)}-${String(Math.min(last, anchor)).padStart(2, "0")}`;
}
export async function ensureActive(client: Db, ids: string[], allowed: string[] = []) {
  const check = [...new Set(ids.filter(x => !allowed.includes(x)))];
  if (!check.length) return;
  const rows = await client.select({ id: users.id }).from(users).where(and(inArray(users.id, check), eq(users.active, true), isNull(users.deletedAt)));
  if (rows.length !== check.length) throw taskDataError();
}
export async function checkLinks(client: Db, draft: Pick<TaskDraft, "typeId" | "projectId" | "tagIds">) {
  const [type, project, labels] = await Promise.all([
    client.select({ id: types.id }).from(types).where(eq(types.id, draft.typeId)),
    draft.projectId ? client.select({ id: projects.id }).from(projects).where(eq(projects.id, draft.projectId)) : [],
    draft.tagIds.length ? client.select({ id: tags.id }).from(tags).where(inArray(tags.id, draft.tagIds)) : [],
  ]);
  if (!type.length || (draft.projectId && !project.length) || labels.length !== draft.tagIds.length) throw taskDataError();
}
const taskFields = (d: TaskDraft) => ({ title: d.title, description: d.description, notes: d.notes, typeId: d.typeId, responsibility: d.responsibility,
  status: d.status, priority: d.priority, startDate: d.startDate, dueDate: d.dueDate, progress: d.progress, projectId: d.projectId });
async function recordAssignments(tx: Tx, taskId: string, ids: string[]) {
  await tx.delete(assignments).where(and(eq(assignments.taskId, taskId), notInArray(assignments.userId, ids)));
  await tx.insert(assignments).values(ids.map((userId, position) => ({ taskId, userId, position }))).onConflictDoUpdate({ target: [assignments.taskId, assignments.userId], set: { position: sql`excluded.position` } });
}
async function recordTags(tx: Tx, taskId: string, ids: string[]) {
  await tx.delete(taskTags).where(eq(taskTags.taskId, taskId));
  if (ids.length) await tx.insert(taskTags).values(ids.map(tagId => ({ taskId, tagId })));
}
async function createSubtasks(tx: Tx, config: Settings, task: Pick<TaskDraft, "subtasks" | "assignees" | "title"> & { id: string; creatorId: string | null }, skip?: string) {
  if (!task.subtasks.length) return;
  const rows = await tx.insert(subtasks).values(task.subtasks.map(s => ({ taskId: task.id, ...s }))).returning();
  for (const s of rows) if (s.assigneeId) await notify(tx, config, "subtask", [s.assigneeId], `${task.title} · ${s.title}`, taskHref(task.id), `subtask:${s.id}:${s.assigneeId}`, { skip, task: { ...task, subAssignees: [s.assigneeId] } });
}
async function createSeries(tx: Tx, config: Settings, draft: TaskDraft, creatorId: string | null) {
  if (draft.recurrence === "none") return null;
  if (!config.recurring) throw new AppError(422, "المهام المتكررة متوقفة في إعدادات النظام.", "Recurring tasks are disabled in system settings.");
  const basis = draft.startDate ?? draft.dueDate; const anchor = Number(basis.slice(-2));
  const [rule] = await tx.insert(series).values({ creatorId, frequency: draft.recurrence, nextDate: nextDate(basis, draft.recurrence, anchor), anchor,
    duration: dayDistance(basis, draft.dueDate), hasStart: !!draft.startDate, draft: { ...draft, recurrence: "none", progress: 0, status: "new" },
  }).returning();
  return rule.id;
}
export async function insertTask(tx: Tx, config: Settings, draft: TaskDraft, creatorId: string | null, opts?: { seriesId: string; occurrence: string }) {
  const seriesId = opts?.seriesId ?? await createSeries(tx, config, draft, creatorId);
  const [task] = await tx.insert(tasks).values({ ...taskFields(draft), creatorId, seriesId, occurrence: opts?.occurrence ?? null }).returning();
  const recipients = { ...task, assignees: draft.assignees };
  await recordAssignments(tx, task.id, draft.assignees);
  await recordTags(tx, task.id, draft.tagIds);
  await createSubtasks(tx, config, { ...recipients, subtasks: draft.subtasks }, opts ? undefined : creatorId ?? undefined);
  await notify(tx, config, "assigned", draft.assignees, task.title, taskHref(task.id), `assigned:${task.id}`, { skip: opts ? undefined : creatorId ?? undefined, task: recipients });
  return task;
}
async function revise(tx: Tx, id: string, revision: number, update: Partial<typeof tasks.$inferInsert>) {
  const [row] = await tx.update(tasks).set({ ...update, updatedAt: new Date(), revision: sql`${tasks.revision} + 1` })
    .where(and(eq(tasks.id, id), eq(tasks.revision, revision))).returning();
  if (!row) conflict();
  return row;
}
function sameOrder(a: string[], b: string[]) { return a.length === b.length && a.every((x,i) => x === b[i]); }
export async function saveTask(tx: Tx, actor: Actor, config: Settings, id: string | undefined, revision: number | undefined, draft: TaskDraft) {
  const prev = id ? await loadTask(actor, config, id, tx) : null;
  if (prev ? prev.archivedAt || !canEdit(actor, prev) : !permitted(actor, "create")) deny();
  if (prev && prev.revision !== revision) conflict();
  const changed = !sameOrder(prev?.assignees ?? [], draft.assignees) || (prev && prev.responsibility !== draft.responsibility);
  if (!permitted(actor, "assign") && ((prev ? changed : draft.assignees.some(x => x !== actor.id)) || draft.subtasks.some(x => x.assigneeId && x.assigneeId !== actor.id))) deny();
  await ensureActive(tx, [...draft.assignees, ...draft.subtasks.flatMap(s => s.assigneeId ? [s.assigneeId] : [])], prev?.assignees);
  await checkLinks(tx, draft);
  if (!prev) return insertTask(tx, config, draft, actor.id);
  const seriesId = prev.seriesId ?? await createSeries(tx, config, draft, prev.creatorId);
  const row = await revise(tx, prev.id, revision!, { ...taskFields(draft), seriesId });
  if (changed) {
    await recordAssignments(tx, row.id, draft.assignees);
    for (const userId of prev.assignees.filter(id => !draft.assignees.includes(id))) await stopTimers(tx, { taskId: row.id, userId });
  }
  await recordTags(tx, row.id, draft.tagIds);
  const task = { ...row, assignees: draft.assignees };
  await createSubtasks(tx, config, { ...task, subtasks: draft.subtasks }, actor.id);
  if (changed) await notify(tx, config, "reassigned", [...prev.assignees, ...draft.assignees], row.title, taskHref(row.id), `reassigned:${row.id}:${row.revision}`, { skip: actor.id, task, allowDetached: true });
  if (prev.dueDate !== row.dueDate) await notify(tx, config, "deadline", draft.assignees, row.title, taskHref(row.id), `deadline:${row.id}:${row.revision}`, { skip: actor.id, task });
  if (prev.status !== "completed" && row.status === "completed") await completion(tx, config, actor, { ...task, subAssignees: [...prev.subAssignees, ...draft.subtasks.flatMap(s => s.assigneeId ? [s.assigneeId] : [])] });
  return row;
}
async function completion(tx: Tx, config: Settings, actor: Actor, task: { id: string; title: string; revision: number; creatorId: string | null; assignees: string[]; subAssignees?: string[] }) {
  await stopTimers(tx, { taskId: task.id });
  const [commenters, followers] = await Promise.all([tx.select({ id: comments.authorId }).from(comments).where(eq(comments.taskId, task.id)),
    tx.select({ id: users.id }).from(users).where(sql`(${users.board}->'following') ? ${task.id}`)]);
  const ids = [...task.assignees, ...(task.subAssignees ?? []), ...commenters.flatMap(x => x.id ? [x.id] : []), ...followers.map(x => x.id), ...(task.creatorId ? [task.creatorId] : [])];
  await notify(tx, config, "completed", ids, task.title, taskHref(task.id), `completed:${task.id}:${task.revision}`, { skip: actor.id, task });
}
export async function setProgress(tx: Tx, actor: Actor, config: Settings, id: string, revision: number, status: Status, progress: number) {
  const task = await loadTask(actor, config, id, tx);
  if (task.archivedAt || !canProgress(actor, task)) deny();
  const row = await revise(tx, id, revision, { status, progress });
  if (task.status !== "completed" && status === "completed") await completion(tx, config, actor, { ...row, assignees: task.assignees, subAssignees: task.subAssignees });
}
export async function taskLifecycle(tx: Tx, actor: Actor, config: Settings, id: string, revision: number, operation: "trash" | "restore" | "purge" | "archive" | "unarchive", confirmed?: boolean) {
  const task = await loadTask(actor, config, id, tx, operation === "restore" || operation === "purge");
  if (operation === "trash" || operation === "purge") {
    if (!confirmed) throw new AppError(422, "تأكيد الحذف مطلوب.", "Deletion confirmation is required.");
    if (operation === "trash" && !canDelete(actor, task)) deny();
    if (operation === "purge") {
      if (actor.role !== "admin" || !task.deletedAt) deny();
      const result = await tx.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.revision, revision))).returning({ id: tasks.id });
      if (!result.length) conflict();
      return;
    }
    await revise(tx, id, revision, { deletedAt: new Date() }); await stopTimers(tx, { taskId: id });
  } else if (operation === "restore") {
    if (actor.role !== "admin" || !task.deletedAt) deny();
    await revise(tx, id, revision, { deletedAt: null });
  } else {
    if (!canEdit(actor, task) || (operation === "archive" && task.status !== "completed")) deny();
    await revise(tx, id, revision, { archivedAt: operation === "archive" ? new Date() : null });
    if (operation === "archive") await stopTimers(tx, { taskId: id });
  }
}
export async function togglePin(tx: Tx, actor: Actor, config: Settings, id: string) {
  const task = await loadTask(actor, config, id, tx);
  if (task.archivedAt || (actor.role !== "admin" && !related(actor, task))) deny();
  const [updated] = await tx.select({ pins: users.pins }).from(users).where(eq(users.id, actor.id)).for("update");
  if (!updated) notFound();
  const pins = updated.pins.includes(id) ? updated.pins.filter(x => x !== id) : [id, ...updated.pins].slice(0, 500);
  await tx.update(users).set({ pins }).where(eq(users.id, actor.id));
  return pins;
}
export async function saveOrder(tx: Tx, actorId: string, key: string, order: string[]) {
  await tx.update(users).set({ board: sql`jsonb_set(${users.board}, array[${key}]::text[], ${JSON.stringify(order)}::jsonb, true)` }).where(eq(users.id, actorId));
}
export async function dropTask(tx: Tx, actor: Actor, config: Settings, payload: { id: string; revision: number; mode: "people" | "status"; from: string; to: string; beforeId: string | null }) {
  const { id, mode, from, to, revision, beforeId } = payload;
  const task = await loadTask(actor, config, id, tx);
  if (task.archivedAt) deny();
  if (mode === "people" && to !== "all" && !task.assignees.includes(to)) {
    if (!permitted(actor, "assign")) deny();
    await ensureActive(tx, [to]);
    const assignees = from === "all" || !task.assignees.includes(from) ? [...task.assignees, to] : task.assignees.map(x => x === from ? to : x);
    if (assignees.length > 40) throw taskDataError();
    const row = await revise(tx, id, revision, {});
    await recordAssignments(tx, id, assignees);
    for (const userId of task.assignees.filter(id => !assignees.includes(id))) await stopTimers(tx, { taskId: id, userId });
    await notify(tx, config, "reassigned", [...task.assignees, ...assignees], task.title, taskHref(id), `reassigned:${id}:${row.revision}`, { skip: actor.id, task: { ...task, assignees }, allowDetached: true });
  } else if (mode === "status" && to !== "all" && to !== task.status) {
    await setProgress(tx, actor, config, id, revision, to as Status, task.progress);
  }
  const scope = and(taskScope(actor, config), isNull(tasks.deletedAt), isNull(tasks.archivedAt),
    to === "all" ? undefined : mode === "people" ? sql`exists (select 1 from ${assignments} where ${assignments.taskId} = ${tasks.id} and ${assignments.userId} = ${to})` : eq(tasks.status, to as Status));
  const available = (await tx.select({ id: tasks.id }).from(tasks).where(scope).orderBy(desc(tasks.createdAt), desc(tasks.id))).map(x => x.id);
  if (!available.includes(id)) return;
  const key = `${mode}:${to}`;
  const [fresh] = await tx.select({ board: users.board }).from(users).where(eq(users.id, actor.id)).for("update");
  const set = new Set(available); const existing = (fresh.board[key] ?? []).filter(x => set.has(x) && x !== id);
  const ordered = new Set(existing); const order = [...existing, ...available.filter(x => !ordered.has(x) && x !== id)];
  if (beforeId === id) return;
  const index = beforeId ? order.indexOf(beforeId) : -1; order.splice(index < 0 ? order.length : index, 0, id);
  await saveOrder(tx, actor.id, key, order);
}
export async function addComment(tx: Tx, actor: Actor, config: Settings, taskId: string, text: string) {
  const task = await loadTask(actor, config, taskId, tx);
  if (!permitted(actor, "comment") || task.archivedAt) deny();
  const [row] = await tx.insert(comments).values({ taskId, authorId: actor.id, text }).returning();
  const usernames = [...new Set([...text.matchAll(/(?:^|[^\p{L}\p{N}_-])@([\p{L}\p{N}_-]{3,40})(?![\p{L}\p{N}_-])/gu)].map(m => m[1].toLowerCase()))];
  const mentioned = usernames.length ? (await tx.select({ id: users.id }).from(users).where(inArray(users.username, usernames))).map(u => u.id) : [];
  const notified = await notify(tx, config, "mention", mentioned, task.title, taskHref(taskId), `mention:${row.id}`, { skip: actor.id, task });
  const recipients = [...task.assignees, ...task.subAssignees, ...(task.creatorId ? [task.creatorId] : [])].filter(uid => !notified.includes(uid));
  await notify(tx, config, "comment", recipients, task.title, taskHref(taskId), `comment:${row.id}`, { skip: actor.id, task });
  return row;
}
export async function changeSubtask(tx: Tx, actor: Actor, config: Settings, payload: { taskId: string; id?: string; title: string; description: string; assigneeId: string | null }) {
  const task = await loadTask(actor, config, payload.taskId, tx);
  if (!canEdit(actor, task) || task.archivedAt) deny();
  const [prev] = payload.id ? await tx.select().from(subtasks).where(and(eq(subtasks.id, payload.id), eq(subtasks.taskId, task.id))) : [];
  if (payload.id && !prev) notFound();
  if (payload.assigneeId) {
    if (!permitted(actor, "assign") && payload.assigneeId !== actor.id && payload.assigneeId !== prev?.assigneeId) deny();
    await ensureActive(tx, [payload.assigneeId], prev?.assigneeId ? [prev.assigneeId] : []);
  }
  const values = { title: payload.title, description: payload.description, assigneeId: payload.assigneeId };
  const [row] = payload.id ? await tx.update(subtasks).set(values).where(eq(subtasks.id, payload.id)).returning() : await tx.insert(subtasks).values({ taskId: task.id, ...values }).returning();
  if (!row) notFound();
  if (row.assigneeId && row.assigneeId !== prev?.assigneeId) await notify(tx, config, "subtask", [row.assigneeId], `${task.title} · ${row.title}`, taskHref(task.id), `subtask:${row.id}:${row.assigneeId}:${Date.now()}`, { skip: actor.id, task: { ...task, subAssignees: [...task.subAssignees, row.assigneeId] } });
}
export async function subState(tx: Tx, actor: Actor, config: Settings, taskId: string, id: string, done: boolean | null) {
  const task = await loadTask(actor, config, taskId, tx);
  const where = and(eq(subtasks.id, id), eq(subtasks.taskId, taskId));
  const [sub] = await tx.select().from(subtasks).where(where);
  if (!sub) notFound();
  if (task.archivedAt || (!canEdit(actor, task) && (done === null || sub.assigneeId !== actor.id || !permitted(actor, "updateAssigned")))) deny();
  if (done === null) await tx.delete(subtasks).where(where); else await tx.update(subtasks).set({ done }).where(where);
}
export async function stopTimers(tx: Db, filter: { taskId?: string; userId?: string; stale?: boolean }) {
  return tx.update(timeEntries).set({ seconds: sql`least(${capSeconds}, greatest(0, floor(extract(epoch from (now() - ${timeEntries.startedAt})))))::integer`, startedAt: null }).where(and(
    isNotNull(timeEntries.startedAt), filter.taskId ? eq(timeEntries.taskId, filter.taskId) : undefined, filter.userId ? eq(timeEntries.userId, filter.userId) : undefined,
    filter.stale ? sql`${timeEntries.startedAt} <= now() - (${capSeconds} * interval '1 second')` : undefined,
  )).returning({ id: timeEntries.id });
}
export async function timeAction(tx: Tx, actor: Actor, config: Settings, payload: { id?: string; taskId: string; mode: "start" | "stop" | "manual" | "edit" | "remove"; minutes?: number; seconds?: number }) {
  const { taskId, mode, id, minutes, seconds } = payload;
  const entrySeconds = seconds ?? (minutes ? minutes * 60 : undefined);
  const task = await loadTask(actor, config, taskId, tx);
  if (mode === "stop") {
    const result = await stopTimers(tx, { taskId, userId: actor.id });
    return { stopped: !!result.length };
  }
  if (task.archivedAt || !permitted(actor, "time") || (actor.role !== "admin" && !related(actor, task))) deny();
  if (mode === "start") {
    // Lock the user row to serialize timer starts across devices.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, actor.id)).for("update");
    const [running] = await tx.select().from(timeEntries).where(and(eq(timeEntries.userId, actor.id), isNotNull(timeEntries.startedAt))).limit(1);
    if (running) {
      if (running.taskId === taskId) return { running: true };
      throw new AppError(409, "لديك مؤقت يعمل على مهمة أخرى. أوقفه أولاً.", "A timer is running on another task. Stop it first.");
    }
    await tx.insert(timeEntries).values({ taskId, userId: actor.id, startedAt: new Date() });
  } else if (mode === "manual" && entrySeconds) await tx.insert(timeEntries).values({ taskId, userId: actor.id, seconds: entrySeconds });
  else if (id && (mode === "edit" || mode === "remove")) {
    const where = and(eq(timeEntries.id, id), eq(timeEntries.taskId, taskId), isNull(timeEntries.startedAt), actor.role === "admin" ? undefined : eq(timeEntries.userId, actor.id));
    const [row] = mode === "remove" ? await tx.delete(timeEntries).where(where).returning() : entrySeconds ? await tx.update(timeEntries).set({ seconds: entrySeconds }).where(where).returning() : [];
    if (!row) notFound();
  } else throw taskDataError();
  return { ok: true };
}
export async function subtasksFor(client: Db, taskId: string) { return client.select().from(subtasks).where(eq(subtasks.taskId, taskId)).orderBy(asc(subtasks.createdAt)); }
