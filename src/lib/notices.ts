import { sendNotification } from "web-push";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { notices, subscriptions, users } from "@/db/schema";
import type { Db } from "./auth";
import { getSettings } from "./auth";
import { loadTask } from "./data";
import { permitted, related, type NoticeKind, type Settings, type Task } from "./model";

export async function notify(client: Db, config: Settings, kind: NoticeKind, ids: string[], label: string, href: string, dedupe: string, options: { skip?: string; task?: Pick<Task, "creatorId" | "assignees" | "subAssignees">; allowDetached?: boolean } = {}) {
  const targets = Array.from(new Set(ids.filter(id => id !== options.skip)));
  if (!targets.length) return [];
  const active = await client.select().from(users).where(and(inArray(users.id, targets), eq(users.active, true), isNull(users.deletedAt)));
  const rows = active.flatMap(user => {
    if (!(user.prefs.notices?.[kind] ?? config.notices[kind] ?? true)) return [];
    const canSee = !options.task || user.role === "admin" || (permitted(user, "view") && (config.visibility === "all" || related(user, options.task)));
    if (!canSee && !options.allowDetached) return [];
    return [{ userId: user.id, kind, label: canSee ? label : "", href: canSee ? href : "", dedupe }];
  });
  if (rows.length) await client.insert(notices).values(rows).onConflictDoNothing();
  return rows.map(row => row.userId);
}
export function safePushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    const host = u.hostname;
    return u.protocol === "https:" && !u.port && !u.username && !u.password && !u.hash && (
      host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" || host === "web.push.apple.com" || host === "push.apple.com" ||
      host.endsWith(".notify.windows.com") || host.endsWith(".wns.windows.com") || host.endsWith(".push.apple.com"));
  } catch { return false; }
}
export async function flushPush() {
  const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (!subject || !publicKey || !privateKey) return 0;
  return db.transaction(async tx => {
    const pending = await tx.select().from(notices).where(and(isNull(notices.pushedAt), lt(notices.attempts, 5), sql`${notices.createdAt} > now() - interval '7 days'`))
      .orderBy(desc(notices.createdAt)).limit(24).for("update", { skipLocked: true });
    if (!pending.length) return 0;
    const config = await getSettings(tx);
    const who = [...new Set(pending.map(n => n.userId))];
    const people = await tx.select().from(users).where(and(inArray(users.id, who), eq(users.active, true)));
    const devices = await tx.select().from(subscriptions).where(inArray(subscriptions.userId, who));
    const results = await Promise.all(pending.map(async row => {
      const user = people.find(u => u.id === row.userId);
      const endpoints = devices.filter(d => d.userId === row.userId && safePushEndpoint(d.endpoint));
      let visible = Boolean(user && user.prefs.push && (user.prefs.notices?.[row.kind] ?? config.notices[row.kind] ?? true));
      if (visible && user && row.href.startsWith("task:")) { try { await loadTask(user, config, row.href.slice(5), tx); } catch { visible = false; } }
      if (!visible || !endpoints.length) { await tx.update(notices).set({ pushedAt: new Date() }).where(eq(notices.id, row.id)); return false; }
      const ar = (user!.prefs.lang ?? config.lang) === "ar";
      const result = await Promise.all(endpoints.map(async device => {
        try {
          await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify({
            title: config.orgName, body: ar ? "لديك إشعار جديد في مساحة العمل." : "You have a new workspace notification.", id: row.id,
            url: row.href ? `/?notification=${encodeURIComponent(row.href)}` : "/#notifications",
          }), { vapidDetails: { subject, publicKey, privateKey }, timeout: 3500, TTL: 3600 });
          return true;
        } catch (error) {
          const status = (error as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) { await tx.delete(subscriptions).where(eq(subscriptions.endpoint, device.endpoint)); return true; }
          return false;
        }
      }));
      if (result.every(Boolean)) await tx.update(notices).set({ pushedAt: new Date() }).where(eq(notices.id, row.id));
      else await tx.update(notices).set({ attempts: sql`${notices.attempts} + 1` }).where(eq(notices.id, row.id));
      return result.some(Boolean);
    }));
    return results.filter(Boolean).length;
  });
}
