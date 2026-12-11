/**
 * يهيّئ قاعدة البيانات لمشروع Roboo بأمان:
 * 1) ينشئ حساب PostgreSQL وقاعدة البيانات إن لم يوجدا.
 * 2) يطبّق ترحيلات Drizzle بالترتيب الصحيح، مع إصلاح الحالة التي يبقى فيها
 *    مخطط `drizzle` فارغاً بعد محاولة ترحيل فاشلة (فتُتخطّى كل الترحيلات بصمت).
 * 3) لا يحذف أي بيانات: يكتفي بالترحيلات الإضافية.
 *
 * الاستخدام:  node setup-db.mjs
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pg = require("pg");
const { readFileSync, readdirSync, existsSync } = require("node:fs");
const { createHash, randomBytes, scrypt } = require("node:crypto");
// يقرأ .env تلقائياً حتى لا تحتاج إلى تمرير المتغيّرات يدوياً في كل مرة.
if (existsSync(".env")) require("dotenv").config({ quiet: true });

const admin = process.env.ADMIN_DATABASE_URL || "postgresql://postgres@localhost:5432/postgres";
const target = process.env.DATABASE_URL;
if (!target) { console.error("DATABASE_URL غير موجود. راجع ملف .env"); process.exit(1); }

/** يحلّل يدوياً ليقبل أيضاً صيغة مأخذ التوصيل: postgresql://user:pass@/db?host=/path */
function parseTarget(connectionString) {
  const match = /^postgres(?:ql)?:\/\/(?:([^:@/?]+)(?::([^@/?]*))?@)?([^/?]*)(?:\/([^?]*))?/.exec(connectionString);
  if (!match) throw new Error("DATABASE_URL غير صالح");
  const decode = v => (v === undefined ? "" : decodeURIComponent(v));
  return { user: decode(match[1]), password: decode(match[2]), host: match[3] || "", database: decode(match[4]) || "postgres" };
}
const real = parseTarget(process.env.DATABASE_URL || "");
const dbName = real.database;
const dbUser = real.user;
const dbPass = real.password;

const log = (...a) => console.log(...a);

async function connect(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 1 });
  await pool.query("select 1");
  return pool;
}

async function ensureRoleAndDatabase() {
  let adminPool;
  try { adminPool = await connect(admin); }
  catch (error) {
    console.error(`\n[1/3] تعذّر الاتصال بخادم PostgreSQL بحساب المدير:\n  ${error.message}\n`);
    console.error("تأكد أن خدمة PostgreSQL تعمل، وأن كلمة مرور المستخدم postgres صحيحة في ADMIN_DATABASE_URL.");
    console.error("مثال:  $env:ADMIN_DATABASE_URL=\"postgresql://postgres:كلمة_المرور@localhost:5432/postgres\"");
    process.exit(1);
  }
  const role = await adminPool.query("select 1 from pg_roles where rolname = $1", [dbUser]);
  if (!role.rowCount) {
    await adminPool.query(`create role "${dbUser}" login password ${quote(dbPass)}`);
    log(`[1/3] أُنشئ حساب PostgreSQL: ${dbUser}`);
  } else log(`[1/3] حساب PostgreSQL موجود: ${dbUser}`);
  const db = await adminPool.query("select pg_get_userbyid(datdba) as owner from pg_database where datname = $1", [dbName]);
  if (!db.rowCount) {
    await adminPool.query(`create database "${dbName}" owner "${dbUser}"`);
    log(`[1/3] أُنشئت قاعدة البيانات: ${dbName}`);
  } else if (db.rows[0].owner !== dbUser) {
    log(`[1/3] قاعدة البيانات موجودة: ${dbName} (ملكيتها لـ ${db.rows[0].owner}؛ ستُنقل إلى ${dbUser})`);
  } else log(`[1/3] قاعدة البيانات موجودة: ${dbName}`);
  await adminPool.end();
  await adopt(dbName, dbUser);
}

/**
 * يجعل المستخدم المطلوب مالكاً لكل ما في القاعدة. تثبيت سابق قد يكون أنشأ
 * الجداول باسم postgres، فيُحجب عنها الحساب الجديد ويظهر "permission denied".
 */
async function adopt(dbName, dbUser) {
  const client = new pg.Client({ connectionString: admin.replace(/\/[^/?]*([?#]|$)/, `/${dbName}$1`) });
  await client.connect();
  try {
    const before = (await client.query(`select pg_get_userbyid(datdba) as owner from pg_database where datname = current_database()`)).rows[0].owner;
    await client.query(`alter database "${dbName}" owner to "${dbUser}"`);
    if (before !== dbUser) log(`[1/3] نُقلت ملكية قاعدة البيانات من ${before} إلى ${dbUser}.`);
    // نقل الملكية على مستوى العنصر فقط: reassign owned by يفشل لأن postgres يملك عناصر نظام.
    const objects = await client.query(`
      select 'table' as kind, schemaname as schema, tablename as name from pg_tables
      where schemaname not in ('pg_catalog','information_schema') and tableowner <> $1
      union all select 'sequence', schemaname, sequencename from pg_sequences
      where schemaname not in ('pg_catalog','information_schema') and sequenceowner <> $1`, [dbUser]);
    for (const row of objects.rows) {
      await client.query(`alter ${row.kind} "${row.schema}"."${row.name}" owner to "${dbUser}"`);
    }
    if (objects.rowCount) log(`[1/3] نُقلت ملكية ${objects.rowCount} جدولاً/تسلسلاً إلى ${dbUser}.`);
    const schemas = await client.query(`select nspname as name, pg_get_userbyid(nspowner) as owner from pg_namespace
      where nspname not in ('pg_catalog','information_schema') and nspname not like 'pg\_%'`);
    for (const row of schemas.rows) {
      if (row.owner && row.owner !== dbUser) {
        await client.query(`alter schema "${row.name}" owner to "${dbUser}"`);
        log(`[1/3] نُقلت ملكية المخطط ${row.name} إلى ${dbUser}.`);
      }
    }
  } finally { await client.end().catch(() => {}); }
}
const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** يقرأ ملفات الترحيل بالترتيب من drizzle/ ويحسب بصمة كل ملف كما تحسبها drizzle. */
function migrations() {
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
  return journal.entries.map(entry => {
    const file = readdirSync("drizzle").find(name => name.startsWith(entry.tag) && name.endsWith(".sql"));
    const sql = readFileSync(`drizzle/${file}`, "utf8");
    return { tag: entry.tag, when: entry.when, sql, hash: createHash("sha256").update(sql).digest("hex") };
  });
}

async function applyMigrations(pool) {
  await pool.query("create schema if not exists drizzle");
  await pool.query("create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)");
  const list = migrations();
  const done = Number((await pool.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0].n);
  const tables = Number((await pool.query("select count(*)::int as n from pg_tables where schemaname='public' and tablename='roboo_users'")).rows[0].n);
  // الحالة الخطرة: الجداول موجودة لكن السجل فارغ => drizzle سيعيد تنفيذ الترحيل الأول ويفشل بصمت.
  if (tables && !done) {
    log("[2/3] عُثر على جداول قديمة بلا سجل ترحيلات. أُصلح السجل لتفادي إعادة تنفيذ الترحيل الأول.");
    const first = list[0];
    await pool.query("insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)", [first.hash, first.when]);
  }
  const applied = Number((await pool.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0].n);
  const pending = list.slice(applied);
  if (!pending.length) { log("[2/3] كل الترحيلات مطبّقة مسبقاً."); return; }
  for (const step of pending) {
    log(`[2/3] تطبيق الترحيل: ${step.tag}`);
    const client = await pool.connect();
    try {
      await client.query("begin");
      for (const statement of step.sql.split("--> statement-breakpoint").map(s => s.trim()).filter(Boolean)) await client.query(statement);
      await client.query("insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)", [step.hash, step.when]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      console.error(`\nتعذّر تطبيق الترحيل ${step.tag}:\n  ${error.message}\n`);
      console.error("لم يُحفظ أي تغيير من هذا الترحيل. راجع الخطأ أعلاه.");
      process.exit(1);
    } finally { client.release(); }
  }
}

/** تجزئة كلمة المرور بنفس صيغة التطبيق: scrypt2$salt$key */
function hashPassword(secret) {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(20).toString("hex");
    scrypt(secret, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(`scrypt2$${salt}$${key.toString("hex")}`));
  });
}

/**
 * يطبّق حسابي الإدارة من ROBOO_ADMIN_* في .env: ينشئهما أو يعيد ضبط كلمتيهما.
 * الحسابان المذكوران يصبحان الحسابين الأساسيين، وأي حساب أساسي آخر يُخفَّض
 * حتى يبقى العدد اثنين كما يتطلب التحقق من النسخ الاحتياطية.
 */
async function applyAdmins(pool) {
  const wanted = [1, 2].map(index => ({
    username: (process.env[`ROBOO_ADMIN_${index}_USERNAME`] || "").trim(),
    password: process.env[`ROBOO_ADMIN_${index}_PASSWORD`] || "",
    name: (process.env[`ROBOO_ADMIN_${index}_NAME`] || "").trim(),
  })).filter(account => account.username || account.password);
  if (!wanted.length) { log("[4/4] لا توجد متغيّرات ROBOO_ADMIN_* في .env؛ لم يُغيَّر أي حساب."); return; }
  const invalid = wanted.find(a => a.username.length < 3 || a.username.includes(" ") || a.password.trim().length < 8);
  if (invalid) {
    log("[4/4] تحقّق من ROBOO_ADMIN_*: اسم المستخدم 3 محارف بلا مسافات، وكلمة المرور 8 محارف على الأقل. لم يُغيَّر أي حساب.");
    process.exitCode = 1;
    return;
  }
  if (wanted.length === 2 && wanted[0].username.toLowerCase() === wanted[1].username.toLowerCase()) {
    log("[4/4] اسم المستخدم مكرّر في ROBOO_ADMIN_1 وROBOO_ADMIN_2. لم يُغيَّر أي حساب.");
    process.exitCode = 1;
    return;
  }
  for (const account of wanted) {
    const password = await hashPassword(account.password);
    const existing = await pool.query("select id, name from roboo_users where lower(username) = lower($1)", [account.username]);
    if (existing.rowCount) {
      await pool.query(`update roboo_users set password = $2, role = 'admin', active = true, deleted_at = null,
        is_primary = true, name = coalesce(nullif($3, ''), name), title = 'Admin' where id = $1`,
        [existing.rows[0].id, password, account.name]);
      log(`[4/4] أُعيد ضبط كلمة مرور الحساب: ${account.username}`);
    } else {
      await pool.query(`insert into roboo_users (username, name, password, title, role, is_primary, active)
        values ($1, $2, $3, 'Admin', 'admin', true, true)`,
        [account.username, account.name || account.username, password]);
      log(`[4/4] أُنشئ حساب إدارة: ${account.username}`);
    }
  }
  const keep = wanted.map(a => a.username.toLowerCase());
  const demoted = await pool.query(`update roboo_users set is_primary = false where is_primary = true and lower(username) <> all($1::text[]) returning username`, [keep]);
  if (demoted.rowCount) log(`[4/4] خُفِّض كحساب أساسي: ${demoted.rows.map(r => r.username).join(", ")} (بقي مديراً).`);
  await pool.query("delete from roboo_login_attempts");
  log("[4/4] صُفِّر عدّاد المحاولات الفاشلة.");
}

async function main() {
  await ensureRoleAndDatabase();
  const pool = await connect(target);
  await applyMigrations(pool);
  const counts = (await pool.query("select count(*)::int as users from roboo_users")).rows[0];
  log(`[3/4] الحسابات الموجودة: ${counts.users}`);
  await applyAdmins(pool);
  const admins = (await pool.query("select username from roboo_users where is_primary order by username")).rows.map(r => r.username);
  log(`[4/4] جاهز. الحسابان الأساسيان: ${admins.join(" و ") || "لا شيء"}`);
  await pool.end();
}
await main();
