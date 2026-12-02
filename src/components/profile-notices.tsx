"use client";

import { useState, type FormEvent } from "react";
import { AtSign, Bell, BellRing, CalendarDays, CheckCheck, CircleAlert, Clock3, Download, ListChecks, MessageSquare, Moon, Smartphone, UserRound } from "lucide-react";
import { noticeLabels, type Notice, type NoticeKind, type NoticePrefs, type Prefs } from "@/lib/model";
import { type Translate, uploadFiles, useWork } from "./context";
import { Arrow, Avatar, Button, Choice, Empty, Field, FileInput, fmtTime, FooterActions, Modal, PageTitle } from "./ui";

export const noticeIcon = (kind:NoticeKind) => kind==="mention"?AtSign:kind==="comment"?MessageSquare:kind==="overdue"?CircleAlert:kind==="event"||kind==="deadline"?CalendarDays:kind==="due"||kind==="reminder"?Clock3:ListChecks;
export function NoticeList({ notices,compact=false,afterClick }: {notices:Notice[];compact?:boolean;afterClick?:()=>void}) {
  const {w,t,lang,run,openNotice}=useWork();
  return <div className={`notice-list ${compact?"notice-compact":""}`}>{notices.map(n=>{const Icon=noticeIcon(n.kind);return <button key={n.id} className={`notice-row ${n.readAt?"":"unread"}`} onClick={()=>{if(!n.readAt)void run("noticeRead",{id:n.id},false);if(n.href)openNotice(n.href);afterClick?.();}}><span className={`notice-icon notice-${n.kind}`}><Icon size={18}/></span><span className="notice-copy"><strong>{t(noticeLabels[n.kind][0],noticeLabels[n.kind][1])}</strong>{n.label&&<span>{n.label}</span>}<small>{fmtTime(n.createdAt,lang,w.settings.timezone)}</small></span>{!n.readAt&&<i className="unread-mark"/>}</button>;})}{!notices.length&&<Empty icon={Bell} slim title={t("لا إشعارات هنا", "No notifications here")} note={t("ستظهر تحديثات مساحة العمل في هذا القسم.", "Workspace updates will appear here.")}/>}</div>;
}
export function Notifications() {
  const {w,t,run,openProfile}=useWork();const [only,setOnly]=useState(false);const unseen=w.notices.filter(x=>!x.readAt);
  return <div className="section-content"><PageTitle title={t("الإشعارات", "Notifications")} subtitle={t("آخر المستجدات حول المهام والأحداث التي تهمّك.", "Stay on top of tasks and events that matter to you.")} extra={<Button onClick={()=>openProfile("notifications")}><BellRing size={17}/>{t("تفضيلات الإشعارات", "Notification preferences")}</Button>}/><section className="panel notification-page"><div className="notification-tools"><div className="segmented"><button className={!only?"active":""} onClick={()=>setOnly(false)}>{t("الكل", "All")}</button><button className={only?"active":""} onClick={()=>setOnly(true)}>{t("غير المقروءة", "Unread")} <small className="tiny-count">{unseen.length}</small></button></div><Button variant="ghost" disabled={!unseen.length} onClick={()=>void run("noticeRead",{},t("تم تحديد الكل كمقروء", "All marked as read"))}><CheckCheck size={16}/>{t("قراءة الكل", "Mark all as read")}</Button></div><NoticeList notices={only?unseen:w.notices}/></section></div>;
}
export function parseHours(value:string,t:Translate) {
  if(!value.trim())return [];
  const xs=value.split(/[,،;\s]+/).map(Number);
  if(xs.some(x=>!Number.isInteger(x)||x<1||x>720)||xs.length>8)throw new Error(t("أدخل حتى 8 فترات تذكير، بين 1 و720 ساعة لكل فترة.", "Enter up to eight reminders, from 1 to 720 hours each."));
  return [...new Set(xs)].sort((a,b)=>b-a);
}
export function NoticeChoices({value,defaults={},onChange}:{value:NoticePrefs;defaults?:NoticePrefs;onChange:(next:NoticePrefs)=>void}) {
  const {t}=useWork();return <div className="choices-grid">{(Object.keys(noticeLabels) as NoticeKind[]).map(key=><Choice key={key} label={t(noticeLabels[key][0],noticeLabels[key][1])} checked={value[key]??defaults[key]??true} onChange={checked=>onChange({...value,[key]:checked})}/>)}</div>;
}
export function Profile({close,initialTab}:{close:()=>void;initialTab:"profile"|"notifications"}) {
  const {w,t,lang,run,toast,refresh}=useWork();const [tab,setTab]=useState(initialTab);
  const [info,setInfo]=useState({name:w.me.name,title:w.me.title,bio:w.me.bio});const [prefs,setPrefs]=useState<Prefs>(w.me.prefs);
  const [hours,setHours]=useState((prefs.reminderHours??w.settings.reminderHours).join(", "));const [override,setOverride]=useState(prefs.reminderHours!==null);
  const [files,setFiles]=useState<File[]>([]);const [busy,setBusy]=useState(false);const [pushBusy,setPushBusy]=useState(false);const [device,setDevice]=useState(false);
  const [pushState,setPushState]=useState(w.me.prefs.push);
  async function push(enable:boolean) {
    setPushBusy(true);
    try {
      if(!enable){const reg="serviceWorker" in navigator?await navigator.serviceWorker.getRegistration():null;if(reg){const subscription=await reg.pushManager.getSubscription();await subscription?.unsubscribe();}const result=await run("push",null,t("تم إيقاف إشعارات المتصفح", "Browser notifications disabled"));if(result){setDevice(false);setPushState(false);setPrefs(p=>({...p,push:false}));}return;}
      if(!w.pushKey||!window.isSecureContext||!("PushManager" in window)||!("serviceWorker" in navigator)||!("Notification" in window))throw new Error(t("إشعارات المتصفح تتطلب HTTPS وإعداد مفاتيح VAPID ومتصفحاً داعماً.", "Browser push needs HTTPS, VAPID keys, and a supported browser."));
      const permission=await Notification.requestPermission();if(permission!=="granted")throw new Error(t("لم يتم منح الإذن. يمكنك السماح من إعدادات المتصفح.", "Permission was not granted. You can change it in your browser settings."));
      await navigator.serviceWorker.register("/sw.js",{scope:"/"});const registration=await navigator.serviceWorker.ready;const base=w.pushKey.replace(/-/g,"+").replace(/_/g,"/");
      const bytes=Uint8Array.from(atob(base.padEnd(Math.ceil(base.length/4)*4,"=")),c=>c.charCodeAt(0));
      const subscription=await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
      const result=await run("push",subscription.toJSON(),t("تم تفعيل الإشعارات على هذا الجهاز", "Notifications enabled on this device"));
      if(result){setDevice(true);setPushState(true);setPrefs(p=>({...p,push:true}));}
    }catch(e){toast((e as Error).message,true);}finally{setPushBusy(false);}
  }
  async function save(e:FormEvent){e.preventDefault();setBusy(true);try{const reminderHours=override?parseHours(hours,t):null;const result=await run("profile",{...info,prefs:{...prefs,reminderHours}},false);if(!result)return;
    if(files.length){try{await uploadFiles(lang,"avatar",files);await refresh();}catch(e){toast(t("حُفظت تفضيلاتك لكن لم تُرفع الصورة: ", "Preferences saved, but the photo was not uploaded: ")+(e as Error).message,true);return;}}
    toast(t("تم حفظ تفضيلات الحساب", "Account preferences saved"));close();
  }catch(e){toast((e as Error).message,true);}finally{setBusy(false);}}
  return <Modal title={t("حسابي وتفضيلاتي", "My account & preferences")} subtitle={t("خصص تجربتك في مساحة العمل.", "Personalize your workspace experience.")} close={close} lang={lang} wide>
    <div className="modal-tab-bar segmented"><button className={tab==="profile"?"active":""} onClick={()=>setTab("profile")}><UserRound size={16}/>{t("الملف الشخصي", "Profile")}</button><button className={tab==="notifications"?"active":""} onClick={()=>setTab("notifications")}><Bell size={16}/>{t("الإشعارات", "Notifications")}</button></div>
    <form onSubmit={save}><div className="modal-body stack">
      {tab==="profile"?<>
        <div className="profile-snapshot"><Avatar person={w.me} size={59}/><div><strong>{w.me.name}</strong><span dir="ltr">@{w.me.username}</span></div>{w.me.avatar&&<Button variant="ghost" className="text-danger" onClick={()=>void run("clearAvatar",{},t("تمت إزالة الصورة", "Photo removed"))}>{t("إزالة الصورة", "Remove photo")}</Button>}</div>
        <FileInput label={t("رفع صورة شخصية", "Upload profile photo")} note={t("PNG أو JPEG أو WebP، حتى 2 ميغابايت", "PNG, JPEG or WebP up to 2 MB")} files={files} setFiles={setFiles} multiple={false} accept=".jpg,.jpeg,.png,.webp,.gif"/>
        <div className="form-grid"><Field label={t("الاسم الكامل", "Full name")} required><input required maxLength={100} value={info.name} onChange={e=>setInfo({...info,name:e.target.value})}/></Field><Field label={t("المسمى الوظيفي", "Job title")}><input maxLength={120} value={info.title} onChange={e=>setInfo({...info,title:e.target.value})}/></Field></div>
        <Field label={t("نبذة عنك", "About you")}><textarea rows={3} maxLength={1000} value={info.bio} onChange={e=>setInfo({...info,bio:e.target.value})}/></Field>
        <div className="form-grid"><Field label={t("لغة الواجهة", "Interface language")}><select value={prefs.lang??""} onChange={e=>setPrefs({...prefs,lang:(e.target.value||null) as Prefs["lang"]})}><option value="">{t("لغة مساحة العمل", "Workspace default")}</option><option value="ar">العربية</option><option value="en">English</option></select></Field><Field label={t("المظهر", "Appearance")}><select value={prefs.theme??""} onChange={e=>setPrefs({...prefs,theme:(e.target.value||null) as Prefs["theme"]})}><option value="">{t("المظهر الافتراضي", "Workspace default")}</option><option value="light">{t("فاتح", "Light")}</option><option value="dark">{t("داكن", "Dark")}</option></select></Field></div>
      </>:<><div className="push-card"><span className="type-icon"><Smartphone size={20}/></span><div><strong>{t("إشعارات المتصفح", "Browser notifications")}</strong><p>{t("استقبل التنبيهات حتى عندما تكون صفحة Roboo مغلقة.", "Receive notifications even while Roboo is closed.")}</p>{!w.pushKey&&<small>{t("يلزم تفعيل Web Push على الخادم أولاً.", "Web Push must be configured on the server first.")}</small>}</div></div>
      <div className="button-cluster"><Button onClick={()=>void push(true)} disabled={!w.pushKey||device} busy={pushBusy}><BellRing size={16}/>{device?t("مفعّل على هذا الجهاز", "Enabled on this device"):t("تفعيل على هذا الجهاز", "Enable on this device")}</Button>{pushState&&<Button variant="ghost" onClick={()=>void push(false)} disabled={pushBusy}>{t("إيقاف لكل أجهزتي", "Disable on all my devices")}</Button>}</div>
      <NoticeChoices value={prefs.notices} defaults={w.settings.notices} onChange={notices=>setPrefs({...prefs,notices})}/>
      <Button variant="ghost" onClick={()=>setPrefs({...prefs,notices:{}})}>{t("اتباع الافتراضيات مرة أخرى", "Use the defaults again")}</Button>
      <Choice label={t("تخصيص أوقات التذكير", "Customize reminder timing")} hint={t("بدلاً من الأوقات الافتراضية لمساحة العمل", "Instead of the workspace defaults")} checked={override} onChange={setOverride}/>
      {override&&<Field label={t("ساعات قبل موعد التسليم", "Hours before due date")} hint={t("افصل القيم بفواصل، مثل 24، 2. اتركها فارغة لإلغاء التذكيرات المجدولة.", "Separate values with commas, e.g. 24, 2. Leave blank to skip scheduled reminders.")}><input dir="ltr" value={hours} onChange={e=>setHours(e.target.value)}/></Field>}
      </>}
    </div><FooterActions lang={lang} close={close} busy={busy}/></form>
  </Modal>;
}
export function SourceLink({className=""}:{className?:string}) { const {t}=useWork(); return <a href="/downloads/Roboo-Task-System.zip" className={`button button-secondary ${className}`} download><Download size={16}/>{t("تنزيل الكود المصدري", "Download source code")}</a>; }
