"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Archive, BarChart3, Bell, CalendarDays, CalendarRange, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Command, Download, Eye, EyeOff, Globe2, LayoutDashboard, ListTodo, LockKeyhole, LogOut, Menu, Moon, Search, Settings2, Sparkles, Sun, Trash2, UserRound, UsersRound, X, type LucideIcon } from "lucide-react";
import { liveTasks, permitted, type Entry, type Lang, type Task, type TeamEvent, type Workspace } from "@/lib/model";
import { Team, SystemSettings } from "./admin";
import { Calendar, EventDetails, EventEditor } from "./calendar-projects";
import { api, isShared, matchText, requestAction, taskSearch, translator, type EventEditorConfig, type Filters, type Run, type Section, type TaskEditorConfig, type TaskFormValues as TaskValues, WorkspaceContext } from "./context";
import Dashboard from "./dashboard";
import { NoticeList, Notifications, Profile } from "./profile-notices";
import Reports from "./reports";
import ScheduleBoard from "./schedules";
import TaskBoard, { ArchiveLibrary, TrashLibrary } from "./task-board";
import TaskDrawer from "./task-drawer";
import TaskEditor from "./task-editor";
import { Arrow, Avatar, Brand, Button, IconButton, localizedName, TypeIcon } from "./ui";

const sections: Record<Section,{label:[string,string];icon:LucideIcon;admin?:boolean}> = {
  dashboard:{label:["لوحة التحكم", "Dashboard"],icon:LayoutDashboard,admin:true},tasks:{label:["المهام", "Tasks"],icon:ListTodo},calendar:{label:["التقويم", "Calendar"],icon:CalendarDays},schedule:{label:["توزيع المدربين", "Trainer distribution"],icon:CalendarRange,admin:true},
  reports:{label:["التقارير", "Reports"],icon:BarChart3,admin:true},team:{label:["إدارة الفريق", "Team management"],icon:UsersRound,admin:true},trash:{label:["سلة المحذوفات", "Trash"],icon:Trash2,admin:true},archive:{label:["أرشيف المنجز", "Completed archive"],icon:Archive},settings:{label:["الإعدادات", "Settings"],icon:Settings2,admin:true},notifications:{label:["الإشعارات", "Notifications"],icon:Bell},
};
const primary:Section[]=["dashboard","tasks","calendar","schedule"];
const memberPrimary:Section[]=["tasks","archive","calendar"];
const admin:Section[]=["reports","team","trash","archive","settings"];
function homeSection(w:Workspace|null|undefined):Section {if(!w||w.me.role==="admin")return "dashboard";return permitted(w.me,"view")||permitted(w.me,"create")?"tasks":"calendar";}
function hashSection(fallback:Section="dashboard"):Section {const hash=typeof window!=="undefined"?window.location.hash.slice(1):"";return Object.prototype.hasOwnProperty.call(sections,hash)?hash as Section:fallback;}
export default function WorkspaceApp({initial}:{initial:Entry}) {
  const [entry,setEntry]=useState(initial);const w=entry.workspace;const lang=w?.me.prefs.lang??entry.lang;const t=translator(lang);const [section,setSection]=useState<Section>(()=>homeSection(initial.workspace));
  const [notification,setNotification]=useState<{id:number;text:string;bad:boolean}|null>(null);const serial=useRef(0);const token=useRef(0);const handledLink=useRef(false);
  const [tasksSeed,setTasksSeed]=useState<{filters:Partial<Filters>;token:number}>({filters:{},token:0});
  const [task,setTask]=useState<string|null>(null);const [taskForm,setTaskForm]=useState<TaskEditorConfig|null>(null);
  const [event,setEvent]=useState<string|null>(null);const [eventForm,setEventForm]=useState<EventEditorConfig|null>(null);
  const [profile,setProfile]=useState<"profile"|"notifications"|null>(null);const [mobile,setMobile]=useState(false);
  const theme=w?.me.prefs.theme??w?.settings.theme??"light";
  const visibleSection:Section=!w?"dashboard":sections[section].admin&&w.me.role!=="admin"?homeSection(w):section==="tasks"&&!permitted(w.me,"view")&&!permitted(w.me,"create")?(w.me.role==="admin"?"dashboard":"calendar"):section;
  const toast=useCallback((text:string,bad=false)=>setNotification({id:++token.current,text,bad}),[]);
  const refresh=useCallback(async()=>{const current=++serial.current;try{const data=await api<Entry>("/api/workspace",lang);if(current===serial.current)setEntry(data);}catch{/* Reconnect on the next poll. */}},[lang]);
  const run:Run=async<T,>(action:string,input:unknown={},message?:string|false)=>{try{const result=await requestAction<T>(lang,action,input);if(action!=="importTasks"||!(input as {dryRun?:boolean})?.dryRun)await refresh();if(message!==false)toast(message??t("تم حفظ التغييرات", "Changes saved"));return result;}catch(error){toast((error as Error).message,true);void refresh();return null;}};
  const closeLayers=()=>{setTask(null);setTaskForm(null);setEvent(null);setEventForm(null);setProfile(null);};
  const go=(view:Section)=>{closeLayers();setMobile(false);if(view==="tasks")setTasksSeed({filters:{},token:++token.current});setSection(view);if(window.location.hash!==`#${view}`)window.history.pushState(null,"",`#${view}`);window.scrollTo(0,0);};
  const goTasks=(filters:Partial<Filters>={})=>{go("tasks");setTasksSeed({filters,token:++token.current});};
  const openTask=(id:string)=>{setEvent(null);setTask(id);};
  const openEvent=(id:string)=>{setTask(null);setEvent(id);};
  const openNotice=(href:string)=>{if(href.startsWith("task:"))openTask(href.slice(5));else if(href.startsWith("event:"))openEvent(href.slice(6));};
  const defaultHome=homeSection(w);
  useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr";document.documentElement.dataset.theme=theme;},[lang,theme]);
  useEffect(()=>{const handle=()=>{if(window.location.hash==="#workspace-main")return;setSection(hashSection(defaultHome));setTask(null);setEvent(null);setTasksSeed({filters:{},token:++token.current});};handle();window.addEventListener("hashchange",handle);window.addEventListener("popstate",handle);return()=>{window.removeEventListener("hashchange",handle);window.removeEventListener("popstate",handle);};},[defaultHome]);
  useEffect(()=>{void refresh();},[refresh]);
  useEffect(()=>{if(!w?.me.id)return;const poll=()=>{if(document.visibilityState==="visible")void refresh();};const id=window.setInterval(poll,12000);document.addEventListener("visibilitychange",poll);return()=>{clearInterval(id);document.removeEventListener("visibilitychange",poll);};},[w?.me.id,refresh]);
  useEffect(()=>{if(!w||handledLink.current)return;const url=new URL(window.location.href);const href=url.searchParams.get("notification");if(!href)return;handledLink.current=true;url.searchParams.delete("notification");window.history.replaceState(null,"",url);if(href.startsWith("task:")&&w.tasks.some(x=>x.id===href.slice(5)))setTask(href.slice(5));else if(href.startsWith("event:")&&w.events.some(x=>x.id===href.slice(6)))setEvent(href.slice(6));else setSection("notifications");},[w]);
  const brand=w?.settings??entry.brand;const style={"--brand":brand?.accent??"#5948e9"} as CSSProperties;
  const activeEvent=w?.events.find(x=>x.id===event);
  async function signOut(){try{let subscription:PushSubscription|null=null; try { const registration="serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : undefined; subscription=await registration?.pushManager.getSubscription()??null; } catch {} await requestAction(lang,"logout",{endpoint:subscription?.endpoint}); if(subscription)void subscription.unsubscribe().catch(()=>{}); setNotification(null); serial.current++;closeLayers();setMobile(false);await refresh();setSection("dashboard");window.history.replaceState(null,"",window.location.pathname+window.location.search);}catch(e){toast((e as Error).message,true);}}
  function signedIn(workspace:Workspace){serial.current++;setEntry({workspace,demo:workspace.demo,initialized:true,lang:workspace.me.prefs.lang??workspace.settings.lang,brand:workspace.settings});go(homeSection(workspace));}
  return <div className={`app-root ${theme==="dark"?"dark-ui":""}`} dir={lang==="ar"?"rtl":"ltr"} lang={lang} style={style}>
    {!w?<Login entry={entry} signIn={signedIn}/>:<WorkspaceContext.Provider value={{w,lang,t,run,refresh,toast,go,goTasks,openTask,openEvent,openNotice,
      newTask:(draft?:Partial<TaskValues>,cloned?:boolean)=>setTaskForm({draft,cloned,token:++token.current}),editTask:(task:Task)=>setTaskForm({task,token:++token.current}),
      editEvent:(event?:TeamEvent,date?:string)=>setEventForm({event,date,token:++token.current}),openProfile:(tab="profile")=>setProfile(tab),
    }}>
      <a className="skip-link" href="#workspace-main">{t("تخطَّ إلى المحتوى", "Skip to content")}</a>
      {mobile&&<button type="button" className="sidebar-scrim" aria-label={t("إغلاق القائمة", "Close navigation")} onClick={()=>setMobile(false)}/>}
      <Sidebar open={mobile} active={visibleSection} close={()=>setMobile(false)}/>
      <div className="app-main"><Topbar active={visibleSection} openNav={()=>setMobile(true)} signOut={()=>void signOut()} />
        <main className="main-content" id="workspace-main" tabIndex={-1}>
          {visibleSection==="dashboard"&&<Dashboard/>}{visibleSection==="tasks"&&<TaskBoard seed={tasksSeed.filters} key={tasksSeed.token}/>} {visibleSection==="calendar"&&<Calendar/>} {visibleSection==="schedule"&&<ScheduleBoard/>}
          {visibleSection==="trash"&&<TrashLibrary key="trash"/>}{visibleSection==="archive"&&<ArchiveLibrary key="archive"/>}{visibleSection==="reports"&&<Reports/>}{visibleSection==="team"&&<Team/>}{visibleSection==="settings"&&<SystemSettings/>}{visibleSection==="notifications"&&<Notifications/>}
          <footer className="app-footer"><span><Sparkles size={13}/>{t("خطوات صغيرة، إنجازات كبيرة.", "Small steps, big achievements.")}</span><bdi>{w.settings.orgName} Workspace</bdi></footer>
        </main>
      </div>
      {task&&<TaskDrawer key={task} id={task} close={()=>setTask(null)}/>}
      {activeEvent&&<EventDetails event={activeEvent} close={()=>setEvent(null)}/>}
      {taskForm&&<TaskEditor key={taskForm.token} config={taskForm} close={()=>setTaskForm(null)}/>}
      {eventForm&&<EventEditor key={eventForm.token} config={eventForm} close={()=>setEventForm(null)}/>}
      {profile&&<Profile key={profile} initialTab={profile} close={()=>setProfile(null)}/>}
    </WorkspaceContext.Provider>}
    {notification&&<Toast key={notification.id} text={notification.text} bad={notification.bad} lang={lang} dismiss={()=>setNotification(null)}/>}
  </div>;
}
function Toast({text,bad,lang,dismiss}:{text:string;bad:boolean;lang:Lang;dismiss:()=>void}) {const ref=useRef<HTMLDivElement>(null);const closeRef=useRef(dismiss);const Icon=bad?CircleAlert:CheckCircle2;useEffect(()=>{const el=ref.current;try{el?.showPopover();}catch{}const timeout=setTimeout(()=>closeRef.current(),bad?7500:3800);return()=>{clearTimeout(timeout);};},[bad]);return <div ref={ref} popover="manual" className={`toast ${bad?"toast-bad":""}`} role={bad?"alert":"status"}><Icon size={20}/><span>{text}</span><IconButton icon={X} label={lang==="ar"?"إغلاق الرسالة":"Dismiss message"} onClick={dismiss}/></div>;}
import { useWork } from "./context";
function Sidebar({open,active,close}:{open:boolean;active:Section;close:()=>void}) {
  const {w,t,go}=useWork();const {orgName,logo}=w.settings;const isAdmin=w.me.role==="admin";const home=homeSection(w);
  const links=(ids:Section[])=>ids.filter(id=>id!=="tasks"||permitted(w.me,"view")||permitted(w.me,"create")).map(id=>{const entry=sections[id],Icon=entry.icon;return <a key={id} className={`nav-link ${active===id?"nav-active":""}`} href={`#${id}`} aria-current={active===id?"page":undefined} onClick={e=>{e.preventDefault();go(id);}}><Icon size={19} strokeWidth={1.8}/><span>{t(...entry.label)}</span>{active===id&&<small className="nav-active-dot"/>}</a>;});
  return <aside className={`sidebar ${open?"sidebar-open":""}`}><div className="sidebar-brand"><a href={`#${home}`} onClick={e=>{e.preventDefault();go(home);}} aria-label={orgName}><Brand name={orgName} logo={logo} sub={isAdmin?t("مساحة عمل الفريق", "Team workspace"):undefined}/></a><IconButton className="nav-close" icon={X} label={t("إغلاق القائمة", "Close navigation")} onClick={close}/></div>
    <nav className="sidebar-nav" aria-label={t("التنقل الرئيسي", "Main navigation")}><div className="nav-group">{isAdmin&&<p>{t("مساحة العمل", "WORKSPACE")}</p>}{links(isAdmin?primary:memberPrimary)}</div>{isAdmin&&<div className="nav-group nav-admin"><p>{t("الإدارة", "ADMINISTRATION")}</p>{links(admin)}</div>}</nav>
    {isAdmin&&<div className="sidebar-bottom"><div className="workspace-foot-card"><span className="workspace-foot-icon"><Sparkles size={17}/></span><div><strong>{t(`فريق ${orgName}`, `${orgName} Team`)}</strong><small>{t("مساحة العمل الداخلية", "Internal workspace")}</small></div></div>{w.demo&&<a className="source-side" href="/downloads/Roboo-Task-System.zip" download><Download size={13}/>{t("تنزيل ملفات الموقع", "Download source ZIP")}</a>}</div>}
  </aside>;
}
function Topbar({active,openNav,signOut}:{active:Section;openNav:()=>void;signOut:()=>void}) {
  const {w,lang,t,go,goTasks,run,openProfile,openTask,openEvent}=useWork();const [popup,setPopup]=useState<"notice"|"account"|"search"|null>(null);const [query,setQuery]=useState("");const header=useRef<HTMLElement>(null);const search=useRef<HTMLInputElement>(null);
  const isAdmin=w.me.role==="admin";
  const role=isAdmin?t("مسؤول النظام", "Administrator"):t("عضو الفريق", "Team member");const count=w.notices.filter(n=>!n.readAt).length;
  const Chev=lang==="ar"?ChevronLeft:ChevronRight;
  useEffect(()=>{const keyboard=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();search.current?.focus();}if(e.key==="Escape")setPopup(null);};const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!header.current?.contains(e.target))setPopup(null);};window.addEventListener("keydown",keyboard);window.addEventListener("pointerdown",outside);return()=>{window.removeEventListener("keydown",keyboard);window.removeEventListener("pointerdown",outside);};},[]);
  const searchableTasks=liveTasks(w.tasks).filter(x=>isShared(x)||x.creatorId===w.me.id);
  const matched=query.trim()?searchableTasks.filter(x=>taskSearch(x,query,w)).slice(0,5):[];const matchedEvents=query.trim()?w.events.filter(p=>matchText(`${p.title} ${p.location} ${p.description}`).includes(matchText(query))).slice(0,2):[];
  function dispatch(action:()=>void){setPopup(null);setQuery("");action();}
  function accountUpdate(next:{lang?:Lang;theme?:"light"|"dark"}){void run("profile",{name:w.me.name,bio:w.me.bio,title:w.me.title,prefs:{...w.me.prefs,...next}},false);setPopup(null);}
  return <header className="topbar" ref={header}>
    <div className="topbar-location"><IconButton className="mobile-menu" icon={Menu} label={t("فتح القائمة", "Open navigation")} onClick={openNav}/><div className="breadcrumbs"><LayoutDashboard size={16}/><span>{t("مساحة العمل", "Workspace")}</span><Chev size={13}/><strong>{t(...sections[active].label)}</strong></div><div className="mobile-brand"><Brand name={w.settings.orgName} logo={w.settings.logo} small/></div></div>
    <div className="top-actions">
      <div className="top-search-wrap"><form className="top-search" role="search" onSubmit={e=>{e.preventDefault();if(query.trim())dispatch(()=>goTasks({query}));}}><Search size={17}/><input ref={search} aria-label={t("البحث العام", "Search workspace")} value={query} onChange={e=>{setQuery(e.target.value);setPopup("search");}} onFocus={()=>setPopup("search")} placeholder={t("ابحث عن مهمة أو حدث…", "Search tasks or events…")}/><kbd><Command size={10}/> K</kbd></form>
        {popup==="search"&&query.trim()&&<div className="flyout search-results"><header><strong>{t("نتائج البحث", "Search results")}</strong><IconButton icon={X} size={15} label={t("إغلاق البحث", "Close search")} onClick={()=>setPopup(null)}/></header>
          {matched.map(task=><button key={task.id} onClick={()=>dispatch(()=>openTask(task.id))}><TypeIcon item={w.types.find(x=>x.id===task.typeId)}/><span><strong>{task.title}</strong><small>{isShared(task)?t("مهمة", "Task"):t("مسودة خاصة", "Private draft")}</small></span></button>)}
          {matchedEvents.map(x=><button key={x.id} onClick={()=>dispatch(()=>openEvent(x.id))}><span className="type-icon"><CalendarDays size={16}/></span><span><strong>{x.title}</strong><small>{t("حدث", "Event")}</small></span></button>)}
          {!matched.length&&!matchedEvents.length&&<p className="empty-search">{t("لم نعثر على نتائج مطابقة.", "No matching results.")}</p>}
          {!!matched.length&&<button className="search-all text-link" onClick={()=>dispatch(()=>goTasks({query}))}>{t("عرض نتائج المهام", "See task results")} <Arrow lang={lang}/></button>}
        </div>}
      </div>
      <div className="top-notice-wrap"><button className="icon-button top-bell" title={t("الإشعارات", "Notifications")} aria-label={`${t("الإشعارات", "Notifications")} (${count})`} aria-expanded={popup==="notice"} onClick={()=>setPopup(popup==="notice"?null:"notice")}><Bell size={21} strokeWidth={1.78}/>{count>0&&<span>{count>9?"9+":count}</span>}</button>
      {popup==="notice"&&<div className="flyout notification-flyout"><header><strong>{t("الإشعارات", "Notifications")}</strong>{count>0&&<button className="text-link" onClick={()=>void run("noticeRead",{},false)}>{t("قراءة الكل", "Mark all as read")}</button>}</header><NoticeList notices={w.notices.slice(0,6)} compact afterClick={()=>setPopup(null)}/><footer><button className="text-link" onClick={()=>dispatch(()=>go("notifications"))}>{t("مركز الإشعارات", "Notification center")}<Arrow lang={lang}/></button></footer></div>}</div>
      <span className="top-divider"/>
      <div className="account-wrap"><button className="account-trigger" aria-expanded={popup==="account"} aria-label={t("قائمة الحساب", "Account menu")} onClick={()=>setPopup(popup==="account"?null:"account")}><Avatar person={w.me} size={35}/><span className="account-copy"><strong>{w.me.name}</strong><small>{role}</small></span><ChevronDown className="account-chevron" size={14}/></button>
      {popup==="account"&&<div className="flyout account-flyout"><header><div><strong>{w.me.name}</strong><small>@{w.me.username}</small></div></header><button onClick={()=>dispatch(()=>openProfile("profile"))}><UserRound size={17}/>{t("الملف الشخصي", "My profile")}</button><button onClick={()=>dispatch(()=>openProfile("notifications"))}><Bell size={17}/>{t("إعدادات الإشعارات", "Notification settings")}</button><button onClick={()=>accountUpdate({lang:lang==="ar"?"en":"ar"})}><Globe2 size={17}/>{lang==="ar"?"English":"العربية"}</button><button onClick={()=>accountUpdate({theme:(w.me.prefs.theme??w.settings.theme)==="light"?"dark":"light"})}>{(w.me.prefs.theme??w.settings.theme)==="light"?<Moon size={17}/>:<Sun size={17}/>} {(w.me.prefs.theme??w.settings.theme)==="light"?t("الوضع الداكن", "Dark mode"):t("الوضع الفاتح", "Light mode")}</button><hr/><button className="text-danger" onClick={()=>dispatch(signOut)}><LogOut size={17}/>{t("تسجيل الخروج", "Sign out")}</button></div>}</div>
    </div>
  </header>;
}
function Login({entry,signIn}:{entry:Entry;signIn:(w:Workspace)=>void}) {
  const [lang,setLang]=useState<Lang>(entry.lang);const t=translator(lang);const [name,setName]=useState("");const [password,setPassword]=useState("");const [visible,setVisible]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [forgotOpen,setForgotOpen]=useState(false);const [forgotEmail,setForgotEmail]=useState("");const [forgotBusy,setForgotBusy]=useState(false);const [forgotSent,setForgotSent]=useState(false);
  async function enter(role?:"admin"|"member"){setBusy(true);setError("");try{signIn(await requestAction<Workspace>(lang,role?"demoLogin":"login",role??{username:name,password}));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function submit(e:FormEvent){e.preventDefault();await enter();}
  async function forgot(e:FormEvent){e.preventDefault();setForgotBusy(true);setError("");try{await requestAction(lang,"forgotPassword",{email:forgotEmail});setForgotSent(true);}catch(err){setError((err as Error).message);}finally{setForgotBusy(false);}}
  const org=entry.brand?.orgName??"Roboo";
  return <main className="login" lang={lang} dir={lang==="ar"?"rtl":"ltr"}>
    <div className="login-main"><header><Brand name={org} logo={entry.brand?.logo} sub={t("مساحة عمل الفريق", "Team workspace")}/><Button variant="ghost" onClick={()=>setLang(lang==="ar"?"en":"ar")}><Globe2 size={17}/>{lang==="ar"?"English":"العربية"}</Button></header>
      <section className="login-form"><span className="login-icon"><LockKeyhole size={22}/></span><h1>{t("مرحباً بعودتك", "Welcome back")}</h1><p>{t("سجّل الدخول للوصول إلى مهامك ومهام فريقك.", "Sign in to access your tasks and your team’s work.")}</p>
        {(!entry.initialized||entry.issue)&&<div className="message message-error">{entry.issue?t("تعذّر الاتصال بقاعدة البيانات. تحقق من إعدادات الخادم والترحيلات.", "Could not reach the database. Check connection settings and migrations."):t("حسابات الإدارة غير مهيّأة بعد. راجع دليل التثبيت.", "Admin accounts are not configured yet. See the installation guide.")}</div>}
        <form className="stack" onSubmit={submit}><label className="field"><span>{t("اسم المستخدم أو البريد الإلكتروني", "Username or email")}</span><div className="login-field"><UserRound size={17}/><input required name="username" autoComplete="username" dir="ltr" value={name} onChange={e=>setName(e.target.value)} placeholder={t("أدخل اسم المستخدم", "Enter username")}/></div></label>
        <label className="field"><span>{t("كلمة المرور", "Password")}</span><div className="login-field"><LockKeyhole size={17}/><input required name="password" autoComplete="current-password" dir="ltr" type={visible?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••"/><IconButton icon={visible?EyeOff:Eye} label={visible?t("إخفاء كلمة المرور", "Hide password"):t("إظهار كلمة المرور", "Show password")} onClick={()=>setVisible(!visible)}/></div></label>
        {error&&<div className="message message-error" role="alert">{error}</div>}<Button className="login-submit" variant="primary" type="submit" busy={busy} disabled={!entry.initialized}>{t("تسجيل الدخول", "Sign in")}<Arrow lang={lang}/></Button></form>
        {forgotSent ? <p className="login-help">{t("إن وُجد حساب مرتبط بهذا البريد، فستصلك رسالة فيها رابط الاستعادة خلال دقائق. تحقق من البريد الوارد والرسائل غير المرغوبة.", "If an account uses this email, a reset link will arrive within minutes. Check your inbox and spam folder.")}</p>
        : forgotOpen ? <form className="stack" onSubmit={forgot}><label className="field"><span>{t("البريد الإلكتروني المرتبط بحسابك", "Email linked to your account")}</span><input required type="email" dir="ltr" autoComplete="email" value={forgotEmail} onChange={e=>setForgotEmail(e.target.value)} placeholder="name@example.com" /></label><Button variant="primary" busy={forgotBusy}>{t("إرسال رابط الاستعادة", "Send reset link")}</Button></form>
        : <p className="login-help">{t("نسيت كلمة المرور؟", "Forgot your password?")} <button type="button" className="text-link" onClick={()=>setForgotOpen(true)}>{t("استعدها ببريدك الإلكتروني", "Recover it with your email")}</button></p>}
        {entry.demo&&entry.initialized&&<div className="demo-signin"><Button onClick={()=>void enter("admin")} disabled={busy}>{t("معاينة كإدارة", "Preview as admin")}</Button><Button onClick={()=>void enter("member")} disabled={busy}>{t("معاينة كعضو", "Preview as member")}</Button></div>}
      </section><footer>{org} Workspace {entry.demo&&<a href="/downloads/Roboo-Task-System.zip" download><Download size={14}/>{t("ZIP الكود المصدري", "Source ZIP")}</a>}</footer>
    </div><aside className="login-visual" aria-hidden="true"><span className="visual-label"><Sparkles size={15}/> {org.toUpperCase()} WORKSPACE</span><img src="/images/roboo-hero.webp" alt="" onError={e=>{e.currentTarget.style.display="none";}}/><h2>{t("معاً نحو إنجاز أكبر", "Achieve more together")}</h2><p>{t("مهام الفريق ومواعيده، في مساحة واحدة واضحة.", "Your team’s tasks and schedule in one clear workspace.")}</p></aside>
  </main>;
}
