import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { assets, notices, users } from "@/db/schema";
import { adminOnly, profile, removeAccount, removeEvent, removeTaxon, saveAccount, saveEvent, saveSettings, saveTaxon, setCalendarPrefs, setPush } from "./admin-service";
import { importSchedules, moveSchedulePlace, removeScheduleAssignment, removeScheduleGroup, removeSchedulePlace, removeScheduleTrainer, resetSchedules, saveScheduleAssignment, saveScheduleGroup, saveSchedulePlace, saveScheduleTrainer } from "./schedule-service";
import { getSettings, type Actor } from "./auth";
import { loadTask } from "./data";
import { deny, notFound } from "./http";
import { importTasks } from "./import-service";
import { statuses } from "./model";
import { addComment, changeSubtask, dropTask, publishTask, saveOrder, saveTask, setProgress, subState, taskArchive, taskLifecycle, timeAction, togglePin, unpublishTask } from "./task-service";
import * as v from "./validation";

const key = z.object({ id: v.id });
const confirmed = key.extend({ confirmed: z.literal(true) });
const columns = z.enum(["title", "type", "people", "status", "priority", "start", "due", "time", "progress", "tags"]);
const owner = v.ownership;
export async function act(actor: Actor, action: string, input: unknown) {
  return db.transaction(async tx => {
    const config = await getSettings(tx);
    switch (action) {
      case "saveTask": {
        const a = z.object({ id: v.id.optional(), revision: v.version.optional(), draft: v.taskDraft, owner: owner.optional() }).parse(input);
        const row = await saveTask(tx, actor, config, a.id, a.revision, a.draft, a.owner);
        return { id: row.id, revision: row.revision, published: !!row.publishedAt };
      }
      case "publish": { const a = key.extend({ revision: v.version }).and(owner).parse(input); const row = await publishTask(tx, actor, config, a.id, a.revision, a); return { revision: row.revision }; }
      case "unpublish": { const a = key.extend({ revision: v.version }).parse(input); await unpublishTask(tx, actor, config, a.id, a.revision); break; }
      case "progress": { const a = key.extend({ revision: v.version, status: z.enum(statuses), progress: z.number().int().min(0).max(100) }).parse(input); await setProgress(tx, actor, config, a.id, a.revision, a.status, a.progress); break; }
      case "archive": { const a = key.extend({ revision: v.version, archive: z.boolean() }).parse(input); await taskArchive(tx, actor, config, a.id, a.revision, a.archive); break; }
      case "lifecycle": { const a = key.extend({ revision: v.version, operation: z.enum(["trash", "restore", "purge"]), confirmed: z.boolean().optional() }).parse(input); await taskLifecycle(tx, actor, config, a.id, a.revision, a.operation, a.confirmed); break; }
      case "follow": {
        const {id} = key.parse(input);
        await loadTask(actor, config, id, tx);
        const [row] = await tx.select({ board: users.board }).from(users).where(eq(users.id, actor.id)).for("update");
        if (!row) notFound();
        const old = row.board.following ?? [];
        await saveOrder(tx, actor.id, "following", old.includes(id) ? old.filter(x => x !== id) : [id, ...old].slice(0, 1000));
        break;
      }
      case "pin": { return { pins: await togglePin(tx, actor, config, key.parse(input).id) }; }
      case "drop": {
        const people = z.union([z.literal("all"), v.id]), states = z.enum(["all", ...statuses]);
        const shape = { id: v.id, revision: v.version, beforeId: v.id.nullable() };
        const a = z.discriminatedUnion("mode", [z.object({ ...shape, mode: z.literal("people"), from: people, to: people }), z.object({ ...shape, mode: z.literal("status"), from: states, to: states })]).parse(input);
        await dropTask(tx, actor, config, a); break;
      }
      case "tableOrder": { const a = z.array(columns).min(10).max(10).refine(o => new Set(o).size === o.length).parse(input); await saveOrder(tx, actor.id, "table", a); break; }
      case "comment": { const a = z.object({ taskId: v.id, text: v.text(6000, 1) }).parse(input); const c = await addComment(tx, actor, config, a.taskId, a.text); return { id: c.id }; }
      case "saveSubtask": await changeSubtask(tx, actor, config, v.subAction.parse(input)); break;
      case "subtaskState": { const a = key.extend({ taskId: v.id, done: z.boolean().nullable(), confirmed: z.boolean().optional() }).parse(input); if (a.done === null && !a.confirmed) deny(); await subState(tx, actor, config, a.taskId, a.id, a.done); break; }
      case "time": return timeAction(tx, actor, config, z.object({ id: v.id.optional(), taskId: v.id, mode: z.enum(["start", "stop", "manual", "edit", "remove"]), minutes: z.number().int().min(1).max(1440).optional(), seconds: z.number().int().min(1).max(365 * 86400).optional() }).parse(input));
      case "saveAccount": return saveAccount(tx, actor, v.accountDraft.parse(input));
      case "removeAccount": { const a = confirmed.parse(input); await removeAccount(tx, actor, a.id, a.confirmed); break; }
      case "profile": await profile(tx, actor, v.profileDraft.parse(input)); break;
      case "clearAvatar": {
        const a = z.object({ id: v.id.optional() }).parse(input); const target = a.id ?? actor.id; if (target !== actor.id) adminOnly(actor);
        const [row] = await tx.select({ avatar: users.avatar }).from(users).where(eq(users.id, target)).for("update");
        if (!row) notFound();
        await tx.update(users).set({ avatar: null }).where(eq(users.id, target));
        const asset = row.avatar?.match(/^\/api\/files\/([\da-f-]+)$/i)?.[1];
        if (asset) await tx.delete(assets).where(and(eq(assets.id, asset), eq(assets.kind, "avatar")));
        break;
      }
      case "settings": await saveSettings(tx, actor, v.settingsDraft.parse(input)); break;
      case "saveTaxon": { const a = z.object({ mode: z.enum(["type", "tag"]), draft: v.taxonDraft }).parse(input); await saveTaxon(tx, actor, a.mode, a.draft); break; }
      case "removeTaxon": { const a = confirmed.extend({ mode: z.enum(["type", "tag"]) }).parse(input); await removeTaxon(tx, actor, a.mode, a.id, a.confirmed); break; }
      case "saveEvent": return saveEvent(tx, actor, config, v.eventDraft.parse(input));
      case "removeEvent": { const a = confirmed.parse(input); await removeEvent(tx, actor, a.id, a.confirmed); break; }
      case "noticeRead": { const a = z.object({ id: v.id.optional() }).parse(input); await tx.update(notices).set({ readAt: new Date() }).where(and(eq(notices.userId, actor.id), a.id ? eq(notices.id, a.id) : isNull(notices.readAt))); break; }
      case "push": await setPush(tx, actor, v.pushDraft.nullable().parse(input)); break;
      case "importTasks": return importTasks(tx, actor, config, v.importDraft.parse(input));
      case "calendarPrefs": { const a = v.calendarPrefs.parse(input); await setCalendarPrefs(tx, actor, a); break; }
      case "saveScheduleGroup": return saveScheduleGroup(tx, actor, v.scheduleGroupDraft.parse(input));
      case "removeScheduleGroup": { const a = confirmed.parse(input); await removeScheduleGroup(tx, actor, a.id, a.confirmed); break; }
      case "saveSchedulePlace": return saveSchedulePlace(tx, actor, v.schedulePlaceDraft.parse(input));
      case "removeSchedulePlace": { const a = confirmed.parse(input); await removeSchedulePlace(tx, actor, a.id, a.confirmed); break; }
      case "moveSchedulePlace": { const a = key.extend({ direction: z.union([z.literal(-1), z.literal(1)]) }).parse(input); await moveSchedulePlace(tx, actor, a.id, a.direction); break; }
      case "saveScheduleTrainer": return saveScheduleTrainer(tx, actor, v.scheduleTrainerDraft.parse(input));
      case "removeScheduleTrainer": { const a = confirmed.parse(input); await removeScheduleTrainer(tx, actor, a.id, a.confirmed); break; }
      case "saveScheduleAssignment": return saveScheduleAssignment(tx, actor, v.scheduleAssignmentDraft.parse(input));
      case "removeScheduleAssignment": { const a = confirmed.parse(input); await removeScheduleAssignment(tx, actor, a.id, a.confirmed); break; }
      case "resetSchedules": { const a = z.object({ confirmed: z.literal(true) }).parse(input); await resetSchedules(tx, actor, a.confirmed); break; }
      case "importSchedules": return importSchedules(tx, actor, v.scheduleImportDraft.parse(input));
      default: notFound();
    }
    return { ok: true };
  });
}
