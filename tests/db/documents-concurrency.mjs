/*
 * גרסה אוטומטית במקביל על Postgres אמיתי, בשני חיבורים נפרדים — מה ש-PGlite (חיבור אחד) לא יכול לבדוק. שתי לשוניות מצלמות את
 * אותו מסמך באותו רגע (checkpoint_document); כל חיבור מחזיק את הטרנזקציה פתוחה שנייה אחרי הצילום. הפונקציה נועלת את שורת המסמך
 * (select ... for update), ולכן השני מחכה לראשון, ואז רואה שהגרסה האחרונה כבר זהה לטקסט — ולא מוסיף עוד אחת. נבדק: בדיוק גרסה
 * אוטומטית אחת נוצרה, רק צילום אחד דיווח created, והשני חיכה בפועל (כלומר השניים באמת רצו במקביל). ריצת בקרה: בלי for update
 * שני הצילומים לא רואים זה את זה, ונוצרות שתי גרסאות זהות.
 *
 * תצורה: PG_TEST_URL — כתובת לשרת Postgres **של בדיקות בלבד** (משתמש עם הרשאה ליצור מסדים ותפקידים). בלי הכתובת — דילוג, בלי
 * לפנות לרשת. עם הכתובת — כל כשל מכשיל, כולל psql חסר או שרת שלא עונה: זו שגיאת תצורה, לא סיבה לדלג. psql נלקח מ-PSQL, או
 * מה-PATH. הבדיקה יוצרת מסד חדש (cm_concurrency_<pid>), מריצה בו את supabase/schema.sql, ומוחקת אותו בסוף.
 *
 * הרצה מקומית (Postgres 16, שרת זמני):
 *     initdb -D /tmp/pg -A trust -U postgres && pg_ctl -D /tmp/pg -o "-p 54329" start
 *     PG_TEST_URL=postgresql://postgres@127.0.0.1:54329/postgres node tests/db/proposals-concurrency.mjs [נתיב ל-schema.sql]
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const url = process.env.PG_TEST_URL;
if (!url) {
  console.log("דילוג: PG_TEST_URL לא הוגדר (בדיקת המקביליות צריכה שרת Postgres של בדיקות)");
  process.exit(0);
}
const PSQL = process.env.PSQL || "psql";
const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
// pgcrypto לא נחוץ: gen_random_uuid ו-sha256 נמצאים ב-pg_catalog מ-Postgres 13. ‏כך הבדיקה רצה גם בלי postgresql-contrib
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

  const doc = await psql(testUrl, `insert into public.documents(user_id, title, content) values ('${A}', 'מסמך', 'טקסט שעוד לא צולם') returning id;`);

  const checkpointSql = `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select json_build_object('started', clock_timestamp(), 'result', public.checkpoint_document('${doc}'), 'done_at', clock_timestamp())::text;
select pg_sleep(1);
commit;`;
  const outputs = await Promise.all([psql(testUrl, checkpointSql), psql(testUrl, checkpointSql)]);
  const results = outputs.map((o) => JSON.parse(o.split("\n").find((line) => line.startsWith("{"))));
  const created = results.filter((r) => r.result?.created === true);
  ok(created.length === 1, `two checkpoints of the same document at once: exactly one reports created (${results.map((r) => r.result?.created).join(", ")})`);
  const versions = await psql(testUrl, `select count(*) from public.document_versions where document_id = '${doc}' and reason = 'auto';`);
  ok(versions === "1", `read back: exactly one automatic version (${versions})`);
  const other = results.find((r) => r.result?.created !== true);
  const waited = other ? (Date.parse(other.done_at) - Date.parse(other.started)) / 1000 : 0;
  ok(waited >= 0.8, `the other checkpoint waited for the row lock (${waited.toFixed(2)}s) — the two really ran at the same time`);
  ok(await psql(testUrl, `select revision from public.documents where id = '${doc}';`) === "1", "read back: the document's revision did not change");
} finally {
  // המסד של הבדיקה נמחק גם כשהיא נכשלת; כשל במחיקה עצמה נרשם — הוא לא מסתיר את תוצאת הבדיקה
  await psql(url, `drop database if exists ${dbName} with (force);`).catch((err) => console.error("ניקוי המסד נכשל:", err.message));
}
