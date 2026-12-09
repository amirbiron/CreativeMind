/*
 * שתי שמירות בצד במקביל על Postgres אמיתי, בשני חיבורים נפרדים — מה ש-PGlite (חיבור אחד) לא יכול לבדוק. המשתמש קרוב לתקרה
 * היומית (נשאר מקום להערכה אחת בלבד), ושני תהליכי psql מבקשים שמירה באותו רגע; כל אחד מחזיק את הטרנזקציה פתוחה שנייה אחרי
 * הקריאה. reserve_ai_budget לוקחת נעילה (pg_advisory_xact_lock) לפני הבדיקה וההוספה, ולכן השני מחכה לראשון, ואז רואה את השורה
 * שהראשון הוסיף ומסורב. בלי הנעילה שניהם היו רואים את אותו סכום ועוברים (U1). נבדק: בדיוק אחת הצליחה, השנייה חיכתה בפועל
 * (כלומר השתיים באמת רצו במקביל), ובקריאה חוזרת נוספה שורה אחת בלבד.
 *
 * תצורה: כמו tests/db/proposals-concurrency.mjs — ‏PG_TEST_URL לשרת Postgres של בדיקות בלבד. בלי הכתובת — דילוג, בלי לפנות
 * לרשת; עם הכתובת — כל כשל מכשיל. הבדיקה יוצרת מסד חדש (cm_budget_<pid>), מריצה בו את supabase/schema.sql, ומוחקת אותו בסוף.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const url = process.env.PG_TEST_URL;
if (!url) {
  console.log("דילוג: PG_TEST_URL לא הוגדר (בדיקת המקביליות של התקציב צריכה שרת Postgres של בדיקות)");
  process.exit(0);
}
const PSQL = process.env.PSQL || "psql";
const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";

function psql(target, sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(PSQL, ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", target], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`psql יצא עם ${code}: ${err.trim()}`))));
    child.stdin.end(sql);
  });
}

const dbName = `cm_budget_${process.pid}`;
const target = new URL(url);
target.pathname = `/${dbName}`;
const testUrl = target.toString();

await psql(url, `create database ${dbName};`);
try {
  await psql(testUrl, `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $f$ select string_to_array(name, '/') $f$;
insert into auth.users(id, email) values ('${A}', 'a@x');
grant usage on schema public to authenticated;
`);
  await psql(testUrl, schema);
  ok(true, "schema.sql ran on a real Postgres server");

  // נשאר מקום לשמירה אחת של 25,000 בדיוק: 975,000 + 25,000 = התקרה; שתי שמירות יחד היו עוברות אותה
  await psql(testUrl, `insert into public.ai_cost_events(user_id, kind, reserved_micros, actual_micros) values ('${A}', 'storyboard', 975000, 975000);`);

  const attempt = () => {
    const started = Date.now();
    return psql(testUrl, `
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select public.reserve_ai_budget('chat', 25000)->>'ok';
select pg_sleep(1);
commit;`).then((out) => ({ ok: out.split("\n").includes("true"), ms: Date.now() - started }));
  };
  const [a, b] = await Promise.all([attempt(), attempt()]);
  ok([a, b].filter((r) => r.ok).length === 1, `exactly one of two concurrent reservations fits in the budget (${a.ok}, ${b.ok})`);
  const slower = Math.max(a.ms, b.ms);
  ok(slower >= 1900, `the second reservation waited for the first one's lock (${(slower / 1000).toFixed(2)}s) — the two really ran at the same time`);
  const rows = await psql(testUrl, `select count(*) from public.ai_cost_events where user_id = '${A}';`);
  ok(rows === "2", `read back: one row was added, not two (${rows} rows in total)`);
} finally {
  await psql(url, `drop database if exists ${dbName} with (force);`);
}
