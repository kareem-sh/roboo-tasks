"use client";

import { createContext, useContext } from "react";
import type { Lang, Task, TaskDraft, TeamEvent, Workspace } from "@/lib/model";

export type Section = "dashboard" | "tasks" | "calendar" | "schedule" | "reports" | "team" | "trash" | "archive" | "settings" | "notifications";
export type Filters = { query: string; who: string; status: string; type: string; priority: string; tag: string; start: string; due: string; addedFrom: string; addedTo: string; dueWithin: string; flag: string };
export const blankFilters: Filters = { query: "", who: "", status: "", type: "", priority: "", tag: "", start: "", due: "", addedFrom: "", addedTo: "", dueWithin: "", flag: "" };
export type Translate = (ar: string, en: string) => string;
export type Run = <T = Record<string, unknown>>(action: string, input?: unknown, message?: string | false) => Promise<T | null>;
/** Who a task belongs to once it is shared with the team. */
export type Ownership = { assignees: string[] };
export type TaskFormValues = TaskDraft & { owner: Ownership };
export type TaskEditorConfig = { task?: Task; draft?: Partial<TaskFormValues>; cloned?: boolean; token: number };
export type EventEditorConfig = { event?: TeamEvent; date?: string; token: number };
export type WorkspaceActions = {
  w: Workspace; lang: Lang; t: Translate; run: Run; refresh: () => Promise<void>; toast: (message: string, bad?: boolean) => void;
  go: (section: Section) => void; goTasks: (filters?: Partial<Filters>) => void;
  openTask: (id: string) => void; newTask: (draft?: Partial<TaskFormValues>, cloned?: boolean) => void; editTask: (task: Task) => void;
  openEvent: (id: string) => void; editEvent: (event?: TeamEvent, date?: string) => void;
  openNotice: (href: string) => void; openProfile: (tab?: "profile" | "notifications") => void;
};
export const WorkspaceContext = createContext<WorkspaceActions | null>(null);
export function useWork() { const ctx = useContext(WorkspaceContext); if (!ctx) throw new Error("WorkspaceProvider required"); return ctx; }
export function translator(lang: Lang): Translate { return (ar, en) => lang === "ar" ? ar : en; }
export async function api<T>(path: string, lang: Lang, options?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { cache: "no-store", ...options }); }
  catch { throw new Error(lang === "ar" ? "تعذّر الاتصال. تحقق من اتصالك وحاول مجدداً." : "Could not connect. Check your connection and try again."); }
  let body: Record<string, unknown> | null;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) throw new Error(String((lang === "en" ? body?.errorEn : body?.error) ?? (lang === "ar" ? "تعذّر إكمال الطلب." : "The request failed.")));
  return body as T;
}
export function requestAction<T>(lang: Lang, action: string, input: unknown = {}) {
  return api<T>("/api/workspace", lang, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, input }) });
}
export async function uploadFiles(lang: Lang, scope: "task" | "comment" | "avatar" | "logo" | "schedule", files: File[], values: { taskId?: string; userId?: string; placeId?: string; text?: string } = {}) {
  const data = new FormData(); data.set("scope", scope); files.forEach(f => data.append("files", f));
  for (const [key, value] of Object.entries(values)) if (value !== undefined) data.set(key, value);
  return api<{ ok?: boolean; url?: string }>("/api/files", lang, { method: "POST", body: data });
}
export function matchText(value: string) { return value.normalize("NFKD").toLowerCase().replace(/\p{M}|ـ/gu, "").replace(/[إأآ]/g, "ا").trim(); }
export function taskSearch(task: Task, query: string, w?: Workspace) {
  const named = w ? [...w.tags.filter(x => task.tagIds.includes(x.id)), ...w.types.filter(x => x.id === task.typeId)].flatMap(x => [x.name, x.nameEn]) : [];
  return matchText([task.title, ...named].join(" ")).includes(matchText(query));
}
export function isShared(task: Task) { return !!task.publishedAt; }
