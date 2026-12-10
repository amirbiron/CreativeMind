/*
 * D11 (docs/connected-architecture.md): כל מדיניות RLS שבודקת "הפרויקט הזה של המשתמש" קוראת לפונקציה אחת,
 * private.can_access_project, במקום לכתוב את התנאי בעצמה — בלי לשנות התנהגות.
 *
 * הבדיקה מריצה את supabase/schema.sql על Postgres אמיתי (PGlite), ובודקת מטריצה של התנהגות לכל אחת משבע המדיניות: פרויקט
 * של המשתמש, בלי פרויקט, פרויקט שלו שנמחק (status='deleted'), ופרויקט של משתמש אחר — ובנוסף אורח (anon). המטריצה זהה לזו של
 * הסכמה שלפני D11 (ריצת בקרה: `node tests/db/rls-projects.sql.mjs <schema ישן>` — ההתנהגות עוברת, והבדיקה המבנית נופלת).
 *     npm run test:db  (או: node tests/db/rls-projects.sql.mjs [נתיב ל-schema.sql])
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const db = new PGlite();
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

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
`);
await db.exec(readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, ""));
// כמו ב-Supabase: לשני התפקידים יש הרשאות טבלה, ו-RLS הוא מה שמגן
await db.exec(`
grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated, anon;
`);

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const P_ACTIVE = "a0000000-0000-4000-8000-000000000001";
const P_DELETED = "a0000000-0000-4000-8000-000000000002";
const P_OTHER = "b0000000-0000-4000-8000-000000000001";
// הכנה כמנהל (בלי RLS): משתמשים, פרויקטים, ושיחה לכל מצב — ההצעות חייבות שיחה עם אותו פרויקט
await db.exec(`
insert into auth.users(id, email) values ('${A}','a@x'), ('${B}','b@x');
insert into public.projects(id, user_id, title) values ('${P_ACTIVE}','${A}','פעיל'), ('${P_OTHER}','${B}','של אחר');
insert into public.projects(id, user_id, title, status) values ('${P_DELETED}','${A}','נמחק','deleted');
`);
const conv = {};
for (const [k, pid] of Object.entries({ active: P_ACTIVE, none: null, deleted: P_DELETED, other: P_OTHER })) {
  const r = await db.query("insert into public.conversations(user_id, project_id) values ($1, $2) returning id", [A, pid]);
  conv[k] = r.rows[0].id;
}

async function as(uid, fn) {
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);` : "set role anon; select set_config('request.jwt.claim.sub', '', false);");
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
async function attempt(sql, params) {
  try { await db.query(sql, params); return "allowed"; } catch (e) { return /row-level security/i.test(String(e.message)) ? "refused" : `error: ${String(e.message).slice(0, 80)}`; }
}

const HASH = "a".repeat(64);
const inserts = {
  documents: (pid) => ["insert into public.documents(user_id, project_id, title) values ($1, $2, 'x')", [A, pid]],
  presentations: (pid) => ["insert into public.presentations(user_id, project_id, title) values ($1, $2, 'x')", [A, pid]],
  storyboards: (pid) => ["insert into public.storyboards(user_id, project_id, title) values ($1, $2, 'x')", [A, pid]],
  assets: (pid) => ["insert into public.assets(user_id, project_id, asset_type, storage_path, file_name) values ($1, $2, 'image', 'p', 'f')", [A, pid]],
  generations: (pid) => ["insert into public.generations(user_id, project_id, task, prompt) values ($1, $2, 't', 'p')", [A, pid]],
  conversations: (pid) => ["insert into public.conversations(user_id, project_id) values ($1, $2)", [A, pid]],
  action_proposals: (pid, k) => ["insert into public.action_proposals(user_id, conversation_id, project_id, tool, args, args_hash, expires_at) values ($1, $2, $3, 'open_studio', '{}', $4, now() + interval '1 day')", [A, conv[k], pid, HASH]],
};
const cases = { active: P_ACTIVE, none: null, deleted: P_DELETED, other: P_OTHER };

// ההתנהגות שהייתה לפני D11 (התנאים שהפונקציה החליפה) — וצריכה להישאר
const expected = {
  documents: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  presentations: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  storyboards: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  assets: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  generations: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  conversations: { active: "allowed", none: "allowed", deleted: "allowed", other: "refused" },
  action_proposals: { active: "allowed", none: "allowed", deleted: "refused", other: "refused" },
};
for (const [table, build] of Object.entries(inserts)) {
  const got = {};
  for (const [k, pid] of Object.entries(cases)) {
    const [sql, params] = build(pid, k);
    got[k] = await as(A, () => attempt(sql, params));
  }
  ok(JSON.stringify(got) === JSON.stringify(expected[table]), `${table}: ${JSON.stringify(got)}`);
}

// אורח: נדחה בדחייה של RLS (ולא בשגיאת הרשאה על הפונקציה)
const guest = await as(null, () => attempt("insert into public.documents(user_id, project_id, title) values ($1, $2, 'x')", [A, P_ACTIVE]));
ok(guest === "refused", `anon: כתיבה עם פרויקט נדחית בדחייה של RLS (${guest})`);

// מבנה: המדיניות קוראות לפונקציה, ואף מדיניות לא כותבת את התנאי על projects בעצמה
const pol = await db.query("select tablename, policyname, coalesce(with_check, '') || ' ' || coalesce(qual, '') as expr from pg_policies where schemaname = 'public' and tablename = any($1)", [Object.keys(inserts)]);
const viaHelper = pol.rows.filter((r) => /can_access_project/.test(r.expr)).map((r) => r.tablename).sort();
ok(JSON.stringify(viaHelper) === JSON.stringify(Object.keys(inserts).sort()), `מבנה: כל שבע המדיניות קוראות ל-private.can_access_project (${viaHelper.join(", ")})`);
const inline = pol.rows.filter((r) => /from projects|from public\.projects/i.test(r.expr)).map((r) => `${r.tablename}/${r.policyname}`);
ok(inline.length === 0, `מבנה: אין תנאי בעלות על projects שכתוב בתוך מדיניות (${inline.join(", ") || "אין"})`);
// הפונקציה: security definer, search_path ריק, ולא פתוחה ל-PUBLIC מעבר לשני התפקידים
const fn = await db.query("select p.prosecdef, array_to_string(p.proconfig, ';') as cfg from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'can_access_project'");
ok(fn.rows.length === 1 && fn.rows[0].prosecdef === true && /search_path=""/.test(fn.rows[0].cfg), `הפונקציה: security definer עם search_path ריק (${JSON.stringify(fn.rows[0] ?? null)})`);
