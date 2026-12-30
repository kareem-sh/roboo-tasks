import { after } from "next/server";
import { z } from "zod";
import { demoActor, initialize, isDemo, logout, openSession, requestPasswordReset, requireActor, resetPassword, signIn } from "@/lib/auth";
import { readDetail, readWorkspace } from "@/lib/data";
import { getEntry } from "@/lib/entry";
import { AppError, bodyJson, deny, json, respond, sameOrigin } from "@/lib/http";
import { flushPush } from "@/lib/notices";
import { id, text } from "@/lib/validation";
import { act } from "@/lib/workspace-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const task = new URL(req.url).searchParams.get("task");
    if (task) return json(await readDetail(await requireActor(), id.parse(task)));
    return json(await getEntry(req));
  } catch (error) { return respond(error); }
}
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { action, input } = z.object({ action: text(32, 1), input: z.unknown().optional() }).parse(await bodyJson(req));
    if (action === "logout") { const a = z.object({ endpoint: text(2048).optional() }).parse(input ?? {}); await logout(req, a.endpoint); return json({ ok: true }); }
    if (action === "login" || action === "demoLogin") {
      if (!(await initialize())) throw new AppError(503, "لم تُهيّأ حسابات الإدارة بعد.", "The primary admin accounts have not been configured.");
      if (action === "demoLogin") {
        if (!isDemo()) deny();
        const role = z.enum(["admin", "member"]).parse(input);
        const user = await demoActor(role);
        if (!user) deny();
        await openSession(user, req);
        return json(await readWorkspace(user));
      }
      const a = z.object({ username: text(80, 1), password: z.string().min(1).max(200) }).parse(input);
      return json(await readWorkspace(await signIn(a.username, a.password, req)));
    }
    if (action === "forgotPassword") { const a = z.object({ email: z.email().max(160) }).parse(input); await requestPasswordReset(a.email, req); return json({ ok: true }); }
    if (action === "resetPassword") { const a = z.object({ token: text(128, 1), password: z.string().min(8).max(200) }).parse(input); await resetPassword(a.token, a.password); return json({ ok: true }); }
    const result = await act(await requireActor(), action, input);
    if (["saveTask", "saveEvent", "progress", "drop", "comment", "saveSubtask", "importTasks"].includes(action) && process.env.VAPID_PRIVATE_KEY) after(async () => { try { await flushPush(); } catch { console.error("Roboo push delivery failed"); } });
    return json(result);
  } catch (error) { return respond(error); }
}
