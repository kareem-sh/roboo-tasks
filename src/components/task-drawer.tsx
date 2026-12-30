"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Bell, BellOff, Check, ClipboardList, Clock3, Copy, Download, EyeOff, File, ListChecks, MessageSquare, Paperclip, Pencil, Pin, Play, Plus, RotateCcw, Send, Share2, Square, Trash2, TriangleAlert, UserX } from "lucide-react";
import { canDelete, canEdit, canProgress, isOverdue, permitted, related, statuses, statusLabels, type SubDraft, type Subtask, type Task, type TaskDetail } from "@/lib/model";
import { api, isShared, uploadFiles, useWork, type Ownership } from "./context";
import { Avatar, Button, DateInline, duration, Empty, Field, FileInput, fmtDay, fmtTime, FooterActions, IconButton, localizedName, Modal, PriorityPill, Progress, Spinner, splitSeconds, StatusPill, TaxPill } from "./ui";
import { OwnershipPicker } from "./task-editor";

type Tab="details"|"subtasks"|"comments"|"time";
export default function TaskDrawer({ id, close }: {id:string;close:()=>void}) {
  const {w,lang,t,run,editTask,newTask}=useWork(); const [detail,setDetail]=useState<TaskDetail|null>(null); const [error,setError]=useState(""); const [tab,setTab]=useState<Tab>("details"); const [pending,setPending]=useState(false);
  const [sharing,setSharing]=useState<Ownership|null>(null);
  const summary=w.tasks.find(x=>x.id===id);
  const load=useCallback(async(signal?:AbortSignal)=>{try{ const d=await api<TaskDetail>(`/api/workspace?task=${encodeURIComponent(id)}`,lang,{signal}); if(!signal?.aborted){setDetail(d);setError("");} }catch(e){if(!signal?.aborted)setError(String((e as Error).message));}},[id,lang]);
  useEffect(()=>{const controller=new AbortController(); void load(controller.signal); const interval=setInterval(()=>void load(controller.signal),12000); return()=>{controller.abort();clearInterval(interval);};},[load,summary?.revision,summary?.assetCount,summary?.commentCount,summary?.subCount,summary?.subDone,summary?.seconds]);
  const task=detail?.task??summary; const isTrash=!!task?.deletedAt; const closed=isTrash; const draft=!!task && !isShared(task);
  const archived=!!task?.archivedAt&&!isTrash;
  async function lifecycle(operation:"trash"|"restore"|"purge") {
    if(!task) return;
    if(operation==="trash" && !window.confirm(t("نقل هذه المهمة إلى سلة المحذوفات؟", "Move this task to Trash?")))return;
    if(operation==="purge" && !window.confirm(t("سيتم حذف المهمة ومرفقاتها نهائياً. هل أنت متأكد؟", "Permanently delete the task and all attachments?")))return;
    setPending(true); const ok=await run("lifecycle",{id,revision:task.revision,operation,confirmed:true});setPending(false);
    if(ok) { if(operation==="purge"||operation==="trash"&&w.me.role!=="admin")close(); else await load(); }
  }
  async function share(owner:Ownership) {
    if(!task) return;
    setPending(true); const ok=await run("publish",{id,revision:task.revision,...owner},t("تم توزيع المهمة على الفريق", "Task shared with the team"));setPending(false);
    if(ok){setSharing(null); await load();}
  }
  async function setArchived(archive:boolean) {
    if(!task) return;
    setPending(true); const ok=await run("archive",{id,revision:task.revision,archive},archive?t("أُرشفت المهمة ويمكن إيجادها في صفحة الأرشيف", "Task archived; find it on the archive page"):t("أُعيدت المهمة من الأرشيف", "Task restored from the archive"));setPending(false);
    if(ok) await load();
  }
  async function unshare() {
    if(!task || !window.confirm(t("ستصبح المهمة خاصة بك ولن تظهر للبقية. هل تريد إلغاء التوزيع؟", "The task becomes private again and disappears for everyone else. Unshare it?"))) return;
    setPending(true); const ok=await run("unpublish",{id,revision:task.revision},t("أصبحت المهمة خاصة بك", "The task is private again"));setPending(false);
    if(ok) await load();
  }
  function duplicate() {
    if(!detail||!task)return;
    const valid=task.assignees.filter(id=>w.people.some(p=>p.id===id&&p.active));
    newTask({title:task.title,typeId:task.typeId,priority:task.priority,tagIds:task.tagIds,
      owner:{assignees:isShared(task)&&permitted(w.me,"assign")?valid:[]},
      subtasks:detail.subtasks.map(({title,description,assigneeId})=>({title,description,assigneeId:null})) },true);
  }
  const canManage=task && canEdit(w.me,task);
  const following=(w.me.board.following??[]).includes(id);
  const late=task&&isOverdue(task,w.today);
  const tabs:[Tab,string,typeof ClipboardList,number?][]=[["details",t("التفاصيل", "Details"),ClipboardList],["subtasks",t("المهام الفرعية", "Subtasks"),ListChecks,task?.subCount],["comments",t("التعليقات", "Comments"),MessageSquare,task?.commentCount],["time",t("الوقت", "Time"),Clock3]];
  return <Modal title={task?.title??t("تفاصيل المهمة", "Task details")} subtitle={task?localizedName(w.types.find(x=>x.id===task.typeId),lang):undefined} close={close} lang={lang} drawer>
    {error ? <div className="modal-body"><div className="message message-error">{error}</div><Button onClick={()=>void load()}>{t("إعادة المحاولة", "Try again")}</Button></div> : !detail||!task ? <Spinner text={t("جارٍ تحميل المهمة…", "Loading task…")}/> : <>
      <div className="drawer-summary">
        <div className="drawer-tags"><StatusPill state={task.status} lang={lang}/><PriorityPill priority={task.priority} lang={lang}/>{late&&<span className="overdue-chip"><TriangleAlert size={14}/>{t("متأخرة", "Overdue")}</span>}{draft&&<span className="secondary-pill"><EyeOff size={13}/>{t("خاصة بك", "Private to you")}</span>}{archived&&<span className="secondary-pill"><Archive size={13}/>{t("مؤرشفة", "Archived")}</span>}{isTrash&&<span className="secondary-pill">{t("في سلة المحذوفات", "In Trash")}</span>}</div>
        <div className="drawer-actions">
          {!isTrash&&archived&&canManage&&<Button variant="primary" disabled={pending} onClick={()=>void setArchived(false)}><ArchiveRestore size={15}/>{t("استعادة من الأرشيف", "Restore from archive")}</Button>}
          {!isTrash&&!archived&&!closed&&task.status==="completed"&&canManage&&<Button variant="ghost" disabled={pending} onClick={()=>void setArchived(true)}><Archive size={15}/>{t("أرشفة", "Archive")}</Button>}
          {!closed&&canManage&&<Button onClick={()=>editTask(task)}><Pencil size={15}/>{t("تعديل", "Edit")}</Button>}
          {!closed&&draft&&canManage&&<Button variant="primary" onClick={()=>setSharing({assignees:[]})}><Share2 size={15}/>{t("توزيع على الفريق", "Share with team")}</Button>}
          {!closed&&!draft&&canManage&&<Button variant="ghost" onClick={()=>void unshare()} disabled={pending}><UserX size={15}/>{t("إلغاء التوزيع", "Unshare")}</Button>}
          {!isTrash&&permitted(w.me,"create")&&<Button variant="ghost" onClick={duplicate}><Copy size={15}/>{t("نسخ", "Duplicate")}</Button>}
          {!closed&&(w.me.role==="admin"||related(w.me,task))&&<Button variant="ghost" onClick={()=>void run("pin",{id},false)} className={w.me.pins.includes(id)?"is-pinned":""}><Pin size={15}/>{w.me.pins.includes(id)?t("إلغاء التثبيت", "Unpin"):t("تثبيت", "Pin")}</Button>}
          {!closed&&!draft&&<Button variant="ghost" onClick={()=>void run("follow",{id},false)}>{following?<BellOff size={15}/>:<Bell size={15}/>} {following?t("إلغاء المتابعة", "Unfollow"):t("متابعة", "Follow")}</Button>}
          {!isTrash&&canDelete(w.me,task)&&<Button variant="ghost" className="text-danger" disabled={pending} onClick={()=>void lifecycle("trash")}><Trash2 size={15}/>{t("حذف", "Delete")}</Button>}
          {isTrash&&w.me.role==="admin"&&<><Button variant="primary" disabled={pending} onClick={()=>void lifecycle("restore")}><RotateCcw size={15}/>{t("استعادة", "Restore")}</Button><Button variant="danger" disabled={pending} onClick={()=>void lifecycle("purge")}><Trash2 size={15}/>{t("حذف نهائي", "Delete permanently")}</Button></>}
        </div>
      </div>
      {sharing&&<div className="share-panel"><OwnershipPicker value={sharing} onChange={setSharing}/><div className="button-cluster"><Button variant="primary" busy={pending} disabled={!sharing.assignees.length} onClick={()=>void share(sharing)}><Share2 size={15}/>{t("توزيع المهمة", "Share task")}</Button><Button variant="ghost" onClick={()=>setSharing(null)}>{t("إلغاء", "Cancel")}</Button></div></div>}
      <div className="drawer-tabs" role="tablist" aria-label={t("أقسام المهمة", "Task sections")}>{tabs.map(([key,label,Icon,n])=><button key={key} className={tab===key?"active":""} role="tab" aria-selected={tab===key} onClick={()=>setTab(key)}><Icon size={16}/><span>{label}</span>{n!==undefined&&n>0&&<small>{n}</small>}</button>)}</div>
      <div className="modal-body drawer-body">
        {tab==="details"&&<TaskInformation detail={detail} reload={load} openTime={()=>setTab("time")}/>}
        {tab==="subtasks"&&<Subtasks detail={detail} reload={load}/>}
        {tab==="comments"&&<Comments detail={detail} reload={load}/>}
        {tab==="time"&&<TimePanel detail={detail} reload={load}/>}
      </div>
    </>}
  </Modal>;
}
function TaskInformation({detail,reload,openTime}:{detail:TaskDetail;reload:()=>Promise<void>;openTime:()=>void}) {
  const {w,lang,t,toast,refresh}=useWork(); const {task,assets,time}=detail; const [files,setFiles]=useState<File[]>([]);const [loading,setLoading]=useState(false);
  const clean=open(task);
  const running=time.some(x=>x.startedAt);
  return <div className="stack drawer-stack">
    {task.assignees.length>1&&<section className="detail-panel"><h3>{t("الإنجاز والوقت لكل عضو", "Progress and time per member")}</h3><div className="person-progress-list">{task.assignees.map(id=>{const p=w.people.find(x=>x.id===id);const value=task.personProgress?.[id]??task.progress;const seconds=time.filter(x=>x.userId===id).reduce((a,x)=>a+x.seconds,0);return <div className="person-progress-row" key={id}><Avatar person={p} size={26}/><strong>{p?.name??"—"}</strong><div className="person-progress-track"><Progress value={value} show label={t("نسبة الإنجاز", "Progress percentage")}/></div><span className="table-time"><Clock3 size={13}/><bdi dir={lang==="ar"?"rtl":"ltr"}>{duration(seconds,lang)}</bdi></span></div>;})}</div><p className="muted small">{t("نسبة المهمة العامة هي متوسط نسب الأعضاء، والوقت يُسجَّل لكل عضو على حدة.", "The overall figure is the average of the members’ progress; time is logged per member.")}</p></section>}
    <div className="info-grid"><div><span>{t("تاريخ البداية", "Start date")}</span>{task.startDate?<DateInline date={task.startDate} lang={lang}/>:<strong>{t("يوم التسليم فقط", "Due day only")}</strong>}</div><div><span>{t("موعد التسليم", "Due date")}</span><DateInline date={task.dueDate} lang={lang} overdue={isOverdue(task,w.today)}/></div><div><span>{t("النوع", "Type")}</span><strong>{localizedName(w.types.find(x=>x.id===task.typeId),lang)}</strong></div><div><span>{t("الحالة", "Status")}</span><StatusPill state={task.status} lang={lang}/></div>{task.extraDays?.length ? <div className="info-span-2"><span>{t("أيام التنفيذ المحددة", "Specific execution days")}</span><strong>{task.extraDays.map(d => fmtDay(d, lang)).join("، ")}</strong></div> : null}<div className="info-span-2"><div className="split"><div><span>{t("وقت تنفيذ المهمة", "Task execution time")}</span><strong className="flex-line"><Clock3 size={15}/><bdi dir={lang==="ar"?"rtl":"ltr"}>{duration(task.seconds,lang)}</bdi></strong></div><Button variant="secondary" onClick={openTime}>{running?<Square size={14}/>:<Clock3 size={14}/>}{running?t("المؤقت يعمل الآن", "Timer running"):t("تحديد / تسجيل الوقت", "Track / log time")}</Button></div></div></div>
    <section><h3>{t("المسؤولون", "Assignees")}</h3>{task.assignees.length?<div className="assignee-list">{task.assignees.map((id,i)=>{const p=w.people.find(p=>p.id===id);return <span key={id} className="person-pill"><Avatar person={p} size={26}/><strong>{p?.name??"—"}</strong>{task.assignees.length>1&&<small>{i===0?t("أساسي", "Lead"):t("مساعد", "Assistant")}</small>}</span>;})}</div>:<p className="muted small">{t("لم تُوزّع هذه المهمة بعد؛ هي خاصة بك وحدك.", "This task is not shared yet; only you can see it.")}</p>}</section>
    {!!task.tagIds.length&&<div className="tag-list">{w.tags.filter(x=>task.tagIds.includes(x.id)).map(x=><TaxPill item={x} lang={lang} key={x.id}/>)}</div>}
    <section className="detail-panel"><h3>{t("نسبة الإنجاز", "Progress")}</h3><Progress value={task.progress} show/>{clean&&canProgress(w.me,task)&&<ProgressEditor key={task.revision} task={task} reload={reload}/>}</section>
    <section className="detail-panel"><h3><Paperclip size={16}/>{t("المرفقات", "Attachments")}</h3><AttachmentList files={assets.filter(a=>!a.commentId)}/>{!assets.some(x=>!x.commentId)&&<p className="muted small">{t("لا يوجد أي مرفق.", "No task attachments yet.")}</p>}
      {clean&&related(w.me,task)&&<div className="stack file-stack"><FileInput label={t("إضافة ملفات أو صور", "Add files or images")} note={t("حتى 8 ميغابايت للملف", "Up to 8 MB per file")} files={files} setFiles={setFiles}/>{files.length>0&&<Button busy={loading} onClick={async()=>{setLoading(true);try{await uploadFiles(lang,"task",files,{taskId:task.id});setFiles([]);await refresh();await reload();toast(t("تم رفع المرفقات", "Attachments uploaded"));}catch(e){toast((e as Error).message,true);}finally{setLoading(false);}}}><Paperclip size={15}/>{t("رفع المرفقات", "Upload attachments")}</Button>}</div>}</section>
  </div>;
}
function open(task:Task) { return !task.deletedAt; }
function ProgressEditor({task,reload}:{task:Task;reload:()=>Promise<void>}) {
  const {t,run,w}=useWork();const [status,setStatus]=useState(task.status);const [n,setN]=useState(task.progress);const [busy,setBusy]=useState(false);
  const personal=!canEdit(w.me,task)&&task.assignees.includes(w.me.id)&&task.assignees.length>1;
  return <form className="progress-edit" onSubmit={async e=>{e.preventDefault();setBusy(true);if(await run("progress",{id:task.id,revision:task.revision,status,progress:n}))await reload();setBusy(false);}}><Field label={t("الحالة", "Status")}><select value={status} onChange={e=>setStatus(e.target.value as Task["status"])}>{statuses.map(s=><option key={s} value={s}>{t(...statusLabels[s])}</option>)}</select></Field><Field label={t("الإنجاز %", "Progress %")}><input type="number" aria-label={t("نسبة الإنجاز", "Progress percentage")} min={0} max={100} value={n} onChange={e=>setN(Number(e.target.value))}/></Field><Button type="submit" busy={busy} disabled={status===task.status&&n===task.progress}><Check size={16}/>{t("تحديث", "Update")}</Button>{personal&&<p className="muted small">{t("يُسجَّل الإنجاز على نسبتك الخاصة، ونسبة المهمة تصبح متوسط أعضائها.", "Your figure is saved as your own progress; the task figure becomes the average of its members.")}</p>}</form>;
}
function AttachmentList({files}:{files:TaskDetail["assets"]}) {
  const {t}=useWork();
  return <div className="attachment-list">{files.map(file=><a key={file.id} className="attachment" href={`/api/files/${file.id}${file.mime.startsWith("image/")?"":"?download=1"}`} target="_blank" rel="noreferrer" title={t("عرض أو تنزيل المرفق", "View or download attachment")}>
    {file.mime.startsWith("image/")?<img src={`/api/files/${file.id}`} alt="" loading="lazy"/>:<span className="type-icon"><File size={16}/></span>}<span><strong>{file.name}</strong><small dir="ltr">{file.size>=1024*1024?`${(file.size/(1024*1024)).toFixed(1)} MB`:`${Math.max(1,Math.round(file.size/1024))} KB`}</small></span><Download size={16}/></a>)}</div>;
}
function Subtasks({detail,reload}:{detail:TaskDetail;reload:()=>Promise<void>}) {
  const {w,lang,t,run}=useWork();const {task,subtasks}=detail;const [form,setForm]=useState<Subtask|true|null>(null);const editable=open(task)&&canEdit(w.me,task);
  const done=subtasks.filter(s=>s.done).length;
  return <div className="stack drawer-stack"><section className="detail-panel"><div className="split"><h3>{t("الإنجاز الفرعي", "Subtask progress")}</h3><small className="muted">{t(`${done} من ${subtasks.length}`, `${done} of ${subtasks.length}`)}</small></div><Progress value={subtasks.length?Math.round(done*100/subtasks.length):0} show/></section>
    {subtasks.length===0?<Empty slim icon={ListChecks} title={t("لا مهام فرعية بعد", "No subtasks yet")}/>:<div className="subtask-list">{subtasks.map(sub=>{const canCheck=open(task)&&(editable||sub.assigneeId===w.me.id&&permitted(w.me,"updateAssigned"));return <div key={sub.id} className="subtask-row"><input type="checkbox" aria-label={sub.title} checked={sub.done} disabled={!canCheck} onChange={async e=>{if(await run("subtaskState",{id:sub.id,taskId:task.id,done:e.target.checked},false))await reload();}}/><div><strong className={sub.done?"line-through":""}>{sub.title}</strong>{sub.description&&<p>{sub.description}</p>}</div>{sub.assigneeId&&<Avatar size={27} person={w.people.find(p=>p.id===sub.assigneeId)}/>}{editable&&<><IconButton icon={Pencil} label={t("تعديل المهمة الفرعية", "Edit subtask")} onClick={()=>setForm(sub)}/><IconButton icon={Trash2} label={t("حذف المهمة الفرعية", "Delete subtask")} onClick={async()=>{if(window.confirm(t("حذف المهمة الفرعية؟", "Delete this subtask?"))&&await run("subtaskState",{id:sub.id,taskId:task.id,done:null,confirmed:true}))await reload();}}/></>}</div>;})}</div>}
    {editable&&<Button onClick={()=>setForm(true)}><Plus size={17}/>{t("إضافة مهمة فرعية", "Add subtask")}</Button>}
    {form&&<SubtaskEditor key={form===true?"new":form.id} task={task} sub={form===true?undefined:form} close={()=>setForm(null)} onSaved={reload}/>}
  </div>;
}
function SubtaskEditor({task,sub,close,onSaved}:{task:Task;sub?:Subtask;close:()=>void;onSaved:()=>Promise<void>}) {
  const {w,t,lang,run}=useWork();const [value,set]=useState<SubDraft>(sub??{title:"",description:"",assigneeId:null});const [busy,setBusy]=useState(false);
  const share=isShared(task);
  return <Modal title={sub?t("تعديل مهمة فرعية", "Edit subtask"):t("مهمة فرعية جديدة", "New subtask")} lang={lang} close={close}><form onSubmit={async e=>{e.preventDefault();setBusy(true);if(await run("saveSubtask",{...value,id:sub?.id,taskId:task.id})){await onSaved();close();}setBusy(false);}}><div className="modal-body stack"><Field label={t("العنوان", "Title")} required><input autoFocus required maxLength={150} value={value.title} onChange={e=>set({...value,title:e.target.value})}/></Field><Field label={t("الوصف", "Description")}><textarea rows={3} maxLength={2000} value={value.description} onChange={e=>set({...value,description:e.target.value})}/></Field>{share&&<Field label={t("المسؤول", "Assignee")}><select value={value.assigneeId??""} onChange={e=>set({...value,assigneeId:e.target.value||null})}><option value="">{t("غير مسندة", "Unassigned")}</option>{w.people.filter(p=>p.active||p.id===value.assigneeId).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}</div><FooterActions lang={lang} close={close} busy={busy}/></form></Modal>;
}
function Comments({detail,reload}:{detail:TaskDetail;reload:()=>Promise<void>}) {
  const {w,t,lang,run,refresh,toast}=useWork();const {task,comments,assets}=detail;const [comment,setComment]=useState("");const [files,setFiles]=useState<File[]>([]);const [busy,setBusy]=useState(false);
  const match=comment.match(/(?:^|\s)@([\p{L}\p{N}_-]*)$/u);const suggestions=match?w.people.filter(p=>p.active&&p.id!==w.me.id&&(p.username.startsWith(match[1].toLowerCase())||p.name.includes(match[1]))).slice(0,5):[];
  async function submit(e:FormEvent){e.preventDefault();if(!comment.trim()&&!files.length)return;setBusy(true);try{if(files.length){await uploadFiles(lang,"comment",files,{taskId:task.id,text:comment});await refresh();}else if(!(await run("comment",{taskId:task.id,text:comment},false)))return;setComment("");setFiles([]);await reload();toast(t("تم نشر التعليق", "Comment posted"));}catch(error){toast((error as Error).message,true);}finally{setBusy(false);}}
  return <div className="stack drawer-stack"><div className="comments">{comments.map(c=>{const p=w.people.find(p=>p.id===c.authorId);return <article key={c.id} className="comment"><Avatar person={p} size={35}/><div><header><strong>{p?.name??t("عضو غير متاح", "Former member")}</strong><small>{fmtTime(c.createdAt,lang,w.settings.timezone)}</small></header>{c.text&&<p className="description">{c.text.split(/(@[\p{L}\p{N}_-]+)/gu).map((part,i)=>part.startsWith("@")?<bdi className="mention" key={i}>{part}</bdi>:part)}</p>}<AttachmentList files={assets.filter(a=>a.commentId===c.id)}/></div></article>;})}{!comments.length&&<Empty slim icon={MessageSquare} title={t("ابدأ النقاش", "Start the conversation")} note={t("تُعرض التعليقات ومرفقاتها هنا.", "Comments and attachments appear here.")}/>}</div>
    {open(task)&&related(w.me,task)&&<form className="stack detail-panel" onSubmit={submit}><Field label={t("أضف تعليقاً", "Add a comment")}><textarea rows={3} maxLength={6000} value={comment} onChange={e=>setComment(e.target.value)} placeholder={t("اكتب تعليقاً؛ استخدم @ للإشارة إلى أحد الأعضاء…", "Write a comment; use @ to mention someone…")}/></Field>{suggestions.length>0&&<div className="mentions-list">{suggestions.map(p=><button type="button" key={p.id} onClick={()=>setComment(comment.slice(0,-match![1].length-1)+`@${p.username} `)}><Avatar person={p} size={24}/>{p.name}<bdi>@{p.username}</bdi></button>)}</div>}<FileInput label={t("إرفاق ملفات أو صور", "Attach files or images")} files={files} setFiles={setFiles}/><Button type="submit" variant="primary" busy={busy} disabled={!comment.trim()&&!files.length}><Send size={16}/>{t("نشر التعليق", "Post comment")}</Button></form>}
  </div>;
}
function TimePanel({detail,reload}:{detail:TaskDetail;reload:()=>Promise<void>}) {
  const {w,lang,t,run,toast}=useWork();const {task,time}=detail;const [now,setNow]=useState(()=>Date.now());
  const emptyParts={days:"",hours:"",minutes:"",seconds:""};
  const [parts,setParts]=useState(emptyParts);const [edit,setEdit]=useState<string|null>(null);const [busy,setBusy]=useState(false);
  const running=time.find(x=>x.userId===w.me.id&&x.startedAt);const allowed=open(task)&&related(w.me,task);
  useEffect(()=>{if(!time.some(x=>x.startedAt))return;const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[time]);
  const elapsed=(start:string|null)=>start?Math.min(43200,Math.max(0,Math.floor((now-Date.parse(start))/1000))):0;
  const total=time.reduce((sum,x)=>sum+x.seconds+elapsed(x.startedAt),0); const byPerson=Array.from(new Set(time.map(x=>x.userId))).map(id=>({id,seconds:time.filter(x=>x.userId===id).reduce((a,x)=>a+x.seconds+elapsed(x.startedAt),0)}));
  const typedSeconds=(Number(parts.days)||0)*86400+(Number(parts.hours)||0)*3600+(Number(parts.minutes)||0)*60+(Number(parts.seconds)||0);
  async function send(mode:string,id?:string) {
    if(["manual","edit"].includes(mode)&&(typedSeconds<1||typedSeconds>365*86400)){toast(t("أدخل مدة صالحة (ثانية واحدة على الأقل).", "Enter a valid duration (at least 1 second)."),true);return;}
    setBusy(true);
    try{
      if(await run("time",{taskId:task.id,mode,id,seconds:["manual","edit"].includes(mode)?typedSeconds:undefined},false)){
        if(mode==="edit"||mode==="manual"){setParts(emptyParts);setEdit(null);}
        await reload();
      }
    }finally{setBusy(false);}
  }
  return <div className="stack drawer-stack"><section className="timer-card"><div><span>{t("إجمالي وقت المهمة", "Total task time")}</span><strong dir={lang==="ar"?"rtl":"ltr"}>{duration(total,lang,true)}</strong></div>{(allowed||running)&&<Button variant={running?"danger":"primary"} busy={busy} onClick={()=>void send(running?"stop":"start")}>{running?<Square size={15}/>:<Play size={15}/>} {running?t("إيقاف المؤقت", "Stop timer"):t("بدء المؤقت", "Start timer")}</Button>}</section>
    {allowed&&<form className="manual-time-panel detail-panel stack" onSubmit={e=>{e.preventDefault();void send(edit?"edit":"manual",edit??undefined);}}>
      <h3>{edit?t("تعديل وقت التنفيذ", "Edit execution time"):t("تحديد وقت التنفيذ كتابةً", "Enter execution time manually")}</h3>
      <div className="manual-time-grid">
        <Field label={t("الأيام", "Days")}><input type="number" min={0} max={365} value={parts.days} onChange={e=>setParts({...parts,days:e.target.value})} placeholder="0"/></Field>
        <Field label={t("الساعات", "Hours")}><input type="number" min={0} max={8760} value={parts.hours} onChange={e=>setParts({...parts,hours:e.target.value})} placeholder="0"/></Field>
        <Field label={t("الدقائق", "Minutes")}><input type="number" min={0} max={59999} value={parts.minutes} onChange={e=>setParts({...parts,minutes:e.target.value})} placeholder="0"/></Field>
        <Field label={t("الثواني", "Seconds")}><input type="number" min={0} max={59999} value={parts.seconds} onChange={e=>setParts({...parts,seconds:e.target.value})} placeholder="0"/></Field>
      </div>
      <div className="button-cluster"><Button type="submit" variant="primary" busy={busy}>{edit?<Check size={15}/>:<Plus size={15}/>} {edit?t("حفظ", "Save"):t("إضافة الوقت", "Log time")}</Button>{edit&&<Button variant="ghost" onClick={()=>{setEdit(null);setParts(emptyParts);}}>{t("إلغاء", "Cancel")}</Button>}</div>
    </form>}
    {byPerson.length>0&&<section className="detail-panel"><h3>{t("الوقت حسب العضو", "Time by member")}</h3><div className="time-people">{byPerson.map(p=><div key={p.id}><Avatar person={w.people.find(u=>u.id===p.id)} size={25}/><span>{w.people.find(u=>u.id===p.id)?.name??"—"}</span><strong dir={lang==="ar"?"rtl":"ltr"}>{duration(p.seconds,lang)}</strong></div>)}</div></section>}
    <section><h3>{t("سجل الوقت", "Time entries")}</h3>{time.length===0?<Empty slim icon={Clock3} title={t("لا وقت مسجل", "No time logged")}/>:<div className="time-list">{time.map(entry=><div key={entry.id} className="time-row"><Avatar person={w.people.find(p=>p.id===entry.userId)} size={27}/><span><strong>{w.people.find(p=>p.id===entry.userId)?.name??"—"}</strong><small>{fmtTime(entry.createdAt,lang,w.settings.timezone)}</small></span><bdi dir={lang==="ar"?"rtl":"ltr"}>{duration(entry.seconds+elapsed(entry.startedAt),lang,!!entry.startedAt)}</bdi>{allowed&&!entry.startedAt&&(w.me.role==="admin"||entry.userId===w.me.id)&&<><IconButton icon={Pencil} label={t("تعديل الوقت", "Edit time")} onClick={()=>{const s=splitSeconds(entry.seconds);setEdit(entry.id);setParts({days:String(s.days),hours:String(s.hours),minutes:String(s.minutes),seconds:String(s.seconds)});}}/><IconButton icon={Trash2} label={t("حذف الوقت", "Delete time")} onClick={()=>{if(window.confirm(t("حذف سجل الوقت؟", "Delete this time entry?")))void send("remove",entry.id);}}/></>}</div>)}</div>}</section>
    <p className="muted small">{t("يستمر المؤقت عبر الأجهزة وحتى عند إغلاق الصفحة، ويُوقف تلقائياً بعد 12 ساعة.", "The timer continues across devices and while the page is closed, and stops automatically after 12 hours.")}</p>
  </div>;
}
