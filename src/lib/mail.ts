/**
 * Sends the password-reset email when SMTP is configured (SMTP_URL, or
 * SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM in .env).
 * Without SMTP (typical single-machine install) the link is printed to the
 * server console instead, where whoever runs the server can open it.
 */
export async function sendResetEmail(to: string, link: string): Promise<boolean> {
  const from = process.env.SMTP_FROM || (process.env.SMTP_USER ? `Roboo <${process.env.SMTP_USER}>` : "Roboo <no-reply@localhost>");
  const subject = "Roboo — إعادة تعيين كلمة المرور (Password reset)";
  const text = [
    "مرحباً،",
    "طلبت إعادة تعيين كلمة مرور حسابك في Roboo. افتح الرابط التالي لاختيار كلمة مرور جديدة (صالح لساعة واحدة فقط):",
    link,
    "",
    "You requested a password reset for your Roboo account. Open the link above to choose a new password (valid for one hour).",
    "إن لم تطلب ذلك، تجاهل هذه الرسالة — لن يتغيّر شيء.",
    "If you did not request this, ignore this message — nothing will change.",
  ].join("\n");
  try {
    const url = process.env.SMTP_URL;
    const host = process.env.SMTP_HOST;
    // Loaded lazily so a missing optional dependency can never break the whole app:
    // without the package installed, sending falls back to printing the link below.
    const nodemailer = (await import("nodemailer").catch(() => null))?.default ?? null;
    const transport = !nodemailer ? null : url ? nodemailer.createTransport(url)
      : host ? nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === "true", auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined })
      : null;
    if (!transport) { console.info(`[Roboo] Password reset link for ${to}: ${link}`); return false; }
    await transport.sendMail({ from, to, subject, text });
    return true;
  } catch (error) { console.error("Roboo password-reset email failed", error); return false; }
}
