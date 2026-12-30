import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { assets, scheduleAssignments, scheduleGroups, schedulePlaces, scheduleTrainers } from "@/db/schema";
import type { Actor, Db, Tx } from "./auth";
import { adminOnly } from "./admin-service";
import { AppError, deny, notFound } from "./http";
import type { z } from "zod";
import type * as v from "./validation";

type Client = Db | Tx;
const DAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const;
type SeedAssignment = { days: number[]; classes: string; curriculum?: string; trainers: string[] };
type SeedPlace = { name: string; assignments: SeedAssignment[] };
/** The starter trainer-distribution data supplied by the school schedule spec. */
export const seedScheduleData: { groups: { name: string; days: number[]; places: SeedPlace[] }[] } = {
  groups: [
    {
      name: "المدارس", days: [DAY.sun, DAY.mon, DAY.tue, DAY.wed, DAY.thu],
      places: [
        { name: "مدرسة القرية الصغيرة", assignments: [
          { days: [DAY.sun, DAY.mon, DAY.tue], classes: "4-5", trainers: ["خليل شبانه"] },
          { days: [DAY.wed, DAY.thu], classes: "6 + شعبة خامس", trainers: ["لين نجيب"] },
          { days: [DAY.mon, DAY.tue, DAY.wed, DAY.thu], classes: "7-8", trainers: ["سعاد روماني", "طارق الخطيب"] },
        ]},
        { name: "مدرسة الصداقة", assignments: [
          { days: [DAY.mon], classes: "KG، 1-2-3", trainers: ["بتول سلاخ", "أحمد المنسي"] },
          { days: [DAY.tue], classes: "4-5-6", trainers: ["حسين الصوص", "أحمد المنسي"] },
        ]},
        { name: "مدرسة المعرفة", assignments: [
          { days: [DAY.sun], classes: "1-2-3", trainers: ["عمار النوري", "هبة سريول"] },
          { days: [DAY.thu], classes: "4-5-6", trainers: ["هبة سريول", "نور الزهراء الراعي"] },
        ]},
        { name: "أمل المستقبل", assignments: [
          { days: [DAY.sun], classes: "10-11", trainers: ["راما يوسف", "علي الهادي نظام"] },
          { days: [DAY.mon, DAY.wed], classes: "5-6-7-8", trainers: ["هبة سريول", "مرهف عاجي"] },
          { days: [DAY.mon, DAY.tue, DAY.wed, DAY.thu], classes: "1-2-3-4", trainers: ["محمد علي الويس", "عمار النوري"] },
        ]},
        { name: "الطموح", assignments: [
          { days: [DAY.sun], classes: "6-7-8", trainers: ["محمد علي الويس"] },
          { days: [DAY.wed], classes: "5", trainers: ["ماسة زلزلة"] },
          { days: [DAY.tue], classes: "1-2", trainers: ["علي حرب"] },
          { days: [DAY.thu], classes: "3-4", trainers: ["علي حرب"] },
        ]},
        { name: "الهاشمية", assignments: [
          { days: [DAY.sun], classes: "2-3-4-10-11", trainers: ["طه الصوص", "بتول عباس", "علي حرب"] },
          { days: [DAY.tue], classes: "2-5-6-7-8", trainers: ["طه الصوص", "ماسة زلزلة"] },
          { days: [DAY.wed], classes: "5-6-7", trainers: ["حسين الصوص"] },
        ]},
        { name: "الفارابي", assignments: [
          { days: [DAY.sun, DAY.mon, DAY.thu], classes: "1-2-3-4", trainers: ["ماسة زلزلة", "مريم عبد الفتاح"] },
          { days: [DAY.sun], classes: "5-6-7-8", trainers: ["أحمد المنسي", "مؤمنة الشيخ كويدر"] },
          { days: [DAY.wed, DAY.thu], classes: "5-6-7-8", trainers: ["بتول سلاخ", "مؤمنة الشيخ كويدر"] },
          { days: [DAY.wed, DAY.thu], classes: "10-11", trainers: ["أحمد المنسي", "بيان الراجح"] },
        ]},
      ],
    },
    // Centres use Friday–Saturday; their places are added by the admin (or imported).
    { name: "المراكز", days: [DAY.sun, DAY.mon, DAY.tue, DAY.wed, DAY.thu, DAY.fri, DAY.sat], places: [] },
  ],
};

async function trainerId(client: Client, name: string, cache: Map<string, string>) {
  const clean = name.trim();
  const hit = cache.get(clean);
  if (hit) return hit;
  const [found] = await client.select({ id: scheduleTrainers.id }).from(scheduleTrainers).where(eq(scheduleTrainers.name, clean));
  const id = found?.id ?? (await client.insert(scheduleTrainers).values({ name: clean }).onConflictDoNothing().returning({ id: scheduleTrainers.id }))[0]?.id
    ?? (await client.select({ id: scheduleTrainers.id }).from(scheduleTrainers).where(eq(scheduleTrainers.name, clean)))[0].id;
  cache.set(clean, id);
  return id;
}
/** Inserts the starter tabs, places, trainers and assignments when no tab exists yet. */
export async function seedSchedules(client: Client) {
  const [existing] = await client.select({ id: scheduleGroups.id }).from(scheduleGroups).limit(1);
  if (existing) return false;
  const cache = new Map<string, string>();
  for (let gi = 0; gi < seedScheduleData.groups.length; gi++) {
    const group = seedScheduleData.groups[gi];
    const [row] = await client.insert(scheduleGroups).values({ name: group.name, days: group.days, sort: gi }).onConflictDoNothing().returning({ id: scheduleGroups.id });
    if (!row) continue;
    for (let pi = 0; pi < group.places.length; pi++) {
      const place = group.places[pi];
      const [prow] = await client.insert(schedulePlaces).values({ groupId: row.id, name: place.name, sort: pi }).onConflictDoNothing().returning({ id: schedulePlaces.id });
      if (!prow) continue;
      let sort = 0;
      for (const a of place.assignments) {
        const trainerIds = await Promise.all(a.trainers.map(n => trainerId(client, n, cache)));
        for (const day of a.days) await client.insert(scheduleAssignments).values({ placeId: prow.id, day, classes: a.classes, curriculum: a.curriculum ?? "", trainerIds, sort: sort++ });
      }
    }
  }
  return true;
}
export async function readSchedules(dbClient: Client) {
  await seedSchedules(dbClient);
  const [groups, places, trainers, assignments] = await Promise.all([
    dbClient.select().from(scheduleGroups).orderBy(asc(scheduleGroups.sort), asc(scheduleGroups.name)),
    dbClient.select().from(schedulePlaces).orderBy(asc(schedulePlaces.sort), asc(schedulePlaces.name)),
    dbClient.select().from(scheduleTrainers).orderBy(asc(scheduleTrainers.name)),
    dbClient.select().from(scheduleAssignments).orderBy(asc(scheduleAssignments.sort), asc(scheduleAssignments.createdAt)),
  ]);
  return {
    groups: groups.map(({ id, name, days, sort }) => ({ id, name, days, sort })),
    places: places.map(({ id, groupId, name, logo, sort }) => ({ id, groupId, name, logo, sort })),
    trainers: trainers.map(({ id, name }) => ({ id, name })),
    assignments: assignments.map(({ id, placeId, day, classes, curriculum, trainerIds, sort }) => ({ id, placeId, day, classes, curriculum, trainerIds, sort })),
  };
}
const duplicate = () => new AppError(422, "يوجد عنصر آخر بهذا الاسم.", "Another item already uses this name.");
export async function saveScheduleGroup(tx: Tx, actor: Actor, payload: z.infer<typeof v.scheduleGroupDraft>) {
  adminOnly(actor);
  const { id, ...values } = payload;
  if (id) {
    const clash = await tx.select({ id: scheduleGroups.id }).from(scheduleGroups).where(and(eq(scheduleGroups.name, values.name), sql`${scheduleGroups.id} <> ${id}`));
    if (clash.length) throw duplicate();
    const [row] = await tx.update(scheduleGroups).set(values).where(eq(scheduleGroups.id, id)).returning({ id: scheduleGroups.id });
    if (!row) notFound();
    return { id: row.id };
  }
  const [max] = await tx.select({ value: sql<number>`coalesce(max(${scheduleGroups.sort}), -1)`.mapWith(Number) }).from(scheduleGroups);
  const [row] = await tx.insert(scheduleGroups).values({ ...values, sort: max.value + 1 }).onConflictDoNothing().returning({ id: scheduleGroups.id });
  if (!row) throw duplicate();
  return { id: row.id };
}
export async function removeScheduleGroup(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  // Place logos inside the tab are removed with their assets.
  const places = await tx.select({ logo: schedulePlaces.logo }).from(schedulePlaces).where(eq(schedulePlaces.groupId, id));
  const [row] = await tx.delete(scheduleGroups).where(eq(scheduleGroups.id, id)).returning({ id: scheduleGroups.id });
  if (!row) notFound();
  for (const p of places) await deleteLogoAsset(tx, p.logo);
}
async function deleteLogoAsset(tx: Tx, logo: string | null) {
  const asset = logo?.match(/^\/api\/files\/([\da-f-]+)$/i)?.[1];
  if (asset) await tx.delete(assets).where(and(eq(assets.id, asset), eq(assets.kind, "logo")));
}
export async function saveSchedulePlace(tx: Tx, actor: Actor, payload: z.infer<typeof v.schedulePlaceDraft>) {
  adminOnly(actor);
  const { id, ...values } = payload;
  if (!id) {
    const [group] = await tx.select({ id: scheduleGroups.id }).from(scheduleGroups).where(eq(scheduleGroups.id, values.groupId));
    if (!group) notFound();
    const [max] = await tx.select({ value: sql<number>`coalesce(max(${schedulePlaces.sort}), -1)`.mapWith(Number) }).from(schedulePlaces).where(eq(schedulePlaces.groupId, values.groupId));
    const [row] = await tx.insert(schedulePlaces).values({ ...values, sort: max.value + 1 }).onConflictDoNothing().returning({ id: schedulePlaces.id });
    if (!row) throw duplicate();
    return { id: row.id };
  }
  const clash = await tx.select({ id: schedulePlaces.id }).from(schedulePlaces).where(and(eq(schedulePlaces.groupId, values.groupId), eq(schedulePlaces.name, values.name), sql`${schedulePlaces.id} <> ${id}`));
  if (clash.length) throw duplicate();
  const [row] = await tx.update(schedulePlaces).set(values).where(eq(schedulePlaces.id, id)).returning({ id: schedulePlaces.id });
  if (!row) notFound();
  return { id: row.id };
}
export async function removeSchedulePlace(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  const [old] = await tx.select().from(schedulePlaces).where(eq(schedulePlaces.id, id));
  if (!old) notFound();
  await tx.delete(schedulePlaces).where(eq(schedulePlaces.id, id));
  await deleteLogoAsset(tx, old.logo);
}
export async function moveSchedulePlace(tx: Tx, actor: Actor, id: string, direction: -1 | 1) {
  adminOnly(actor);
  const [place] = await tx.select().from(schedulePlaces).where(eq(schedulePlaces.id, id));
  if (!place) notFound();
  const siblings = await tx.select().from(schedulePlaces).where(eq(schedulePlaces.groupId, place.groupId)).orderBy(asc(schedulePlaces.sort), asc(schedulePlaces.name));
  const index = siblings.findIndex(p => p.id === id);
  const target = siblings[index + direction];
  if (!target) return { id };
  await tx.update(schedulePlaces).set({ sort: target.sort }).where(eq(schedulePlaces.id, place.id));
  await tx.update(schedulePlaces).set({ sort: place.sort }).where(eq(schedulePlaces.id, target.id));
  return { id };
}
export async function saveScheduleTrainer(tx: Tx, actor: Actor, payload: z.infer<typeof v.scheduleTrainerDraft>) {
  adminOnly(actor);
  const { id, name } = payload;
  if (id) {
    const clash = await tx.select({ id: scheduleTrainers.id }).from(scheduleTrainers).where(and(eq(scheduleTrainers.name, name), sql`${scheduleTrainers.id} <> ${id}`));
    if (clash.length) throw duplicate();
    const [row] = await tx.update(scheduleTrainers).set({ name }).where(eq(scheduleTrainers.id, id)).returning({ id: scheduleTrainers.id });
    if (!row) notFound();
    return { id: row.id };
  }
  const [row] = await tx.insert(scheduleTrainers).values({ name }).onConflictDoNothing().returning({ id: scheduleTrainers.id });
  if (!row) throw duplicate();
  return { id: row.id };
}
export async function removeScheduleTrainer(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  const [old] = await tx.select().from(scheduleTrainers).where(eq(scheduleTrainers.id, id));
  if (!old) notFound();
  const affected = await tx.select({ id: scheduleAssignments.id, trainerIds: scheduleAssignments.trainerIds }).from(scheduleAssignments).where(sql`${scheduleAssignments.trainerIds} ? ${id}`);
  for (const row of affected) await tx.update(scheduleAssignments).set({ trainerIds: row.trainerIds.filter(x => x !== id) }).where(eq(scheduleAssignments.id, row.id));
  await tx.delete(scheduleTrainers).where(eq(scheduleTrainers.id, id));
}
async function resolveTrainers(tx: Tx, ids: string[], names: string[]) {
  const cache = new Map<string, string>();
  const out: string[] = [];
  if (ids.length) {
    const rows = await tx.select({ id: scheduleTrainers.id }).from(scheduleTrainers).where(inArray(scheduleTrainers.id, ids));
    if (rows.length !== new Set(ids).size) throw new AppError(422, "اختر مدربين موجودين في القائمة.", "Choose trainers from the list.");
    out.push(...ids);
  }
  for (const name of names) {
    const id = await trainerId(tx, name, cache);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}
export async function saveScheduleAssignment(tx: Tx, actor: Actor, payload: z.infer<typeof v.scheduleAssignmentDraft>) {
  adminOnly(actor);
  const [place] = await tx.select().from(schedulePlaces).where(eq(schedulePlaces.id, payload.placeId));
  if (!place) notFound();
  const group = (await tx.select({ days: scheduleGroups.days }).from(scheduleGroups).where(eq(scheduleGroups.id, place.groupId)))[0];
  if (!group) notFound();
  const days = payload.days.filter(d => group.days.includes(d));
  if (!days.length) throw new AppError(422, "اختر يوماً واحداً على الأقل من أيام هذا التبويب.", "Choose at least one day of this tab.");
  const trainerIds = [...new Set(await resolveTrainers(tx, payload.trainerIds, payload.trainerNames))];
  if (!trainerIds.length) throw new AppError(422, "أضف مدرباً واحداً على الأقل.", "Add at least one trainer.");
  if (payload.id) {
    const [old] = await tx.select().from(scheduleAssignments).where(eq(scheduleAssignments.id, payload.id));
    if (!old || old.placeId !== payload.placeId) notFound();
    // Editing one cell updates that day only.
    await tx.update(scheduleAssignments).set({ classes: payload.classes, curriculum: payload.curriculum, trainerIds }).where(eq(scheduleAssignments.id, old.id));
    return { id: old.id };
  }
  const [max] = await tx.select({ value: sql<number>`coalesce(max(${scheduleAssignments.sort}), -1)`.mapWith(Number) }).from(scheduleAssignments).where(eq(scheduleAssignments.placeId, payload.placeId));
  let sort = max.value + 1;
  for (const day of days) await tx.insert(scheduleAssignments).values({ placeId: payload.placeId, day, classes: payload.classes, curriculum: payload.curriculum, trainerIds, sort: sort++ });
  return { id: payload.placeId };
}
export async function removeScheduleAssignment(tx: Tx, actor: Actor, id: string, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  const [row] = await tx.delete(scheduleAssignments).where(eq(scheduleAssignments.id, id)).returning({ id: scheduleAssignments.id });
  if (!row) notFound();
}
export async function resetSchedules(tx: Tx, actor: Actor, confirmed: boolean) {
  adminOnly(actor); if (!confirmed) deny();
  const logos = await tx.select({ logo: schedulePlaces.logo }).from(schedulePlaces);
  await tx.delete(scheduleAssignments);
  await tx.delete(schedulePlaces);
  await tx.delete(scheduleTrainers);
  await tx.delete(scheduleGroups);
  for (const row of logos) await deleteLogoAsset(tx, row.logo);
  await seedSchedules(tx);
  return { ok: true };
}
export async function importSchedules(tx: Tx, actor: Actor, payload: z.infer<typeof v.scheduleImportDraft>) {
  adminOnly(actor);
  const existingGroup = (await tx.select().from(scheduleGroups).where(eq(scheduleGroups.name, payload.groupName)))[0];
  const allDays = [...new Set(payload.places.flatMap(p => p.assignments.flatMap(a => a.days)))].sort((a, b) => a - b);
  const days = payload.days?.length ? payload.days : existingGroup?.days?.length ? existingGroup.days : allDays.length ? allDays : [0, 1, 2, 3, 4];
  if (payload.dryRun) {
    const total = payload.places.reduce((n, p) => n + p.assignments.reduce((m, a) => m + a.days.length, 0), 0);
    return { dryRun: true, valid: true, places: payload.places.length, assignments: total, groupExists: !!existingGroup, issues: [] as string[] };
  }
  let groupId = existingGroup?.id;
  if (!groupId) {
    const [max] = await tx.select({ value: sql<number>`coalesce(max(${scheduleGroups.sort}), -1)`.mapWith(Number) }).from(scheduleGroups);
    const [row] = await tx.insert(scheduleGroups).values({ name: payload.groupName, days, sort: max.value + 1 }).returning({ id: scheduleGroups.id });
    groupId = row.id;
  }
  const cache = new Map<string, string>();
  let assignments = 0, skipped = 0, places = 0;
  for (const place of payload.places) {
    let [prow] = await tx.select().from(schedulePlaces).where(and(eq(schedulePlaces.groupId, groupId), eq(schedulePlaces.name, place.name)));
    if (!prow) {
      const [max] = await tx.select({ value: sql<number>`coalesce(max(${schedulePlaces.sort}), -1)`.mapWith(Number) }).from(schedulePlaces).where(eq(schedulePlaces.groupId, groupId));
      const inserted = await tx.insert(schedulePlaces).values({ groupId, name: place.name, sort: max.value + 1 }).onConflictDoNothing().returning();
      prow = inserted[0] ?? (await tx.select().from(schedulePlaces).where(and(eq(schedulePlaces.groupId, groupId), eq(schedulePlaces.name, place.name))))[0];
      places++;
    }
    if (!prow) continue;
    const [max] = await tx.select({ value: sql<number>`coalesce(max(${scheduleAssignments.sort}), -1)`.mapWith(Number) }).from(scheduleAssignments).where(eq(scheduleAssignments.placeId, prow.id));
    let sort = max.value + 1;
    for (const a of place.assignments) {
      const trainerIds = [...new Set(await Promise.all(a.trainerNames.map(n => trainerId(tx, n, cache))))];
      for (const day of a.days) {
        const same = await tx.select({ id: scheduleAssignments.id }).from(scheduleAssignments).where(and(eq(scheduleAssignments.placeId, prow.id), eq(scheduleAssignments.day, day), eq(scheduleAssignments.classes, a.classes), eq(scheduleAssignments.curriculum, a.curriculum)));
        const exact = same.length ? await tx.select({ id: scheduleAssignments.id, trainerIds: scheduleAssignments.trainerIds }).from(scheduleAssignments).where(inArray(scheduleAssignments.id, same.map(x => x.id))) : [];
        if (exact.some(r => [...r.trainerIds].sort().join(",") === [...trainerIds].sort().join(","))) { skipped++; continue; }
        await tx.insert(scheduleAssignments).values({ placeId: prow.id, day, classes: a.classes, curriculum: a.curriculum, trainerIds, sort: sort++ });
        assignments++;
      }
    }
  }
  return { dryRun: false, valid: true, places, assignments, skipped, groupExists: !!existingGroup, issues: [] as string[] };
}
export async function setScheduleLogo(tx: Tx, actor: Actor, placeId: string, url: string) {
  adminOnly(actor);
  const [place] = await tx.select().from(schedulePlaces).where(eq(schedulePlaces.id, placeId)).for("update");
  if (!place) notFound();
  await tx.update(schedulePlaces).set({ logo: url }).where(eq(schedulePlaces.id, placeId));
  await deleteLogoAsset(tx, place.logo);
}
