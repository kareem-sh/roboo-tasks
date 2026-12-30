import { and, asc, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { assignments, comments, subtasks, tags, tasks, taskTags, timeEntries, types, users } from "@/db/schema";
import type { Actor, Db, Tx } from "./auth";
import { loadTask, taskScope } from "./data";
import { AppError, conflict, deny, notFound } from "./http";
import { canDelete, canEdit, canProgress, moveDay, permitted, related, type Settings, type Status, type TaskDraft } from "./model";
import { notify } from "./notices";

export const capSeconds = 12 * 3600;
export const taskHref = (id: string) => `task:${id}`;
export const taskDataError = () => new AppError(422, "تحقق من نوع المهمة والوسوم.", "Check the task type and tags.");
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
  if (rows.length !== check.length) throw new AppError(422, "اختر أعضاء نشطين فقط.", "Select active team members only.");
}
export async function checkLinks(client: Db, draft: Pick<TaskDraft, "typeId" | "tagIds">) {
  const [type, labels] = await Promise.all([
    client.select({ id: types.id }).from(types).where(eq(types.id, draft.typeId)),
    draft.tagIds.length ? client.select({ id: tags.id }).from(tags).where(inArray(tags.id, draft.tagIds)) : [],
  ]);
  if (!type.length || labels.length !== draft.tagIds.length) throw taskDataError();
}
const taskFields = (d: TaskDraft) => ({ title: d.title, typeId: d.typeId,
  status: d.status, priority: d.priority, startDate: d.startDate, dueDate: d.dueDate, extraDays: d.extraDays ?? [], progress: d.progress });
/** Flips the completion timestamp in step with the status, so the monthly archiver knows when it finished. */
const completedStamp = (prev: Status, next: Status) =>
  next === "completed" ? (prev === "completed" ? {} : { completedAt: new Date() }) : prev === "completed" ? { completedAt: null } : {};
/** The members a task is shared with. An empty list keeps the task private to its owner. */
export type Ownership = { assignees: string[] };
async function recordAssignments(tx: Tx, taskId: string, ids: string[]) {
  await tx.delete(assignments).where(and(eq(assignments.taskId, taskId), notInArray(assignments.userId, ids)));
  if (ids.length) await tx.insert(assignments).values(ids.map((userId, position) => ({ taskId, userId, position }))).onConflictDoUpdate({ target: [assignments.taskId, assignments.userId], set: { position: sql`excluded.position` } });
}
async function recordTags(tx: Tx, taskId: string, ids: string[]) {
  await tx.delete(taskTags).where(eq(taskTags.taskId, taskId));
  if (ids.length) await tx.insert(taskTags).values(ids.map(tagId => ({ taskId, tagId })));
}
async function createSubtasks(tx: Tx, config: Settings, task: { id: string; title: string; creatorId: string | null; assignees: string[]; subtasks: TaskDraft["subtasks"] }, skip?: string) {
  if (!task.subtasks.length) return;
  const rows = await tx.insert(subtasks).values(task.subtasks.map(s => ({ taskId: task.id, ...s }))).returning();
  for (const s of rows) if (s.assigneeId) await notify(tx, config, "subtask", [s.assigneeId], `${task.title} · ${s.title}`, taskHref(task.id), `subtask:${s.id}:${s.assigneeId}`, { skip, task: { ...task, subAssignees: [s.assigneeId] } });
}
/** Creates a task. It stays a personal draft (hidden from everyone else) until the owner assigns it to the team. */
export async function insertTask(tx: Tx, config: Settings, draft: TaskDraft, creatorId: string | null, owner: Ownership = { assignees: [] }) {
  // A task created without a start date is single-day: no start is recorded, so the calendar shows it on its due day only.
  const [task] = await tx.insert(tasks).values({ ...taskFields({ ...draft, startDate: draft.startDate }),
    creatorId, publishedAt: owner.assignees.length ? new Date() : null, ...completedStamp("new", draft.status) }).returning();
  const recipients = { ...task, assignees: owner.assignees };
  await recordAssignments(tx, task.id, owner.assignees);
  await recordTags(tx, task.id, draft.tagIds);
  await createSubtasks(tx, config, { ...recipients, subtasks: draft.subtasks }, creatorId ?? undefined);
  if (owner.assignees.length) await notify(tx, config, "assigned", owner.assignees, task.title, taskHref(task.id), `assigned:${task.id}`, { skip: creatorId ?? undefined, task: recipients });
  return task;
}
async function revise(tx: Tx, id: string, revision: number, update: Partial<typeof tasks.$inferInsert>) {
  const [row] = await tx.update(tasks).set({ ...update, updatedAt: new Date(), revision: sql`${tasks.revision} + 1` })
    .where(and(eq(tasks.id, id), eq(tasks.revision, revision))).returning();
  if (!row) conflict();
  return row;
}
function sameOrder(a: string[], b: string[]) { return a.length === b.length && a.every((x,i) => x === b[i]); }
/**
 * Saves a task. The owner can always edit the content of their own task;
 * sharing it with the team (choosing assignees) is the publish step and needs the assignment permission.
 */
export async function saveTask(tx: Tx, actor: Actor, config: Settings, id: string | undefined, revision: number | undefined, draft: TaskDraft, owner?: Ownership) {
  const prev = id ? await loadTask(actor, config, id, tx) : null;
  if (prev && !canEdit(actor, prev)) deny();
  if (prev && prev.revision !== revision) conflict();
  await ensureActive(tx, [...(owner ? owner.assignees : []), ...draft.subtasks.flatMap(s => s.assigneeId ? [s.assigneeId] : [])], prev?.assignees);
  await checkLinks(tx, draft);
  if (!prev) return insertTask(tx, config, draft, actor.id, owner);
  const changed = !!owner && !sameOrder(prev.assignees, owner.assignees);
  // Reshuffling an already-shared task is an assignment action; choosing who gets a new draft is not.
  if (changed && prev.publishedAt && !permitted(actor, "assign")) deny();
  const publishing = !!owner && !prev.publishedAt && owner.assignees.length > 0;
  const row = await revise(tx, prev.id, revision!, { ...taskFields(draft), ...(publishing ? { publishedAt: new Date() } : {}), ...completedStamp(prev.status, draft.status) });
  // When the overall progress is set from the editor, every member's personal figure follows it.
  if (draft.progress !== prev.progress) await tx.update(assignments).set({ progress: draft.progress }).where(eq(assignments.taskId, row.id));
  if (changed) {
    await recordAssignments(tx, row.id, owner!.assignees);
    for (const userId of prev.assignees.filter(id => !owner!.assignees.includes(id))) await stopTimers(tx, { taskId: row.id, userId });
  }
  await recordTags(tx, row.id, draft.tagIds);
  const task = { ...row, assignees: owner ? owner.assignees : prev.assignees };
  await createSubtasks(tx, config, { ...task, subtasks: draft.subtasks }, actor.id);
  if (publishing) await notify(tx, config, "assigned", owner!.assignees, row.title, taskHref(row.id), `assigned:${row.id}`, { skip: actor.id, task });
  else if (changed) await notify(tx, config, "reassigned", [...prev.assignees, ...owner!.assignees], row.title, taskHref(row.id), `reassigned:${row.id}:${row.revision}`, { skip: actor.id, task, allowDetached: true });
  if (prev.dueDate !== row.dueDate && task.assignees.length) await notify(tx, config, "deadline", task.assignees, row.title, taskHref(row.id), `deadline:${row.id}:${row.revision}`, { skip: actor.id, task });
  if (prev.status !== "completed" && row.status === "completed") await completion(tx, config, actor, { ...task, subAssignees: [...prev.subAssignees, ...draft.subtasks.flatMap(s => s.assigneeId ? [s.assigneeId] : [])] });
  return row;
}
/** Shares a personal draft with the chosen members so it shows up on their board. */
export async function publishTask(tx: Tx, actor: Actor, config: Settings, id: string, revision: number, owner: Ownership) {
  const task = await loadTask(actor, config, id, tx);
  if (task.deletedAt || !canEdit(actor, task)) deny();
  if (task.creatorId !== actor.id && !permitted(actor, "assign")) deny();
  if (task.publishedAt) throw new AppError(409, "هذه المهمة موزّعة بالفعل.", "This task is already shared with the team.");
  if (!owner.assignees.length) throw new AppError(422, "اختر مسؤولاً واحداً على الأقل.", "Choose at least one assignee.");
  await ensureActive(tx, owner.assignees);
  const row = await revise(tx, id, revision, { publishedAt: new Date() });
  await recordAssignments(tx, id, owner.assignees);
  const detail = { ...row, assignees: owner.assignees };
  await notify(tx, config, "assigned", owner.assignees, row.title, taskHref(id), `assigned:${id}`, { skip: actor.id, task: detail });
  return row;
}
/** Stops sharing a task: it becomes personal again and disappears from every other board. */
export async function unpublishTask(tx: Tx, actor: Actor, config: Settings, id: string, revision: number) {
  const task = await loadTask(actor, config, id, tx);
  if (!task.publishedAt) return;
  if (!canEdit(actor, task) || (task.creatorId !== actor.id && !permitted(actor, "assign"))) deny();
  await revise(tx, id, revision, { publishedAt: null });
  await recordAssignments(tx, id, []);
  await stopTimers(tx, { taskId: id });
  await notify(tx, config, "reassigned", task.assignees, task.title, taskHref(id), `unshared:${id}`, { skip: actor.id, task: { ...task, assignees: [] }, allowDetached: true });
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
  if (!canProgress(actor, task)) deny();
  // On a shared task every assignee keeps their own progress figure; the overall one is their average.
  const personal = !canEdit(actor, task) && task.assignees.includes(actor.id);
  if (personal) {
    await tx.update(assignments).set({ progress }).where(and(eq(assignments.taskId, id), eq(assignments.userId, actor.id)));
    const rows = await tx.select({ progress: assignments.progress }).from(assignments).where(eq(assignments.taskId, id));
    const values = rows.map(r => r.progress ?? task.progress);
    const overall = values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : progress;
    const row = await revise(tx, id, revision, { status, progress: overall, ...completedStamp(task.status, status) });
    if (task.status !== "completed" && status === "completed") await completion(tx, config, actor, { ...row, assignees: task.assignees, subAssignees: task.subAssignees });
    return;
  }
  const row = await revise(tx, id, revision, { status, progress, ...completedStamp(task.status, status) });
  // Only when the overall figure actually changes do the personal ones follow it; a bare status flip keeps them.
  if (progress !== task.progress) await tx.update(assignments).set({ progress }).where(eq(assignments.taskId, id));
  if (task.status !== "completed" && status === "completed") await completion(tx, config, actor, { ...row, assignees: task.assignees, subAssignees: task.subAssignees });
}
/** Moves a completed task into the archive (or back out of it) so it stays reachable without cluttering the board. */
export async function taskArchive(tx: Tx, actor: Actor, config: Settings, id: string, revision: number, archive: boolean) {
  const task = await loadTask(actor, config, id, tx, true);
  if (task.deletedAt || !canEdit(actor, task)) deny();
  if (archive) {
    if (task.archivedAt) return;
    if (task.status !== "completed") throw new AppError(422, "الأرشفة متاحة للمهام المنجزة فقط.", "Only completed tasks can be archived.");
    await revise(tx, id, revision, { archivedAt: new Date() });
    return;
  }
  if (task.archivedAt) await revise(tx, id, revision, { archivedAt: null });
}
export async function taskLifecycle(tx: Tx, actor: Actor, config: Settings, id: string, revision: number, operation: "trash" | "restore" | "purge", confirmed?: boolean) {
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
  } else {
    if (actor.role !== "admin" || !task.deletedAt) deny();
    await revise(tx, id, revision, { deletedAt: null });
  }
}
export async function togglePin(tx: Tx, actor: Actor, config: Settings, id: string) {
  const task = await loadTask(actor, config, id, tx);
  if (actor.role !== "admin" && !related(actor, task)) deny();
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
  if (mode === "people" && to !== "all" && !task.assignees.includes(to)) {
    // Dragging a personal draft onto a member column is a publish action by its owner.
    if (!task.publishedAt && canEdit(actor, task)) {
      await ensureActive(tx, [to]);
      await publishTask(tx, actor, config, id, revision, { assignees: [to] });
      return;
    }
    deny();
  } else if (mode === "status" && to !== "all" && to !== task.status) {
    await setProgress(tx, actor, config, id, revision, to as Status, task.progress);
  }
  const scope = and(taskScope(actor, config), isNull(tasks.deletedAt), isNull(tasks.archivedAt), isNotNull(tasks.publishedAt),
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
  // Whoever takes part in a task may discuss it; personal drafts stay with their creator.
  if (!related(actor, task) && actor.role !== "admin") deny();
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
  if (!canEdit(actor, task)) deny();
  const [prev] = payload.id ? await tx.select().from(subtasks).where(and(eq(subtasks.id, payload.id), eq(subtasks.taskId, task.id))) : [];
  if (payload.id && !prev) notFound();
  if (payload.assigneeId) {
    if (!task.publishedAt) throw new AppError(422, "وزّع المهمة على الفريق أولاً، ثم أضف مسؤولاً لمهمة فرعية.", "Share the task with the team before assigning a subtask.");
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
  // A subtask's own assignee may tick it off even when the parent task is not assigned to them.
  if (!canEdit(actor, task) && (done === null || sub.assigneeId !== actor.id || !permitted(actor, "updateAssigned"))) deny();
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
  if (!related(actor, task)) deny();
  const allowed = actor.role === "admin" || (task.assignees.includes(actor.id) && actor.permissions?.time === true) || (task.creatorId === actor.id && !task.publishedAt);
  if (!allowed) deny();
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
  } else throw new AppError(422, "تحقق من بيانات الوقت.", "Check the time data.");
  return { ok: true };
}
export async function subtasksFor(client: Db, taskId: string) { return client.select().from(subtasks).where(eq(subtasks.taskId, taskId)).orderBy(asc(subtasks.createdAt)); }
