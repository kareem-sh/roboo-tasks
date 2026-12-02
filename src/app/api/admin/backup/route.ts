import { adminOnly } from "@/lib/admin-service";
import { logout, requireActor } from "@/lib/auth";
import { backupLimit, exportBackup, restoreBackup } from "@/lib/backup";
import { boundedBody, deny, json, respond, sameOrigin } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    sameOrigin(req);
    adminOnly(await requireActor());
    const payload = await exportBackup(); const day = new Date().toISOString().slice(0, 10);
    return new Response(payload, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="roboo-backup-${day}.json"`, "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return respond(error); }
}
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    adminOnly(await requireActor());
    if (req.headers.get("x-roboo-confirm") !== "restore") deny();
    const result = await restoreBackup((await boundedBody(req, backupLimit())).toString("utf8"));
    await logout(req);
    return json(result);
  } catch (error) { return respond(error); }
}
