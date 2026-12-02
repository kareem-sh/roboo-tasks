import WorkspaceApp from "@/components/workspace";
import { isDemo } from "@/lib/auth";
import { getEntry } from "@/lib/entry";
import type { Entry } from "@/lib/model";

export const dynamic = "force-dynamic";
export default async function Home() {
  let initial: Entry;
  try { initial = await getEntry(); }
  catch (error) { console.error("Roboo initialization failed", error instanceof Error ? error.name : typeof error, (error as { cause?: { code?: string } }).cause?.code); initial = { workspace: null, initialized: false, demo: isDemo(), lang: "ar", issue: true }; }
  return <WorkspaceApp initial={initial}/>;
}
