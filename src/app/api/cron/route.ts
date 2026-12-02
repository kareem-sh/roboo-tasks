import { deny, json, respond, safeEqual } from "@/lib/http";
import { maintain } from "@/lib/maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const key = process.env.CRON_SECRET;
    if (!key || key.length < 24 || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${key}`)) deny();
    return json(await maintain());
  } catch (error) { return respond(error); }
}
