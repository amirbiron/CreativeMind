/*
 * שתי שמירות של אותה מצגת באותו רגע, על Postgres אמיתי בשני חיבורים נפרדים — מה ש-PGlite (חיבור אחד) לא יכול לבדוק. שתי
 * לשוניות פתחו את המצגת בגרסה 1, ושתיהן שומרות (save_presentation) באותו רגע; כל חיבור מחזיק את הטרנזקציה פתוחה שנייה אחרי
 * השמירה. הפונקציה נועלת את שורת המצגת (select ... for update), ולכן השנייה מחכה לראשונה, ואז רואה שהמונה כבר 2 ומחזירה התנגשות.
 * נבדק: בדיוק שמירה אחת הצליחה, השנייה קיבלה התנגשות, השורה במסד היא של המנצחת במונה 2, והשנייה חיכתה בפועל (כלומר שתיהן
 * באמת רצו במקביל). ריצת בקרה: בלי for update שתי השמירות רואות מונה 1, ושתיהן מצליחות — השנייה דורסת את הראשונה בשקט.
 *
 * תצורה: PG_TEST_URL — כתובת לשרת Postgres **של בדיקות בלבד** (משתמש עם הרשאה ליצור מסדים ותפקידים). בלי הכתובת — דילוג, בלי
 * לפנות לרשת. עם הכתובת — כל כשל מכשיל, כולל psql חסר או שרת שלא עונה: זו שגיאת תצורה, לא סיבה לדלג. psql נלקח מ-PSQL, או
 * מה-PATH. הבדיקה יוצרת מסד חדש (cm_concurrency_<pid>), מריצה בו את supabase/schema.sql, ומוחקת אותו בסוף.
 *
 * הרצה מקומית (Postgres 16, שרת זמני):
 *     initdb -D /tmp/pg -A trust -U postgres && pg_ctl -D /tmp/pg -o "-p 54329" start
 *     PG_TEST_URL=postgresql://postgres@127.0.0.1:54329/postgres node tests/db/presentations-concurrency.mjs [נתיב ל-schema.sql]
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const url = process.env.PG_TEST_URL;
if (!url) {
  console.log("דילוג: PG_TEST_URL לא הוגדר (בדיקת המקביליות של המצגות צריכה שרת Postgres של בדיקות)");
  process.exit(0);
}
const PSQL = process.env.PSQL || "psql";
const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
// pgcrypto לא נחוץ: gen_random_uuid נמצא ב-pg_catalog מ-Postgres 13. ‏כך הבדיקה רצה גם בלי postgresql-contrib
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";

/** מריץ SQL ב-psql חדש (חיבור נפרד). מחזיר את הפלט (שורות, בלי כותרות). כשל של psql נזרק עם הפלט שלו */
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

const dbName = `cm_concurrency_${process.pid}`;
const target = new URL(url);
target.pathname = `/${dbName}`;
const testUrl = target.toString();

await psql(url, `create database ${dbName};`);
try {
  // אותה סביבה כמו ב-tests/db/proposals.sql.mjs: תפקידים, auth.uid() מתוך הגדרת הבקשה, ו-storage מינימלי. התפקידים גלובליים
  // לשרת, ולכן נוצרים רק אם אינם קיימים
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
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
`);
  await psql(testUrl, schema);
  ok(true, "schema.sql ran on a real Postgres server");

  const pres = await psql(testUrl, `insert into public.presentations(user_id, title, slides) values ('${A}', 'מצגת', '[]'::jsonb) returning id;`);

  // שתי לשוניות, כל אחת עם הכותרת שלה, שתיהן מגרסה 1
  const saveSql = (title) => `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select json_build_object('title', '${title}', 'started', clock_timestamp(), 'result', public.save_presentation('${pres}', 1, '${title}', '[]'::jsonb, 'light', null), 'done_at', clock_timestamp())::text;
select pg_sleep(1);
commit;`;
  const outputs = await Promise.all([psql(testUrl, saveSql("לשונית א")), psql(testUrl, saveSql("לשונית ב"))]);
  const results = outputs.map((o) => JSON.parse(o.split("\n").find((line) => line.startsWith("{"))));
  const won = results.filter((r) => r.result?.conflict === false);
  const lost = results.filter((r) => r.result?.conflict === true);
  ok(won.length === 1 && lost.length === 1, `two saves from revision 1 at once: one saved, one conflict (${results.map((r) => r.result?.conflict).join(", ")})`);
  ok(lost[0]?.result?.revision === 2, `the conflict reports the winner's revision (${lost[0]?.result?.revision})`);
  const after = await psql(testUrl, `select title || ',' || revision from public.presentations where id = '${pres}';`);
  ok(won.length === 1 && after === `${won[0].title},2`, `read back: the one winner's title at revision 2 — the other save did not overwrite it (${after})`);
  const waited = lost[0] ? (Date.parse(lost[0].done_at) - Date.parse(lost[0].started)) / 1000 : 0;
  ok(waited >= 0.8, `the losing save waited for the row lock (${waited.toFixed(2)}s) — the two really ran at the same time`);
} finally {
  // המסד של הבדיקה נמחק גם כשהיא נכשלת; כשל במחיקה עצמה נרשם — הוא לא מסתיר את תוצאת הבדיקה
  await psql(url, `drop database if exists ${dbName} with (force);`).catch((err) => console.error("ניקוי המסד נכשל:", err.message));
}
