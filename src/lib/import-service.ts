import { and, eq, isNull } from "drizzle-orm";
import { projects, tags, types, users } from "@/db/schema";
import { adminOnly } from "./admin-service";
import type { Actor, Tx } from "./auth";
import { AppError } from "./http";
import { priorities, priorityLabels, statusLabels, statuses, type Settings, type TaskDraft } from "./model";
import { insertTask } from "./task-service";
import { importDraft, taskDraft } from "./validation";
import type { z } from "zod";

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();
const split = (s: string | undefined) => [...new Set((s ?? "").split(/[,،;\n]/).map(normalize).filter(Boolean))];
export async function importTasks(tx: Tx, actor: Actor, config: Settings, input: z.infer<typeof importDraft>) {
  adminOnly(actor);
  const [people, taxonomy, labels, squads] = await Promise.all([
    tx.select({ id: users.id, name: users.name, username: users.username }).from(users).where(and(eq(users.active, true), isNull(users.deletedAt))),
    tx.select().from(types), tx.select().from(tags), tx.select().from(projects),
  ]);
  function lookup(list: { id: string; name: string; nameEn?: string; username?: string }[], value: string) {
    const q = normalize(value); if (!q) return undefined;
    const byUsername = list.find(x => normalize(x.username ?? "") === q);
    if (byUsername) return byUsername.id;
    const found = list.filter(x => normalize(x.name) === q || normalize(x.nameEn ?? "") === q);
    return found.length === 1 ? found[0].id : undefined;
  }
  const drafts: TaskDraft[] = [];
  const issues: { index: number; fields: string[] }[] = [];
  input.rows.forEach((row, index) => {
    const assignees = split(row.assignees).map(a => lookup(people, a));
    const labelIds = split(row.tags).map(a => lookup(labels, a));
    const type = lookup(taxonomy, row.type ?? ""); const project = lookup(squads, row.project ?? "");
    const status = row.status?.trim() ? statuses.find(s => [s, ...statusLabels[s]].some(l => normalize(l) === normalize(row.status!))) : "new";
    const priority = row.priority?.trim() ? priorities.find(p => [p, ...priorityLabels[p]].some(l => normalize(l) === normalize(row.priority!))) : "medium";
    const errors = new Set<string>();
    if (!assignees.length || assignees.some(x => !x)) errors.add("assignees");
    if (labelIds.some(x => !x)) errors.add("tags");
    if (!type) errors.add("type"); if (row.project?.trim() && !project) errors.add("project");
    const parsed = taskDraft.safeParse({ title: row.title ?? "", description: row.description ?? "", notes: "", typeId: type,
      assignees: [...new Set(assignees.filter(Boolean))], responsibility: "primary", status, priority,
      startDate: row.startDate?.trim() || null, dueDate: row.dueDate?.trim(), progress: Number(row.progress?.replace(/%$/, "") || 0), projectId: project ?? null,
      tagIds: [...new Set(labelIds.filter(Boolean))], recurrence: "none", subtasks: [],
    });
    if (!parsed.success) parsed.error.issues.forEach(issue => errors.add(String(issue.path[0] || "title").replace(/^typeId$/, "type").replace(/^tagIds$/, "tags")));
    if (errors.size) issues.push({ index, fields: [...errors] });
    else if (parsed.success) drafts.push(parsed.data);
  });
  if (input.dryRun) return { valid: drafts.length, issues, imported: 0 };
  if (!drafts.length) throw new AppError(422, "لا توجد صفوف صالحة للاستيراد.", "No valid rows to import.");
  for (const draft of drafts) await insertTask(tx, config, draft, actor.id);
  return { valid: drafts.length, imported: drafts.length, issues };
}
