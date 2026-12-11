"use client";

import { useState, type CSSProperties } from "react";
import { ArrowUpLeft, ArrowUpRight, CalendarCheck2, CalendarDays, CircleAlert, CircleCheck, Clock3, EyeOff, Layers3, ListTodo, MapPin, Plus, Search, SlidersHorizontal, Sparkles, UsersRound, X } from "lucide-react";
import { activeTasks, isOverdue, permitted, priorities, priorityLabels, statuses, statusLabels, type Task } from "@/lib/model";
import { isShared, taskSearch, useWork } from "./context";
import { Arrow, AvatarGroup, Button, DateInline, Empty, fmtDay, localizedName, PageTitle, PanelTitle, PinMark, PriorityPill, Progress, StatusPill, TypeIcon } from "./ui";

const blankDashFilters = { query: "", who: "", status: "", priority: "", type: "" };

export default function Dashboard() {
  const { w, t, lang, newTask, goTasks, go, openTask, openEvent } = useWork();
  const isAdmin = w.me.role === "admin";
  const [tab, setTab] = useState("team");
  const [dashFilters, setDashFilters] = useState(blankDashFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [draftsOnly, setDraftsOnly] = useState(false);

  const tasks = activeTasks(w.tasks).filter(task => isShared(task) || task.creatorId === w.me.id);
  const team = isAdmin ? tasks.filter(isShared) : tasks;
  const mine = tasks.filter(task => task.assignees.includes(w.me.id));
  const drafts = tasks.filter(task => task.creatorId === w.me.id && !isShared(task));
  const today = tasks.filter(task => (task.dueDate === w.today || task.startDate === w.today) && task.status !== "completed");
  const done = tasks.filter(task => task.status === "completed");
  const late = tasks.filter(task => isOverdue(task, w.today));
  const completeRate = tasks.length ? Math.round(done.length * 100 / tasks.length) : 0;

  const stats = [
    { label: t("إجمالي المهام", "Total tasks"), value: team.length, note: t("المهام الموزّعة على الفريق", "Tasks shared with the team"), icon: Layers3, tone: "purple", filter: {} },
    { label: t("قيد التنفيذ", "In progress"), value: team.filter(task => task.status === "in_progress").length, note: t("مهام يعمل عليها الفريق", "Tasks the team is working on"), icon: Clock3, tone: "blue", filter: { status: "in_progress" } },
    { label: t("المهام المنجزة", "Completed tasks"), value: done.length, note: t(`${completeRate}% من إجمالي المهام`, `${completeRate}% of all tasks`), icon: CircleCheck, tone: "green", filter: { status: "completed" } },
    { label: t("المهام المتأخرة", "Overdue tasks"), value: late.length, note: late.length ? t("تحتاج إلى المتابعة", "Need your attention") : t("لا توجد مهام متأخرة", "No overdue tasks"), icon: CircleAlert, tone: "red", filter: { flag: "overdue" } },
  ];

  const peopleNames = (ids: string[]) => ids.map(id => w.people.find(p => p.id === id)?.name).filter(Boolean).join(lang === "ar" ? "، " : ", ") || "—";
  const peopleOptions = isAdmin ? w.people.filter(p => p.active || tasks.some(task => task.assignees.includes(p.id))) : [];
  const activeFilterCount = (["who", "status", "priority", "type"] as const).filter(k => Boolean(dashFilters[k])).length;
  const hasAnyFilter = Boolean(dashFilters.query.trim()) || activeFilterCount > 0 || draftsOnly;

  const base = draftsOnly ? drafts : tab === "mine" ? mine : tab === "today" ? today : tab === "late" ? late : tasks;
  const readings = base.filter(task =>
    taskSearch(task, dashFilters.query, w)
    && (!dashFilters.who || task.assignees.includes(dashFilters.who))
    && (!dashFilters.status || task.status === dashFilters.status)
    && (!dashFilters.priority || task.priority === dashFilters.priority)
    && (!dashFilters.type || task.typeId === dashFilters.type)
  );
  const byPin = (a: Task, b: Task) => Number(w.me.pins.includes(b.id)) - Number(w.me.pins.includes(a.id));
  const recent = [...readings].sort(byPin).slice(0, hasAnyFilter ? 12 : 6);

  const assignments = [...mine].sort((a, b) => (b.assignmentDates?.[w.me.id] ?? b.createdAt).localeCompare(a.assignmentDates?.[w.me.id] ?? a.createdAt));

  const upcomingItems = [
    ...w.events.filter(event => event.date >= w.today).map((event, idx) => ({
      kind: "event" as const,
      id: event.id,
      date: event.date,
      sortKey: `${event.date}T${event.time || "00:00"}`,
      title: event.title,
      time: event.time,
      location: event.location,
      peopleIds: event.participants.length ? event.participants : event.creatorId ? [event.creatorId] : [],
      accent: idx % 3,
    })),
    ...tasks.filter(task => task.dueDate >= w.today && task.status !== "completed").map(task => ({
      kind: "task" as const,
      id: task.id,
      date: task.dueDate,
      sortKey: `${task.dueDate}T23:59`,
      title: task.title,
      time: "",
      location: "",
      peopleIds: task.assignees,
      accent: 0,
    })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey)).slice(0, 6);

  const first = w.me.name.split(" ")[0];
  const FocusArrow = lang === "ar" ? ArrowUpLeft : ArrowUpRight;
  const viewAllFilters = {
    ...(draftsOnly ? {} : tab === "mine" ? { who: w.me.id } : tab === "today" ? { flag: "today" } : tab === "late" ? { flag: "overdue" } : {}),
    ...(dashFilters.query ? { query: dashFilters.query } : {}),
    ...(dashFilters.who ? { who: dashFilters.who } : {}),
    ...(dashFilters.status ? { status: dashFilters.status } : {}),
    ...(dashFilters.priority ? { priority: dashFilters.priority } : {}),
    ...(dashFilters.type ? { type: dashFilters.type } : {}),
  };

  return <div className="dashboard-content">
    <PageTitle title={t("لوحة التحكم", "Dashboard")} subtitle={isAdmin ? t("نظرة عامة على مهام الفريق ونشاطه في مكان واحد.", "An overview of your team’s tasks and activity.") : t("نظرة عامة على مهامك ومواعيدك القادمة.", "An overview of your tasks and what is coming up.")} extra={<>
      <span className="date-chip"><CalendarDays size={17}/>{fmtDay(w.today, lang, "full")}</span>
      {permitted(w.me, "create") && <Button variant="primary" onClick={() => newTask()}><Plus size={19}/>{t("مهمة جديدة", "New task")}</Button>}
    </>}/>
    <section className="welcome" aria-label={t("الترحيب", "Welcome")}>
      <div className="welcome-art" aria-hidden="true"><img src="/images/roboo-hero.webp" alt="" fetchPriority="high" onError={e => { e.currentTarget.style.display = "none"; }}/><span className="art-cross c1">+</span><span className="art-cross c2">+</span><span className="art-cross c3">✦</span></div>
      <div className="welcome-copy"><span className="welcome-chip"><Sparkles size={13}/>{t("مساحة عمل الفريق", "TEAM WORKSPACE")}</span>
        <h2>{t(`أهلاً بك، ${first}!`, `Welcome back, ${first}!`)} <span className="wave" aria-hidden="true">👋</span></h2>
        <p>{t("يوم جديد، وفرصة جديدة للإنجاز. لنرَ ما ينتظرك اليوم!", "A fresh day to make progress together. See what’s ahead for you!")}</p>
        <Button onClick={() => goTasks({ who: w.me.id })} className="welcome-button">{t("عرض مهامي", "View my tasks")}<Arrow lang={lang} size={15}/></Button>
      </div>
    </section>
    <section className="stats-grid" aria-label={t("إحصائيات المهام", "Task statistics")}>
      {stats.map(({ label, value, note, icon: Icon, tone, filter }) => <button type="button" className={`stat-card tone-${tone}`} key={tone} onClick={() => goTasks(filter)}>
        <div className="stat-top"><span className="stat-icon"><Icon size={21} strokeWidth={1.8}/></span><FocusArrow size={16} className="stat-arrow"/></div>
        <div className="stat-metric"><strong>{value}</strong><span>{label}</span></div><div className="stat-note">{note}</div>
      </button>)}
    </section>
    <div className="dashboard-grid">
      <section className="panel dashboard-tasks">
        <PanelTitle title={t("نظرة على المهام", "Task overview")} note={t("آخر المهام والتحديثات في مساحة العمل", "Latest tasks and updates in your workspace")} extra={<div className="button-cluster">
          <Button variant="secondary" onClick={() => setShowFilters(v => !v)} aria-expanded={showFilters}><SlidersHorizontal size={14}/>{t("فلترة", "Filter")}{(activeFilterCount > 0 || draftsOnly) && <span className="tiny-count">{activeFilterCount + (draftsOnly ? 1 : 0)}</span>}</Button>
          <button className="text-link" onClick={() => goTasks(viewAllFilters)}>{t("عرض الكل", "View all")} <Arrow lang={lang} size={15}/></button>
        </div>}/>
        <div className="dashboard-tabs" role="tablist" aria-label={t("نوع المهام", "Task groups")}>
          {[{ id: "team", title: t("مهام الفريق", "Team tasks"), num: tasks.length }, { id: "mine", title: t("مهامي", "My tasks"), num: mine.length }, { id: "today", title: t("مهام اليوم", "Today"), num: today.length }, { id: "late", title: t("المتأخرة", "Overdue"), num: late.length }].map(x => <button type="button" role="tab" aria-selected={x.id === tab && !draftsOnly} key={x.id} className={x.id === tab && !draftsOnly ? "active" : ""} onClick={() => { setDraftsOnly(false); setTab(x.id); }}>{x.title}<small>{x.num}</small></button>)}
          <button type="button" role="tab" aria-selected={draftsOnly} className={`draft-tab ${draftsOnly ? "active" : ""}`} onClick={() => setDraftsOnly(v => !v)}><EyeOff size={13}/>{t("مسوداتي", "My drafts")}<small>{drafts.length}</small></button>
        </div>
        {(showFilters || hasAnyFilter) && <div className="dash-filters">
          <label className="inline-search"><Search size={15}/><input aria-label={t("بحث في المهام", "Search tasks")} value={dashFilters.query} onChange={e => setDashFilters(f => ({ ...f, query: e.target.value }))} placeholder={t("بحث في المهام…", "Search tasks…")}/></label>
          {isAdmin && <select aria-label={t("المسؤول", "Assignee")} value={dashFilters.who} onChange={e => setDashFilters(f => ({ ...f, who: e.target.value }))}><option value="">{t("كل المسؤولين", "All assignees")}</option>{peopleOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          <select aria-label={t("الحالة", "Status")} value={dashFilters.status} onChange={e => setDashFilters(f => ({ ...f, status: e.target.value }))}><option value="">{t("كل الحالات", "All statuses")}</option>{statuses.map(s => <option key={s} value={s}>{t(...statusLabels[s])}</option>)}</select>
          <select aria-label={t("الأولوية", "Priority")} value={dashFilters.priority} onChange={e => setDashFilters(f => ({ ...f, priority: e.target.value }))}><option value="">{t("كل الأولويات", "All priorities")}</option>{priorities.map(p => <option key={p} value={p}>{t(...priorityLabels[p])}</option>)}</select>
          <select aria-label={t("النوع", "Type")} value={dashFilters.type} onChange={e => setDashFilters(f => ({ ...f, type: e.target.value }))}><option value="">{t("كل الأنواع", "All types")}</option>{w.types.map(tp => <option key={tp.id} value={tp.id}>{localizedName(tp, lang)}</option>)}</select>
          {hasAnyFilter && <button type="button" className="text-link" onClick={() => { setDashFilters(blankDashFilters); setDraftsOnly(false); }}><X size={13}/>{t("مسح", "Clear")}</button>}
        </div>}
        {recent.length ? <div className="table-scroll dash-table-scroll"><table className="data-table dash-table"><thead><tr><th>{t("المهمة", "Task")}</th><th>{t("المسؤولون", "Assignees")}</th><th>{t("الحالة", "Status")}</th><th>{t("الأولوية", "Priority")}</th><th>{t("التسليم", "Due")}</th></tr></thead><tbody>
          {recent.map(task => {
            const type = w.types.find(x => x.id === task.typeId);
            const draft = !isShared(task);
            return <tr key={task.id} onClick={() => openTask(task.id)}>
              <td><button className="task-row-title" onClick={e => { e.stopPropagation(); openTask(task.id); }}><TypeIcon item={type}/><span><strong>{task.title} <PinMark pinned={w.me.pins.includes(task.id)}/></strong><small>{draft ? <><EyeOff size={11}/> {t("مسودة خاصة", "Private draft")}</> : localizedName(type, lang)}</small></span></button></td>
              <td><div className="dash-assignees">{draft ? <span className="muted">{t("أنت فقط", "Only you")}</span> : <><AvatarGroup ids={task.assignees} people={w.people} size={23} limit={2}/><span>{peopleNames(task.assignees)}</span></>}</div></td>
              <td><StatusPill state={task.status} lang={lang}/></td>
              <td><PriorityPill priority={task.priority} lang={lang}/></td>
              <td><DateInline date={task.dueDate} lang={lang} overdue={isOverdue(task, w.today)}/></td>
            </tr>;
          })}
        </tbody></table></div> : <Empty slim icon={draftsOnly ? EyeOff : ListTodo} title={draftsOnly ? t("لا مسودات خاصة", "No private drafts") : t("لا توجد مهام في هذا العرض", "No tasks in this view")} note={hasAnyFilter ? t("جرّب تعديل خيارات الفلترة.", "Try adjusting the filters.") : t("ستظهر المهام هنا بعد إضافتها أو إسنادها.", "Tasks appear here once created or assigned.")}/>}
      </section>
      <section className="panel upcoming">
        <PanelTitle title={t("المواعيد القادمة", "Coming up")} note={t("المهام والفعاليات القادمة مع الفريق", "Upcoming deadlines and events with your team")} extra={<span className="calendar-panel-icon"><CalendarDays size={19}/></span>}/>
        <div className="upcoming-list">
          {upcomingItems.map(item => <button type="button" className={`upcoming-row ${item.kind === "event" ? `event-accent-${item.accent}` : ""}`} key={`${item.kind}-${item.id}`} onClick={() => item.kind === "event" ? openEvent(item.id) : openTask(item.id)}>
            <span className="event-date"><strong>{Number(item.date.slice(-2))}</strong><small>{fmtDay(item.date, lang, "day")}</small></span>
            <span className="upcoming-copy">
              <strong>{item.title}</strong>
              <small>
                {item.kind === "event" ? <><Clock3 size={13}/><bdi>{item.time}</bdi>{item.location && <><i/><MapPin size={13}/>{item.location}</>}</> : <><ListTodo size={13}/>{t("تسليم مهمة", "Task deadline")}</>}
                {item.peopleIds.length > 0 && <><i/><UsersRound size={12}/><span>{peopleNames(item.peopleIds)}</span></>}
              </small>
            </span>
          </button>)}
          {!upcomingItems.length && <Empty slim icon={CalendarCheck2} title={t("لا مواعيد قادمة", "Nothing coming up")}/>}
        </div>
        <div className="upcoming-footer"><button className="text-link" onClick={() => go("calendar")}><CalendarDays size={15}/>{t("فتح التقويم", "Open calendar")}<Arrow lang={lang} size={15}/></button></div>
      </section>
    </div>
    <div className="dashboard-grid dashboard-bottom">
      <section className="panel"><PanelTitle title={t("مهامي حسب الحالة", "My tasks by status")} note={t("توزيع المهام المسندة إليك", "How your assigned work is spread")} extra={<button className="text-link" onClick={() => goTasks({ who: w.me.id })}>{t("كل مهامي", "All my tasks")}<Arrow lang={lang} size={15}/></button>}/>
        <div className="project-mini-list">{statuses.map((status, i) => { const count = mine.filter(x => x.status === status).length; const tone = ["#94a3b8", "#4f7fe8", "#a275e2", "#2aab85"][i]; return <button key={status} className="project-mini" onClick={() => goTasks({ who: w.me.id, status })}><span className="type-icon" style={{ "--tone": tone } as CSSProperties}><ListTodo size={16}/></span><span><strong>{t(...statusLabels[status])}</strong><small>{t(`${count} مهمة`, `${count} tasks`)}</small></span><Progress value={mine.length ? Math.round(count * 100 / mine.length) : 0} color={tone} show/></button>; })}{!mine.length && <Empty slim icon={ListTodo} title={t("لا مهام مسندة إليك بعد", "No tasks assigned to you yet")}/>}</div>
      </section>
      <section className="panel"><PanelTitle title={t("مسندة إليك حديثاً", "Recently assigned to you")} note={t("آخر مهام انضممت إليها", "The latest tasks you’re assigned to")}/><div className="project-mini-list">{assignments.slice(0, 6).map(task => <button className="project-mini assignment-mini" key={task.id} onClick={() => openTask(task.id)}><TypeIcon item={w.types.find(type => type.id === task.typeId)}/><span><strong>{task.title}</strong><small>{fmtDay(task.dueDate, lang)}</small></span><AvatarGroup ids={task.assignees} people={w.people} size={24}/></button>)}{!mine.length && <Empty slim title={t("لا مهام مسندة حديثاً", "No recent assignments")}/>}</div></section>
    </div>
  </div>;
}
