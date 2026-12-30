"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import { Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, CircleAlert, Clock3, CodeXml, Eye, EyeOff, Folder, ListChecks, LoaderCircle, NotebookPen, PanelsTopLeft, PenTool, Pin, Plus, X, type LucideIcon } from "lucide-react";
import { priorityLabels, statusLabels, type Lang, type Person, type Priority, type Status, type Taxon } from "@/lib/model";

export function Button({ children, variant = "secondary", className = "", busy, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; busy?: boolean }) {
  return <button type="button" className={`button button-${variant} ${className}`} disabled={disabled || busy} {...props}>{busy && <LoaderCircle className="spin" size={16}/>} {children}</button>;
}
export function IconButton({ icon: Icon, label, className = "", size = 18, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; size?: number }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props}><Icon size={size} strokeWidth={1.85}/></button>;
}
export function Arrow({ lang, size = 16 }: { lang: Lang; size?: number }) { const Icon = lang === "ar" ? ArrowLeft : ArrowRight; return <Icon size={size}/>; }
export function Brand({ name = "Roboo", logo, sub, small = false }: { name?: string; logo?: string | null; sub?: string; small?: boolean }) {
  return <div className={`brand ${small ? "brand-small" : ""}`}><img src={logo || "/roboo-mark.svg"} className="brand-mark" width={43} height={43} alt=""/><div><strong dir="auto">{name}</strong>{sub && <span>{sub}</span>}</div></div>;
}
const avatarColors = ["plum", "azure", "mint", "peach", "rose"];
export function Avatar({ person, size = 32, name }: { person?: Person; size?: number; name?: string }) {
  const [bad, setBad] = useState<string | null>(null);
  const title = person?.name ?? name ?? "—"; const letters = title.split(/\s+/).filter(Boolean).slice(0, 2).map(a => a[0]).join("");
  const color = avatarColors[Array.from(title).reduce((a,c) => a+c.charCodeAt(0), 0) % avatarColors.length];
  return <span className={`avatar avatar-${color}`} style={{ "--avatar": `${size}px` } as CSSProperties} title={title} aria-label={title}>
    {person?.avatar && person.avatar !== bad ? <img src={person.avatar} alt="" width={size} height={size} onError={() => setBad(person.avatar)}/> : <span>{letters}</span>}
  </span>;
}
export function AvatarGroup({ ids, people, size = 28, limit = 3 }: { ids: string[]; people: Person[]; size?: number; limit?: number }) {
  if (!ids.length) return <span className="muted">—</span>;
  return <span className="avatar-group">{ids.slice(0, limit).map(id => <Avatar key={id} person={people.find(p => p.id === id)} size={size}/>)}{ids.length > limit && <span className="avatar avatar-count" style={{"--avatar": `${size}px`} as CSSProperties}>+{ids.length - limit}</span>}</span>;
}
export function PageTitle({ title, subtitle, extra, icon: Icon }: { title: string; subtitle?: string; extra?: ReactNode; icon?: LucideIcon }) {
  return <div className="page-title"><div>{Icon && <div className="page-kicker"><Icon size={14}/><span>WORKSPACE</span></div>}<h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{extra && <div className="page-actions">{extra}</div>}</div>;
}
export function PanelTitle({ title, note, extra, icon: Icon }: { title: string; note?: string; extra?: ReactNode; icon?: LucideIcon }) {
  return <header className="panel-heading"><div className="panel-heading-copy">{Icon && <span className="panel-icon"><Icon size={18}/></span>}<div><h2>{title}</h2>{note && <p>{note}</p>}</div></div>{extra}</header>;
}
export function Empty({ title, note, icon: Icon = PanelsTopLeft, action, slim = false }: { title: string; note?: string; icon?: LucideIcon; action?: ReactNode; slim?: boolean }) {
  return <div className={`empty ${slim ? "empty-slim" : ""}`}><span className="empty-icon"><Icon size={23} strokeWidth={1.65}/></span><strong>{title}</strong>{note && <p>{note}</p>}{action}</div>;
}
export function Field({ label, hint, children, required = false, className = "" }: { label: string; hint?: string; children: ReactNode; required?: boolean; className?: string }) {
  return <label className={`field ${className}`}><span>{label}{required && <i> *</i>}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function PasswordInput({ lang, className = "", leading, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { lang: Lang; leading?: ReactNode }) {
  const [visible, setVisible] = useState(false);
  return <div className={`password-field ${className}`}>{leading}<input {...props} dir="ltr" type={visible ? "text" : "password"}/><IconButton icon={visible ? EyeOff : Eye} size={17} label={visible ? (lang === "ar" ? "إخفاء كلمة المرور" : "Hide password") : (lang === "ar" ? "إظهار كلمة المرور" : "Show password")} onClick={() => setVisible(v => !v)}/></div>;
}
export function Choice({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return <label className="choice"><span><strong>{label}</strong>{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)}/><span className="switch-track" aria-hidden="true"/></label>;
}
export function Modal({ title, subtitle, close, children, drawer = false, wide = false, lang }: { title: string; subtitle?: string; close: () => void; children: ReactNode; drawer?: boolean; wide?: boolean; lang: Lang }) {
  const ref = useRef<HTMLDialogElement>(null); const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) el.showModal();
    return () => { if (el.open) el.close(); previous.current?.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className={`modal ${drawer ? "modal-drawer" : ""} ${wide ? "modal-wide" : ""}`} aria-label={title} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) { const r=e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } }}>
    <header className="modal-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><IconButton icon={X} label={lang === "ar" ? "إغلاق" : "Close"} onClick={close}/></header>{children}
  </dialog>;
}
export function FooterActions({ lang, close, busy, label }: { lang: Lang; close: () => void; busy?: boolean; label?: string }) {
  return <footer className="modal-actions"><Button variant="secondary" onClick={close}>{lang === "ar" ? "إلغاء" : "Cancel"}</Button><Button variant="primary" type="submit" busy={busy}>{label ?? (lang === "ar" ? "حفظ التغييرات" : "Save changes")}</Button></footer>;
}
export function Spinner({ text }: { text?: string }) { return <div className="spinner"><LoaderCircle size={21} className="spin"/>{text && <span>{text}</span>}</div>; }
export function StatusPill({ state, lang }: { state: Status; lang: Lang }) { return <span className={`pill status-${state}`}><i/>{statusLabels[state][lang === "ar" ? 0 : 1]}</span>; }
export function PriorityPill({ priority, lang }: { priority: Priority; lang: Lang }) { const Icon = priority === "urgent" ? CircleAlert : priority === "high" ? ArrowUp : priority === "low" ? ArrowDown : null;
  return <span className={`priority priority-${priority}`}>{Icon ? <Icon size={12}/> : <i/>}{priorityLabels[priority][lang === "ar" ? 0 : 1]}</span>; }
export function localizedName(item: { name: string; nameEn?: string } | undefined, lang: Lang) { return item ? (lang === "en" && item.nameEn ? item.nameEn : item.name) : "—"; }
export function TaxPill({ item, lang }: { item: Taxon; lang: Lang }) { return <span className="tax-pill" style={{ "--tone": item.color } as CSSProperties}>{localizedName(item, lang)}</span>; }
export function TypeIcon({ item, size = 15 }: { item?: Taxon; size?: number }) {
  const name = item?.nameEn.toLowerCase() ?? ""; const Icon = name.includes("design") ? PenTool : name.includes("develop") ? CodeXml : name.includes("event") ? CalendarDays : name.includes("plan") ? ListChecks : NotebookPen;
  return <span className="type-icon" style={{ "--tone": item?.color ?? "#6554db" } as CSSProperties}><Icon size={size} strokeWidth={1.8}/></span>;
}
export function Progress({ value, color, show = false, label }: { value: number; color?: string; show?: boolean; label?: string }) {
  return <div className="progress-wrap" style={{ "--progress-color": color || "var(--brand)" } as CSSProperties}><span className="progress-track" role="progressbar" aria-label={label ?? "Progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><span style={{ width: `${value}%` }}/></span>{show && <strong dir="ltr">{value}%</strong>}</div>;
}
export function fmtDay(value: string, lang: Lang, mode: "short" | "full" | "month" | "day" | "long" = "short") {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`); if (!Number.isFinite(date.getTime())) return "—";
  const options: Intl.DateTimeFormatOptions = mode === "full" ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : mode === "month" ? { month: "long", year: "numeric" } : mode === "day" ? { month: "short" } : mode === "long" ? { day: "numeric", month: "long" } : { day: "numeric", month: "short" };
  const monthNumber = date.getUTCMonth() + 1;
  const parts = new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { ...options, timeZone: "UTC" }).formatToParts(date);
  // Show the month number right after the month name everywhere, e.g. "5 ديسمبر (12)".
  let out = "";
  for (const part of parts) { out += part.value; if (part.type === "month") out += ` (${monthNumber})`; }
  return out;
}
export function monthNumberOf(value: string) { const m = Number(value.slice(5, 7)); return Number.isFinite(m) && m >= 1 && m <= 12 ? m : null; }
export function fmtTime(value: string, lang: Lang, zone: string) {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }).formatToParts(date);
  const monthNumber = new Intl.DateTimeFormat("en-CA", { month: "numeric", timeZone: zone }).formatToParts(date).find(x => x.type === "month")?.value ?? "";
  let out = "";
  for (const part of parts) { out += part.value; if (part.type === "month") out += ` (${monthNumber})`; }
  return out;
}
export function splitSeconds(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return {
    days: Math.floor(safe / 86400),
    hours: Math.floor((safe % 86400) / 3600),
    minutes: Math.floor((safe % 3600) / 60),
    seconds: safe % 60,
  };
}
export function duration(seconds: number, lang: Lang, precise = false) {
  const { days, hours, minutes, seconds: sec } = splitSeconds(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (precise) {
    return lang === "ar"
      ? `${days} يوم · ${pad(hours)} س · ${pad(minutes)} د · ${pad(sec)} ث`
      : `${days}d · ${pad(hours)}h · ${pad(minutes)}m · ${pad(sec)}s`;
  }
  return lang === "ar"
    ? `${days}ي ${hours}س ${minutes}د ${sec}ث`
    : `${days}d ${hours}h ${minutes}m ${sec}s`;
}
export function FileInput({ label, note, files, setFiles, accept = ".png,.jpg,.jpeg,.webp,.gif,.pdf,.xlsx,.docx,.pptx,.zip,.txt,.csv", multiple = true }: { label: string; note?: string; files: File[]; setFiles: (files: File[]) => void; accept?: string; multiple?: boolean }) {
  return <div className="file-control"><label className="file-zone"><input type="file" accept={accept} multiple={multiple} onChange={e => setFiles(Array.from(e.target.files ?? []))}/><Archive size={17}/><span>{label}</span>{note && <small>{note}</small>}</label>{!!files.length && <div className="file-chips">{files.map((file, i) => <span key={`${file.name}-${i}`}>{file.name}<button type="button" aria-label="Remove file" onClick={() => setFiles(files.filter((_, index) => index !== i))}><X size={13}/></button></span>)}</div>}</div>;
}
/** Pick specific calendar days (e.g. the 14th, 15th and 28th), shown as removable chips. */
export function DayPicker({ label, hint, addLabel, removeLabel, lang, value, onChange }: { label: string; hint?: string; addLabel: string; removeLabel: string; lang: Lang; value: string[]; onChange: (days: string[]) => void }) {
  const [pending, setPending] = useState("");
  const add = () => { if (pending && !value.includes(pending)) onChange([...value, pending].sort()); setPending(""); };
  return <Field label={label} hint={hint}><span className="day-picker-row"><input type="date" value={pending} onChange={e => setPending(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><Button disabled={!pending || value.includes(pending)} onClick={add}><Plus size={14} />{addLabel}</Button></span>
    {value.length > 0 && <span className="day-chip-row">{value.map(d => <span key={d} className="day-chip">{fmtDay(d, lang)}<button type="button" aria-label={removeLabel} onClick={() => onChange(value.filter(x => x !== d))}><X size={12} /></button></span>)}</span>}</Field>;
}
export function DateInline({ date, lang, overdue = false }: { date: string; lang: Lang; overdue?: boolean }) { return <span className={`date-inline ${overdue ? "date-late" : ""}`}><CalendarDays size={14}/>{fmtDay(date, lang)}</span>; }
export function PinMark({ pinned }: { pinned: boolean }) { return pinned && <Pin className="pinned-mark" size={13}/>; }
export function Picker({ ids, people, onChange, none, disabled, lead }: { ids: string[]; people: Person[]; onChange: (ids: string[]) => void; none: string; disabled?: boolean; lead?: string }) {
  return <details className="picker" open={undefined}><summary aria-disabled={disabled} onClick={e => { if (disabled) e.preventDefault(); }}><div>{ids.length ? <><AvatarGroup ids={ids} people={people} size={22}/><span>{ids.map(id => people.find(x => x.id === id)?.name ?? "").filter(Boolean).join("، ")}</span></> : <span className="muted">{none}</span>}</div><ChevronDown size={15}/></summary><div className="picker-menu">{people.filter(p => p.active || ids.includes(p.id)).map(p => <label key={p.id}><input type="checkbox" checked={ids.includes(p.id)} disabled={disabled || (!p.active && !ids.includes(p.id))} onChange={e => onChange(e.target.checked ? [...ids, p.id] : ids.filter(x => x !== p.id))}/><Avatar person={p} size={23}/><span>{p.name} {lead && p.id === ids[0] && <small>· {lead}</small>}</span></label>)}</div></details>;
}
export const widgetIcons = { check: Check, clock: Clock3, folder: Folder };
