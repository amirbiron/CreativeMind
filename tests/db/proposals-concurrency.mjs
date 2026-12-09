/*
 * אישור כפול במקביל על Postgres אמיתי, בשני חיבורים נפרדים — מה ש-PGlite (חיבור אחד) לא יכול לבדוק. שני תהליכי psql
 * מאשרים את אותה הצעה באותו רגע; כל אחד מחזיק את הטרנזקציה פתוחה שנייה אחרי ה-claim. claim_action_proposal נועל את השורה
 * (select ... for update), ולכן השני מחכה לראשון, ואז רואה את ההצעה כבר ב-executing ולא מבצע. נבדק: בדיוק claim אחד הצליח,
 * רק הוא קיבל טוקן ביצוע, השני חיכה בפועל (כלומר השניים באמת רצו במקביל), והשורה בקריאה חוזרת ב-executing. ואותו דבר לשני
 * סיומים במקביל עם אותו טוקן: רק אחד מעדכן.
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
const HASH = "a".repeat(64);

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

  const conv = await psql(testUrl, `insert into public.conversations(user_id) values ('${A}') returning id;`);
  const proposal = await psql(testUrl, `insert into public.action_proposals(user_id, conversation_id, tool, args, args_hash, expires_at)
    values ('${A}', '${conv}', 'save_document', '{"title":"כותרת","content":"תוכן"}', '${HASH}', now() + interval '1 day') returning id;`);

  // כל חיבור: טרנזקציה בתפקיד authenticated כמשתמש A, ה-claim, ושנייה של המתנה לפני commit — כך הראשון מחזיק את נעילת השורה
  // בזמן שהשני מנסה. הזמן נמדד בתוך החיבור (clock_timestamp), כדי לראות מי חיכה
  const claimSql = `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select json_build_object('started', clock_timestamp(), 'result', public.claim_action_proposal('${proposal}', '${HASH}'), 'claimed_at', clock_timestamp())::text;
select pg_sleep(1);
commit;`;
  const outputs = await Promise.all([psql(testUrl, claimSql), psql(testUrl, claimSql)]);
  const results = outputs.map((o) => JSON.parse(o.split("\n").find((line) => line.startsWith("{"))));
  const winners = results.filter((r) => r.result.claimed === true);
  const loser = results.find((r) => r.result.claimed !== true);
  ok(winners.length === 1, `two approvals on two connections at once: exactly one claim succeeds (${results.map((r) => r.result.claimed).join(", ")})`);
  ok(winners.length === 1 && typeof winners[0].result.exec_token === "string" && loser && !("exec_token" in loser.result), "only the successful claim gets an execution token");
  ok(loser?.result.status === "executing", `the other approval sees it executing and does nothing (${loser?.result.status})`);
  const waited = loser ? (Date.parse(loser.claimed_at) - Date.parse(loser.started)) / 1000 : 0;
  ok(waited >= 0.8, `the other approval waited for the row lock (${waited.toFixed(2)}s) — the two really ran at the same time`);
  ok(await psql(testUrl, `select status from public.action_proposals where id = '${proposal}';`) === "executing", "read back: executing");

  // שני סיומים במקביל עם אותו טוקן: רק אחד מעדכן
  const token = winners[0]?.result.exec_token;
  const finishSql = `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select public.finish_action_proposal('${proposal}', '${token}', true, '{"documentId":"d1"}', null);
select pg_sleep(1);
commit;`;
  const finishes = await Promise.all([psql(testUrl, finishSql), psql(testUrl, finishSql)]);
  const updated = finishes.map((o) => o.split("\n").find((line) => line === "t" || line === "f"));
  ok(updated.filter((v) => v === "t").length === 1, `two finishes with the same token at once: exactly one updates (${updated.join(", ")})`);
  ok(await psql(testUrl, `select status || ',' || (exec_token_hash is null) from public.action_proposals where id = '${proposal}';`) === "done,true", "read back: done, and the token is gone");
} finally {
  // המסד של הבדיקה נמחק גם כשהיא נכשלת; כשל במחיקה עצמה נרשם — הוא לא מסתיר את תוצאת הבדיקה
  await psql(url, `drop database if exists ${dbName} with (force);`).catch((err) => console.error("ניקוי המסד נכשל:", err.message));
}
