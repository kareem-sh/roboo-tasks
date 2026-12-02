"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown, ListChecks, Plus, Trash2 } from "lucide-react";
import { permitted, priorities, priorityLabels, recurrences, recurrenceLabels, statuses, statusLabels, type SubDraft, type TaskDraft, type Workspace } from "@/lib/model";
import { type TaskEditorConfig, uploadFiles, useWork } from "./context";
import { Button, Field, FileInput, FooterActions, IconButton, localizedName, Modal, Picker, TaxPill } from "./ui";

export function SubDrafts({ values, onChange, people = true }: { values: SubDraft[]; onChange: (rows:SubDraft[]) => void; people?: boolean }) {
  const { w,t }=useWork(); const who=w.people.filter(p=>p.active && (permitted(w.me,"assign") || p.id===w.me.id));
  const change=(i:number,data:Partial<SubDraft>)=>onChange(values.map((x,n)=>n===i ? {...x,...data}:x));
  return <div className="sub-drafts">{values.map((row,i)=><div className="sub-draft" key={i}>
    <Field required label={t(`المهمة الفرعية ${i+1}`, `Subtask ${i+1}`)}><input required maxLength={150} value={row.title} onChange={e=>change(i,{title:e.target.value})}/></Field>
    <Field label={t("الوصف", "Description")}><input maxLength={2000} value={row.description} onChange={e=>change(i,{description:e.target.value})}/></Field>
    {people && <Field label={t("المسؤول", "Assignee")}><select value={row.assigneeId??""} onChange={e=>change(i,{assigneeId:e.target.value||null})}><option value="">{t("دون مسؤول", "Unassigned")}</option>{who.filter(p=>p.active||p.id===row.assigneeId).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
    <IconButton icon={Trash2} label={t("إزالة المهمة الفرعية", "Remove subtask")} onClick={()=>onChange(values.filter((_,n)=>n!==i))}/></div>)}
    <Button variant="secondary" disabled={values.length>=40} onClick={()=>onChange([...values,{title:"",description:"",assigneeId:null}])}><Plus size={16}/>{t("مهمة فرعية", "Add subtask")}</Button></div>;
}
function initialDraft(w:Workspace,config:TaskEditorConfig):TaskDraft {
  const task=config.task;
  return { title:task?.title ?? "", description:task?.description ?? "", notes:task?.notes ?? "", typeId:task?.typeId ?? "", assignees:task?.assignees ?? [w.me.id], responsibility:task?.responsibility ?? "primary", status:task?.status ?? "new", priority:task?.priority ?? "medium", startDate:task?.startDate ?? null, dueDate:task?.dueDate ?? w.today, progress:task?.progress ?? 0, projectId:task?.projectId ?? null, tagIds:task?.tagIds ?? [], recurrence:"none", subtasks:[], ...config.draft };
}
export default function TaskEditor({ config,close }: {config:TaskEditorConfig;close:()=>void}) {
  const {w,lang,t,run,toast,refresh,openTask}=useWork(); const task=config.task;
  const [value,setValue]=useState(()=>initialDraft(w,config)); const [files,setFiles]=useState<File[]>([]); const [saving,setSaving]=useState(false); const [warning,setWarning]=useState("");
  const set=<K extends keyof TaskDraft>(key:K,data:TaskDraft[K])=>{ setValue(d=>({...d,[key]:data})); setWarning(""); };
  const assign=permitted(w.me,"assign");
  const title=task ? t("تعديل المهمة", "Edit task") : config.cloned ? t("نسخ مهمة", "Duplicate task") : t("مهمة جديدة", "New task");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(saving) return;
    if(!value.assignees.length || (value.responsibility === "joint" && value.assignees.length < 2)) {setWarning(t("اختر مسؤولاً واحداً على الأقل، أو مسؤولين اثنين للمسؤولية المشتركة.", "Choose at least one assignee, or two for shared responsibility."));return;}
    if(value.startDate && value.startDate>value.dueDate) {setWarning(t("تاريخ التسليم يجب أن يلي تاريخ البداية أو يوافقه.", "The due date cannot be before the start date."));return;}
    if(files.length>5 || files.some(f=>f.size>8*1024*1024)) {setWarning(t("يمكن رفع 5 مرفقات كحد أقصى، حجم كل منها حتى 8 ميغابايت.", "Upload up to five attachments, at most 8 MB each."));return;}
    setSaving(true);
    try {
      const result=await run<{id:string}>("saveTask",{id:task?.id,revision:task?.revision,draft:value},false);
      if(!result) return;
      let uploadFailed=false;
      if(files.length) { try { await uploadFiles(lang,"task",files,{taskId:result.id}); await refresh(); } catch(error) {uploadFailed=true; toast(t("حُفظت المهمة لكن لم تُرفع المرفقات: ", "Task saved, but attachments were not uploaded: ")+String((error as Error).message),true);} }
      if(!uploadFailed) toast(task ? t("تم حفظ تعديلات المهمة", "Task changes saved") : t("تم إنشاء المهمة", "Task created"));
      close(); if(task || uploadFailed) openTask(result.id);
    } finally {setSaving(false);}
  }
  return <Modal title={title} subtitle={t("المعلومات الأساسية تكفي للبدء؛ أضف التفاصيل عند الحاجة.", "Start with the essentials and add details as needed.")} close={close} lang={lang} wide><form onSubmit={submit}>
    <div className="modal-body stack">
      <Field label={t("عنوان المهمة", "Task title")} required><input autoFocus required maxLength={180} value={value.title} onChange={e=>set("title",e.target.value)} placeholder={t("مثال: تجهيز حقيبة ورشة البرمجة", "e.g. Prepare the coding workshop kit")}/></Field>
      <Field label={t("الوصف", "Description")}><textarea value={value.description} rows={3} maxLength={10000} onChange={e=>set("description",e.target.value)} placeholder={t("ما الذي يجب إنجازه؟", "What needs to get done?")}/></Field>
      <div className="form-grid"><Field label={t("نوع المهمة", "Task type")} required><select required value={value.typeId} onChange={e=>set("typeId",e.target.value)}><option value="">{t("اختر النوع", "Choose a type")}</option>{w.types.map(type=><option key={type.id} value={type.id}>{localizedName(type,lang)}</option>)}</select></Field>
      <Field label={t("طريقة توزيع المسؤولية", "Responsibility model")} required><select value={value.responsibility} disabled={!assign} onChange={e=>set("responsibility",e.target.value as TaskDraft["responsibility"])}><option value="primary">{t("مسؤول أساسي ومساعدون", "Lead and assistants")}</option><option value="joint">{t("مسؤولون مشتركون", "Shared assignees")}</option></select></Field></div>
      <div className="field"><span>{t("المسؤولون", "Assignees")} <i>*</i></span><Picker ids={value.assignees} people={w.people} disabled={!assign} onChange={ids=>set("assignees",ids)} none={t("اختر مسؤولين…", "Select assignees…")} lead={value.responsibility==="primary"?t("أساسي", "Lead"):undefined}/></div>
      {value.responsibility==="primary" && value.assignees.length>1 && <Field label={t("المسؤول الأساسي", "Lead assignee")}><select disabled={!assign} value={value.assignees[0]} onChange={e=>set("assignees",[e.target.value,...value.assignees.filter(id=>id!==e.target.value)])}>{value.assignees.map(id=><option key={id} value={id}>{w.people.find(p=>p.id===id)?.name}</option>)}</select></Field>}
      <div className="form-grid"><Field label={t("الحالة", "Status")}><select value={value.status} onChange={e=>set("status",e.target.value as TaskDraft["status"])}>{statuses.map(s=><option value={s} key={s}>{t(...statusLabels[s])}</option>)}</select></Field><Field label={t("الأولوية", "Priority")}><select value={value.priority} onChange={e=>set("priority",e.target.value as TaskDraft["priority"])}>{priorities.map(s=><option value={s} key={s}>{t(...priorityLabels[s])}</option>)}</select></Field>
      <Field label={t("تاريخ البداية", "Start date")}><input type="date" value={value.startDate??""} onChange={e=>set("startDate",e.target.value||null)}/></Field><Field label={t("موعد التسليم", "Due date")} required><input type="date" required value={value.dueDate} min={value.startDate??undefined} onChange={e=>set("dueDate",e.target.value)}/></Field>
      <Field label={t("المشروع", "Project")}><select value={value.projectId??""} onChange={e=>set("projectId",e.target.value||null)}><option value="">{t("بدون مشروع", "No project")}</option>{w.projects.map(p=><option value={p.id} key={p.id}>{localizedName(p,lang)}</option>)}</select></Field><Field label={t("الإنجاز (%)", "Progress (%)")}><input type="number" min={0} max={100} value={value.progress} onChange={e=>set("progress",Number(e.target.value))}/></Field></div>
      {!!w.tags.length && <div className="field"><span>{t("الوسوم", "Tags")}</span><div className="checkbox-tags">{w.tags.map(tag=><label key={tag.id}><input type="checkbox" checked={value.tagIds.includes(tag.id)} onChange={e=>set("tagIds",e.target.checked?[...value.tagIds,tag.id]:value.tagIds.filter(x=>x!==tag.id))}/><TaxPill item={tag} lang={lang}/></label>)}</div></div>}
      <details className="form-disclosure"><summary><ListChecks size={17}/>{t("تفاصيل إضافية", "Additional details")}<ChevronDown size={16}/></summary><div className="stack disclosure-body">
        <Field label={t("ملاحظات", "Notes")}><textarea rows={3} maxLength={5000} value={value.notes} onChange={e=>set("notes",e.target.value)}/></Field>
        {w.settings.recurring && !task?.seriesId && <Field label={t("التكرار", "Recurrence")}><select value={value.recurrence} onChange={e=>set("recurrence",e.target.value as TaskDraft["recurrence"])}>{recurrences.map(r=><option key={r} value={r}>{t(...recurrenceLabels[r])}</option>)}</select></Field>}
        {permitted(w.me,"comment") && <FileInput label={t("اختيار مرفقات", "Choose attachments")} note={t("الحد 8 ميغابايت للملف", "Up to 8 MB per file")} files={files} setFiles={setFiles}/>}
        <SubDrafts values={value.subtasks} onChange={rows=>set("subtasks",rows)}/>
      </div></details>
      {warning && <div role="alert" className="message message-error">{warning}</div>}
    </div><FooterActions lang={lang} close={close} busy={saving} label={task?t("حفظ التغييرات", "Save changes"):t("إنشاء المهمة", "Create task")}/>
  </form></Modal>;
}
