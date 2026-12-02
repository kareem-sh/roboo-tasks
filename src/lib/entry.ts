import { actorFromSession, demoOnLoad, getSettings, initialize, isDemo, openSession } from "./auth";
import { readWorkspace } from "./data";
import type { Entry } from "./model";

export async function getEntry(req?: Request): Promise<Entry> {
  const initialized = await initialize();
  const existing = initialized ? await actorFromSession() : undefined;
  const actor = existing ?? (initialized && isDemo() ? await demoOnLoad() : undefined);
  if (actor && !existing && req) await openSession(actor, req);
  if (actor) {
    const workspace = await readWorkspace(actor);
    return { workspace, initialized, demo: workspace.demo, lang: actor.prefs.lang ?? workspace.settings.lang, brand: workspace.settings };
  }
  const config = await getSettings();
  return { workspace: null, initialized, demo: isDemo() && !!config.demoSeed, lang: config.lang, brand: { orgName: config.orgName, logo: config.logo, accent: config.accent } };
}
