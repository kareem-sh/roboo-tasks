"use client";

import { useState } from "react";
import { BarChart3, CircleAlert, CircleCheck, Clock3, Download, FileSpreadsheet, Layers3, ListTodo, Printer, UserCheck, UsersRound } from "lucide-react";
import { isOverdue, priorities, priorityLabels, statuses, statusLabels, type Lang, type Person, type Task, type Workspace } from "@/lib/model";
import { useWork, type Translate } from "./context";
import { downloadBlob } from "./excel-import";
import { Avatar, Button, DateInline, duration, Empty, Field, localizedName, PageTitle, PanelTitle, PriorityPill, Progress, StatusPill, TypeIcon } from "./ui";

const statusColors = ["#9ba7bb", "#4b83e9", "#a275e2", "#2aab85"];
const priorityColors = ["#8596a7", "#e0a34f", "#e87753", "#d74963"];

type Metric = { label: string; value: number; color: string };
type ReportPerson = { id: string; name: string; total: number; done: number; late: number; seconds: number };
type ReportMode = "team" | "member";

let cachedFontBase64: string | null = null;

async function loadReportFontBase64(): Promise<string> {
  if (cachedFontBase64) return cachedFontBase64;
  const fontResponse = await fetch("/fonts/Amiri-Regular.ttf");
  if (!fontResponse.ok) throw new Error("Report font unavailable");
  const font = new Uint8Array(await fontResponse.arrayBuffer());
  let binary = "";
  for (let i = 0; i < font.length; i += 8192) {
    binary += String.fromCharCode(...font.subarray(i, i + 8192));
  }
  cachedFontBase64 = btoa(binary);
  return cachedFontBase64;
}

export default function Reports() {
  const { w, t, lang, toast, openTask } = useWork();
  const selectablePeople = w.people.filter(p => p.username || w.tasks.some(task => !task.deletedAt && task.assignees.includes(p.id)));
  const defaultMemberId = selectablePeople.find(p => p.role === "member" && p.active)?.id ?? selectablePeople[0]?.id ?? w.me.id;

  const [mode, setMode] = useState<ReportMode>("team");
  const [memberId, setMemberId] = useState<string>(defaultMemberId);
  const [f, set] = useState({ from: "", to: "", type: "", status: "", project: "" });
  const [exporting, setExporting] = useState("");

  const activeMember = selectablePeople.find(p => p.id === memberId) ?? selectablePeople[0] ?? w.me;
  const effectiveMemberId = activeMember?.id ?? w.me.id;

  const tasks = w.tasks.filter(x =>
    !x.deletedAt
    && (mode === "team" || x.assignees.includes(effectiveMemberId))
    && (!f.from || x.dueDate >= f.from)
    && (!f.to || x.dueDate <= f.to)
    && (!f.status || x.status === f.status)
    && (!f.type || x.typeId === f.type)
    && (!f.project || x.projectId === f.project)
  );

  const setIds = new Set(tasks.map(x => x.id));
  const logged = w.timeByPerson.filter(x => setIds.has(x.taskId) && (mode === "team" || x.userId === effectiveMemberId));
  const seconds = logged.reduce((a, x) => a + x.seconds, 0);
  const memberTaskTime = (taskId: string) => w.timeByPerson.filter(x => x.taskId === taskId && x.userId === effectiveMemberId).reduce((a, x) => a + x.seconds, 0);

  const done = tasks.filter(x => x.status === "completed").length;
  const late = tasks.filter(x => isOverdue(x, w.today)).length;
  const rate = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  const byState = statuses.map((x, i) => ({ label: t(...statusLabels[x]), value: tasks.filter(a => a.status === x).length, color: statusColors[i] }));
  const byPriority = priorities.map((x, i) => ({ label: t(...priorityLabels[x]), value: tasks.filter(a => a.priority === x).length, color: priorityColors[i] }));
  const byType = w.types.map(x => ({ label: localizedName(x, lang), value: tasks.filter(a => a.typeId === x.id).length, color: x.color }));
  const byProject = w.projects.filter(x => !f.project || x.id === f.project).map(x => ({ label: localizedName(x, lang), value: tasks.filter(a => a.projectId === x.id).length, color: x.color }));

  const people: ReportPerson[] = selectablePeople.map(p => ({
    id: p.id,
    name: p.name,
    total: tasks.filter(x => x.assignees.includes(p.id)).length,
    done: tasks.filter(x => x.status === "completed" && x.assignees.includes(p.id)).length,
    late: tasks.filter(x => isOverdue(x, w.today) && x.assignees.includes(p.id)).length,
    seconds: logged.filter(x => x.userId === p.id).reduce((a, x) => a + x.seconds, 0),
  }));

  const scope = [f.from || t("البداية", "Start"), f.to || t("اليوم أو بعده", "Any date")].join(" — ");
  const summary = mode === "team"
    ? [
        { label: t("إجمالي مهام الفريق", "Total team tasks"), value: tasks.length, icon: Layers3, tone: "purple" },
        { label: t("نسبة إنجاز الفريق", "Team completion"), value: `${rate}%`, icon: CircleCheck, tone: "green" },
        { label: t("المهام المتأخرة", "Overdue tasks"), value: late, icon: CircleAlert, tone: "red" },
        { label: t("إجمالي وقت الفريق", "Total team time"), value: duration(seconds, lang), icon: Clock3, tone: "blue" },
      ]
    : [
        { label: t("مهام العضو", "Member tasks"), value: tasks.length, icon: Layers3, tone: "purple" },
        { label: t("نسبة إنجاز العضو", "Member completion"), value: `${rate}%`, icon: CircleCheck, tone: "green" },
        { label: t("المهام المتأخرة", "Overdue tasks"), value: late, icon: CircleAlert, tone: "red" },
        { label: t("الوقت المسجّل للعضو", "Member logged time"), value: duration(seconds, lang), icon: Clock3, tone: "blue" },
      ];

  async function exportData(format: "excel" | "pdf") {
    setExporting(format);
    try {
      const report: ExportData = {
        w,
        t,
        lang,
        mode,
        member: mode === "member" ? activeMember : undefined,
        tasks,
        people,
        scope,
        memberTaskTime,
        summary: summary.map(x => [x.label, x.value] as [string, string | number]),
      };
      if (format === "excel") await writeExcel(report);
      else await writePdf(report);
      toast(t("تم تنزيل التقرير بنجاح", "Report downloaded successfully"));
    } catch (e) {
      toast(t("تعذّر تصدير التقرير: ", "Could not export the report: ") + (e as Error).message, true);
    } finally {
      setExporting("");
    }
  }

  return <div className="section-content report-content">
    <PageTitle
      title={t("التقارير والإحصائيات", "Reports & analytics")}
      subtitle={mode === "team" ? t("تقرير شامل ومستقل لأداء الفريق ككل مع التصدير إلى Excel و PDF.", "Standalone team-wide performance report with Excel and PDF export.") : t("تقرير مستقل ومفصّل للعضو المحدد مع التصدير إلى Excel و PDF.", "Standalone detailed report for the selected member with Excel and PDF export.")}
      extra={<>
        <IconPrint/>
        <Button busy={exporting === "excel"} disabled={!!exporting} onClick={() => void exportData("excel")}><FileSpreadsheet size={16}/>{t("إخراج Excel", "Export Excel")}</Button>
        <Button variant="primary" disabled={!!exporting} busy={exporting === "pdf"} onClick={() => void exportData("pdf")}><Download size={16}/>{t("إخراج كملف PDF", "Export as PDF")}</Button>
      </>}
    />

    <section className="panel report-mode-bar" aria-label={t("نوع التقرير", "Report type")}>
      <div className="report-mode-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "team"} className={mode === "team" ? "active" : ""} onClick={() => setMode("team")}>
          <UsersRound size={18}/>
          <div>
            <strong>{t("تقرير الفريق", "Team report")}</strong>
            <small>{t("ملخص وأداء جميع أعضاء الفريق", "Summary & performance of the whole team")}</small>
          </div>
        </button>
        <button type="button" role="tab" aria-selected={mode === "member"} className={mode === "member" ? "active" : ""} onClick={() => setMode("member")}>
          <UserCheck size={18}/>
          <div>
            <strong>{t("تقرير عضو", "Member report")}</strong>
            <small>{t("اختر عضواً لعرض وتصدير تقريره المستقل", "Choose a member for an individual report")}</small>
          </div>
        </button>
      </div>

      {mode === "member" && <div className="member-selector-wrap">
        <Field label={t("اختر العضو لإصدار التقرير", "Select member for report")}>
          <select value={effectiveMemberId} onChange={e => setMemberId(e.target.value)}>
            {selectablePeople.map(p => <option key={p.id} value={p.id}>{p.name}{p.title ? ` — ${p.title}` : ""}</option>)}
          </select>
        </Field>
        <div className="member-quick-pills" role="list">
          {selectablePeople.map(p => <button type="button" key={p.id} className={`member-pill-btn ${p.id === effectiveMemberId ? "active" : ""}`} onClick={() => setMemberId(p.id)}>
            <Avatar person={p} size={24}/>
            <span>{p.name}</span>
          </button>)}
        </div>
      </div>}
    </section>

    <section className="panel report-filters">
      <div className="filter-grid">
        <Field label={t("التسليم من", "Due from")}><input type="date" value={f.from} onChange={e => set({ ...f, from: e.target.value })}/></Field>
        <Field label={t("التسليم إلى", "Due through")}><input type="date" value={f.to} onChange={e => set({ ...f, to: e.target.value })}/></Field>
        <Field label={t("النوع", "Type")}><select value={f.type} onChange={e => set({ ...f, type: e.target.value })}><option value="">{t("كل الأنواع", "All types")}</option>{w.types.map(x => <option key={x.id} value={x.id}>{localizedName(x, lang)}</option>)}</select></Field>
        <Field label={t("الحالة", "Status")}><select value={f.status} onChange={e => set({ ...f, status: e.target.value })}><option value="">{t("كل الحالات", "All statuses")}</option>{statuses.map(x => <option key={x} value={x}>{t(...statusLabels[x])}</option>)}</select></Field>
        <Field label={t("المشروع", "Project")}><select value={f.project} onChange={e => set({ ...f, project: e.target.value })}><option value="">{t("كل المشاريع", "All projects")}</option>{w.projects.map(x => <option key={x.id} value={x.id}>{localizedName(x, lang)}</option>)}</select></Field>
      </div>
    </section>

    {mode === "member" && activeMember && <section className="panel member-report-banner">
      <div className="team-person">
        <Avatar person={activeMember} size={52}/>
        <div>
          <h2>{activeMember.name}</h2>
          <p className="muted">{activeMember.title || (activeMember.role === "admin" ? t("إدارة", "Admin") : t("عضو فريق", "Team member"))} · <bdi>@{activeMember.username}</bdi></p>
        </div>
      </div>
      <div className="member-banner-meta">
        <span>{t("نطاق التقرير", "Report range")}: <strong>{scope}</strong></span>
        <span>{t("إنجاز المهام", "Completion")}: <strong>{done} / {tasks.length} ({rate}%)</strong></span>
      </div>
    </section>}

    <section className="stats-grid report-stats">
      {summary.map(x => <div className={`stat-card tone-${x.tone}`} key={x.tone}>
        <div className="stat-top"><span className="stat-icon"><x.icon size={21}/></span></div>
        <div className="stat-metric"><strong dir={x.tone === "blue" ? (lang === "ar" ? "rtl" : "ltr") : undefined}>{x.value}</strong><span>{x.label}</span></div>
      </div>)}
    </section>

    <div className="reports-grid">
      <section className="panel report-card"><PanelTitle title={t("توزيع الحالات", "Status distribution")} note={t("عدد المهام في كل حالة", "Task count for each status")} icon={BarChart3}/><div className="donut-row"><Donut data={byState} total={tasks.length} label={t("مهمة", "Tasks")}/><MetricBars data={byState}/></div></section>
      <section className="panel report-card"><PanelTitle title={t("الأولويات", "Priorities")} note={t("حجم العمل حسب الأولوية", "Workload by priority")}/><MetricBars data={byPriority}/></section>
      <section className="panel report-card"><PanelTitle title={t("أنواع المهام", "Task types")}/><MetricBars data={byType}/></section>
      <section className="panel report-card"><PanelTitle title={t("المشاريع", "Projects")}/><MetricBars data={byProject}/></section>
    </div>

    {mode === "team" ? (
      <section className="panel report-card">
        <PanelTitle title={t("الأداء حسب العضو", "Performance by member")} icon={UsersRound} note={t("تُحتسب المهمة المشتركة لكل عضو شارك فيها.", "Shared tasks are counted for each assignee.")}/>
        <div className="table-scroll">
          <table className="data-table report-table">
            <thead>
              <tr>
                <th>{t("العضو", "Member")}</th>
                <th>{t("المهام", "Tasks")}</th>
                <th>{t("المنجزة", "Completed")}</th>
                <th>{t("المتأخرة", "Overdue")}</th>
                <th>{t("نسبة الإنجاز", "Completion")}</th>
                <th>{t("الوقت المسجّل", "Logged time")}</th>
                <th>{t("تقرير مستقل", "Member report")}</th>
              </tr>
            </thead>
            <tbody>
              {people.map(p => <tr key={p.id}>
                <td><div className="team-person"><Avatar person={w.people.find(x => x.id === p.id)} size={30}/><strong>{p.name}</strong></div></td>
                <td>{p.total}</td>
                <td>{p.done}</td>
                <td>{p.late}</td>
                <td><Progress value={p.total ? Math.round((p.done / p.total) * 100) : 0} show/></td>
                <td><bdi dir={lang === "ar" ? "rtl" : "ltr"}>{duration(p.seconds, lang)}</bdi></td>
                <td><Button variant="secondary" onClick={() => { setMemberId(p.id); setMode("member"); }}>{t("عرض تقرير العضو", "View report")}</Button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>
    ) : (
      <section className="panel report-card">
        <PanelTitle title={t(`مهام ${activeMember?.name ?? ""}`, `${activeMember?.name ?? "Member"}'s tasks`)} icon={ListTodo} note={t("تفاصيل المهام المسندة للعضو والوقت المسجّل عليها.", "Assigned tasks and execution time logged by this member.")}/>
        {tasks.length ? <div className="table-scroll">
          <table className="data-table report-table">
            <thead>
              <tr>
                <th>{t("المهمة", "Task")}</th>
                <th>{t("دور العضو", "Role")}</th>
                <th>{t("الحالة", "Status")}</th>
                <th>{t("الأولوية", "Priority")}</th>
                <th>{t("الإنجاز", "Progress")}</th>
                <th>{t("وقت العضو", "Member time")}</th>
                <th>{t("التسليم", "Due")}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map(task => {
                const type = w.types.find(x => x.id === task.typeId);
                const proj = w.projects.find(x => x.id === task.projectId);
                const roleIndex = task.assignees.indexOf(effectiveMemberId);
                const roleLabel = task.responsibility === "joint" ? t("مشترك", "Shared") : roleIndex === 0 ? t("أساسي", "Lead") : t("مساعد", "Assistant");
                return <tr key={task.id} onClick={() => openTask(task.id)}>
                  <td><button type="button" className="task-row-title" onClick={e => { e.stopPropagation(); openTask(task.id); }}><TypeIcon item={type}/><span><strong>{task.title}</strong><small>{localizedName(proj ?? type, lang)}</small></span></button></td>
                  <td>{roleLabel}</td>
                  <td><StatusPill state={task.status} lang={lang}/></td>
                  <td><PriorityPill priority={task.priority} lang={lang}/></td>
                  <td><Progress value={task.progress} show/></td>
                  <td><bdi dir={lang === "ar" ? "rtl" : "ltr"}>{duration(memberTaskTime(task.id), lang)}</bdi></td>
                  <td><DateInline date={task.dueDate} lang={lang} overdue={isOverdue(task, w.today)}/></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div> : <Empty slim icon={ListTodo} title={t("لا توجد مهام مسندة ضمن هذه الفترة", "No assigned tasks in this period")}/>}
      </section>
    )}
  </div>;
}

function IconPrint() {
  const { t } = useWork();
  return <Button className="print-button" onClick={() => window.print()}><Printer size={16}/>{t("طباعة", "Print")}</Button>;
}

function Donut({ data, total, label }: { data: Metric[]; total: number; label: string }) {
  const { segments } = data.reduce<{ angle: number; segments: string[] }>((acc, x) => {
    if (!x.value || !total) return acc;
    const start = acc.angle;
    const end = start + (x.value / total) * 360;
    return { angle: end, segments: [...acc.segments, `${x.color} ${start}deg ${end}deg`] };
  }, { angle: 0, segments: [] });
  return <div className="donut" role="img" aria-label={data.map(x => `${x.label}: ${x.value}`).join(", ")} style={{ background: segments.length ? `conic-gradient(${segments.join(",")})` : "var(--line)" }}><div><strong>{total}</strong><small>{label}</small></div></div>;
}

function MetricBars({ data }: { data: Metric[] }) {
  const { t } = useWork();
  const max = Math.max(1, ...data.map(x => x.value));
  return <div className="metric-bars">{data.map(x => <div key={x.label}><div><span><i style={{ background: x.color }}/>{x.label}</span><strong>{x.value}</strong></div><Progress color={x.color} value={Math.round((x.value / max) * 100)}/></div>)}{!data.length && <p className="muted">{t("لا توجد بيانات لهذا العرض.", "No data in this view.")}</p>}</div>;
}

type ExportData = {
  w: Workspace;
  t: Translate;
  lang: Lang;
  mode: ReportMode;
  member?: Person;
  tasks: Task[];
  people: ReportPerson[];
  scope: string;
  memberTaskTime: (taskId: string) => number;
  summary: [string, string | number][];
};

const name = (w: Workspace, id: string) => w.people.find(p => p.id === id)?.name ?? "—";

function reportTitle({ mode, member, t }: Pick<ExportData, "mode" | "member" | "t">) {
  return mode === "member" && member
    ? `${t("تقرير العضو", "Member report")}: ${member.name}`
    : t("تقرير الفريق", "Team report");
}

function reportFilename({ w, mode, member }: Pick<ExportData, "w" | "mode" | "member">, ext: "pdf" | "xlsx") {
  if (mode === "member" && member) {
    const slug = (member.username || member.id).replace(/[^a-zA-Z0-9_-]/g, "");
    return `roboo-member-${slug || "report"}-${w.today}.${ext}`;
  }
  return `roboo-team-report-${w.today}.${ext}`;
}

function reportRows({ w, t, lang, mode, member, tasks, memberTaskTime }: ExportData) {
  return {
    head: [
      t("العنوان", "Title"),
      t("النوع", "Type"),
      mode === "member" ? t("دور العضو", "Member role") : t("المسؤولون", "Assignees"),
      t("الحالة", "Status"),
      t("الأولوية", "Priority"),
      t("البداية", "Start"),
      t("التسليم", "Due"),
      t("الإنجاز (%)", "Progress (%)"),
      t("المشروع", "Project"),
      t("الوسوم", "Tags"),
      mode === "member" ? t("وقت العضو", "Member time") : t("الوقت المسجّل", "Logged time"),
    ],
    rows: tasks.map(x => {
      const roleIndex = member ? x.assignees.indexOf(member.id) : -1;
      const roleCol = mode === "member" && member
        ? (x.responsibility === "joint" ? t("مشترك", "Shared") : roleIndex === 0 ? t("أساسي", "Lead") : t("مساعد", "Assistant"))
        : x.assignees.map(p => name(w, p)).join(" · ");
      const secs = mode === "member" ? memberTaskTime(x.id) : x.seconds;
      return [
        x.title,
        localizedName(w.types.find(y => y.id === x.typeId), lang),
        roleCol,
        t(...statusLabels[x.status]),
        t(...priorityLabels[x.priority]),
        x.startDate ?? "",
        x.dueDate,
        `${x.progress}%`,
        localizedName(w.projects.find(y => y.id === x.projectId), lang),
        w.tags.filter(tag => x.tagIds.includes(tag.id)).map(tag => localizedName(tag, lang)).join(" · "),
        duration(secs, lang),
      ];
    }),
  };
}

async function writeExcel(report: ExportData) {
  const { w, t, lang, mode, member, summary, people, scope } = report;
  const lib = await import("exceljs");
  const book = new (lib.Workbook ?? lib.default.Workbook)();
  book.creator = w.settings.orgName;
  const rtl = { views: [{ rightToLeft: lang === "ar" }] };
  const title = reportTitle(report);

  const cover = book.addWorksheet(t("الملخص", "Summary"), rtl);
  cover.addRow([`${w.settings.orgName} — ${title}`]);
  if (mode === "member" && member) {
    cover.addRow([t("العضو", "Member"), `${member.name}${member.title ? ` (${member.title})` : ""}`]);
  }
  cover.addRow([t("نطاق التسليم", "Due-date range"), scope]);
  cover.addRows(summary);
  if (mode === "team") {
    cover.addRow([]);
    cover.addRow([t("العضو", "Member"), t("المهام", "Tasks"), t("المنجزة", "Completed"), t("المتأخرة", "Overdue"), t("الوقت المسجّل", "Logged time")]);
    cover.addRows(people.map(p => [p.name, p.total, p.done, p.late, duration(p.seconds, lang)]));
  }
  cover.columns.forEach(col => { col.width = 30; });

  const sheet = book.addWorksheet(t("المهام", "Tasks"), { views: [{ rightToLeft: lang === "ar", state: "frozen", ySplit: 1 }] });
  const { head, rows } = reportRows(report);
  sheet.addRow(head);
  sheet.addRows(rows);
  sheet.columns.forEach((col, i) => { col.width = i === 0 ? 42 : i === 2 ? 31 : i === 10 ? 28 : 21; });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };

  for (const tab of [cover, sheet]) {
    tab.getRow(1).height = 25;
    tab.getRow(1).eachCell(c => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5948E9" } };
    });
    tab.eachRow(r => { r.alignment = { vertical: "middle", wrapText: true }; });
  }
  const buffer = await book.xlsx.writeBuffer();
  downloadBlob(
    new Blob([new Uint8Array(buffer as ArrayBuffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    reportFilename(report, "xlsx")
  );
}

async function writePdf(report: ExportData) {
  const { w, t, lang, mode, member, people, summary, scope } = report;
  const [{ jsPDF }, fontBase64] = await Promise.all([import("jspdf"), loadReportFontBase64()]);
  const title = reportTitle(report);

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", putOnlyUsedFonts: true });
  doc.addFileToVFS("Amiri.ttf", fontBase64);
  doc.addFont("Amiri.ttf", "Amiri", "normal");
  doc.setFont("Amiri");
  doc.setLanguage(lang);
  doc.setProperties({ title: `${w.settings.orgName} — ${title}`, creator: "Roboo" });

  const ar = lang === "ar";
  const W = 297, H = 210, edge = 13;

  function text(str: string, x: number, yPos: number, align: "left" | "right" = ar ? "right" : "left") {
    doc.text(str, x, yPos, {
      align,
      isInputVisual: false,
      isOutputVisual: true,
      isInputRtl: /[\u0600-\u06ff]/.test(str),
      isOutputRtl: false,
      isSymmetricSwapping: true,
    });
  }

  let y = 0;
  function banner() {
    doc.setFillColor(88, 72, 224);
    doc.rect(0, 0, W, 30, "F");
    doc.setTextColor(255);
    doc.setFontSize(20);
    text(`${w.settings.orgName}  |  ${title}`, ar ? W - edge : edge, 14);
    doc.setFontSize(10);
    const subline = mode === "member" && member
      ? `${member.title ? `${member.title}  ·  ` : ""}${t("الفترة", "Period")}: ${scope}`
      : `${t("الفترة", "Period")}: ${scope}`;
    text(subline, ar ? W - edge : edge, 23);
    y = 39;
  }

  banner();
  doc.setTextColor(45, 43, 67);
  doc.setFontSize(12.5);
  for (const [label, value] of summary) {
    text(`${label}: ${value}`, ar ? W - edge : edge, y);
    y += 7;
  }
  y += 5;

  function table(head: string[], rows: (string | number)[][], widths: number[]) {
    function header() {
      doc.setFillColor(240, 238, 255);
      doc.roundedRect(edge, y, W - edge * 2, 9, 1.5, 1.5, "F");
      doc.setTextColor(58, 44, 129);
      doc.setFontSize(10.5);
      let x = ar ? W - edge : edge;
      head.forEach((s, i) => {
        text(s, x + (ar ? -2 : 2), y + 6);
        x += (ar ? -1 : 1) * widths[i];
      });
      y += 9;
    }

    if (y > H - 23) { doc.addPage(); banner(); }
    header();

    if (!rows.length) {
      doc.setFontSize(10);
      doc.setTextColor(110);
      text(t("لا توجد سجلات ضمن هذا التقرير.", "No records in this report."), ar ? W - edge - 2 : edge + 2, y + 6);
      y += 12;
      return;
    }

    rows.forEach((row, index) => {
      doc.setFontSize(9.5);
      const lines = row.map((s, i) => doc.splitTextToSize(String(s).replace(/[\r\n]/g, " "), Math.max(12, widths[i] - 4)).slice(0, 5) as string[]);
      const lineCount = Math.max(1, ...lines.map(xs => xs.length));
      const height = Math.max(8, lineCount * 4.8 + 3);
      if (y + height > H - edge) {
        doc.addPage();
        banner();
        header();
        doc.setFontSize(9.5);
      }
      if (index % 2 === 0) {
        doc.setFillColor(248, 249, 252);
        doc.rect(edge, y, W - edge * 2, height, "F");
      }
      doc.setTextColor(41, 42, 63);
      let x = ar ? W - edge : edge;
      lines.forEach((list, i) => {
        list.forEach((s, j) => text(s, x + (ar ? -2 : 2), y + 5 + j * 4.8));
        x += (ar ? -1 : 1) * widths[i];
      });
      y += height;
    });
    y += 7;
  }

  if (mode === "team" && people.length) {
    table(
      [t("العضو", "Member"), t("المهام", "Tasks"), t("المنجزة", "Completed"), t("المتأخرة", "Overdue"), t("الوقت المسجّل", "Logged time")],
      people.map(p => [p.name, p.total, p.done, p.late, duration(p.seconds, lang)]),
      [105, 35, 35, 36, 60]
    );
  }

  const { head, rows } = reportRows(report);
  const cols = [0, 1, 2, 3, 4, 6, 8, 10];
  table(
    cols.map(i => head[i]),
    rows.map(r => cols.map(i => r[i])),
    [56, 26, 44, 26, 22, 24, 38, 35]
  );

  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setTextColor(110);
    doc.setFontSize(9);
    doc.setR2L(false);
    doc.text(`${i} / ${doc.getNumberOfPages()}`, W / 2, H - 6, { align: "center" });
  }

  downloadBlob(doc.output("blob"), reportFilename(report, "pdf"));
}
