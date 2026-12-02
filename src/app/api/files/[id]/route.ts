import { actorFromSession } from "@/lib/auth";
import { fileFor } from "@/lib/file-service";
import { respond } from "@/lib/http";
import { id } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const file = await fileFor(await actorFromSession(), id.parse((await ctx.params).id));
    const inline = file.mime.startsWith("image/") && !new URL(req.url).searchParams.has("download");
    const encoded = encodeURIComponent(file.name.toWellFormed()).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return new Response(new Uint8Array(file.content), { headers: {
      "Content-Type": file.mime, "Content-Length": String(file.size), "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "private, no-store",
    } });
  } catch (error) { return respond(error); }
}
