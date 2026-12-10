/*
 * פיצ'ר ההשראה במקביל, על Postgres אמיתי בשני חיבורים נפרדים — מה ש-PGlite (חיבור אחד) לא יכול לבדוק. שני דברים שההערות בסכמה
 * מבטיחות:
 * 1. שני תורות השראה באותה שיחה ריקה, באותו רגע (שתי לשוניות): save_inspiration_turn נועל את שורת השיחה, ולכן רק אחד רואה שהשיחה
 *    ריקה ונותן לה שם. נבדק: שני התורות נשמרו (4 הודעות, 6 רעיונות), השם הוא של אחד מהם, השני חיכה בפועל (כלומר באמת רצו במקביל),
 *    וההודעות של כל תור צמודות זו לזו לפי seq (השאלה ואחריה התשובה שלה).
 * 2. שתי שמירות של הפרופיל היצירתי מאותה גרסה, באותו רגע: save_creative_profile נועל את שורת הפרופיל, ולכן אחת נשמרת והשנייה
 *    מקבלת conflict — ולא דורסת. נבדק בקריאה חוזרת.
 *
 * תצורה — כמו ב-tests/db/documents-concurrency.mjs: PG_TEST_URL לשרת Postgres **של בדיקות בלבד**; בלי הכתובת — דילוג בלי לפנות
 * לרשת; עם הכתובת — כל כשל מכשיל. הבדיקה יוצרת מסד חדש, מריצה בו את supabase/schema.sql, ומוחקת אותו בסוף.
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

const dbName = `cm_inspiration_${process.pid}`;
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
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
  await psql(testUrl, schema);
  await psql(testUrl, `insert into auth.users(id, email) values ('${A}', 'a@x');`);
  ok(true, "schema.sql ran on a real Postgres server");

  // ---------- 1. שני תורות באותה שיחה ריקה ----------
  const conv = await psql(testUrl, `insert into public.conversations(user_id) values ('${A}') returning id;`);
  const ideas = (tag) => JSON.stringify([1, 2, 3].map((n) => ({
    title: `${tag}-${n}`, pitch: "p", why_you: "w", first_step: "f", tags: { domain: `${tag}-d${n}`, medium: `m${n}`, emotion: `e${n}` },
  })));
  const turnSql = (tag) => `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select json_build_object('started', clock_timestamp(), 'ok', public.save_inspiration_turn('${conv}', 'שאלה ${tag}', 'תשובה ${tag}', 'm', 'שם ${tag}', 'q', '${ideas(tag)}'::jsonb) is not null, 'done_at', clock_timestamp())::text;
select pg_sleep(1);
commit;`;
  const outs = await Promise.all([psql(testUrl, turnSql("א")), psql(testUrl, turnSql("ב"))]);
  const results = outs.map((o) => JSON.parse(o.split("\n").find((l) => l.startsWith("{"))));
  ok(results.every((r) => r.ok === true), "two inspiration turns at once in the same conversation: both saved");
  const counts = await psql(testUrl, `select (select count(*) from public.messages where conversation_id='${conv}') || ',' || (select count(*) from public.ideas where conversation_id='${conv}');`);
  ok(counts === "4,6", `read back: 4 messages and 6 ideas (${counts})`);
  const title = await psql(testUrl, `select title from public.conversations where id='${conv}';`);
  ok(title === "שם א" || title === "שם ב", `the conversation got exactly one name, from one of the turns (${title})`);
  const order = (await psql(testUrl, `select content from public.messages where conversation_id='${conv}' order by seq;`)).split("\n");
  const firstTag = order[0].endsWith("א") ? "א" : "ב";
  const otherTag = firstTag === "א" ? "ב" : "א";
  ok(order.join("|") === [`שאלה ${firstTag}`, `תשובה ${firstTag}`, `שאלה ${otherTag}`, `תשובה ${otherTag}`].join("|") && title === `שם ${firstTag}`,
    `each turn's question and answer stay together, and the name belongs to the turn that ran first (${order.join(" → ")})`);
  const waited = Math.max(...results.map((r) => (Date.parse(r.done_at) - Date.parse(r.started)) / 1000));
  ok(waited >= 0.8, `the second turn waited for the conversation lock (${waited.toFixed(2)}s) — the two really ran at the same time`);

  // ---------- 2. שתי שמירות של הפרופיל מאותה גרסה ----------
  const saveSql = (text) => `begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '${A}', true);
select public.save_creative_profile(0, '${text}')::text;
select pg_sleep(1);
commit;`;
  const saves = (await Promise.all([psql(testUrl, saveSql("לשונית א")), psql(testUrl, saveSql("לשונית ב"))]))
    .map((o) => JSON.parse(o.split("\n").find((l) => l.startsWith("{"))));
  const savedOne = saves.filter((r) => r.conflict === false);
  ok(savedOne.length === 1 && saves.filter((r) => r.conflict === true).length === 1, `two saves from version 0 at once: one saved, one conflict (${saves.map((r) => r.conflict).join(", ")})`);
  const profile = await psql(testUrl, `select creative_profile || ',' || creative_profile_version from public.profiles where id='${A}';`);
  ok(profile === "לשונית א,1" || profile === "לשונית ב,1", `read back: one text at version 1 — the other save did not overwrite it (${profile})`);
} finally {
  await psql(url, `drop database if exists ${dbName} with (force);`).catch((err) => console.error("ניקוי המסד נכשל:", err.message));
}
