"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Highlighter, ListTodo, MapPin, Pencil, Plus, Printer, Search, SlidersHorizontal, Trash2, UsersRound, X } from "lucide-react";
import { colors, dayDistance, defaultMarkColor, liveTasks, markColors, defaultCalendarPrefs, isOverdue, moveDay, permitted, related, type CalendarPrefs, type TeamEvent } from "@/lib/model";
import { isShared, matchText, type EventEditorConfig, useWork } from "./context";
import { Arrow, Avatar, Button, Choice, DateInline, DayPicker, Empty, Field, fmtDay, FooterActions, IconButton, localizedName, Modal, PageTitle, PanelTitle, Picker } from "./ui";

type Slot = { id: string; recordId: string; kind: "event" | "start" | "due" | "span"; title: string; date: string; color: string; time?: string; late?: boolean; done?: boolean };
const emptyPrefs: CalendarPrefs = { ...defaultCalendarPrefs };
/** Stored prefs may still hold the legacy bare date list; upgrade it to the day-to-colour map. */
const normalizeMarked = (m: unknown): Record<string, string> =>
  Array.isArray(m) ? Object.fromEntries(m.filter((x): x is string => typeof x === "string").map(d => [d, defaultMarkColor]))
  : m && typeof m === "object" ? m as Record<string, string> : {};

export function Calendar() {
  const { w, lang, t, openEvent, openTask, editEvent, run } = useWork();
  const isAdmin = w.me.role === "admin";
  const [month, setMonth] = useState(w.today.slice(0, 7) + "-01");
  const [day, setDay] = useState(w.today);
  const [filterOpen, setFilterOpen] = useState(false);
  const [prefs, setPrefsState] = useState<CalendarPrefs>(() => ({ ...emptyPrefs, ...(w.me.prefs.calendar ?? {}), marked: normalizeMarked(w.me.prefs.calendar?.marked) }));
  const [markColor, setMarkColor] = useState<string>(defaultMarkColor);
  const prefsRef = useRef(prefs);
  const runRef = useRef(run);
  runRef.current = run;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) { firstSave.current = false; return; }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // `run` changes identity on every workspace refresh, so it is read through a ref and the
    // effect depends only on the prefs themselves to avoid a save/refresh loop.
    saveTimer.current = setTimeout(() => { void runRef.current("calendarPrefs", prefsRef.current, false); }, 650);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [prefs]);
  useEffect(() => {
    const done = () => document.body.classList.remove("print-calendar");
    window.addEventListener("afterprint", done);
    return () => window.removeEventListener("afterprint", done);
  }, []);
  function update(patch: Partial<CalendarPrefs>) {
    setPrefsState(prev => { const next = { ...prev, ...patch }; prefsRef.current = next; return next; });
  }
  const activePeople = w.people.filter(p => p.active || p.id === w.me.id);
  // Members may only follow the people an admin set for them (stored on their account); admins see everyone.
  const followIds = Array.isArray(w.me.board?.calendarFollow) ? w.me.board.calendarFollow : [];
  const allowedPeople = isAdmin ? activePeople : activePeople.filter(p => p.id === w.me.id || followIds.includes(p.id));
  const allowedIds = new Set(allowedPeople.map(p => p.id));
  const defaultPeople = isAdmin ? activePeople.map(p => p.id) : [w.me.id, ...followIds.filter(id => allowedIds.has(id))];
  const effectivePeople = (prefs.people === null ? defaultPeople : prefs.people.filter(id => allowedIds.has(id))).filter((id, i, xs) => xs.indexOf(id) === i);
  const peopleSet = new Set(effectivePeople);
  const query = matchText(prefs.search);
  const matchesSearch = (text: string) => !query || matchText(text).includes(query);
  const typeOf = (id: string | null) => w.types.find(x => x.id === id);
  const personName = (id: string) => w.people.find(p => p.id === id)?.name ?? "";
  // The calendar pool may include a manager's published tasks, so a member can follow their work
  // by selecting them in the people filter; the board itself keeps its own scoped list.
  const taskPoolAll = liveTasks(w.calendarTasks?.length ? w.calendarTasks : w.tasks).filter(x => isShared(x) || x.creatorId === w.me.id).filter(x => isAdmin || x.creatorId === w.me.id || (x.creatorId !== null && allowedIds.has(x.creatorId)) || x.assignees.some(id => allowedIds.has(id)) || x.subAssignees?.some(id => allowedIds.has(id)));
  // Linked people's tasks stay hidden until the member turns the option on (saved in their prefs).
  const taskPool = isAdmin || prefs.showLinked ? taskPoolAll : taskPoolAll.filter(x => related(w.me, x));
  const taskInPeople = (x: (typeof taskPool)[number]) => peopleSet.size === 0 || x.creatorId !== null && peopleSet.has(x.creatorId) || x.assignees.some(id => peopleSet.has(id)) || x.subAssignees?.some(id => peopleSet.has(id));
  const taskSearchText = (x: (typeof taskPool)[number]) => [x.title, localizedName(typeOf(x.typeId), lang), personName(x.creatorId ?? ""), ...x.assignees.map(personName), ...x.subAssignees?.map(personName) ?? []].join(" ");
  const eventSearchText = (e: TeamEvent) => [e.title, e.location, e.description, localizedName(typeOf(e.typeId), lang), ...e.participants.map(personName)].join(" ");
  const filteredTasks = taskPool.filter(x =>
    (prefs.scope !== "events") && taskInPeople(x)
    && (!prefs.types.length || prefs.types.includes(x.typeId))
    && (prefs.scope !== "mine" || related(w.me, x))
    && matchesSearch(taskSearchText(x)));
  const filteredEvents = w.events.filter(e =>
    (prefs.scope !== "mine" || e.participants.includes(w.me.id) || e.creatorId === w.me.id)
    && (!prefs.types.length || (e.typeId !== null && prefs.types.includes(e.typeId)))
    && (peopleSet.size === 0 || e.participants.some(id => peopleSet.has(id)) || (e.creatorId !== null && peopleSet.has(e.creatorId)))
    && matchesSearch(eventSearchText(e)));
  const slots: Slot[] = [
    ...filteredEvents.flatMap(e => {
      const end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
      const count = Math.min(366, dayDistance(e.date, end) + 1);
      const dates = new Set(Array.from({ length: count }, (_, i) => moveDay(e.date, i)));
      for (const d of e.extraDays ?? []) dates.add(d);
      return [...dates].sort().map(d => ({ id: `event${e.id}-${d}`, recordId: e.id, kind: "event" as const, title: e.title, date: d, color: e.color, time: e.time }));
    }),
    ...filteredTasks.flatMap(task => {
      const color = typeOf(task.typeId)?.color ?? "#5948e9";
      const late = isOverdue(task, w.today);
      const done = task.status === "completed";
      const out: Slot[] = [{ id: `due${task.id}`, recordId: task.id, kind: "due", title: task.title, date: task.dueDate, color: late && !done ? "#c44b45" : color, late, done }];
      // Specific picked execution days only — never a stretch between the start and due dates.
      for (const d of task.extraDays ?? []) if (d !== task.dueDate) out.push({ id: `span${task.id}-${d}`, recordId: task.id, kind: "span", title: task.title, date: d, color, done });
      return out;
    }),
  ];
  const byDay = new Map<string, Slot[]>();
  for (const slot of slots) { const bucket = byDay.get(slot.date) ?? []; bucket.push(slot); byDay.set(slot.date, bucket); }
  // Quick finder (requirement: e.g. "what are the days of the Amal Almustaqbal event?") searches the
  // whole pool by words, ignoring the other filters, and jumps straight to the month/day.
  const searchResults = prefs.search.trim() ? [
    ...w.events.filter(e => matchesSearch(eventSearchText(e))).map(e => ({ kind: "event" as const, id: e.id, title: e.title, from: e.date, to: e.endDate ?? e.date, color: e.color })),
    ...taskPool.filter(x => matchesSearch(taskSearchText(x))).map(x => ({ kind: "task" as const, id: x.id, title: x.title, from: [x.dueDate, ...(x.extraDays ?? [])].sort()[0] ?? x.dueDate, to: [x.dueDate, ...(x.extraDays ?? [])].sort().at(-1) ?? x.dueDate, color: typeOf(x.typeId)?.color ?? "#5948e9" })),
  ].slice(0, 8) : [];
  const jumpTo = (date: string) => { setMonth(date.slice(0, 7) + "-01"); setDay(date); };
  const activeFilterCount = (prefs.people !== null ? 1 : 0) + (prefs.types.length ? 1 : 0) + (prefs.scope !== "all" ? 1 : 0) + (prefs.search.trim() ? 1 : 0);
  const toggleMarked = (date: string) => update({ marked: prefs.marked[date] ? Object.fromEntries(Object.entries(prefs.marked).filter(([d]) => d !== date)) : { ...prefs.marked, [date]: markColor } });
  const setMarked = (date: string, color: string) => { setMarkColor(color); update({ marked: { ...prefs.marked, [date]: color } }); };
  const first = new Date(`${month}T12:00:00Z`), next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1, 12));
  const weekStart = lang === "ar" ? 0 : 1; const shift = (first.getUTCDay() - weekStart + 7) % 7; const num = Math.ceil((shift + (Date.parse(next.toISOString().slice(0, 10)) - Date.parse(month)) / 86400000) / 7) * 7;
  const cells = Array.from({ length: num }, (_, i) => moveDay(month, i - shift));
  const show = (slot: Slot) => slot.kind === "event" ? openEvent(slot.recordId) : openTask(slot.recordId);
  const changeMonth = (amount: number) => { const date = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + amount, 1, 12)).toISOString().slice(0, 10); setMonth(date); setDay(date.slice(0, 7) === w.today.slice(0, 7) ? w.today : date); };
  const dayNames = lang === "ar" ? ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const Prev = lang === "ar" ? ChevronRight : ChevronLeft, Next = lang === "ar" ? ChevronLeft : ChevronRight;
  const rangeText = (from: string, to: string) => {
    const total = dayDistance(from, to) + 1;
    return total > 1 ? `${t("من", "From")} ${fmtDay(from, lang)} ${t("إلى", "to")} ${fmtDay(to, lang)} · ${t(`${total} يوم`, `${total} days`)}` : fmtDay(from, lang, "full");
  };
  return <div className="section-content"><PageTitle title={t("التقويم", "Calendar")} subtitle={t("مواعيد المهام والفعاليات في جدول واحد. اختر الأشخاص والأنواع، وستبقى الفلاتر محفوظة عند عودتك.", "Task deadlines and events in one place. Pick people and types — your filters stay saved when you return.")} extra={<>
    {permitted(w.me, "events") && <Button variant="primary" onClick={() => editEvent(undefined, day)}><Plus size={18} />{t("حدث جديد", "New event")}</Button>}
    <Button onClick={() => { document.body.classList.add("print-calendar"); setTimeout(() => window.print(), 60); }}><Printer size={16} />{t("طباعة التقويم", "Print calendar")}</Button>
  </>} />
    <section className="panel calendar-panel"><div className="calendar-toolbar"><div className="month-control"><IconButton icon={Prev} label={t("الشهر السابق", "Previous month")} onClick={() => changeMonth(-1)} /><h2>{fmtDay(month, lang, "month")}</h2><IconButton icon={Next} label={t("الشهر القادم", "Next month")} onClick={() => changeMonth(1)} /><Button onClick={() => { setMonth(w.today.slice(0, 7) + "-01"); setDay(w.today); }}>{t("اليوم", "Today")}</Button></div>
      <div className="calendar-filters no-print">
        <label className="inline-search cal-search"><Search size={16} /><input aria-label={t("ابحث عن حدث أو مهمة", "Search an event or task")} value={prefs.search} onChange={e => update({ search: e.target.value })} placeholder={t("ابحث بسرعة… مثال: مدرسة أمل المستقبل", "Quick search… e.g. Amal Almustaqbal")} /></label>
        {!isAdmin && followIds.length > 0 && <Button aria-pressed={prefs.showLinked} title={t("إظهار مهام الأشخاص المرتبطين بك الذين حددتهم الإدارة، أو إخفاؤها. يبقى اختيارك محفوظاً حتى تغيّره.", "Show or hide tasks of people linked to you by your admin. Your choice stays saved until you change it.")} onClick={() => update({ showLinked: !prefs.showLinked })}><UsersRound size={15} />{t("المرتبطون بي", "Linked people")}</Button>}
        <Button onClick={() => setFilterOpen(!filterOpen)} aria-expanded={filterOpen}><SlidersHorizontal size={15} />{t("الفلاتر", "Filters")}{activeFilterCount > 0 && <span className="tiny-count">{activeFilterCount}</span>}</Button>
        <label className="cal-toggle" title={t("إظهار خطوط على الأيام السابقة لليوم", "Hatch days before today")}><input type="checkbox" checked={prefs.highlightPast} onChange={e => update({ highlightPast: e.target.checked })} />{t("تمييز الأيام الماضية", "Highlight past days")}</label>
      </div></div>
      {searchResults.length > 0 && <div className="cal-search-results no-print"><strong>{t(`نتائج البحث عن «${prefs.search}»`, `Results for “${prefs.search}”`)}</strong>
        {searchResults.map(r => <button key={`${r.kind}-${r.id}`} onClick={() => jumpTo(r.from)} className="cal-result-row"><span className="type-icon" style={{ "--tone": r.color } as CSSProperties}>{r.kind === "event" ? <CalendarDays size={15} /> : <ListTodo size={15} />}</span><span><strong>{r.title}</strong><small>{rangeText(r.from, r.to)}</small></span><Arrow lang={lang} size={14} /></button>)}
      </div>}
      {prefs.search.trim() && !searchResults.length && <p className="muted small cal-no-results no-print">{t("لا نتائج مطابقة في المهام والأحداث.", "No matching tasks or events.")}<button className="text-link" onClick={() => update({ search: "" })}>{t("مسح البحث", "Clear search")}</button></p>}
      {filterOpen && <div className="cal-filter-panel no-print">
        <div className="cal-filter-group"><span>{t("النطاق", "Scope")}</span><div className="segmented">{([["all", t("الكل", "All")], ["mine", t("مهامي وأحداثي", "Mine only")], ["events", t("الأحداث فقط", "Events only")]] as const).map(([id, label]) => <button key={id} className={prefs.scope === id ? "active" : ""} onClick={() => update({ scope: id })}>{label}</button>)}</div>
          <small className="muted">{t("«مهامي وأحداثي» تُظهر ما أنشأته أو أُسند إليك أو دعيت إليه فقط.", "“Mine only” shows what you created, were assigned, or were invited to.")}</small></div>
        <div className="cal-filter-group"><span>{t("الأشخاص (يمكن اختيار أكثر من شخص)", "People (pick several)")}</span>
          <div className="cal-chip-row">{allowedPeople.map(p => { const on = peopleSet.has(p.id); return <button key={p.id} className={`cal-chip ${on ? "active" : ""}`} aria-pressed={on} onClick={() => update({ people: on ? effectivePeople.filter(id => id !== p.id) : [...effectivePeople, p.id] })}><Avatar person={p} size={21} />{p.name}{p.id === w.me.id && <small>· {t("أنا", "Me")}</small>}</button>; })}</div>
          <div className="button-cluster"><Button variant="ghost" onClick={() => update({ people: allowedPeople.map(p => p.id) })}>{t("كل من أتابع", "Everyone I follow")}</Button><Button variant="ghost" onClick={() => update({ people: [w.me.id] })}>{t("أنا فقط", "Only me")}</Button><Button variant="ghost" onClick={() => update({ people: null })}>{t("الافتراضي", "Default")}</Button></div>
          <small className="muted">{isAdmin ? t("اختر أي أشخاص لمتابعة مهامهم وأحداثهم في هذا التقويم.", "Pick any people to follow in this calendar view.") : followIds.length ? t(`تتابع حالياً: ${followIds.map(personName).filter(Boolean).join("، ")}. يحدد المدير الأشخاص الذين تظهر مهامهم وأحداثهم هنا.`, `Currently following: ${followIds.map(personName).filter(Boolean).join(", ")}. Your admin decides who appears here.`) : t("لم يحدد المدير أي شخص لمتابعته بعد، لذا يظهر عملك أنت فقط. اطلب من الإدارة إضافة مديرك العملي إن احتجت متابعته.", "Your admin has not set anyone for you to follow yet, so only your own work shows. Ask an admin to add your practical manager if needed.")}</small></div>
        <div className="cal-filter-group"><span>{t("الأنواع (يمكن اختيار أكثر من نوع)", "Types (pick several)")}</span>
          <div className="cal-chip-row">{w.types.map(x => { const on = prefs.types.includes(x.id); return <button key={x.id} className={`cal-chip ${on ? "active" : ""}`} aria-pressed={on} onClick={() => update({ types: on ? prefs.types.filter(id => id !== x.id) : [...prefs.types, x.id] })}><i className="cal-dot" style={{ backgroundColor: x.color }} />{localizedName(x, lang)}</button>; })}{!prefs.types.length && <span className="muted small">{t("لا نوع محدد = كل الأنواع", "No type picked = all types")}</span>}</div>
          <div className="button-cluster"><Button variant="ghost" onClick={() => update({ types: [] })}>{t("كل الأنواع", "All types")}</Button></div></div>
        <div className="cal-filter-group"><span>{t("أيام مميزة بلون", "Marked days")}</span><small className="muted">{t(`لديك ${Object.keys(prefs.marked).length} يوم مميز. انقر بالزر الأيمن على أي يوم لتحديده باللون المختار أو إلغائه، أو اختر اللون من منتقي اللون في لوحة اليوم المحدد.`, `You have ${Object.keys(prefs.marked).length} marked days. Right-click any day to tint it with the chosen colour or untint it, or pick a colour in the selected-day panel.`)} {Object.keys(prefs.marked).length > 0 && <button className="text-link" onClick={() => update({ marked: {} })}>{t("مسح الكل", "Clear all")}</button>}</small>
          <Choice label={t("تمييز الأيام الماضية بخطوط", "Hatch past days")} checked={prefs.highlightPast} onChange={highlightPast => update({ highlightPast })} /></div>
        {activeFilterCount > 0 && <div className="cal-filter-clear"><button className="text-link" onClick={() => update({ people: null, types: [], scope: "all", search: "" })}><X size={14} />{t("مسح كل الفلاتر", "Clear all filters")}</button></div>}
      </div>}
      <div className="calendar-key no-print"><span className="legend-event"><i />{t("حدث", "Event")}</span><span className="legend-due"><i />{t("تسليم مهمة", "Task due")}</span><span className="legend-span"><i />{t("أيام تنفيذ محددة", "Specific execution days")}</span><span className="legend-done"><s>{t("منجزة", "Done")}</s></span><span className="legend-marked"><i />{t("يوم مميز", "Marked day")}</span></div>
      <div className={`calendar-grid ${prefs.highlightPast ? "highlight-past" : ""}`} style={{ gridTemplateRows: `auto repeat(${cells.length / 7}, minmax(0, 1fr))` }}>{dayNames.map((d, i) => <div key={i} className="calendar-weekday" title={d}><span>{d}</span><small>{lang === "ar" ? ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"][i] : d}</small></div>)}
        {cells.map(date => { const list = byDay.get(date) ?? []; const markedColor = prefs.marked[date]; const past = date < w.today; return <div key={date} className={`calendar-cell ${date.slice(0, 7) !== month.slice(0, 7) ? "other-month" : ""} ${date === day ? "day-selected" : ""} ${date === w.today ? "day-today" : ""} ${past ? "past-day" : ""} ${markedColor ? "day-marked" : ""}`} style={markedColor ? { "--mark": markedColor } as CSSProperties : undefined} onContextMenu={e => { e.preventDefault(); toggleMarked(date); }} title={t("انقر بالزر الأيمن لتحديد هذا اليوم بلون فاتح", "Right-click to tint this day")}>
          <button className="calendar-day" aria-label={fmtDay(date, lang, "full")} aria-pressed={date === day} onClick={() => setDay(date)}><span>{Number(date.slice(-2))}</span><small className="mobile-day-items">{list.slice(0, 3).map(slot => <i key={slot.id} style={{ backgroundColor: slot.color }} />)}</small></button>
          <div className="calendar-cell-slots">{list.slice(0, 2).map(slot => <button key={slot.id} onClick={() => { setDay(date); show(slot); }} title={slot.title} className={`calendar-slot slot-${slot.kind} ${slot.done ? "slot-done" : ""}`} style={{ "--tone": slot.color } as CSSProperties}>{slot.kind === "event" ? <CalendarDays size={12} /> : <ListTodo size={12} />}{slot.done && <Check size={11} className="slot-check" />}<span>{slot.title}</span></button>)}
            {list.length > 2 && <button type="button" className="day-more" onClick={() => { setDay(date); document.getElementById("calendar-agenda")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }}>{t(`+${list.length - 2} أخرى`, `+${list.length - 2} more`)}</button>}</div></div>; })}
      </div></section>
    <section className="panel agenda" id="calendar-agenda"><PanelTitle title={fmtDay(day, lang, "full")} note={t("المهام والأحداث في اليوم المحدد", "Tasks and events on the selected day")} extra={<><span className="mark-picker"><Highlighter size={15} className="mark-picker-icon" /><span className="color-choice">{markColors.map(c => <button key={c} type="button" className={prefs.marked[day] === c ? "selected" : ""} style={{ "--swatch": c } as CSSProperties} aria-pressed={prefs.marked[day] === c} aria-label={t("تحديد اليوم بهذا اللون", "Mark this day with this color")} title={t("تحديد اليوم بهذا اللون", "Mark this day with this color")} onClick={() => setMarked(day, c)} />)}
      <label className="mark-custom" title={t("اختر أي لون مخصص", "Pick a custom color")}><input type="color" value={prefs.marked[day] ?? markColor} onChange={e => setMarked(day, e.target.value)} aria-label={t("اختر أي لون مخصص", "Pick a custom color")} /></label></span>
      {prefs.marked[day] && <Button onClick={() => toggleMarked(day)}><X size={14} />{t("إلغاء التحديد", "Unmark")}</Button>}</span>{permitted(w.me, "events") && <Button onClick={() => editEvent(undefined, day)}><Plus size={16} />{t("إضافة حدث", "Add event")}</Button>}</>} /><div className="agenda-items">{(byDay.get(day) ?? []).map(slot => <button className="agenda-row" key={slot.id} onClick={() => show(slot)}><span className="type-icon" style={{ "--tone": slot.color } as CSSProperties}>{slot.kind === "event" ? <CalendarDays size={17} /> : <ListTodo size={17} />}</span><span><strong className={slot.done ? "line-through" : ""}>{slot.title}</strong><small>{slot.kind === "event" ? `${t("حدث", "Event")} · ${slot.time}` : slot.kind === "start" ? t("بداية المهمة", "Task starts") : slot.kind === "span" ? t("يوم تنفيذ المهمة", "Task execution day") : slot.done ? t("تسليم المهمة · منجزة", "Task due · Done") : slot.late ? t("تسليم المهمة · متأخرة", "Task due · Overdue") : t("تسليم المهمة", "Task due")}</small></span><Arrow lang={lang} size={15} /></button>)}{!(byDay.get(day)?.length) && <Empty slim title={t("لا مواعيد في هذا اليوم", "Nothing scheduled for this day")} icon={CalendarDays} />}</div></section>
  </div>;
}
export function EventDetails({ event, close }: { event: TeamEvent; close: () => void }) {
  const { w, t, lang, editEvent, run } = useWork(); const [busy, setBusy] = useState(false); const allowed = permitted(w.me, "events") && (w.me.role === "admin" || w.me.id === event.creatorId);
  const multiDay = event.endDate && event.endDate > event.date;
  return <Modal title={event.title} subtitle={t("تفاصيل الحدث", "Event details")} lang={lang} close={close}><div className="modal-body stack">
    <div className="info-grid"><div><span>{multiDay ? t("من — إلى", "From — to") : t("التاريخ", "Date")}</span>{multiDay ? <><DateInline date={event.date} lang={lang} /><DateInline date={event.endDate!} lang={lang} /></> : <DateInline date={event.date} lang={lang} />}</div>{event.extraDays?.length ? <div><span>{t("أيام إضافية محددة", "Additional specific days")}</span><strong>{event.extraDays.map(d => fmtDay(d, lang)).join("، ")}</strong></div> : null}<div><span>{t("الوقت", "Time")}</span><strong className="flex-line"><Clock3 size={15} /><bdi>{event.time}</bdi></strong></div><div><span>{t("المكان", "Location")}</span><strong className="flex-line"><MapPin size={15} />{event.location || "—"}</strong></div><div><span>{t("النوع", "Type")}</span><strong>{localizedName(w.types.find(x => x.id === event.typeId), lang)}</strong></div></div>
    <p className="description muted">{event.description || t("لم يُضف وصف لهذا الحدث.", "No description for this event.")}</p>
    <div><h3>{t("المشاركون", "Participants")}</h3><div className="assignee-list">{event.participants.map(id => { const p = w.people.find(x => x.id === id); return <span className="person-pill" key={id}><Avatar person={p} size={25} />{p?.name ?? "—"}</span>; })}{!event.participants.length && <span className="muted">{t("لا مشاركين محددين", "No participants selected")}</span>}</div></div>
  </div>{allowed && <div className="modal-actions"><Button variant="ghost" className="text-danger" busy={busy} onClick={async () => { if (!window.confirm(t("حذف الحدث من التقويم؟", "Delete this event from the calendar?"))) return; setBusy(true); if (await run("removeEvent", { id: event.id, confirmed: true })) close(); setBusy(false); }}><Trash2 size={16} />{t("حذف", "Delete")}</Button><Button variant="primary" onClick={() => editEvent(event)}><Pencil size={16} />{t("تعديل الحدث", "Edit event")}</Button></div>}</Modal>;
}
export function EventEditor({ config, close }: { config: EventEditorConfig; close: () => void }) {
  const { w, t, lang, run } = useWork(); const [busy, setBusy] = useState(false);
  const [value, set] = useState(() => config.event ? { ...config.event, endDate: config.event.endDate ?? null } : { title: "", date: config.date ?? w.today, endDate: null as string | null, extraDays: [] as string[], time: "10:00", location: "", description: "", participants: [] as string[], typeId: null as string | null, color: colors[0] });
  async function submit(e: FormEvent) { e.preventDefault(); setBusy(true); if (await run("saveEvent", value, t("تم حفظ الحدث", "Event saved"))) close(); setBusy(false); }
  return <Modal title={config.event ? t("تعديل الحدث", "Edit event") : t("حدث جديد", "New event")} subtitle={t("أضف موعداً للفريق، وسيصل إشعار إلى المشاركين المحددين.", "Schedule a team event and notify the selected participants.")} lang={lang} close={close} wide><form onSubmit={submit}><div className="modal-body stack">
    <Field label={t("عنوان الحدث", "Event title")} required><input autoFocus maxLength={160} required value={value.title} onChange={e => set({ ...value, title: e.target.value })} /></Field>
    <div className="form-grid"><Field label={t("تاريخ البداية", "Start date")} required><input required type="date" value={value.date} onChange={e => set({ ...value, date: e.target.value, endDate: value.endDate && value.endDate < e.target.value ? null : value.endDate })} /></Field>
      <Field label={t("تاريخ النهاية (اختياري)", "End date (optional)")} hint={t("اتركه فارغاً ليوم واحد. عند تحديده يظهر الحدث بنفس اللون في كل يوم بين البداية والنهاية.", "Leave empty for one day. When set, the event appears in the same colour on every day in between.")}><input type="date" min={value.date} value={value.endDate ?? ""} onChange={e => set({ ...value, endDate: e.target.value || null })} /></Field></div>
    <DayPicker label={t("أيام إضافية محددة", "Additional specific days")} hint={t("أضف أياماً محددة أخرى يظهر فيها الحدث بجانب تاريخه ومداه — مثلاً 14 و15 و28 من الشهر دون بقية الأيام بينها.", "Add other specific days the event appears on besides its date and range — e.g. the 14th, 15th and 28th, without the days in between.")} addLabel={t("إضافة يوم", "Add day")} removeLabel={t("إزالة اليوم", "Remove day")} lang={lang} value={value.extraDays ?? []} onChange={extraDays => set({ ...value, extraDays })} />
    <div className="form-grid"><Field label={t("الوقت", "Time")} required><input required type="time" value={value.time} onChange={e => set({ ...value, time: e.target.value })} /></Field><Field label={t("المكان", "Location")}><input maxLength={160} value={value.location} onChange={e => set({ ...value, location: e.target.value })} /></Field></div>
    <Field label={t("الوصف", "Description")}><textarea rows={3} maxLength={3000} value={value.description} onChange={e => set({ ...value, description: e.target.value })} /></Field>
    <div className="field"><span>{t("المشاركون", "Participants")}</span><Picker ids={value.participants} people={w.people} onChange={participants => set({ ...value, participants })} none={t("اختر أعضاء الفريق…", "Choose team members…")} /></div>
    <Field label={t("النوع", "Type")}><select value={value.typeId ?? ""} onChange={e => set({ ...value, typeId: e.target.value || null })}><option value="">{t("بدون نوع", "No type")}</option>{w.types.map(x => <option key={x.id} value={x.id}>{localizedName(x, lang)}</option>)}</select></Field>
    <ColorChoice value={value.color} setValue={color => set({ ...value, color })} /></div><FooterActions lang={lang} close={close} busy={busy} /></form></Modal>;
}
export function ColorChoice({ value, setValue }: { value: string; setValue: (color: string) => void }) {
  const { t } = useWork(); return <div className="field"><span>{t("اللون", "Color")}</span><div className="color-choice">{colors.map(c => <button key={c} type="button" aria-label={c} aria-pressed={value === c} style={{ "--swatch": c } as CSSProperties} onClick={() => setValue(c)} className={value === c ? "selected" : ""} />)}<input aria-label={t("لون مخصص", "Custom color")} title={t("لون مخصص", "Custom color")} type="color" value={value} onChange={e => setValue(e.target.value)} /></div></div>;
}
