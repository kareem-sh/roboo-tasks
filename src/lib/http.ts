import { timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";

export class AppError extends Error {
  constructor(public status: number, public ar: string, public en: string) { super(en); }
}
export function deny(): never { throw new AppError(403, "لا تملك صلاحية تنفيذ هذه العملية.", "You do not have permission to perform this action."); }
export function notFound(): never { throw new AppError(404, "لم يعد العنصر موجوداً أو متاحاً لك.", "This item no longer exists or is not visible to you."); }
export function conflict(): never { throw new AppError(409, "عدّل مستخدم آخر هذه المهمة. أغلق النموذج وأعد فتحه للحصول على أحدث نسخة.", "This task was changed elsewhere. Close and reopen the form for the latest version."); }
export function safeEqual(a: string, b: string) {
  if (Buffer.byteLength(a) !== Buffer.byteLength(b)) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
export function respond(error: unknown) {
  if (error instanceof AppError) return json({ error: error.ar, errorEn: error.en }, error.status);
  if (error instanceof ZodError) {
    const fields = error.issues.slice(0, 6).map(x => x.path.join(".")).filter(Boolean).join(", ");
    return json({ error: "تحقق من القيم والحقول المطلوبة.", errorEn: "Please check the required fields and entered values.", fields }, 422);
  }
  const code = (error as { code?: string; cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  if (code === "23505") return json({ error: "الاسم أو البيانات مستخدمة بالفعل.", errorEn: "That name or value is already in use." }, 409);
  if (code === "23503") return json({ error: "لا يمكن حذف العنصر لأنه مرتبط ببيانات أخرى.", errorEn: "This item cannot be deleted because it is still in use." }, 409);
  if (code === "40001") return json({ error: "تغيّرت البيانات أثناء العملية. حاول مرة أخرى.", errorEn: "Data changed during this action. Please retry." }, 409);
  // Do not log query parameters, passwords, push keys, or backup contents.
  console.error("Roboo request failed", error instanceof Error ? error.name : typeof error, code);
  return json({ error: "تعذّر تنفيذ الطلب. حاول مرة أخرى.", errorEn: "The request could not be completed. Please try again." }, 500);
}
export function sameOrigin(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") deny();
  const origin = req.headers.get("origin");
  if (!origin) return;
  const configured = process.env.APP_ORIGIN;
  if (configured) { if (origin !== new URL(configured).origin) deny(); return; }
  if (origin === new URL(req.url).origin) return;
  const host = req.headers.get("host");
  if (host && new URL(origin).host === host) return;
  // Allows the platform's HTTPS preview proxy only when the browser marks the request same-origin.
  if (process.env.ROBOO_DEMO === "true" && req.headers.get("sec-fetch-site") === "same-origin") return;
  deny();
}
export async function boundedBody(req: Request, limit: number) {
  const tooLarge = () => new AppError(413, "حجم البيانات أكبر من المسموح.", "The request exceeds the size limit.");
  if (Number(req.headers.get("content-length")) > limit) throw tooLarge();
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  try {
    while (true) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength; if (total > limit) { await reader.cancel(); throw tooLarge(); } chunks.push(value); }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, total);
}
export async function bodyJson(req: Request, limit = 3 * 1024 * 1024): Promise<unknown> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new AppError(415, "صيغة الطلب غير مدعومة.", "Expected JSON request data.");
  const body = await boundedBody(req, limit);
  try { return JSON.parse(body.toString("utf8")); } catch { throw new AppError(400, "بيانات الطلب غير صالحة.", "Invalid JSON request data."); }
}
