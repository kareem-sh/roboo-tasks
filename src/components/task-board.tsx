"use client";

import { useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Clock3, Columns3, Eye, EyeOff, Filter, GripVertical, List, ListTodo, MessageSquare, PanelsTopLeft, Pencil, Pin, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { activeTasks, canEdit, canProgress, isOverdue, permitted, priorities, priorityLabels, related, statuses, statusLabels, type Person, type Status, type Task } from "@/lib/model";
import { blankFilters, type Filters, isShared, taskSearch, useWork } from "./context";
import { Avatar, AvatarGroup, Button, DateInline, duration, Empty, Field, IconButton, localizedName, PageTitle, PinMark, PriorityPill, Progress, StatusPill, TaxPill, TypeIcon } from "./ui";

type Mode = "people" | "status" | "table";
const names = { title: ["المهمة", "Task"], type: ["النوع", "Type"], people: ["المسؤولون", "Assignees"], status: ["الحالة", "Status"], priority: ["الأولوية", "Priority"], start: ["البداية", "Start"], due: ["التسليم", "Due"], time: ["الوقت", "Time"], progress: ["الإنجاز", "Progress"], tags: ["الوسوم", "Tags"] } as const;
const defaultColumns = Object.keys(names) as (keyof typeof names)[];
type ColumnName = (typeof defaultColumns)[number];
export default function TaskBoard({ seed = {} }: { seed?: Partial<Filters> }) {
  const { w, t, lang, newTask, run } = useWork();
  const isAdmin = w.me.role === "admin";
  const [filters, setFilters] = useState<Filters>(() => ({ ...blankFilters, ...seed }));
  const [mode, setMode] = useState<Mode>(() => isAdmin ? "people" : "status"); const [filterOpen, setFilterOpen] = useState(false);
  const activeMode: Mode = !isAdmin && mode === "people" ? "status" : mode;
  /** Which column the board focuses on; `null` means "show every column". */
  const [focus, setFocus] = useState<string | null>(null);
  const [hideAll, setHideAll] = useState(false);
  const [selection, setSelection] = useState<{ id: string; from: string } | null>(null);
  const [target, setTarget] = useState<string | null>(null); const drag = useRef<{ id: string; from: string } | null>(null);
  // Every task on this board is either shared with its assignee or a personal draft of the signed-in member.
  const visible = activeTasks(w.tasks)
    .filter(task => taskSearch(task, filters.query, w)
    && (!filters.who || task.assignees.includes(filters.who)) && (!filters.status || task.status === filters.status)
    && (!filters.type || task.typeId === filters.type) && (!filters.priority || task.priority === filters.priority)
    && (!filters.tag || task.tagIds.includes(filters.tag))
    && (!filters.start || task.startDate === filters.start) && (!filters.due || task.dueDate === filters.due)
    && (filters.flag === "overdue" ? isOverdue(task,w.today) : filters.flag === "pinned" ? w.me.pins.includes(task.id) : filters.flag === "today" ? task.status !== "completed" && [task.startDate,task.dueDate].includes(w.today) : filters.flag === "mine" ? task.creatorId === w.me.id : true));
  // When filtering by assignee, each task is only shown for the person you filtered on.
  const list = filters.who ? visible.map(task => task.assignees.includes(filters.who) ? { ...task, assignees: [filters.who] } : task) : visible;
  // While filtering by a member the board narrows itself to that member: the all-tasks column steps aside
  // and every other member's column dims out, so shared tasks never look like they belong to someone else.
  const assigneeFocus = activeMode === "people" && filters.who ? filters.who : null;
  const hideAllColumn = hideAll || !!assigneeFocus;
  const columns: { id: string; label: string; person?: Person; status?: Status }[] = [
    ...(!hideAllColumn ? [{ id: "all", label: isAdmin ? t("كل المهام", "All tasks") : t("مهامي", "My tasks") }] : []),
    ...(activeMode === "people" ? w.people.filter(p => p.active).map(p => ({ id: p.id, label: p.name, person: p })) : statuses.map(s => ({ id: s, label: t(...statusLabels[s]), status:s }))),
  ];
  const focused = focus && columns.some(c => c.id === focus) ? focus : null;
  const shownColumns = focused ? columns.filter(c => c.id === focused) : columns;
  const dimmed = (id: string) => !!assigneeFocus && id !== assigneeFocus && id !== "all";
  const countFilters = (Object.keys(filters) as (keyof Filters)[]).filter(k => k !== "query" && filters[k]).length;
  const peopleOptions = w.people.filter(p => p.active || w.tasks.some(task => task.assignees.includes(p.id)));
  const set = (key: keyof Filters, value: string) => setFilters(f => ({ ...f, [key]: value }));
  const setWho = (value: string) => { set("who", value); if (activeMode === "people") setFocus(value || null); };
  async function place(section: string, anchor: string | null, source: { id: string; from: string } | null) {
    if (!source || activeMode === "table") return;
    const task = list.find(x => x.id === source.id); if (!task || anchor === task.id) return;
    const ok = await run("drop", { ...source, revision: task.revision, mode: activeMode, to: section, beforeId: anchor }, t("تم تحديث اللوحة", "Board updated"));
    if (ok) setSelection(null);
  }
  function onDrop(e: DragEvent, id: string, anchor: string | null) { e.preventDefault(); e.stopPropagation(); setTarget(null); const src = drag.current; drag.current = null; void place(id, anchor, src); }
  function canPlace(task: Task, id: string) { return id === "all" || (activeMode === "people" ? task.assignees.includes(id) || (!isShared(task) && canEdit(w.me,task)) : task.status === id || canProgress(w.me,task)); }
  const moving = selection && list.find(task => task.id === selection.id);
  const showAll = () => { setFilters(blankFilters); setFocus(null); setHideAll(false); };
  const viewModes = isAdmin
    ? ([{ id:"people", icon:Columns3, label:t("حسب الأعضاء", "By member") }, { id:"status", icon:PanelsTopLeft, label:t("حسب الحالة", "By status") }, { id:"table", icon:List, label:t("جدول", "Table") }] as const)
    : ([{ id:"status", icon:PanelsTopLeft, label:t("حسب الحالة", "By status") }, { id:"table", icon:List, label:t("جدول", "Table") }] as const);
  const changeColumn = (id: string) => { setFocus(id); setFilterOpen(false); };
  return <div className="section-content">
    <PageTitle title={t("المهام", "Tasks")} subtitle={isAdmin ? t("نظّم العمل ووزّع المهام وتابع تقدّم فريقك.", "Organize work, assign tasks, and follow team progress.") : t("مهامك المسندة إليك ومهامك الخاصة، مرتّبة وواضحة.", "Your assigned tasks and your own drafts, clearly organized.")} extra={permitted(w.me,"create") && <Button variant="primary" onClick={() => newTask()}><Plus size={18}/>{t("مهمة جديدة", "New task")}</Button>}/>
    <section className="panel board-controls">
      <div className="board-toolbar"><div className="segmented" aria-label={t("طريقة العرض", "View mode")}>
        {viewModes.map(({id, icon:Icon,label}) => <button key={id} aria-pressed={activeMode === id} className={activeMode === id ? "active" : ""} onClick={() => { setMode(id); setFocus(null); setSelection(null); }}><Icon size={16}/>{label}</button>)}
      </div><div className="board-toolbar-end"><label className="inline-search"><Search size={17}/><input aria-label={t("بحث في المهام", "Search tasks")} value={filters.query} onChange={e => set("query",e.target.value)} placeholder={t("بحث في المهام…", "Search tasks…")}/></label><Button onClick={() => setFilterOpen(!filterOpen)} aria-expanded={filterOpen}><SlidersHorizontal size={16}/>{t("الفلاتر", "Filters")}{countFilters > 0 && <span className="tiny-count">{countFilters}</span>}</Button></div></div>
      {filterOpen && <div className="filter-grid">
        <Field label={t("المسؤول", "Assignee")} hint={t("عند اختيار عضو يُعرض عموده وبطاقاته فقط.", "Picking a member shows only their column and cards.")}><select value={filters.who} onChange={e => setWho(e.target.value)}><option value="">{t("الجميع", "Everyone")}</option>{peopleOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label={t("الحالة", "Status")}><select value={filters.status} onChange={e => set("status", e.target.value)}><option value="">{t("كل الحالات", "All statuses")}</option>{statuses.map(s => <option value={s} key={s}>{t(...statusLabels[s])}</option>)}</select></Field>
        <Field label={t("النوع", "Type")}><select value={filters.type} onChange={e => set("type", e.target.value)}><option value="">{t("كل الأنواع", "All types")}</option>{w.types.map(x => <option key={x.id} value={x.id}>{localizedName(x,lang)}</option>)}</select></Field>
        <Field label={t("الأولوية", "Priority")}><select value={filters.priority} onChange={e => set("priority", e.target.value)}><option value="">{t("كل الأولويات", "All priorities")}</option>{priorities.map(x => <option key={x} value={x}>{t(...priorityLabels[x])}</option>)}</select></Field>
        <Field label={t("الوسم", "Tag")}><select value={filters.tag} onChange={e => set("tag", e.target.value)}><option value="">{t("كل الوسوم", "All tags")}</option>{w.tags.map(x => <option key={x.id} value={x.id}>{localizedName(x,lang)}</option>)}</select></Field>
        <Field label={t("تاريخ البداية", "Start date")}><input type="date" value={filters.start} onChange={e => set("start",e.target.value)}/></Field>
        <Field label={t("تاريخ التسليم", "Due date")}><input type="date" value={filters.due} onChange={e => set("due",e.target.value)}/></Field>
        <Field label={t("عرض سريع", "Quick filter")}><select value={filters.flag} onChange={e => set("flag",e.target.value)}><option value="">{t("كل المهام", "All tasks")}</option><option value="mine">{t("مهامي التي أنشأتها", "Tasks I created")}</option><option value="pinned">{t("المثبتة", "Pinned")}</option><option value="overdue">{t("المتأخرة", "Overdue")}</option><option value="today">{t("مهام اليوم", "Today")}</option></select></Field>
      </div>}
      {(countFilters > 0 || filters.query) && <div className="filter-summary">{t(`${list.length} مهمة مطابقة`, `${list.length} matching tasks`)}<button className="text-link" onClick={showAll}><X size={14}/>{t("مسح الفلاتر", "Clear filters")}</button></div>}
    </section>
    {activeMode !== "table" && <div className="board-columns-bar">
      <div className="board-columns-picker"><Field label={t("اعرض عمود", "Show column")}><select value={focused ?? ""} onChange={e => changeColumn(e.target.value)}><option value="">{t("كل الأعمدة", "All columns")}</option>{columns.filter(c => c.id !== "all" || !hideAllColumn).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
      {focused && <Button variant="ghost" onClick={() => setFocus(null)}><X size={14}/>{t("إظهار الكل", "Show all")}</Button>}
      {assigneeFocus && <span className="filter-chip"><Filter size={13}/>{t(`عمود ${peopleOptions.find(p => p.id === filters.who)?.name ?? ""} فقط`, `Only ${peopleOptions.find(p => p.id === filters.who)?.name ?? ""}`)}<button className="text-link" onClick={() => setWho("")}>{t("إلغاء", "Reset")}</button></span>}</div>
      <Button variant="ghost" onClick={() => { setHideAll(!hideAll); if (!hideAll) setFocus(null); }} aria-pressed={hideAllColumn}><Eye size={15}/>{hideAllColumn ? t("إظهار عمود كل المهام", "Show all-tasks column") : t("إخفاء عمود كل المهام", "Hide all-tasks column")}</Button>
    </div>}
    {moving && <div className="move-bar"><span><strong>{moving.title}</strong> · {t("اختر عموداً للنقل أو موضعاً قبل إحدى البطاقات.", "Choose a column or place it before another card.")}</span><select aria-label={t("انقل إلى العمود", "Move to column")} value="" onChange={e => { if(e.target.value) void place(e.target.value,null,selection); }}><option value="">{t("انقل إلى…", "Move to…")}</option>{columns.filter(col => canPlace(moving,col.id)).map(col => <option key={col.id} value={col.id}>{col.label}</option>)}</select><IconButton icon={X} label={t("إلغاء النقل", "Cancel move")} onClick={() => setSelection(null)}/></div>}
    {activeMode === "table" ? <TaskTable tasks={list} /> : <>
      <div className="board-mobile-select"><Field label={t("العمود", "Column")}><select value={focused ?? "all"} onChange={e => setFocus(e.target.value === "all" ? null : e.target.value)}>{columns.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field></div>
      <div className="kanban" aria-label={t("لوحة المهام", "Task board")}>
        {shownColumns.map(col => { const order = w.me.board[`${activeMode}:${col.id}`] ?? []; const ranks = new Map(order.map((id,i) => [id,i])); const pinned = new Set(w.me.pins);
          const items = list.filter(task => col.id === "all" || (activeMode === "people" ? task.assignees.includes(col.id) : task.status === col.id)).sort((a,b) => Number(pinned.has(b.id))-Number(pinned.has(a.id)) || (ranks.get(a.id) ?? 1e7)-(ranks.get(b.id) ?? 1e7));
          const draftCount = items.filter(task => !isShared(task)).length;
          return <section key={col.id} className={`kanban-column ${focused===col.id || assigneeFocus===col.id ? "column-focused" : ""} ${dimmed(col.id) ? "column-dimmed" : ""} ${target === col.id ? "drop-target" : ""}`} onDragOver={e => { if(drag.current){ e.preventDefault(); e.dataTransfer.dropEffect="move"; setTarget(col.id); } }} onDrop={e => onDrop(e,col.id,null)}>
            <header className="kanban-heading"><div>{col.person ? <Avatar person={col.person} size={26}/> : col.status ? <span className={`column-dot status-${col.status}`}/> : <span className="type-icon"><Columns3 size={15}/></span>}<strong>{col.label}</strong><span className="tiny-count">{items.length}</span>{col.id === "all" && draftCount > 0 && <span className="draft-count" title={t("مهام خاصة لم تُوزّع بعد", "Private drafts not shared yet")}>{draftCount}</span>}</div><div className="column-actions"><IconButton icon={focused === col.id ? X : Eye} label={focused === col.id ? t("عرض كل الأعمدة", "Show all columns") : t(`اعرض عمود ${col.label} فقط`, `Show only ${col.label}`)} onClick={() => setFocus(focused === col.id ? null : col.id)}/>{permitted(w.me,"create") && <IconButton icon={Plus} label={t(`أضف مهمة إلى ${col.label}`, `Add task to ${col.label}`)} onClick={() => newTask(col.person ? { owner:{ assignees:[col.id] } } : col.status ? { status:col.status } : undefined)}/>}</div></header>
            {!items.length && <div className="drop-empty"><ListTodo size={20}/>{dimmed(col.id) ? t("اخترت عضواً آخر في الفلتر", "Another member is selected in the filter") : t("لا توجد مهام", "No tasks here")}</div>}
            {items.map(task => <div key={task.id} className={selection?.id === task.id && selection.from === col.id ? "card-selected" : ""} draggable onDragStart={e => { drag.current={id:task.id,from:col.id}; e.dataTransfer.effectAllowed="move"; e.dataTransfer.setData("text/plain",task.id); }} onDragEnd={() => { drag.current=null; setTarget(null); }} onDrop={e => onDrop(e,col.id,task.id)}>
              {moving && moving.id !== task.id && canPlace(moving,col.id) && <button className="insert-before" onClick={() => void place(col.id,task.id,selection)}><ArrowDown size={13}/>{t("ضع قبل هذه المهمة", "Place before this task")}</button>}
              <TaskCard task={task} select={() => setSelection({id:task.id,from:col.id})} singlePerson={filters.who || undefined}/>
            </div>)}
          </section>;
        })}
      </div>
    </>}
  </div>;
}
export function TaskCard({ task, select, singlePerson }: { task: Task; select: () => void; singlePerson?: string }) {
  const { w, t, lang, openTask, editTask, run } = useWork(); const type = w.types.find(x => x.id === task.typeId); const late = isOverdue(task,w.today); const pinned = w.me.pins.includes(task.id);
  const editable = !task.deletedAt && canEdit(w.me, task); const draft = !isShared(task);
  const person = singlePerson ? w.people.find(p => p.id === singlePerson) : undefined;
  return <article className={`task-card ${late ? "task-card-late" : ""} ${draft ? "task-card-draft" : ""}`} onClick={e => { if (!(e.target as HTMLElement).closest("button")) openTask(task.id); }} style={{ "--tone": type?.color ?? "var(--brand)" } as CSSProperties}>
    <header><div>{type && <TaxPill item={type} lang={lang}/>}<PinMark pinned={pinned}/>{draft && <span className="draft-pill" title={t("خاصة بك ولم تُوزّع بعد", "Private to you, not shared yet")}><EyeOff size={12}/>{t("خاصة", "Private")}</span>}</div><div>{editable && <IconButton size={14} icon={Pencil} label={t("تعديل المهمة", "Edit task")} onClick={() => editTask(task)}/>}{(w.me.role === "admin" || related(w.me,task)) && <IconButton size={14} icon={Pin} className={pinned ? "is-pinned" : ""} label={pinned ? t("إزالة التثبيت", "Unpin") : t("تثبيت شخصي", "Pin for me")} onClick={() => void run("pin",{id:task.id},false)}/>}<IconButton icon={GripVertical} className="card-grip" size={15} label={t("نقل أو ترتيب", "Move or reorder")} onClick={select}/></div></header>
    <button className="card-title" onClick={() => openTask(task.id)}>{task.title}</button>
    <div className="card-status"><StatusPill state={task.status} lang={lang}/><PriorityPill priority={task.priority} lang={lang}/></div>
    <div className="card-progress"><Progress value={task.progress} show label={t("نسبة الإنجاز", "Task progress")}/></div>
    {task.tagIds.length > 0 && <div className="tag-list">{w.tags.filter(x => task.tagIds.includes(x.id)).slice(0,4).map(x => <TaxPill item={x} key={x.id} lang={lang}/>)}{task.tagIds.length > 4 && <span className="muted">+{task.tagIds.length-4}</span>}</div>}
    <div className="card-bottom">{person ? <span className="person-pill"><Avatar person={person} size={26}/>{person.name}</span> : <AvatarGroup ids={task.assignees} people={w.people}/>}<span className="card-date"><DateInline date={task.dueDate} lang={lang} overdue={late}/>{late && <small>{t("متأخرة", "Overdue")}</small>}</span></div>
    <div className="card-counts"><span className="card-time" title={t("وقت تنفيذ المهمة", "Task execution time")}><Clock3 size={13}/><bdi dir={lang === "ar" ? "rtl" : "ltr"}>{duration(task.seconds, lang)}</bdi></span>{task.subCount > 0 && <span><ListTodo size={13}/><bdi>{task.subDone}/{task.subCount}</bdi></span>}{task.commentCount > 0 && <span><MessageSquare size={13}/>{task.commentCount}</span>}</div>
  </article>;
}
export function TaskTable({ tasks, trash = false }: { tasks: Task[]; trash?: boolean }) {
  const { w, lang, t, openTask, run } = useWork(); const [sort, setSort] = useState<{key:ColumnName; desc:boolean} | null>(null);
  const [customize, setCustomize] = useState(false); const dragging = useRef<ColumnName | null>(null);
  const isAdmin = w.me.role === "admin";
  // Members only see their own assignee column on the board, so the table hides it for them too.
  const allCols = defaultColumns;
  const baseCols = isAdmin ? defaultColumns : defaultColumns.filter(x => x !== "people");
  const saved = w.me.board.table?.filter(x => allCols.includes(x as ColumnName)) as ColumnName[] | undefined;
  const mergedSaved = saved?.length ? [...saved, ...allCols.filter(x => !saved.includes(x))] : baseCols;
  const [local, setLocal] = useState<ColumnName[] | null>(null);
  const keys = local ?? mergedSaved;
  const nameOf = (id: string) => w.people.find(p => p.id === id)?.name ?? "";
  function compareValue(task: Task, key: ColumnName): string | number {
    switch(key) {
      case "title": return task.title; case "type": return localizedName(w.types.find(x => x.id === task.typeId),lang); case "people": return nameOf(task.assignees[0]);
      case "status": return statuses.indexOf(task.status); case "priority": return priorities.indexOf(task.priority); case "progress": return task.progress;
      case "start": return task.startDate ?? ""; case "due": return task.dueDate; case "time": return task.seconds;
      case "tags": return w.tags.filter(x => task.tagIds.includes(x.id)).map(x => localizedName(x,lang)).join(", ");
    }
  }
  const rows = [...tasks].sort((a,b) => { const pinned = Number(w.me.pins.includes(b.id)) - Number(w.me.pins.includes(a.id)); if (pinned || !sort) return pinned; const x=compareValue(a,sort.key),y=compareValue(b,sort.key); return (typeof x === "number" && typeof y === "number" ? x-y : String(x).localeCompare(String(y), lang)) * (sort.desc ? -1 : 1); });
  async function move(key: ColumnName, direction: number) {
    const index = keys.indexOf(key); const to = index + direction;
    if (to < 0 || to >= keys.length || !allCols.includes(keys[to])) return;
    const next = [...keys]; const [item] = next.splice(index, 1); next.splice(to, 0, item); setLocal(next);
    await run("tableOrder", [...next, ...allCols.filter(x => !next.includes(x))], false); setLocal(null);
  }
  function cell(task: Task, key: ColumnName): ReactNode {
    switch(key) {
      case "title": return <button className="task-row-title" onClick={() => openTask(task.id)}><TypeIcon item={w.types.find(type => type.id === task.typeId)}/><span><strong>{task.title} <PinMark pinned={w.me.pins.includes(task.id)}/></strong>{isOverdue(task,w.today) && <small className="date-late">{t("متأخرة", "Overdue")}</small>}{!isShared(task) && <small className="draft-inline">{t("خاصة", "Private")}</small>}</span></button>;
      case "type": { const type=w.types.find(x => x.id === task.typeId); return type ? <TaxPill item={type} lang={lang}/> : "—"; }
      case "people": return <AvatarGroup ids={task.assignees} people={w.people}/>;
      case "status": return <StatusPill state={task.status} lang={lang}/>;
      case "priority": return <PriorityPill priority={task.priority} lang={lang}/>;
      case "start": return task.startDate ? <DateInline date={task.startDate} lang={lang}/> : "—";
      case "due": return <DateInline date={task.dueDate} lang={lang} overdue={isOverdue(task,w.today)}/>;
      case "time": return <span className="table-time"><Clock3 size={13}/><bdi dir={lang === "ar" ? "rtl" : "ltr"}>{duration(task.seconds, lang)}</bdi></span>;
      case "progress": return <div className="table-progress"><Progress value={task.progress} show/></div>;
      case "tags": return <div className="tag-list">{w.tags.filter(x => task.tagIds.includes(x.id)).map(tag => <TaxPill key={tag.id} item={tag} lang={lang}/>)}</div>;
    }
  }
  return <section className="panel task-table-panel">
    <div className="table-tools"><span>{t(`${rows.length} مهمة`, `${rows.length} tasks`)}</span><Button variant="ghost" aria-expanded={customize} onClick={() => setCustomize(!customize)}><SlidersHorizontal size={15}/>{t("ترتيب الأعمدة", "Column order")}<ChevronDown size={14}/></Button></div>
    {customize && <div className="column-settings">{keys.map((key,i) => <div key={key}><span>{t(names[key][0],names[key][1])}</span><IconButton icon={ArrowUp} size={13} disabled={i===0} label={t("تقديم العمود", "Move column earlier")} onClick={() => void move(key,-1)}/><IconButton icon={ArrowDown} size={13} disabled={i===keys.length-1} label={t("تأخير العمود", "Move column later")} onClick={() => void move(key,1)}/></div>)}</div>}
    {rows.length ? <div className="table-scroll"><table className="data-table full-table"><thead><tr>{keys.map(key => <th key={key} aria-sort={sort?.key === key ? sort.desc ? "descending" : "ascending" : "none"} draggable onDragStart={e => { dragging.current=key; e.dataTransfer.setData("text/plain",key); }} onDragOver={e => { if(dragging.current) e.preventDefault(); }} onDrop={e => { e.preventDefault(); const from = dragging.current; dragging.current=null; if (!from || from === key) return; const next = [...keys]; const [item] = next.splice(next.indexOf(from),1); next.splice(next.indexOf(key),0,item); setLocal(next); void run("tableOrder",[...next, ...allCols.filter(x => !next.includes(x))],false).then(()=>setLocal(null)); }} onDragEnd={() => { dragging.current=null; }}><button onClick={() => setSort({ key, desc:sort?.key===key ? !sort.desc : false })}>{t(names[key][0],names[key][1])}{sort?.key === key && (sort.desc ? <ArrowDown size={13}/> : <ArrowUp size={13}/>)}</button></th>)}</tr></thead><tbody>{rows.map(task => <tr key={task.id}>{keys.map(key => <td key={key}>{cell(task,key)}</td>)}</tr>)}</tbody></table></div> : <Empty title={t("لا توجد مهام مطابقة", "No matching tasks")} note={t("جرّب تغيير البحث أو الفلاتر.", "Try changing your search or filters.")} icon={ListTodo}/>}
  </section>;
}
export function TrashLibrary() {
  const { w,t } = useWork(); const [q,setQ]=useState("");
  const list=w.tasks.filter(task => task.deletedAt && taskSearch(task,q,w));
  return <div className="section-content"><PageTitle title={t("سلة المحذوفات", "Trash")} subtitle={t(`يمكن استعادة المهام المحذوفة خلال ${w.settings.retention} يوماً.`, `Deleted tasks can be restored within ${w.settings.retention} days.`)} extra={<label className="inline-search standalone-search"><Search size={17}/><input aria-label={t("بحث", "Search")} placeholder={t("ابحث عن مهمة…", "Find a task…")} value={q} onChange={e=>setQ(e.target.value)}/></label>}/>{list.length ? <TaskTable tasks={list} trash/> : <section className="panel"><Empty icon={Trash2} title={q ? t("لا نتائج", "No results") : t("سلة المحذوفات فارغة", "Trash is empty")} note={t("يمكنك إدارة المهمة من نافذة تفاصيلها.", "Manage a task from its detail drawer.")}/></section>}</div>;
}
