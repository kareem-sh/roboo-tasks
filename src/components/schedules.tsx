"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ArrowDown, ArrowUp, CalendarRange, Download, Pencil, Plus, Printer, RotateCcw, Trash2, UploadCloud, X } from "lucide-react";
import { weekdayNamesAr, weekdayNamesEn, type ScheduleAssignment, type ScheduleGroup, type SchedulePlace } from "@/lib/model";
import { uploadFiles, useWork } from "./context";
import { downloadBlob } from "./excel-import";
import { Button, Field, FileInput, fmtDay, FooterActions, IconButton, Modal, PageTitle } from "./ui";

const dayLabel = (day: number, lang: string) => lang === "ar" ? weekdayNamesAr[day] : weekdayNamesEn[day];
const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("");
/** Arabic/English weekday words accepted by the JSON and Excel import formats. */
const dayWords: Record<string, number> = {
  "الأحد": 0, "الاحد": 0, "أحد": 0, "احد": 0, "الأحد ": 0, sun: 0, sunday: 0,
  "الإثنين": 1, "الاثنين": 1, "اثنين": 1, "إثن": 1, "اثن": 1, mon: 1, monday: 1,
  "الثلاثاء": 2, "ثلاثاء": 2, "ثلا": 2, tue: 2, tues: 2, tuesday: 2,
  "الأربعاء": 3, "الاربعاء": 3, "أربعاء": 3, "اربعاء": 3, "أرب": 3, wed: 3, wednesday: 3,
  "الخميس": 4, "خميس": 4, "خمي": 4, thu: 4, thur: 4, thursday: 4,
  "الجمعة": 5, "الجمعه": 5, "جمعة": 5, "جمعه": 5, "جمع": 5, fri: 5, friday: 5,
  "السبت": 6, "سبت": 6, sat: 6, saturday: 6,
};
function tidyWord(s: string) { return s.trim().replace(/[ً-ٟـ]/g, "").replace(/[إأآ]/g, "ا").toLowerCase(); }
const tidyDayMap = new Map(Object.entries(dayWords).map(([k, v]) => [tidyWord(k), v]));
function parseDays(value: unknown): number[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap(v => parseDays(v)))].filter(d => d >= 0 && d <= 6);
  if (typeof value === "number") return value >= 0 && value <= 6 ? [value] : [];
  if (typeof value !== "string") return [];
  const text = value.trim();
  if (!text) return [];
  const range = text.split(/\s*(?:–|—|إلى|الى|\bto\b)\s*/i).filter(Boolean);
  if (range.length === 2 && !/[،,+]/.test(text)) {
    const a = tidyDayMap.get(tidyWord(range[0])), b = tidyDayMap.get(tidyWord(range[1]));
    if (a !== undefined && b !== undefined) { const out: number[] = []; for (let d = Math.min(a, b); d <= Math.max(a, b); d++) out.push(d); return out; }
  }
  return [...new Set(text.split(/[،,+؛;\s]+/).map(x => x.trim()).filter(Boolean).flatMap(part => {
    const single = tidyDayMap.get(tidyWord(part));
    if (single !== undefined) return [single];
    const r = part.split(/\s*(?:–|—|-)\s*/).filter(Boolean);
    if (r.length === 2) { const a = tidyDayMap.get(tidyWord(r[0])), b = tidyDayMap.get(tidyWord(r[1])); if (a !== undefined && b !== undefined) { const out: number[] = []; for (let d = Math.min(a, b); d <= Math.max(a, b); d++) out.push(d); return out; } }
    return [];
  }))];
}
function splitTrainers(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(v => splitTrainers(v));
  if (typeof value !== "string") return [];
  return value.split(/\+|،|؛|;|\n/).map(x => x.trim()).filter(Boolean);
}
type ImportAssignment = { days: number[]; classes: string; curriculum: string; trainerNames: string[] };
type ImportPayload = { groupName: string; days?: number[]; places: { name: string; assignments: ImportAssignment[] }[] };
function normaliseAssignment(raw: Record<string, unknown>): ImportAssignment {
  const pick = (...keys: string[]) => keys.map(k => raw[k]).find(v => v !== undefined);
  return {
    days: parseDays(pick("days", "day", "الأيام", "اليوم")),
    classes: String(pick("classes", "class", "grades", "grade", "الصفوف", "الشعب", "الصفوف/الشعب", "الصف") ?? ""),
    curriculum: String(pick("curriculum", "المنهاج", "منهاج") ?? ""),
    trainerNames: splitTrainers(pick("trainers", "trainerNames", "trainer", "المدربون", "المدرب", "المدربين")),
  };
}
export function parseScheduleJson(text: string): ImportPayload {
  let root: unknown;
  try { root = JSON.parse(text); } catch { throw new Error("JSON غير صالح."); }
  const obj = (root && typeof root === "object" && !Array.isArray(root) ? root as Record<string, unknown> : {}) as Record<string, unknown>;
  const placesRaw = (Array.isArray(root) ? root : (obj.places ?? obj.schools ?? obj.centers ?? obj.المدارس ?? obj.المراكز)) as Record<string, unknown>[] | undefined;
  if (!Array.isArray(placesRaw) || !placesRaw.length) throw new Error("لم يُعثر على قائمة أماكن (places) في الملف.");
  const places = placesRaw.map(p => ({
    name: String(p.name ?? p.title ?? "").trim(),
    assignments: ((p.assignments ?? p.cells ?? []) as Record<string, unknown>[]).map(normaliseAssignment),
  })).filter(p => p.name);
  const payload: ImportPayload = { groupName: String(obj.group ?? obj.groupName ?? obj.tab ?? "المدارس"), places };
  const days = parseDays(obj.days);
  if (days.length) payload.days = days;
  return payload;
}

export default function ScheduleBoard() {
  const { w, t, lang, run, toast, refresh } = useWork();
  const isAdmin = w.me.role === "admin";
  const data = w.schedules;
  const storedGroup = typeof window !== "undefined" ? window.localStorage.getItem("roboo-schedule-group") : null;
  const [groupId, setGroupId] = useState<string | null>(() => data.groups.find(g => g.id === storedGroup)?.id ?? data.groups[0]?.id ?? null);
  const group: ScheduleGroup | undefined = data.groups.find(g => g.id === groupId) ?? data.groups[0];
  const [editMode, setEditMode] = useState(false);
  const [trainerFilter, setTrainerFilter] = useState("");
  const [dayFilter, setDayFilter] = useState<number | null>(null);
  const [scale, setScale] = useState(() => Number(typeof window !== "undefined" ? window.localStorage.getItem("roboo-schedule-scale") : "") || 1);
  const [printScale, setPrintScale] = useState(() => Number(typeof window !== "undefined" ? window.localStorage.getItem("roboo-schedule-print-scale") : "") || 1);
  const [showWeekend, setShowWeekend] = useState(() => typeof window === "undefined" ? true : window.localStorage.getItem("roboo-schedule-weekend") !== "0");
  const visibleDays = useMemo(() => group ? group.days.filter(d => showWeekend || d < 5) : [], [group, showWeekend]);
  const [now, setNow] = useState(() => new Date());
  const [groupEditor, setGroupEditor] = useState<ScheduleGroup | "new" | null>(null);
  const [placeEditor, setPlaceEditor] = useState<{ place?: SchedulePlace; groupId: string } | null>(null);
  const [placeManager, setPlaceManager] = useState(false);
  const [trainerManager, setTrainerManager] = useState(false);
  const [assignmentEditor, setAssignmentEditor] = useState<{ placeId: string; day?: number; assignment?: ScheduleAssignment } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const placeLogoRef = useRef<HTMLInputElement>(null);
  const robooLogoRef = useRef<HTMLInputElement>(null);
  const logoPlaceId = useRef<string | null>(null);
  useEffect(() => { if (group?.id) window.localStorage.setItem("roboo-schedule-group", group.id); }, [group?.id]);
  useEffect(() => { window.localStorage.setItem("roboo-schedule-scale", String(scale)); }, [scale]);
  useEffect(() => { window.localStorage.setItem("roboo-schedule-print-scale", String(printScale)); }, [printScale]);
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 20000); return () => clearInterval(id); }, []);
  useEffect(() => { const done = () => document.body.classList.remove("print-schedule"); window.addEventListener("afterprint", done); return () => window.removeEventListener("afterprint", done); }, []);
  const places = useMemo(() => group ? data.places.filter(p => p.groupId === group.id).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, lang)) : [], [data.places, group, lang]);
  const usedTrainers = useMemo(() => {
    const placeIds = new Set(places.map(p => p.id));
    const used = new Set(data.assignments.filter(a => placeIds.has(a.placeId)).flatMap(a => a.trainerIds));
    return data.trainers.filter(tr => used.has(tr.id));
  }, [data.assignments, data.trainers, places]);
  const trainerName = (id: string) => data.trainers.find(x => x.id === id)?.name ?? "—";
  const forCell = (placeId: string, day: number) => data.assignments.filter(a => a.placeId === placeId && a.day === day).sort((a, b) => a.sort - b.sort);
  const isDim = (a: ScheduleAssignment) => Boolean(trainerFilter && !a.trainerIds.includes(trainerFilter)) || (dayFilter !== null && a.day !== dayFilter);
  async function placeLogo(file: File | undefined, target: "place" | "roboo") {
    if (!file) return;
    try {
      if (target === "place" && logoPlaceId.current) await uploadFiles(lang, "schedule", [file], { placeId: logoPlaceId.current });
      else if (target === "roboo") await uploadFiles(lang, "logo", [file]);
      await refresh(); toast(t("تم حفظ الشعار", "Logo saved"));
    } catch (e) { toast((e as Error).message, true); }
  }
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const timeStr = now.toLocaleTimeString(lang === "ar" ? "ar" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  return <div className="section-content schedule-page">
    <PageTitle title={t("توزيع المدربين", "Trainer distribution")} subtitle={t("جدول أسبوعي يربط المدارس والمراكز بأيام الأسبوع والصفوف والمدربين. قابل للطباعة على A4 أفقي.", "A weekly grid linking schools and centres to weekdays, classes, and trainers. Printable on one landscape A4 page.")} extra={<>
      {isAdmin && <Button className={editMode ? "button-primary" : ""} aria-pressed={editMode} onClick={() => setEditMode(v => !v)}><Pencil size={16} />{editMode ? t("إنهاء التعديل", "Done editing") : t("وضع التعديل", "Edit mode")}</Button>}
      <Button variant="primary" onClick={() => { document.body.classList.add("print-schedule"); setTimeout(() => window.print(), 60); }}><Printer size={16} />{t("طباعة / PDF", "Print / PDF")}</Button>
    </>} />
    <div className="schedule-tabs no-print" role="tablist" aria-label={t("تبويبات التوزيع", "Distribution tabs")}>
      {data.groups.map(g => <button key={g.id} role="tab" aria-selected={group?.id === g.id} className={`schedule-tab ${group?.id === g.id ? "active" : ""}`} onClick={() => { setGroupId(g.id); setDayFilter(null); }}>
        <strong>{g.name}</strong><small>{g.days.map(d => dayLabel(d, lang)).join(" – ")}</small>
        {isAdmin && editMode && group?.id === g.id && <span className="schedule-tab-edit" onClick={e => { e.stopPropagation(); setGroupEditor(g); }} aria-hidden="true"><Pencil size={13} /></span>}
      </button>)}
      {isAdmin && editMode && <button className="schedule-tab schedule-tab-add" onClick={() => setGroupEditor("new")}><Plus size={16} /><strong>{t("تبويب جديد", "New tab")}</strong><small>{t("جامعات…", "Universities…")}</small></button>}
    </div>
    <section className="panel schedule-toolbar no-print">
      <label className="sched-field"><span>{t("تمييز مدرب", "Highlight trainer")}</span><select value={trainerFilter} onChange={e => setTrainerFilter(e.target.value)}><option value="">{t("كل المدربين", "All trainers")}</option>{usedTrainers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}</select></label>
      <div className="sched-field"><span>{t("تمييز يوم", "Highlight day")}</span><div className="segmented sched-days">{group?.days.map(d => <button key={d} className={dayFilter === d ? "active" : ""} aria-pressed={dayFilter === d} onClick={() => setDayFilter(dayFilter === d ? null : d)}>{dayLabel(d, lang)}</button>)}</div></div>
      {group?.days.some(d => d >= 5) && <div className="sched-field"><span>{t("الجمعة والسبت", "Fri & Sat")}</span><span className="cal-toggle"><input type="checkbox" checked={showWeekend} onChange={e => { setShowWeekend(e.target.checked); try { window.localStorage.setItem("roboo-schedule-weekend", e.target.checked ? "1" : "0"); } catch { /* storage unavailable */ } }} />{showWeekend ? t("تظهر", "Shown") : t("مخفية", "Hidden")}</span></div>}
      <div className="sched-field"><span>{t("حجم الجدول", "Table size")} · {Math.round(scale * 100)}%</span><div className="sched-scale"><button type="button" aria-label="A-" onClick={() => setScale(s => Math.max(.8, +(s - .1).toFixed(2)))}>A−</button><input type="range" min={80} max={130} value={Math.round(scale * 100)} onChange={e => setScale(Number(e.target.value) / 100)} aria-label={t("حجم الخط والمربعات", "Font and cell size")} /><button type="button" aria-label="A+" onClick={() => setScale(s => Math.min(1.3, +(s + .1).toFixed(2)))}>A+</button></div></div>
      <label className="sched-field"><span>{t("حجم الطباعة", "Print size")}</span><select value={printScale} onChange={e => setPrintScale(Number(e.target.value))}>{[80, 90, 100, 110].map(v => <option key={v} value={v / 100}>{v}%</option>)}</select></label>
      {isAdmin && <><div className="button-cluster sched-actions">
        <Button onClick={() => setPlaceManager(true)}><CalendarRange size={15} />{t("إدارة الأماكن", "Manage places")}</Button>
        <Button onClick={() => setTrainerManager(true)}>{t("قائمة المدربين", "Trainers")}</Button>
        <Button onClick={() => setImportOpen(true)}><UploadCloud size={15} />{t("استيراد JSON / Excel", "Import JSON / Excel")}</Button>
        <Button variant="ghost" className="text-danger" onClick={async () => { if (window.confirm(t("استعادة البيانات الافتراضية؟ سيتم حذف التبويبات والأماكن والتعيينات الحالية.", "Restore the default data? Current tabs, places, and assignments will be deleted."))) await run("resetSchedules", { confirmed: true }, t("تمت استعادة البيانات الافتراضية", "Default data restored")); }}><RotateCcw size={15} />{t("استعادة الافتراضي", "Restore default")}</Button>
      </div>
        <div className="sched-scale-hint">{t("وضع التعديل يُفعّل إدارة الأماكن والتبويبات والتعيينات والشعارات.", "Edit mode enables managing tabs, places, assignments, and logos.")}
          <button className="text-link" onClick={() => setGroupEditor("new")}>{t("+ تبويب (مثال: جامعات)", "+ Tab (e.g. Universities)")}</button></div></>}
      {!isAdmin && <p className="muted small sched-readonly">{t("أنت في وضع العرض فقط. التعديل متاح لحساب الإدارة.", "You are viewing only. Editing is available to admin accounts.")}</p>}
    </section>

    <section className="schedule-sheet" style={{ "--sched-scale": scale, "--sched-print-scale": printScale } as CSSProperties}>
      <header className="schedule-print-head">
        <div className="schedule-brand">
          {editMode && isAdmin
            ? <button type="button" className="schedule-logo-btn" title={t("رفع أو تغيير شعار Roboo", "Upload or change the Roboo logo")} onClick={() => robooLogoRef.current?.click()}><img src={w.settings.logo || "/roboo-mark.svg"} alt="Roboo" /></button>
            : <img src={w.settings.logo || "/roboo-mark.svg"} alt="Roboo" className="schedule-logo-img" />}
          <div><h2>{t("جدول توزيع المدربين", "Trainer distribution")} — {group?.name ?? ""}</h2><p>{t("الصفوف والشُعب وأسماء المدربين حسب أيام الأسبوع", "Classes and trainer names by weekday")}{group ? ` · ${visibleDays.map(d => dayLabel(d, lang)).join("، ")}` : ""}</p></div>
        </div>
        <div className="schedule-clock"><span>{fmtDay(todayStr, lang, "full")}</span><strong><bdi>{timeStr}</bdi></strong></div>
      </header>
      {group ? <div className="schedule-scroll"><table className="schedule-table">
        <thead><tr><th className="sched-place-col">{t("المدرسة / المركز", "School / Centre")}</th>{visibleDays.map(d => <th key={d} className={dayFilter !== null && dayFilter !== d ? "col-dim" : ""}>{dayLabel(d, lang)}</th>)}</tr></thead>
        <tbody>{places.map(place => <tr key={place.id}>
          <td className="sched-place-cell">
            <div className="sched-place-main">
              {editMode && isAdmin
                ? <button type="button" className="sched-place-logo-btn" title={t("رفع أو تغيير الشعار", "Upload or change logo")} onClick={() => { logoPlaceId.current = place.id; placeLogoRef.current?.click(); }}>{place.logo ? <img src={place.logo} alt="" /> : <span className="sched-logo-placeholder">{initials(place.name)}</span>}</button>
                : place.logo ? <img className="sched-place-logo" src={place.logo} alt="" /> : <span className="sched-logo-placeholder">{initials(place.name)}</span>}
              <strong>{place.name}</strong>
            </div>
            {editMode && isAdmin && <div className="sched-place-actions no-print">
              <IconButton icon={ArrowUp} size={14} label={t("نقل لأعلى", "Move up")} onClick={() => void run("moveSchedulePlace", { id: place.id, direction: -1 }, false)} />
              <IconButton icon={ArrowDown} size={14} label={t("نقل لأسفل", "Move down")} onClick={() => void run("moveSchedulePlace", { id: place.id, direction: 1 }, false)} />
              <IconButton icon={Pencil} size={14} label={t("تعديل المدرسة / المركز", "Edit place")} onClick={() => setPlaceEditor({ place, groupId: group.id })} />
              <IconButton icon={Trash2} size={14} label={t("حذف المدرسة / المركز", "Delete place")} className="text-danger" onClick={async () => { if (window.confirm(t(`حذف «${place.name}» وكل تعييناتها؟`, `Delete “${place.name}” and all its assignments?`))) await run("removeSchedulePlace", { id: place.id, confirmed: true }); }} />
            </div>}
          </td>
          {visibleDays.map(d => <td key={d} className={`sched-cell ${dayFilter !== null && dayFilter !== d ? "col-dim" : ""}`}>
            {forCell(place.id, d).map(a => <div key={a.id} className={`sched-card ${isDim(a) ? "card-dim" : ""}`}>
              <strong className="sched-classes">{a.classes || "—"}</strong>
              <span className="sched-trainers">{a.trainerIds.map(trainerName).join(" + ")}</span>
              {a.curriculum && <span className="sched-curriculum"><b>{t("المنهاج:", "Curriculum:")}</b> {a.curriculum}</span>}
              {editMode && isAdmin && <span className="sched-card-actions no-print"><IconButton icon={Pencil} size={13} label={t("تعديل التعيين", "Edit assignment")} onClick={() => setAssignmentEditor({ placeId: place.id, day: d, assignment: a })} /><IconButton icon={Trash2} size={13} label={t("حذف التعيين", "Delete assignment")} className="text-danger" onClick={async () => { if (window.confirm(t("حذف هذا التعيين؟", "Delete this assignment?"))) await run("removeScheduleAssignment", { id: a.id, confirmed: true }); }} /></span>}
            </div>)}
            {editMode && isAdmin && <button type="button" className="sched-add-cell no-print" onClick={() => setAssignmentEditor({ placeId: place.id, day: d })}><Plus size={13} />{t("تعيين", "Assign")}</button>}
            {!forCell(place.id, d).length && !(editMode && isAdmin) && <span className="sched-empty">—</span>}
          </td>)}
        </tr>)}
          {!places.length && <tr><td colSpan={visibleDays.length + 1} className="sched-no-places">{t("لا أماكن في هذا التبويب بعد. أضف مدرسة أو مركزاً من إدارة الأماكن.", "No places in this tab yet. Add a school or centre from Manage places.")}{editMode && isAdmin && <Button onClick={() => setPlaceEditor({ groupId: group.id })}><Plus size={15} />{t("إضافة مكان", "Add place")}</Button>}</td></tr>}
        </tbody></table></div> : <p className="muted">{t("لا توجد تبويبات توزيع بعد.", "No distribution tabs yet.")}</p>}
      <footer className="schedule-foot"><span>Roboo</span><span>{group?.name} · {fmtDay(todayStr, lang)}</span></footer>
    </section>
    <input ref={placeLogoRef} type="file" accept=".jpg,.jpeg,.png,.webp,.gif" hidden onChange={e => { void placeLogo(e.target.files?.[0], "place"); e.target.value = ""; }} />
    <input ref={robooLogoRef} type="file" accept=".jpg,.jpeg,.png,.webp,.gif" hidden onChange={e => { void placeLogo(e.target.files?.[0], "roboo"); e.target.value = ""; }} />
    {groupEditor !== null && <GroupEditor group={groupEditor === "new" ? undefined : groupEditor} close={() => setGroupEditor(null)} onCreated={id => setGroupId(id)} />}
    {placeEditor && <PlaceEditor config={placeEditor} close={() => setPlaceEditor(null)} />}
    {placeManager && group && <PlaceManager group={group} close={() => setPlaceManager(false)} onAdd={() => { setPlaceManager(false); setPlaceEditor({ groupId: group.id }); }} onEdit={place => { setPlaceManager(false); setPlaceEditor({ place, groupId: group.id }); }} />}
    {trainerManager && <TrainerManager close={() => setTrainerManager(false)} />}
    {assignmentEditor && <AssignmentEditor config={assignmentEditor} close={() => setAssignmentEditor(null)} />}
    {importOpen && <ScheduleImport close={() => setImportOpen(false)} defaultGroup={group?.name ?? "المدارس"} />}
  </div>;
}

function GroupEditor({ group, close, onCreated }: { group?: ScheduleGroup; close: () => void; onCreated: (id: string) => void }) {
  const { t, lang, run } = useWork();
  const [name, setName] = useState(group?.name ?? "");
  const [days, setDays] = useState<number[]>(group?.days ?? [0, 1, 2, 3, 4]);
  const [busy, setBusy] = useState(false);
  const toggle = (d: number) => setDays(xs => xs.includes(d) ? xs.filter(x => x !== d) : [...xs, d].sort((a, b) => a - b));
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!days.length) return;
    setBusy(true);
    const result = await run<{ id: string }>("saveScheduleGroup", { id: group?.id, name, days: [...days].sort((a, b) => a - b) }, group ? t("تم حفظ التبويب", "Tab saved") : t("تم إنشاء التبويب", "Tab created"));
    setBusy(false);
    if (result) { if (!group) onCreated(result.id); close(); }
  }
  return <Modal title={group ? t("تعديل التبويب", "Edit tab") : t("تبويب توزيع جديد", "New distribution tab")} subtitle={t("مثال: المدارس (الأحد–الخميس)، المراكز (كل أيام الأسبوع)، الجامعات… تُدار التبويبات من حساب الإدارة فقط.", "e.g. Schools (Sun–Thu), Centres (all week), Universities… Tabs are managed by admins only.")} close={close} lang={lang}><form onSubmit={submit}><div className="modal-body stack">
    <Field label={t("اسم التبويب", "Tab name")} required><input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t("المدارس / المراكز / الجامعات", "Schools / Centres / Universities")} /></Field>
    <div className="field"><span>{t("أيام الأسبوع الظاهرة في الجدول", "Weekdays shown in the grid")}</span><div className="cal-chip-row">{[0, 1, 2, 3, 4, 5, 6].map(d => <button key={d} type="button" className={`cal-chip ${days.includes(d) ? "active" : ""}`} aria-pressed={days.includes(d)} onClick={() => toggle(d)}>{dayLabel(d, lang)}</button>)}</div></div>
    {group && <Button variant="ghost" className="text-danger" busy={busy} onClick={async () => { if (window.confirm(t(`حذف تبويب «${group.name}» وكل أماكنه وتعييناته؟`, `Delete the “${group.name}” tab and all its places and assignments?`))) { if (await run("removeScheduleGroup", { id: group.id, confirmed: true })) close(); } }}><Trash2 size={15} />{t("حذف التبويب", "Delete tab")}</Button>}
  </div><FooterActions lang={lang} close={close} busy={busy} /></form></Modal>;
}
function PlaceEditor({ config, close }: { config: { place?: SchedulePlace; groupId: string }; close: () => void }) {
  const { w, t, lang, run, toast, refresh } = useWork();
  const [name, setName] = useState(config.place?.name ?? "");
  const [groupId, setGroupId] = useState(config.place?.groupId ?? config.groupId);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    const result = await run<{ id: string }>("saveSchedulePlace", { id: config.place?.id, groupId, name }, false);
    if (!result) { setBusy(false); return; }
    if (files.length) {
      try { await uploadFiles(lang, "schedule", files, { placeId: result.id }); await refresh(); }
      catch (err) { toast(t("حُفظ المكان، لكن لم يُرفع الشعار: ", "Place saved, but the logo was not uploaded: ") + (err as Error).message, true); setBusy(false); close(); return; }
    }
    toast(t("تم حفظ المكان", "Place saved")); setBusy(false); close();
  }
  return <Modal title={config.place ? t("تعديل مكان", "Edit place") : t("مكان جديد", "New place")} close={close} lang={lang}><form onSubmit={submit}><div className="modal-body stack">
    <Field label={t("اسم المدرسة / المركز / الجامعة", "School / centre / university name")} required><input autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></Field>
    <Field label={t("التبويب", "Tab")}><select value={groupId} onChange={e => setGroupId(e.target.value)}>{w.schedules.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
    <FileInput label={t("شعار المكان (اختياري)", "Place logo (optional)")} note={t("صورة حتى 2 ميغابايت، تُعرض كبيرة في الجدول", "Image up to 2 MB, shown large in the grid")} files={files} setFiles={setFiles} accept=".jpg,.jpeg,.png,.webp,.gif" multiple={false} />
    {config.place?.logo && <img className="sched-place-logo sched-editor-logo" src={config.place.logo} alt="" />}
  </div><FooterActions lang={lang} close={close} busy={busy} /></form></Modal>;
}
function PlaceManager({ group, close, onAdd, onEdit }: { group: ScheduleGroup; close: () => void; onAdd: () => void; onEdit: (p: SchedulePlace) => void }) {
  const { w, t, lang, run } = useWork();
  const places = w.schedules.places.filter(p => p.groupId === group.id).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, lang));
  return <Modal title={t(`إدارة أماكن «${group.name}»`, `Manage “${group.name}” places`)} subtitle={t("أضف أو عدّل أو احذف أو أعد ترتيب الأماكن بالأسهم.", "Add, edit, delete, or reorder places with the arrows.")} close={close} lang={lang} wide><div className="modal-body stack">
    <div><Button variant="primary" onClick={onAdd}><Plus size={15} />{t("إضافة مكان", "Add place")}</Button></div>
    {places.map(place => { const count = w.schedules.assignments.filter(a => a.placeId === place.id).length; return <div className="sched-manager-row" key={place.id}>
      {place.logo ? <img className="sched-place-logo" src={place.logo} alt="" /> : <span className="sched-logo-placeholder">{initials(place.name)}</span>}
      <span className="sched-manager-copy"><strong>{place.name}</strong><small>{t(`${count} تعيين (أيام)`, `${count} assignment-days`)}</small></span>
      <IconButton icon={ArrowUp} size={15} label={t("نقل لأعلى", "Move up")} onClick={() => void run("moveSchedulePlace", { id: place.id, direction: -1 }, false)} />
      <IconButton icon={ArrowDown} size={15} label={t("نقل لأسفل", "Move down")} onClick={() => void run("moveSchedulePlace", { id: place.id, direction: 1 }, false)} />
      <Button variant="ghost" onClick={() => onEdit(place)}><Pencil size={14} />{t("تعديل", "Edit")}</Button>
      <IconButton icon={Trash2} size={15} label={t("حذف المكان", "Delete place")} className="text-danger" onClick={async () => { if (window.confirm(t(`حذف «${place.name}» وكل تعييناتها؟`, `Delete “${place.name}” and all its assignments?`))) await run("removeSchedulePlace", { id: place.id, confirmed: true }); }} />
    </div>; })}
    {!places.length && <p className="muted">{t("لا أماكن بعد في هذا التبويب.", "No places yet in this tab.")}</p>}
  </div><FooterActions lang={lang} close={close} label={t("إغلاق", "Close")} /></Modal>;
}
function TrainerRow({ trainerId, name }: { trainerId: string; name: string }) {
  const { w, t, run } = useWork();
  const [value, setValue] = useState(name);
  const count = w.schedules.assignments.filter(a => a.trainerIds.includes(trainerId)).length;
  return <div className="sched-manager-row">
    <span className="sched-manager-copy"><input aria-label={t("اسم المدرب", "Trainer name")} value={value} maxLength={80} onChange={e => setValue(e.target.value)} /><small>{t(`${count} تعيين (أيام)`, `${count} assignment-days`)}</small></span>
    <Button variant="ghost" disabled={!value.trim() || value.trim() === name} onClick={() => void run("saveScheduleTrainer", { id: trainerId, name: value.trim() })}>{t("حفظ الاسم", "Save name")}</Button>
    <IconButton icon={Trash2} size={15} label={t("حذف المدرب", "Delete trainer")} className="text-danger" onClick={async () => { if (window.confirm(t(`حذف المدرب «${name}» من كل التعيينات؟`, `Remove trainer “${name}” from all assignments?`))) await run("removeScheduleTrainer", { id: trainerId, confirmed: true }); }} />
  </div>;
}
function TrainerManager({ close }: { close: () => void }) {
  const { w, t, lang, run } = useWork();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const trainers = [...w.schedules.trainers].sort((a, b) => a.name.localeCompare(b.name, lang));
  return <Modal title={t("قائمة المدربين الموحدة", "Unified trainer list")} subtitle={t("تغيير اسم مدرب هنا يحدّث ظهوره في كل المدارس والمراكز تلقائياً.", "Renaming a trainer here updates every school and centre at once.")} close={close} lang={lang} wide><div className="modal-body stack">
    <form className="sched-inline-add" onSubmit={async e => { e.preventDefault(); setBusy(true); if (await run("saveScheduleTrainer", { name: name.trim() }, t("تمت إضافة المدرب", "Trainer added"))) setName(""); setBusy(false); }}>
      <Field label={t("مدرب جديد", "New trainer")} required><input required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t("الاسم الكامل للمدرب", "Trainer full name")} /></Field>
      <Button variant="primary" type="submit" busy={busy}><Plus size={15} />{t("إضافة", "Add")}</Button>
    </form>
    {trainers.map(tr => <TrainerRow key={tr.id} trainerId={tr.id} name={tr.name} />)}
    {!trainers.length && <p className="muted">{t("لا مدربين بعد.", "No trainers yet.")}</p>}
  </div><FooterActions lang={lang} close={close} label={t("إغلاق", "Close")} /></Modal>;
}
function AssignmentEditor({ config, close }: { config: { placeId: string; day?: number; assignment?: ScheduleAssignment }; close: () => void }) {
  const { w, t, lang, run } = useWork();
  const place = w.schedules.places.find(p => p.id === config.placeId);
  const group = w.schedules.groups.find(g => g.id === place?.groupId);
  const [placeId, setPlaceId] = useState(config.placeId);
  const [days, setDays] = useState<number[]>(config.assignment ? [config.assignment.day] : config.day !== undefined ? [config.day] : group ? [group.days[0] ?? 0] : [0]);
  const [classes, setClasses] = useState(config.assignment?.classes ?? "");
  const [curriculum, setCurriculum] = useState(config.assignment?.curriculum ?? "");
  const [trainerIds, setTrainerIds] = useState<string[]>(config.assignment?.trainerIds ?? []);
  const [newNames, setNewNames] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [warning, setWarning] = useState("");
  const [busy, setBusy] = useState(false);
  const trainers = [...w.schedules.trainers].sort((a, b) => a.name.localeCompare(b.name, lang));
  const toggleDay = (d: number) => setDays(xs => xs.includes(d) ? xs.filter(x => x !== d) : [...xs, d].sort((a, b) => a - b));
  const toggleTrainer = (id: string) => setTrainerIds(xs => xs.includes(id) ? xs.filter(x => x !== id) : [...xs, id]);
  function addName() { const n = newName.trim(); if (n && !newNames.includes(n)) setNewNames([...newNames, n]); setNewName(""); }
  async function submit(e: FormEvent) {
    e.preventDefault(); setWarning("");
    if (!placeId || !days.length) { setWarning(t("اختر المكان ويوماً واحداً على الأقل.", "Choose a place and at least one day.")); return; }
    if (!trainerIds.length && !newNames.length) { setWarning(t("أضف مدرباً واحداً على الأقل، أو اكتب اسم مدرب جديد.", "Add at least one trainer, or type a new trainer name.")); return; }
    setBusy(true);
    if (await run("saveScheduleAssignment", { id: config.assignment?.id, placeId, days, classes: classes.trim(), curriculum: curriculum.trim(), trainerIds, trainerNames: newNames }, t("تم حفظ التعيين", "Assignment saved"))) close();
    setBusy(false);
  }
  return <Modal title={config.assignment ? t("تعديل التعيين", "Edit assignment") : t("تعيين جديد", "New assignment")} subtitle={t("يمكن إضافة التعيين نفسه لعدة أيام دفعة واحدة؛ يظهر بنفس الصفوف والمدربين في كل يوم.", "The same assignment can be added for several days at once, with the same classes and trainers each day.")} close={close} lang={lang} wide><form onSubmit={submit}><div className="modal-body stack">
    <Field label={t("المكان", "Place")} required><select value={placeId} onChange={e => setPlaceId(e.target.value)} disabled={!!config.assignment}>{w.schedules.places.filter(p => p.groupId === group?.id).sort((a, b) => a.sort - b.sort).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
    <div className="field"><span>{t("الأيام", "Days")}</span><div className="cal-chip-row">{(group?.days ?? [0, 1, 2, 3, 4, 5, 6]).map(d => <button key={d} type="button" className={`cal-chip ${days.includes(d) ? "active" : ""}`} disabled={!!config.assignment} aria-pressed={days.includes(d)} onClick={() => toggleDay(d)}>{dayLabel(d, lang)}</button>)}</div>{config.assignment && <small className="muted">{t("أنت تعدّل يوماً واحداً في الشبكة. عدّل باقي الأيام من خلاياها.", "You are editing one grid day. Edit other days from their own cells.")}</small>}</div>
    <Field label={t("الصفوف / الشُعب", "Classes")} hint={t("مثال: KG، 1-2-3، 6 + شعبة خامس", "e.g. KG, 1-2-3, 6 + fifth-grade section")}><input maxLength={120} value={classes} onChange={e => setClasses(e.target.value)} placeholder="4-5" dir="auto" /></Field>
    <Field label={t("المنهاج (اختياري)", "Curriculum (optional)")} hint={t("المنهاج الذي يعطيه الأستاذ في هذا اليوم بهذا المكان. اتركه فارغاً إن لم ترد إضافته، وسيظهر تحت أسماء المدربين في الجدول والطباعة.", "The curriculum the trainer teaches that day at that place. Leave empty if you do not want one; it appears under the trainer names in the grid and printout.")}><input maxLength={200} value={curriculum} onChange={e => setCurriculum(e.target.value)} placeholder={t("مثال: منهاج البرمجة — الوحدة الأولى", "e.g. Coding curriculum — Unit 1")} /></Field>
    <div className="field"><span>{t("المدربون (يمكن اختيار أكثر من مدرب)", "Trainers (several allowed)")}</span>
      <div className="cal-chip-row">{trainers.map(tr => <button key={tr.id} type="button" className={`cal-chip ${trainerIds.includes(tr.id) ? "active" : ""}`} aria-pressed={trainerIds.includes(tr.id)} onClick={() => toggleTrainer(tr.id)}>{tr.name}</button>)}{!trainers.length && <span className="muted small">{t("لا مدربين في القائمة بعد — اكتب اسماً جديداً بالأسفل.", "No trainers in the list yet — type a new name below.")}</span>}</div>
      <div className="sched-inline-add"><input aria-label={t("اسم مدرب جديد", "New trainer name")} maxLength={80} value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addName(); } }} placeholder={t("اسم مدرب جديد… ثم Enter", "New trainer name… then Enter")} /><Button type="button" onClick={addName}><Plus size={14} />{t("إضافة الاسم", "Add name")}</Button></div>
      {!!newNames.length && <div className="cal-chip-row">{newNames.map(n => <button key={n} type="button" className="cal-chip active" onClick={() => setNewNames(xs => xs.filter(x => x !== n))}>{n} <X size={12} /></button>)}</div>}
      <small className="muted">{t("سيُضاف الاسم الجديد إلى قائمة المدربين الموحدة عند الحفظ.", "New names join the unified trainer list on save.")}</small></div>
    {warning && <div role="alert" className="message message-error">{warning}</div>}
    {config.assignment && <Button variant="ghost" className="text-danger" busy={busy} onClick={async () => { if (window.confirm(t("حذف هذا التعيين؟", "Delete this assignment?"))) { if (await run("removeScheduleAssignment", { id: config.assignment!.id, confirmed: true })) close(); } }}><Trash2 size={15} />{t("حذف التعيين", "Delete assignment")}</Button>}
  </div><FooterActions lang={lang} close={close} busy={busy} /></form></Modal>;
}
function ScheduleImport({ close, defaultGroup }: { close: () => void; defaultGroup: string }) {
  const { t, lang, run, toast } = useWork();
  const [files, setFiles] = useState<File[]>([]);
  const [payload, setPayload] = useState<ImportPayload | null>(null);
  const [groupName, setGroupName] = useState(defaultGroup);
  const [result, setResult] = useState<{ places: number; assignments: number; skipped?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const totals = useMemo(() => payload ? { places: payload.places.length, assignments: payload.places.reduce((n, p) => n + p.assignments.reduce((m, a) => m + a.days.length, 0), 0) } : null, [payload]);
  async function parseExcel(file: File): Promise<ImportPayload> {
    const lib = await import("exceljs");
    const wb = new (lib.Workbook ?? lib.default.Workbook)();
    await wb.xlsx.load(await file.arrayBuffer());
    const sheet = wb.worksheets[0];
    if (!sheet || sheet.rowCount < 2) throw new Error(t("يحتاج الملف إلى صف عناوين وصف بيانات على الأقل.", "The file needs a header row and at least one data row."));
    const tidy = (s: string) => tidyWord(s).replace(/[\s_/\\-]+/g, "");
    const synonyms: Record<string, string[]> = {
      place: ["المدرسة", "المركز", "المكان", "اسم المدرسة", "اسم المركز", "school", "place", "center", "centre"],
      day: ["اليوم", "الأيام", "الايام", "day", "days", "weekday"],
      classes: ["الصفوف", "الشعب", "الصف", "الصفوف/الشعب", "الصفوف والشعب", "classes", "class", "grades", "grade"],
      trainers: ["المدربون", "المدرب", "المدربين", "trainers", "trainer", "coaches", "coach"],
      curriculum: ["المنهاج", "منهاج", "curriculum", "subject", "lesson"],
    };
    const width = sheet.columnCount;
    const headers = Array.from({ length: width }, (_, i) => String(sheet.getRow(1).getCell(i + 1).text ?? "").trim());
    const columnFor = (key: string) => headers.findIndex(h => synonyms[key].some(s => tidy(h) === tidy(s)));
    const cols = { place: columnFor("place"), day: columnFor("day"), classes: columnFor("classes"), trainers: columnFor("trainers"), curriculum: columnFor("curriculum") };
    if (cols.place < 0 || cols.day < 0 || cols.trainers < 0) throw new Error(t("الأعمدة المطلوبة: المدرسة/المركز، اليوم، المدربون (والصفوف اختياري).", "Required columns: place, day, trainers (classes is optional)."));
    const places = new Map<string, { name: string; assignments: ImportAssignment[] }>();
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const cell = (i: number) => i < 0 ? "" : String(row.getCell(i + 1).text ?? "").trim();
      const name = cell(cols.place);
      if (!name) continue;
      const assignment = normaliseAssignment({ days: cell(cols.day), classes: cell(cols.classes), curriculum: cell(cols.curriculum), trainers: cell(cols.trainers) });
      if (!assignment.days.length || !assignment.trainerNames.length) continue;
      const existing = places.get(name) ?? { name, assignments: [] };
      existing.assignments.push(assignment);
      places.set(name, existing);
    }
    if (!places.size) throw new Error(t("لم يُعثر على صفوف صالحة (يوم ومدرب لكل صف).", "No valid rows found (each row needs a day and a trainer)."));
    return { groupName: defaultGroup, places: [...places.values()] };
  }
  async function parse() {
    const file = files[0]; if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast(t("اختر ملفاً لا يتجاوز 5 ميغابايت.", "Choose a file up to 5 MB."), true); return; }
    setBusy(true); setError(""); setResult(null);
    try {
      const parsed = /\.json$/i.test(file.name) || file.type.includes("json") ? parseScheduleJson(await file.text()) : await parseExcel(file);
      const bad = parsed.places.flatMap(p => p.assignments).filter(a => !a.days.length || !a.trainerNames.length).length;
      if (bad) throw new Error(t(`${bad} تعيينات ناقصة (يوم أو مدرب). صحّح الملف ثم أعد الرفع.`, `${bad} assignments are incomplete (day or trainer). Fix the file and re-upload.`));
      setPayload(parsed); setGroupName(parsed.groupName || defaultGroup);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function apply(dryRun: boolean) {
    if (!payload) return;
    setBusy(true);
    try {
      const res = await run<{ places: number; assignments: number; skipped?: number }>("importSchedules", { dryRun, groupName: groupName.trim() || defaultGroup, ...(payload.days?.length ? { days: payload.days } : {}), places: payload.places }, false);
      if (res) { setResult(res); if (!dryRun) { toast(t(`تم الاستيراد: ${res.assignments} تعييناً.`, `Imported ${res.assignments} assignments.`)); close(); } }
    } finally { setBusy(false); }
  }
  const jsonTemplate = {
    group: "المدارس", days: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس"],
    places: [{ name: "مدرسة القرية الصغيرة", assignments: [{ days: ["الأحد", "الإثنين", "الثلاثاء"], classes: "4-5", curriculum: "منهاج البرمجة — المستوى الأول", trainers: ["خليل شبانه"] }, { days: ["الأربعاء", "الخميس"], classes: "6 + شعبة خامس", trainers: ["لين نجيب"] }] }],
  };
  async function excelTemplate() {
    setBusy(true);
    try {
      const lib = await import("exceljs");
      const book = new (lib.Workbook ?? lib.default.Workbook)();
      const sheet = book.addWorksheet("Schedule", { views: [{ rightToLeft: lang === "ar" }] });
      sheet.addRow([t("المدرسة", "School"), t("اليوم", "Day"), t("الصفوف/الشُعب", "Classes"), t("المدربون", "Trainers"), t("المنهاج (اختياري)", "Curriculum (optional)")]);
      sheet.addRow(["مدرسة القرية الصغيرة", "الأحد، الإثنين، الثلاثاء", "4-5", "خليل شبانه", "منهاج البرمجة — المستوى الأول"]);
      sheet.addRow(["مدرسة القرية الصغيرة", "الأربعاء، الخميس", "6 + شعبة خامس", "لين نجيب", ""]);
      sheet.addRow(["أمل المستقبل", "الإثنين، الأربعاء", "5-6-7-8", "هبة سريول + مرهف عاجي", "منهاج الروبوتات"]);
      sheet.getRow(1).font = { bold: true };
      sheet.columns.forEach(c => { c.width = 26; });
      const buf = await book.xlsx.writeBuffer();
      downloadBlob(new Blob([new Uint8Array(buf as ArrayBuffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "roboo-schedule-template.xlsx");
    } catch (e) { toast((e as Error).message, true); }
    finally { setBusy(false); }
  }
  return <Modal title={t("استيراد جدول توزيع", "Import a distribution grid")} subtitle={t("حدد التبويب ثم ارفع ملف JSON أو Excel بالسياق الموضح أدناه.", "Pick the tab, then upload a JSON or Excel file in the format below.")} close={close} lang={lang} wide><div className="modal-body stack">
    <div className="message"><span>{t("JSON: ‏{ group, days[], places:[{ name, assignments:[{ days[], classes, curriculum?, trainers[] }] }] }‏ — الأيام أسماء عربية (الأحد…) أو أرقام 0–6 أو نطاق مثل «الأحد–الثلاثاء». ‏Excel: صف لكل تعيين بأعمدة «المدرسة | اليوم | الصفوف/الشُعب | المدربون | المنهاج (اختياري)» وفصل المدربين بـ + .", "JSON: { group, days[], places:[{ name, assignments:[{ days[], classes, curriculum?, trainers[] }] }] } — days are Arabic names, numbers 0–6, or a range like “Sun–Tue”. Excel: one row per assignment with School | Day | Classes | Trainers | Curriculum (optional) columns, trainers separated by +. ")}</span></div>
    <div className="button-cluster">
      <Button onClick={() => downloadBlob(new Blob([JSON.stringify(jsonTemplate, null, 2)], { type: "application/json" }), "roboo-schedule-template.json")}><Download size={15} />{t("نموذج JSON", "JSON template")}</Button>
      <Button onClick={() => void excelTemplate()}><Download size={15} />{t("نموذج Excel", "Excel template")}</Button>
    </div>
    <Field label={t("اسم التبويب الوجهة", "Destination tab name")} hint={t("يُنشأ التبويب إن لم يوجد، وتُضاف الأماكن والتعيينات الجديدة إليه دون حذف الموجود.", "Created if missing; new places and assignments are added without deleting existing ones.")}><input maxLength={80} value={groupName} onChange={e => setGroupName(e.target.value)} /></Field>
    <FileInput label={t("اختيار ملف JSON أو Excel (.xlsx)", "Choose a JSON or Excel (.xlsx) file")} accept=".json,.xlsx" files={files} setFiles={fs => { setFiles(fs); setPayload(null); setResult(null); setError(""); }} multiple={false} />
    <div><Button onClick={() => void parse()} disabled={!files.length || busy}><UploadCloud size={15} />{t("قراءة الملف ومعاينة", "Read file and preview")}</Button></div>
    {error && <div role="alert" className="message message-error">{error}</div>}
    {payload && totals && <div className="message message-ok"><span>{t(`جاهز: ${totals.places} مكان و${totals.assignments} تعييناً (أيام). راجع العدد ثم أكّد الاستيراد.`, `Ready: ${totals.places} places and ${totals.assignments} assignment-days. Review, then confirm.`)}</span></div>}
    {result && <p className={`message ${result.assignments ? "message-ok" : ""}`}>{t(`معاينة: ${result.places} مكانِ و${result.assignments} تعييناً جديداً${result.skipped ? `، وتخطي ${result.skipped} مكرر` : ""}.`, `Preview: ${result.places} new places and ${result.assignments} assignments${result.skipped ? `, ${result.skipped} duplicates skipped` : ""}.`)}</p>}
    <ul className="sched-import-preview">{payload?.places.slice(0, 6).map(p => <li key={p.name}><strong>{p.name}</strong> — {p.assignments.map(a => `${a.days.map(d => dayLabel(d, lang)).join("، ")}: ${a.classes || "—"}${a.curriculum ? ` · ${t("منهاج:", "Curriculum:")} ${a.curriculum}` : ""} (${a.trainerNames.join(" + ")})`).join(" · ")}</li>)}</ul>
  </div><footer className="modal-actions"><Button onClick={close}>{t("إغلاق", "Close")}</Button>{payload && <Button onClick={() => void apply(true)} busy={busy}>{t("معاينة على الخادم", "Validate on server")}</Button>}<Button variant="primary" disabled={!payload || busy} onClick={async () => { if (window.confirm(t("تأكيد استيراد هذا الجدول؟", "Confirm importing this grid?"))) await apply(false); }}>{t("تأكيد الاستيراد", "Confirm import")}</Button></footer></Modal>;
}
