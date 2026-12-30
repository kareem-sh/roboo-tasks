"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  // The token lives in the URL; reading it after mount keeps server markup stable (same pattern as the board).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => { setToken(new URLSearchParams(window.location.search).get("token") ?? ""); }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError("كلمتا المرور غير متطابقتين. / Passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resetPassword", input: { token, password } }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "تعذّر تنفيذ الطلب. / Something went wrong.");
      setDone(true);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <main className="reset-wrap"><section className="panel reset-card">
    <h1>إعادة تعيين كلمة المرور</h1><p className="muted">Password reset — اختر كلمة مرور جديدة لحسابك (8 محارف على الأقل).</p>
    {done ? <><div className="message" role="status">تم تغيير كلمة المرور بنجاح. يمكنك الآن تسجيل الدخول بها.</div><Link className="button button-primary" href="/">العودة لتسجيل الدخول</Link></>
    : <form className="stack" onSubmit={submit}>
      <label className="field"><span>كلمة المرور الجديدة</span><input required type="password" autoComplete="new-password" dir="ltr" minLength={8} maxLength={200} value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label className="field"><span>تأكيد كلمة المرور</span><input required type="password" autoComplete="new-password" dir="ltr" minLength={8} maxLength={200} value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
      {error && <div className="message message-error" role="alert">{error}</div>}
      <button className="button button-primary" type="submit" disabled={busy || !token}>{busy ? "…" : "حفظ كلمة المرور الجديدة"}</button>
      {!token && <div className="message message-error">الرابط ناقص (لا يوجد رمز استعادة). اطلب رابطاً جديداً من صفحة تسجيل الدخول. / Missing reset token — request a new link from the sign-in page.</div>}
    </form>}
  </section></main>;
}
