import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, settings, users } from "@/db/schema";
import { adminOnly } from "./admin-service";
import { setScheduleLogo } from "./schedule-service";
import { getSettings, type Actor } from "./auth";
import { loadTask } from "./data";
import { AppError, deny, notFound } from "./http";
import { permitted, related } from "./model";
import { addComment } from "./task-service";

export const maxFile = 8 * 1024 * 1024;
export const maxMultipart = (8 * 5 + 1) * 1024 * 1024;
export const acceptedFiles = ".png,.jpg,.jpeg,.gif,.webp,.pdf,.zip,.xlsx,.docx,.pptx,.txt,.csv";
export function fileType(name: string, bytes: Buffer) {
  const ext = name.split(".").at(-1)?.toLowerCase();
  const hex = bytes.subarray(0, 12).toString("hex"); const utf = bytes.subarray(0, 16).toString("ascii");
  if (ext === "png" && hex.startsWith("89504e470d0a1a0a")) return "image/png";
  if ((ext === "jpg" || ext === "jpeg") && hex.startsWith("ffd8ff")) return "image/jpeg";
  if (ext === "gif" && /^GIF8[79]a/.test(utf)) return "image/gif";
  if (ext === "webp" && utf.startsWith("RIFF") && utf.slice(8, 12) === "WEBP") return "image/webp";
  if (ext === "pdf" && utf.startsWith("%PDF-")) return "application/pdf";
  if (hex.startsWith("504b0304") || hex.startsWith("504b0506")) {
    if (ext === "zip") return "application/zip";
    if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (ext === "pptx") return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  if ((ext === "txt" || ext === "csv") && !bytes.includes(0)) { try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return ext === "csv" ? "text/csv" : "text/plain"; } catch { /* Not text. */ } }
  return null;
}
export async function prepareFiles(files: File[], images = false) {
  if (!files.length || files.length > (images ? 1 : 5)) throw new AppError(422, "اختر من ملف واحد إلى خمسة ملفات.", "Select between one and five files.");
  return Promise.all(files.map(async file => {
    if (!file.size || file.size > (images ? 2 * 1024 * 1024 : maxFile)) throw new AppError(413, images ? "حجم الصورة يجب ألا يتجاوز 2 ميغابايت." : "حجم الملف يجب ألا يتجاوز 8 ميغابايت.", images ? "Images must be no larger than 2 MB." : "Files must be no larger than 8 MB.");
    const content = Buffer.from(await file.arrayBuffer());
    const name = (file.name.split(/[/\\]/).at(-1) ?? "file").replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, "").trim().slice(-180);
    const mime = fileType(name, content);
    if (!mime || (images && !mime.startsWith("image/"))) throw new AppError(415, "نوع الملف غير مدعوم أو لا يطابق محتواه.", "The file type is unsupported or does not match its contents.");
    return { name, mime, size: content.length, content };
  }));
}
type FileRow = Awaited<ReturnType<typeof prepareFiles>>[number];
export async function attach(actor: Actor, taskId: string, files: FileRow[], comment?: string) {
  return db.transaction(async tx => {
    const config = await getSettings(tx); const task = await loadTask(actor, config, taskId, tx);
    if (task.deletedAt || (!related(actor, task) && !permitted(actor, "comment"))) deny();
    const row = comment === undefined ? null : await addComment(tx, actor, config, task.id, comment);
    await tx.insert(assets).values(files.map(file => ({ ...file, kind: "task" as const, taskId, commentId: row?.id, uploaderId: actor.id })));
    return { ok: true };
  });
}
/** Uploads a place logo: stored as a shared logo asset and linked from the schedule place. */
export async function setScheduleImage(actor: Actor, file: FileRow, placeId: string) {
  adminOnly(actor);
  return db.transaction(async tx => {
    const [created] = await tx.insert(assets).values({ ...file, kind: "logo" as const, uploaderId: actor.id }).returning({ id: assets.id });
    const url = `/api/files/${created.id}`;
    await setScheduleLogo(tx, actor, placeId, url);
    return { url };
  });
}
export async function setImage(actor: Actor, scope: "avatar" | "logo", file: FileRow, targetId?: string) {
  return db.transaction(async tx => {
    const owner = targetId ?? actor.id;
    if (scope === "logo" || owner !== actor.id) adminOnly(actor);
    let previous: string | null;
    if (scope === "logo") {
      const [config] = await tx.select().from(settings).where(eq(settings.id, 1)).for("update"); previous = config.data.logo;
    } else {
      const [account] = await tx.select({ avatar: users.avatar }).from(users).where(and(eq(users.id, owner), isNull(users.deletedAt))).for("update");
      if (!account) notFound(); previous = account.avatar;
    }
    const [created] = await tx.insert(assets).values({ ...file, kind: scope, uploaderId: owner }).returning({ id: assets.id });
    const url = `/api/files/${created.id}`;
    if (scope === "logo") await tx.update(settings).set({ data: sql`jsonb_set(${settings.data}, '{logo}', ${JSON.stringify(url)}::jsonb)` }).where(eq(settings.id, 1));
    else await tx.update(users).set({ avatar: url }).where(eq(users.id, owner));
    const old = previous?.match(/^\/api\/files\/([\da-f-]+)$/i)?.[1];
    if (old) await tx.delete(assets).where(and(eq(assets.id, old), eq(assets.kind, scope)));
    return { url };
  });
}
export async function fileFor(actor: Actor | undefined, id: string) {
  const [meta] = await db.select({ kind: assets.kind, taskId: assets.taskId }).from(assets).where(eq(assets.id, id));
  if (!meta || (!actor && meta.kind !== "logo")) notFound();
  if (meta.kind === "task") {
    if (!meta.taskId || !actor) notFound();
    await loadTask(actor, await getSettings(), meta.taskId, db, true);
  }
  const [file] = await db.select().from(assets).where(eq(assets.id, id));
  if (!file) notFound();
  return file;
}
