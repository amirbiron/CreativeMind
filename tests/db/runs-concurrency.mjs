/*
 * שתי תפיסות של שלב באותה ריצה במקביל, על Postgres אמיתי בשני חיבורים — כמו שתי לשוניות פתוחות על אותו עמוד ריצה, שכל אחת
 * מבקשת לקדם את הריצה באותו רגע. claim_workflow_step נועלת את שורת הריצה (select ... for update), ולכן השנייה מחכה לראשונה,
 * ואז רואה שלב שכבר רץ ומקבלת busy. בלי הנעילה שתיהן היו רואות את השלב בתור ומריצות אותו פעמיים (שתי קריאות למודל, ותוצר כפול).
 * נבדק: בדיוק תפיסה אחת, השנייה busy, השנייה חיכתה בפועל (כלומר השתיים באמת רצו במקביל), ובקריאה חוזרת — השלב רץ פעם אחת
 * (attempt 1) עם ה-lease של מי שתפס.
 *
 * תצורה: כמו tests/db/proposals-concurrency.mjs — ‏PG_TEST_URL לשרת Postgres של בדיקות בלבד. בלי הכתובת — דילוג, בלי לפנות
 * לרשת; עם הכתובת — כל כשל מכשיל. הבדיקה יוצרת מסד חדש (cm_runs_<pid>), מריצה בו את supabase/schema.sql, ומוחקת אותו בסוף.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const url = process.env.PG_TEST_URL;
if (!url) {
  console.log("דילוג: PG_TEST_URL לא הוגדר (בדיקת המקביליות של הריצות צריכה שרת Postgres של בדיקות)");
  process.exit(0);
}
const PSQL = process.env.PSQL || "psql";
const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const L1 = "aaaaaaaa-0000-4000-8000-000000000001";
const L2 = "aaaaaaaa-0000-4000-8000-000000000002";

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

const dbName = `cm_runs_${process.pid}`;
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

  // ריצה עם שלב אחד בתור — נוצרת ישירות כבעלים של המסד (היצירה מהצעה נבדקת ב-tests/db/runs.sql.mjs)
  const project = await psql(testUrl, `insert into public.projects(user_id, title) values ('${A}', 'פרויקט') returning id;`);
  const run = await psql(testUrl, `insert into public.workflow_runs(user_id, project_id, template, plan) values ('${A}', '${project}', 'deck_from_document', '{}') returning id;`);
  await psql(testUrl, `insert into public.workflow_steps(run_id, seq, key, kind) values ('${run}', 1, 'deck', 'presentation');`);

  const attempt = (lease) => {
    const started = Date.now();
    return psql(testUrl, `
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select public.claim_workflow_step('${run}', '${lease}')->>'status';
select pg_sleep(1);
commit;`).then((out) => ({ status: out.split("\n").find((l) => l && l !== "" && !/^\s*$/.test(l) && l !== "${A}" && ["claimed", "busy"].includes(l.trim()))?.trim(), ms: Date.now() - started }));
  };
  const [a, b] = await Promise.all([attempt(L1), attempt(L2)]);
  const statuses = [a.status, b.status].sort();
  ok(JSON.stringify(statuses) === JSON.stringify(["busy", "claimed"]), `exactly one of two concurrent claims takes the step, the other gets busy (${a.status}, ${b.status})`);
  const slower = Math.max(a.ms, b.ms);
  ok(slower >= 1900, `the second claim waited for the first one's lock (${(slower / 1000).toFixed(2)}s) — the two really ran at the same time`);
  const row = await psql(testUrl, `select status || ' ' || attempt || ' ' || lease_owner from public.workflow_steps where run_id = '${run}';`);
  const winner = a.status === "claimed" ? L1 : L2;
  ok(row === `running 1 ${winner}`, `read back: the step runs once, with the winner's lease (${row})`);
} finally {
  await psql(url, `drop database if exists ${dbName} with (force);`);
}
