import { and, eq, isNull, sql } from "drizzle-orm";
import { events, notices, projects, series, sessions, settings, subscriptions, tags, templates, types, users, assets } from "@/db/schema";
import { hashPassword, type Actor, type Tx } from "./auth";
import { AppError, deny, notFound } from "./http";
import { memberPermissions, permitted, type Settings } from "./model";
import { notify, safePushEndpoint } from "./notices";
import { checkLinks, ensureActive, stopTimers } from "./task-service";
import * as v from "./validation";
import type { z } from "zod";

export function adminOnly(actor: Actor) { if (actor.role !== "admin") deny(); }
export async function saveAccount(tx: Tx, actor: Actor, payload: z.infer<typeof v.accountDraft>) {
  adminOnly(actor);
  const { id, password, permissions, ...user } = payload;
  const values = { ...user, permissions: { ...memberPermissions, ...permissions } };
  if (!id) {
    if (!password) throw new AppError(422, "أدخل كلمة مرور من 12 محرفاً على الأقل.", "Enter a password of at least 12 characters.");
    const [row] = await tx.insert(users).values({ ...values, password: await hashPassword(password) }).returning({ id: users.id });
    return row;
  }
  const [old] = await tx.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt))).for("update");
  if (!old) notFound();
  if ((old.primary || actor.id === id) && (user.role !== "admin" || !user.active)) throw new AppError(422,
    "لا يمكن خفض صلاحية حساب أساسي أو تعطيله، ولا يمكنك تعطيل حسابك.", "A primary admin cannot be demoted or disabled, and you cannot disable yourself.");
  await tx.update(users).set({ ...values, ...(password ? { password: await hashPassword(password) } : {}) }).where(eq(users.id, id));
  if (password || !user.active || user.role !== old.role || user.username !== old.username) await tx.delete(sessions).where(eq(sessions.userId, id));
  if (!user.active || password) await tx.delete(subscriptions).where(eq(subscriptions.userId, id));
  if (!user.active) await stopTimers(tx, { userId: id });
  return { id };
}
export async function removeAccount(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed || actor.id === id) deny();
  const [old] = await tx.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt))).for("update");
  if (!old) notFound();
  if (old.primary) throw new AppError(422, "لا يمكن حذف حسابَي الإدارة الأساسيين.", "The two primary admin accounts cannot be deleted.");
  await tx.update(users).set({ active: false, deletedAt: new Date(), username: `deleted-${id}`, password: "", bio: "", avatar: null }).where(eq(users.id, id));
  await tx.delete(notices).where(eq(notices.userId, id));
  await tx.delete(sessions).where(eq(sessions.userId, id));
  await tx.delete(subscriptions).where(eq(subscriptions.userId, id));
  await tx.delete(assets).where(and(eq(assets.uploaderId, id), eq(assets.kind, "avatar")));
  await stopTimers(tx, { userId: id });
}
export async function profile(tx: Tx, actor: Actor, payload: z.infer<typeof v.profileDraft>) {
  await tx.update(users).set(payload).where(eq(users.id, actor.id));
  if (!payload.prefs.push) await tx.delete(subscriptions).where(eq(subscriptions.userId, actor.id));
}
export async function saveSettings(tx: Tx, actor: Actor, payload: z.infer<typeof v.settingsDraft>) {
  adminOnly(actor); await tx.update(settings).set({ data: sql`${settings.data} || ${JSON.stringify(payload)}::jsonb` }).where(eq(settings.id, 1));
}
export async function saveTaxon(tx: Tx, actor: Actor, mode: "type" | "tag", payload: z.infer<typeof v.taxonDraft>) {
  adminOnly(actor); const table = mode === "type" ? types : tags; const { id, ...values } = payload;
  if (id) { const [row] = await tx.update(table).set(values).where(eq(table.id, id)).returning(); if (!row) notFound(); }
  else await tx.insert(table).values(values);
}
export async function removeTaxon(tx: Tx, actor: Actor, mode: "type" | "tag", id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  if (mode === "type") {
    const [rule] = await tx.select({ id: series.id }).from(series).where(sql`${series.draft}->>'typeId' = ${id}`).limit(1);
    if (rule) throw new AppError(409, "هذا النوع مستخدم في جدول تكرار.", "This type is used by a recurring schedule.");
    await tx.delete(types).where(eq(types.id, id));
  } else {
    await tx.delete(tags).where(eq(tags.id, id));
    await tx.update(templates).set({ tagIds: sql`${templates.tagIds} - ${id}::text` }).where(sql`${templates.tagIds} ? ${id}`);
    await tx.update(series).set({ draft: sql`jsonb_set(${series.draft}, '{tagIds}', (${series.draft}->'tagIds') - ${id}::text)` }).where(sql`(${series.draft}->'tagIds') ? ${id}`);
  }
}
export async function saveProject(tx: Tx, actor: Actor, payload: z.infer<typeof v.projectDraft>) {
  if (!permitted(actor, "projects")) deny(); const { id, ...values } = payload;
  const [row] = id ? await tx.update(projects).set(values).where(eq(projects.id, id)).returning({ id: projects.id }) : await tx.insert(projects).values({ ...values, creatorId: actor.id }).returning({ id: projects.id });
  if (!row) notFound(); return row;
}
export async function saveEvent(tx: Tx, actor: Actor, config: Settings, payload: z.infer<typeof v.eventDraft>) {
  if (!permitted(actor, "events")) deny(); const { id, ...values } = payload;
  const [old] = id ? await tx.select().from(events).where(eq(events.id, id)).for("update") : [];
  if (id && !old) notFound();
  if (old && old.creatorId !== actor.id && actor.role !== "admin") deny();
  await ensureActive(tx, values.participants, old?.participants);
  const [row] = id ? await tx.update(events).set(values).where(eq(events.id, id)).returning() : await tx.insert(events).values({ ...values, creatorId: actor.id }).returning();
  await notify(tx, config, "event", row.participants.filter(x => !old?.participants.includes(x)), row.title, `event:${row.id}`, `event:${row.id}:${Date.now()}`, { skip: actor.id });
  return { id: row.id };
}
export async function removeEvent(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  if (!confirmed || !permitted(actor, "events")) deny();
  const [row] = await tx.delete(events).where(and(eq(events.id, id), actor.role === "admin" ? undefined : eq(events.creatorId, actor.id))).returning({ id: events.id });
  if (!row) notFound();
  await tx.delete(notices).where(eq(notices.href, `event:${row.id}`));
}
export async function saveTemplate(tx: Tx, actor: Actor, payload: z.infer<typeof v.templateDraft>) {
  adminOnly(actor); const { id, ...values } = payload;
  await checkLinks(tx, { ...values, projectId: null });
  await ensureActive(tx, payload.subtasks.flatMap(s => s.assigneeId ? [s.assigneeId] : []));
  if (id) { const [row] = await tx.update(templates).set(values).where(eq(templates.id, id)).returning(); if (!row) notFound(); }
  else await tx.insert(templates).values(values);
}
export async function setPush(tx: Tx, actor: Actor, data: z.infer<typeof v.pushDraft> | null) {
  if (data) {
    if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT || !safePushEndpoint(data.endpoint)) throw new AppError(422, "تعذّر الاشتراك في إشعارات هذا المتصفح.", "This push subscription could not be registered.");
    const devices = await tx.select({ endpoint: subscriptions.endpoint }).from(subscriptions).where(eq(subscriptions.userId, actor.id));
    if (devices.length >= 8 && !devices.some(x => x.endpoint === data.endpoint)) throw new AppError(422, "بلغت الحد الأقصى للأجهزة المشتركة. أوقف الإشعارات ثم أعد تفعيلها.", "Device limit reached. Disable notifications and re-enable them.");
    const values = { endpoint: data.endpoint, userId: actor.id, ...data.keys };
    await tx.insert(subscriptions).values(values).onConflictDoUpdate({ target: subscriptions.endpoint, set: values });
  } else await tx.delete(subscriptions).where(eq(subscriptions.userId, actor.id));
  await tx.update(users).set({ prefs: sql`jsonb_set(${users.prefs}, '{push}', ${JSON.stringify(!!data)}::jsonb)` }).where(eq(users.id, actor.id));
}
