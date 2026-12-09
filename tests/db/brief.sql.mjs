/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את בריף הפרויקט ואת צורת הפנייה (שלב 4 במפרט V2):
 * ברירות המחדל, השמירה עם השוואת גרסה (save_project_brief), הבעלות, פרויקט מחוק, תקרת האורך, ומה שעמודת צורת
 * הפנייה מקבלת. בודק את המצב בקריאה חוזרת אחרי כל כתיבה, ולא את ערך ההחזרה שלה.
 *
 * הרצה: npm run test:db  (או: node tests/db/brief.sql.mjs [נתיב ל-schema.sql])
 *
 * מה שלא נבדק כאן: שתי שמירות שרצות באמת במקביל — ל-PGlite יש חיבור אחד. מה שכן נבדק הוא ההשוואה עצמה: שמירה עם
 * גרסה ישנה נדחית ולא משנה כלום. הנעילה (for update) היא מה שמבטיח שההשוואה והעדכון קורים יחד, וזו התנהגות של Postgres.
 * גם PostgREST ו-supabase-js עצמם לא נבדקים כאן; הם רצים רק מול פרויקט Supabase אמיתי.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

const db = new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
insert into auth.users(id, email) values ('${A}','a@x'), ('${B}','b@x');
`);
await db.exec(schema);
await db.exec(schema);
ok(true, "schema.sql ran twice end to end");
await db.exec(`
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
`);

const as = (uid) => async (fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
};
const asA = as(A), asB = as(B);
const save = (project, base, f) =>
  db.query("select public.save_project_brief($1, $2, $3, $4, $5, $6, $7, $8) as r", [project, base, f[0], f[1], f[2], f[3], f[4], f[5]]).then((r) => r.rows[0].r);
const brief = (project) => db.query(
  "select brief_goal, brief_audience, brief_message, brief_tone, brief_constraints, brief_rejected, brief_version from public.projects where id=$1", [project],
).then((r) => r.rows[0]);
const FIELDS = ["להשיק בית קפה", "תושבי השכונה", "המקום הקבוע שלך", "חם", "בלי שחור", "שם באנגלית"];

const project = await asA(async () =>
  (await db.query("insert into public.projects(user_id, title) values ($1, 'בית קפה') returning id", [A])).rows[0].id);

// ברירות מחדל: פרויקט חדש — בריף ריק, גרסה 0
{
  const b = await asA(() => brief(project));
  ok(b.brief_goal === "" && b.brief_rejected === "" && b.brief_version === 0, "a new project starts with an empty brief at version 0");
}

// שמירה ראשונה מגרסה 0: עוברת, והגרסה עולה ל-1
{
  const r = await asA(() => save(project, 0, FIELDS));
  const b = await asA(() => brief(project));
  ok(r && r.conflict === false && r.version === 1, "saving from the current version succeeds and returns version 1");
  ok(b.brief_goal === FIELDS[0] && b.brief_message === FIELDS[2] && b.brief_rejected === FIELDS[5] && b.brief_version === 1,
    "read back: all six fields and version 1 are stored");
}

// שמירה מגרסה ישנה (לשונית שנפתחה לפני השמירה): נדחית, ושום דבר לא משתנה
{
  const r = await asA(() => save(project, 0, ["ישן", "", "", "", "", ""]));
  const b = await asA(() => brief(project));
  ok(r && r.conflict === true && r.version === 1, "saving from a stale version returns a conflict with the current version");
  ok(b.brief_goal === FIELDS[0] && b.brief_version === 1, "read back: the stale save changed nothing");
}

// משתמש אחר: null, ובלי שינוי
{
  const r = await asB(() => save(project, 1, ["של B", "", "", "", "", ""]));
  const b = await asA(() => brief(project));
  ok(r === null, "another user's save returns null");
  ok(b.brief_goal === FIELDS[0] && b.brief_version === 1, "read back: another user's save changed nothing");
}

// מעל התקרה: המסד מסרב, ושום דבר לא משתנה
{
  let failed = false;
  try { await asA(() => save(project, 1, ["א".repeat(1001), "", "", "", "", ""])); } catch { failed = true; }
  const b = await asA(() => brief(project));
  ok(failed, "a field over 1,000 characters is rejected by the database");
  ok(b.brief_goal === FIELDS[0] && b.brief_version === 1, "read back: the rejected save changed nothing");
  const r = await asA(() => save(project, 1, ["א".repeat(1000), "", "", "", "", ""]));
  ok(r && r.conflict === false, "exactly 1,000 characters (Hebrew) is accepted");
}

// פרויקט מחוק (לוגית): null
{
  await asA(() => db.query("update public.projects set status='deleted' where id=$1", [project]));
  const before = await asA(() => brief(project));
  const r = await asA(() => save(project, before.brief_version, FIELDS));
  const after = await asA(() => brief(project));
  ok(r === null && after.brief_version === before.brief_version, "a deleted project's brief cannot be saved");
}

// צורת הפנייה: male, ‏female או null; כל ערך אחר נדחה
{
  await asA(() => db.query("insert into public.profiles(id, display_name) values ($1, 'א') on conflict (id) do nothing", [A]));
  await asA(() => db.query("update public.profiles set address_form='female' where id=$1", [A]));
  let row = await asA(() => db.query("select address_form from public.profiles where id=$1", [A]).then((r) => r.rows[0]));
  ok(row.address_form === "female", "address_form stores 'female'");
  let failed = false;
  try { await asA(() => db.query("update public.profiles set address_form='other' where id=$1", [A])); } catch { failed = true; }
  row = await asA(() => db.query("select address_form from public.profiles where id=$1", [A]).then((r) => r.rows[0]));
  ok(failed && row.address_form === "female", "address_form rejects any other value, and keeps the old one");
  await asA(() => db.query("update public.profiles set address_form=null where id=$1", [A]));
  row = await asA(() => db.query("select address_form from public.profiles where id=$1", [A]).then((r) => r.rows[0]));
  ok(row.address_form === null, "address_form can be cleared (not chosen)");
  // משתמש אחר לא מעדכן (RLS קיים על profiles)
  await asB(() => db.query("update public.profiles set address_form='male' where id=$1", [A]));
  row = await asA(() => db.query("select address_form from public.profiles where id=$1", [A]).then((r) => r.rows[0]));
  ok(row.address_form === null, "another user cannot change someone's address_form");
}
