/**
 * يعرض حسابات Roboo الموجودة أو يعيد ضبط كلمة مرور حساب منها.
 * لا يحتاج إلا إلى DATABASE_URL (لا ADMIN_DATABASE_URL)، لذلك يعمل أيضاً داخل حاوية Docker.
 *
 *   node scripts/reset-admin.mjs                             # سرد الحسابات (بلا كلمات مرور)
 *   node scripts/reset-admin.mjs reset <username>            # كلمة مرور عشوائية تُطبع مرة واحدة
 *   node scripts/reset-admin.mjs reset <username> <password>  # كلمة مرور تختارها (8 محارف+)
 *
 * كلمات المرور مخزّنة كبصمة scrypt2 ولا يمكن استرجاعها؛ هذا السكربت يستبدلها ببصمة جديدة.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pg = require("pg");
const { existsSync } = require("node:fs");
const { randomBytes, randomInt, scrypt } = require("node:crypto");
// يقرأ .env عند التشغيل المباشر على الخادم؛ وداخل Docker تأتي المتغيّرات من الحاوية.
if (existsSync(".env")) require("dotenv").config({ quiet: true });

const args = process.argv.slice(2).filter(arg => arg !== "--");
const command = (args[0] || "list").toLowerCase();
const positional = args.slice(1).filter(arg => !arg.startsWith("--"));

function usage(message) {
  if (message) console.error(`\n${message}\n`);
  console.log(`الاستخدام:
  node scripts/reset-admin.mjs                        سرد الحسابات
  node scripts/reset-admin.mjs reset <username>       إعادة ضبط بكلمة مرور عشوائية
  node scripts/reset-admin.mjs reset <username> <password>`);
  process.exit(message ? 1 : 0);
}

/** نفس صيغة التطبيق: scrypt2$salt$key — يستخدمها تسجيل الدخول والتحقق من النسخ الاحتياطية. */
function hashPassword(secret) {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(20).toString("hex");
    scrypt(secret, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(`scrypt2$${salt}$${key.toString("hex")}`));
  });
}

/** كلمة مرور عشوائية قوية بلا محارف تلبس في الطرفية أو تُخطئ في النسخ. */
function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 20 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

async function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL غير موجود. أضفه إلى .env أو مرّره كمتغيّر بيئة.");
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await pool.query("select 1 from roboo_users limit 1");
  } catch (error) {
    await pool.end().catch(() => {});
    if (error.code === "42P01") {
      console.error("جدول roboo_users غير موجود: نفّذ الترحيلات أولاً (npm run setup-db أو npx drizzle-kit migrate).");
    } else {
      console.error(`تعذّر الاتصال بقاعدة البيانات:\n  ${error.message}`);
      console.error("تأكد أن قاعدة PostgreSQL تعمل وأن DATABASE_URL صحيح. داخل Docker: docker compose exec app node scripts/reset-admin.mjs");
    }
    process.exit(1);
  }
  return pool;
}

async function list(pool) {
  const { rows } = await pool.query(`select username, name, role, is_primary, active, deleted_at
    from roboo_users order by is_primary desc, deleted_at nulls first, username`);
  if (!rows.length) {
    console.log("لا توجد حسابات بعد. تُنشأ الحسابات من ROBOO_ADMIN_* عبر npm run setup-db عند أول تشغيل.");
    return;
  }
  console.log("الحسابات المسجّلة (اسم المستخدم مكتوب كما يُدخل في شاشة الدخول):\n");
  for (const row of rows) {
    const flags = [row.role, row.is_primary ? "أساسي" : "", row.active ? "نشِط" : "موقوف", row.deleted_at ? "محذوف" : ""]
      .filter(Boolean).join(" · ");
    console.log(`  ${row.username}   —  ${row.name}   (${flags})`);
  }
  console.log("\nكلمات المرور غير قابلة للاسترجاع (scrypt2). لإعادة الضبط:");
  console.log("  node scripts/reset-admin.mjs reset <username>");
}

async function reset(pool, username, password) {
  if (!username) usage("حدّد اسم المستخدم المطلوب.");
  const secret = password || generatePassword();
  if (secret.trim().length < 8) usage("كلمة المرور يجب أن تكون 8 محارف على الأقل.");
  const { rows } = await pool.query("select id, username, is_primary from roboo_users where lower(username) = lower($1)", [username]);
  if (!rows.length) {
    console.error(`لا يوجد حساب باسم «${username}». شغّل السكربت بلا معطيات لسرد الأسماء المسجّلة.`);
    process.exitCode = 1;
    return;
  }
  const account = rows[0];
  const hashed = await hashPassword(secret);
  await pool.query("begin");
  try {
    await pool.query(`update roboo_users set password = $2, role = 'admin', active = true, deleted_at = null
      where id = $1`, [account.id, hashed]);
    // كلمة مرور جديدة تُبطل الجلسات المفتوحة، كما يفعل التطبيق عند تغييرها من الإدارة.
    await pool.query("delete from roboo_sessions where user_id = $1", [account.id]);
    await pool.query("delete from roboo_login_attempts");
    await pool.query("commit");
  } catch (error) {
    await pool.query("rollback").catch(() => {});
    throw error;
  }
  console.log(`تم إعادة ضبط الحساب: ${account.username}`);
  console.log(`كلمة المرور الجديدة: ${secret}`);
  console.log("احفظها الآن وانقلها إلى صاحب الحساب؛ لن تُعرض مرة أخرى. تغييرها لاحقاً من «الملف الشخصي».");
  if (!account.is_primary) console.log("ملاحظة: هذا الحساب مدير عادي وليس من الحسابين الأساسيين؛ صلاحياته الإدارية كاملة.");
}

const pool = await connect();
try {
  if (command === "list") await list(pool);
  else if (command === "reset") await reset(pool, positional[0], positional[1]);
  else usage(`أمر غير معروف: ${command}`);
} finally {
  await pool.end().catch(() => {});
}
