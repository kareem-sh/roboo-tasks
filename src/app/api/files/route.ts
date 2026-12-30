import { after } from "next/server";
import { z } from "zod";
import { requireActor } from "@/lib/auth";
import { attach, maxMultipart, prepareFiles, setImage, setScheduleImage } from "@/lib/file-service";
import { AppError, boundedBody, json, respond, sameOrigin } from "@/lib/http";
import { flushPush } from "@/lib/notices";
import { id, text } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    sameOrigin(req); const actor = await requireActor(); const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.startsWith("multipart/form-data;")) throw new AppError(415, "صيغة رفع الملف غير مدعومة.", "Expected a multipart upload.");
    const body = await boundedBody(req, maxMultipart);
    let form: FormData;
    try { form = await new Response(new Uint8Array(body), { headers: { "content-type": contentType } }).formData(); }
    catch { throw new AppError(400, "تعذّر قراءة الملفات المرفوعة.", "Could not read the uploaded files."); }
    const scope = z.enum(["task", "comment", "avatar", "logo", "schedule"]).parse(form.get("scope"));
    const files = form.getAll("files").filter((x): x is File => x instanceof File);
    const prepared = await prepareFiles(files, scope === "avatar" || scope === "logo" || scope === "schedule");
    if (scope === "schedule") return json(await setScheduleImage(actor, prepared[0], id.parse(form.get("placeId"))));
    if (scope === "avatar" || scope === "logo") return json(await setImage(actor, scope, prepared[0], id.optional().parse(form.get("userId") ?? undefined)));
    const result = await attach(actor, id.parse(form.get("taskId")), prepared, scope === "comment" ? text(6000).parse(form.get("text") ?? "") : undefined);
    if (scope === "comment" && process.env.VAPID_PRIVATE_KEY) after(async () => { try { await flushPush(); } catch { console.error("Roboo push delivery failed"); } });
    return json(result);
  } catch (error) { return respond(error); }
}
