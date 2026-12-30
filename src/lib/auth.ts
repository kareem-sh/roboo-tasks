import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { and, count, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts, passwordResets, sessions, settings, subscriptions, types, users } from "@/db/schema";
import { sendResetEmail } from "./mail";
import { AppError } from "./http";
import { defaultSettings } from "./model";
import { seedDemo, starterTypes } from "./demo";
import { password as passwordSchema, username as usernameSchema } from "./validation";

function derive(secret: string, salt: string, strong = true) {
  return new Promise<Buffer>((resolve, reject) => scrypt(secret, salt, 64,
    strong ? { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 } : {},
    (error, key) => error ? reject(error) : resolve(key)));
}
const cookieName = "roboo_session";
const signedOut = "roboo_signedout";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export type Actor = typeof users.$inferSelect;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Db = typeof db | Tx;
export const isDemo = () => process.env.ROBOO_DEMO === "true" && !process.env.ROBOO_ADMIN_1_USERNAME && !process.env.ROBOO_ADMIN_2_USERNAME;
export async function hashPassword(secret: string) {
  const salt = randomBytes(20).toString("hex"); const key = await derive(secret, salt);
  return `scrypt2$${salt}$${key.toString("hex")}`;
}
async function checkPassword(secret: string, stored: string | undefined) {
  const [scheme, salt, hex] = (stored ?? "").split("$");
  const valid = (scheme === "scrypt" || scheme === "scrypt2") && /^[\da-f]{40}$/.test(salt ?? "") && /^[\da-f]{128}$/.test(hex ?? "");
  const computed = await derive(secret, valid ? salt : "0000000000000000000000000000000000000000", !(valid && scheme === "scrypt")) as Buffer;
  const ok = timingSafeEqual(computed, valid ? Buffer.from(hex, "hex") : Buffer.alloc(64));
  return valid && ok;
}
let init: Promise<boolean> | undefined;
export function initialize() {
  if (!init) init = db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(221936, 1)`);
    await tx.insert(settings).values({ id: 1, data: defaultSettings }).onConflictDoNothing();
    const [n] = await tx.select({ total: count() }).from(users);
    if (n.total > 0) return true;
    if (isDemo()) {
      await tx.update(settings).set({ data: { ...defaultSettings, demoSeed: true } }).where(eq(settings.id, 1));
      await seedDemo(tx, await Promise.all(Array.from({ length: 5 }, () => hashPassword(randomBytes(32).toString("hex")))));
      return true;
    }
    await tx.insert(types).values(starterTypes).onConflictDoNothing();
    const accounts = [1, 2].map(i => ({
      username: usernameSchema.safeParse(process.env[`ROBOO_ADMIN_${i}_USERNAME`]),
      password: passwordSchema.safeParse(process.env[`ROBOO_ADMIN_${i}_PASSWORD`]),
      name: (process.env[`ROBOO_ADMIN_${i}_NAME`] || `Roboo Admin ${i}`).trim().slice(0, 100),
    }));
    if (accounts.some(a => !a.username.success || !a.password.success) || accounts[0].username.data === accounts[1].username.data) return false;
    await tx.insert(users).values(await Promise.all(accounts.map(async a => ({
      username: a.username.data!, name: a.name, password: await hashPassword(a.password.data!), title: "Admin", role: "admin" as const, primary: true,
    }))));
    return true;
  }).catch(error => { init = undefined; throw error; });
  return init;
}
export async function getSettings(client: Db = db) {
  const [row] = await client.select().from(settings).where(eq(settings.id, 1));
  return { ...defaultSettings, ...row?.data };
}
export async function actorFromSession() {
  const raw = (await cookies()).get(cookieName)?.value;
  if (!raw || !/^[\da-f]{64}$/.test(raw)) return undefined;
  const [row] = await db.select({ user: users }).from(sessions).innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.token, digest(raw)), gt(sessions.expires, new Date()), eq(users.active, true), isNull(users.deletedAt))).limit(1);
  return row?.user;
}
export async function demoActor(role: "admin" | "member" = "admin") {
  if (!isDemo() || !(await getSettings()).demoSeed) return undefined;
  const [row] = await db.select().from(users).where(and(eq(users.username, role === "admin" ? "ahmad" : "sara"), eq(users.active, true), isNull(users.deletedAt)));
  return row;
}
export async function demoOnLoad() { return (await cookies()).has(signedOut) ? undefined : demoActor(); }
function secure(req: Request) {
  return process.env.COOKIE_SECURE === "true" || (process.env.COOKIE_SECURE !== "false" && (process.env.APP_ORIGIN?.startsWith("https://") || new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https"));
}
export async function openSession(user: Actor, req: Request) {
  const jar = await cookies(); const old = jar.get(cookieName)?.value;
  const value = randomBytes(32).toString("hex");
  const maxAge = 14 * 86400;
  await db.transaction(async tx => {
    if (old) await tx.delete(sessions).where(eq(sessions.token, digest(old)));
    await tx.insert(sessions).values({ token: digest(value), userId: user.id, expires: new Date(Date.now() + maxAge * 1000) });
  });
  jar.set(cookieName, value, { httpOnly: true, secure: secure(req), maxAge, sameSite: "lax", path: "/" });
  jar.delete(signedOut);
}
export async function logout(req: Request, endpoint?: string) {
  const jar = await cookies(); const old = jar.get(cookieName)?.value;
  if (endpoint) {
    const actor = await actorFromSession();
    if (actor) await db.delete(subscriptions).where(and(eq(subscriptions.userId, actor.id), eq(subscriptions.endpoint, endpoint)));
  }
  if (old) await db.delete(sessions).where(eq(sessions.token, digest(old)));
  jar.set(cookieName, "", { httpOnly: true, secure: secure(req), sameSite: "lax", path: "/", maxAge: 0 });
  if (isDemo()) jar.set(signedOut, "1", { httpOnly: true, secure: secure(req), sameSite: "lax", path: "/", maxAge: 86400 });
}
export async function signIn(login: string, password: string, req: Request) {
  const name = login.normalize("NFC").trim().toLowerCase();
  const since = new Date(Date.now() - 15 * 60 * 1000);
  async function limit(key: string, maximum: number) {
    const [row] = await db.insert(loginAttempts).values({ key, count: 1 }).onConflictDoUpdate({ target: loginAttempts.key, set: {
      count: sql`case when ${loginAttempts.since} < ${since.toISOString()}::timestamptz then 1 else ${loginAttempts.count} + 1 end`,
      since: sql`case when ${loginAttempts.since} < ${since.toISOString()}::timestamptz then now() else ${loginAttempts.since} end`,
    } }).returning({ count: loginAttempts.count });
    if (row.count > maximum) throw new AppError(429, "محاولات كثيرة. حاول بعد 15 دقيقة.", "Too many attempts. Retry in 15 minutes.");
  }
  await limit("login:global", 400);
  const key = `login:${digest(name)}`;
  await limit(key, 12);
  const [user] = await db.select().from(users).where(and(eq(users.active, true), isNull(users.deletedAt), or(eq(users.username, name), sql`lower(${users.email}) = ${name}`))).limit(1);
  if (!(await checkPassword(password, user?.password)) || !user) throw new AppError(401, "اسم المستخدم أو البريد الإلكتروني أو كلمة المرور غير صحيحة.", "The username, email, or password is incorrect.");
  await db.delete(loginAttempts).where(eq(loginAttempts.key, key));
  await openSession(user, req);
  return user;
}
export async function requireActor() {
  const actor = await actorFromSession();
  if (!actor) throw new AppError(401, "يرجى تسجيل الدخول أولاً.", "Please sign in first.");
  return actor;
}
/** Starts a password reset: stores a one-hour hashed token and emails the link (or prints it to the server console when SMTP is not configured). Resolves the same way whether or not the email exists, so account existence is not revealed. */
export async function requestPasswordReset(emailRaw: string, req: Request) {
  const email = emailRaw.normalize("NFC").trim().toLowerCase();
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const key = `forgot:${digest(email)}`;
  const [attempt] = await db.insert(loginAttempts).values({ key, count: 1 }).onConflictDoUpdate({ target: loginAttempts.key, set: {
    count: sql`case when ${loginAttempts.since} < ${since.toISOString()}::timestamptz then 1 else ${loginAttempts.count} + 1 end`,
    since: sql`case when ${loginAttempts.since} < ${since.toISOString()}::timestamptz then now() else ${loginAttempts.since} end`,
  } }).returning({ count: loginAttempts.count });
  if (attempt.count > 5) throw new AppError(429, "محاولات كثيرة. حاول بعد 15 دقيقة.", "Too many attempts. Retry in 15 minutes.");
  const [user] = await db.select().from(users).where(and(eq(users.email, email), eq(users.active, true), isNull(users.deletedAt))).limit(1);
  if (!user) return;
  const token = randomBytes(32).toString("hex");
  await db.delete(passwordResets).where(eq(passwordResets.userId, user.id));
  await db.insert(passwordResets).values({ tokenHash: digest(token), userId: user.id, expires: new Date(Date.now() + 3600_000) });
  await sendResetEmail(email, `${new URL(req.url).origin}/reset-password?token=${token}`);
}
export async function resetPassword(token: string, newPassword: string) {
  const [row] = await db.select().from(passwordResets).where(eq(passwordResets.tokenHash, digest(token))).limit(1);
  if (!row || row.expires < new Date()) {
    if (row) await db.delete(passwordResets).where(eq(passwordResets.tokenHash, row.tokenHash));
    throw new AppError(422, "رابط استعادة كلمة المرور غير صالح أو منتهٍ. اطلب رابطاً جديداً من صفحة تسجيل الدخول.", "This password-reset link is invalid or has expired. Request a new one from the sign-in page.");
  }
  await db.transaction(async tx => {
    await tx.update(users).set({ password: await hashPassword(newPassword) }).where(eq(users.id, row.userId));
    await tx.delete(passwordResets).where(eq(passwordResets.userId, row.userId));
    await tx.delete(sessions).where(eq(sessions.userId, row.userId));
  });
}
