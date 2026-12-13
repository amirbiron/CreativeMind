/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את המסד של פיצ'ר ההשראה: הפרופיל היצירתי (שמירה עם השוואת
 * גרסה), הטבלה ideas (מי רואה, מי מעדכן, ומה), save_inspiration_turn (כתיבה אחת ואטומית של ההודעות, הרעיונות ושם השיחה),
 * וסוג התקציב החדש. בודק את המצב בקריאה חוזרת אחרי כל כתיבה, ולא את ערך ההחזרה שלה.
 *
 * ההרשאות מדומות כמו ב-Supabase: ברירת המחדל נותנת ל-anon ול-authenticated את כל ההרשאות על כל טבלה חדשה ב-public (כך זה
 * בייצור — נבדק ב-Discovery, docs/connected-discovery.md סעיף 3), והיא נקבעת **לפני** הסכמה. רק כך הבדיקה רואה את מה שהסכמה
 * מבטלת (revoke) — מתן הרשאות לכל הטבלאות אחרי הסכמה היה מחזיר את מה שבוטל, והבדיקה הייתה עוברת על הרשאות שלא קיימות בייצור.
 *
 * הרצה: npm run test:db  (או: node tests/db/inspiration.sql.mjs [נתיב ל-schema.sql])
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CREATIVE_PROFILE_MAX } from "../../lib/profile/creative.ts";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333"; // בלי שורת פרופיל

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
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
await db.exec(schema);
await db.exec(schema);
ok(true, "schema.sql ran twice end to end");
await db.exec(`insert into auth.users(id, email) values ('${A}','a@x'), ('${B}','b@x');`);
// C — משתמש שאין לו שורת פרופיל (נמחקת אחרי הטריגר), כמו משתמש מלפני handle_new_user
await db.exec(`insert into auth.users(id, email) values ('${C}','c@x'); delete from public.profiles where id='${C}';`);

const as = (uid) => async (fn) => {
  await db.exec(`set role ${uid ? "authenticated" : "anon"}; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
};
const asA = as(A), asB = as(B), asC = as(C), asAnon = as(null);
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
const one = (sql, params) => db.query(sql, params).then((r) => r.rows[0]);

// ---------- הפרופיל היצירתי ----------
const saveProfile = (base, text) => one("select public.save_creative_profile($1, $2) as r", [base, text]).then((r) => r.r);
const profile = (uid) => one("select creative_profile, creative_profile_version from public.profiles where id=$1", [uid]);

{
  const p = await asA(() => profile(A));
  ok(p.creative_profile === "" && p.creative_profile_version === 0, "a new profile starts empty at version 0");
  const r = await asA(() => saveProfile(0, "מעצב מוצר, אוהב טיפוגרפיה ומוזיקה אלקטרונית"));
  const back = await asA(() => profile(A));
  ok(r?.conflict === false && r.version === 1, "saving from the current version succeeds and returns version 1");
  ok(back.creative_profile === "מעצב מוצר, אוהב טיפוגרפיה ומוזיקה אלקטרונית" && back.creative_profile_version === 1, "read back: the text and version 1 are stored");
}
{
  const r = await asA(() => saveProfile(0, "עותק ישן מלשונית אחרת"));
  const back = await asA(() => profile(A));
  ok(r?.conflict === true && r.version === 1, "saving from a stale version returns a conflict with the current version");
  ok(back.creative_profile.startsWith("מעצב מוצר") && back.creative_profile_version === 1, "read back: the stale save changed nothing");
}
{
  // התקרה במסד נבדקת מול הקבוע של הקוד, כדי ששינוי של אחד מהם בלי השני ייכשל כאן
  const err = await asA(() => fails(() => saveProfile(1, "א".repeat(CREATIVE_PROFILE_MAX + 1))));
  const back = await asA(() => profile(A));
  ok(err !== null && back.creative_profile_version === 1, `a profile over ${CREATIVE_PROFILE_MAX} characters is refused, not truncated (${err})`);
  // סירוב של המסד נרשם כ-FAIL עם ההודעה שלו, ולא מפיל את כל הקובץ באמצע
  const atCapErr = await asA(() => fails(() => saveProfile(1, "א".repeat(CREATIVE_PROFILE_MAX))));
  const capBack = await asA(() => profile(A));
  ok(atCapErr === null && capBack.creative_profile_version === 2 && [...capBack.creative_profile].length === CREATIVE_PROFILE_MAX,
    `exactly ${CREATIVE_PROFILE_MAX} characters is accepted and stored whole${atCapErr ? ` (${atCapErr})` : ""}`);
  await asA(() => saveProfile(capBack.creative_profile_version, ""));
  ok((await asA(() => profile(A))).creative_profile === "", "deleting the profile (saving an empty text) is allowed");
}
{
  // מסד שכבר יש בו את הבדיקה הישנה (2,000) — המצב בייצור. הרצה חוזרת של הסכמה צריכה להחליף אותה, ולא להשאיר אותה כי "כבר קיימת"
  await db.exec(`alter table public.profiles drop constraint profiles_creative_profile_length;
alter table public.profiles add constraint profiles_creative_profile_length check (char_length(creative_profile) <= 2000);`);
  const v0 = (await asA(() => profile(A))).creative_profile_version;
  const before = await asA(() => fails(() => saveProfile(v0, "א".repeat(2001))));
  ok(before !== null, "control: with the old check in place, 2,001 characters is refused");
  await db.exec(schema);
  const afterErr = await asA(() => fails(() => saveProfile(v0, "א".repeat(CREATIVE_PROFILE_MAX))));
  const afterBack = await asA(() => profile(A));
  ok(afterErr === null && afterBack.creative_profile_version === v0 + 1 && [...afterBack.creative_profile].length === CREATIVE_PROFILE_MAX,
    `after re-running schema.sql on a database with the old 2,000 check, ${CREATIVE_PROFILE_MAX} characters is saved (read back)${afterErr ? ` (${afterErr})` : ""}`);
  await asA(() => saveProfile(afterBack.creative_profile_version, ""));
}
{
  const r = await asB(() => saveProfile(0, "של B"));
  ok(r?.version === 1 && (await asA(() => profile(A))).creative_profile === "", "each user saves only their own row");
  const r2 = await asC(() => saveProfile(0, "משתמש בלי שורת פרופיל"));
  const back = await asC(() => profile(C));
  ok(r2?.version === 1 && back?.creative_profile === "משתמש בלי שורת פרופיל", "a user without a profile row gets one on the first save");
  const anonExec = (await one("select has_function_privilege('anon', 'public.save_creative_profile(integer, text)', 'execute') as e")).e;
  ok(anonExec === false, "anon cannot execute save_creative_profile");
}

// ---------- תור השראה ----------
const project = await asA(async () => (await one("insert into public.projects(user_id, title) values ($1, 'בית קפה') returning id", [A])).id);
const convProject = await asA(async () => (await one("insert into public.conversations(user_id, project_id) values ($1, $2) returning id", [A, project])).id);
const convHome = await asA(async () => (await one("insert into public.conversations(user_id) values ($1) returning id", [A])).id);

const idea = (n, extra = {}) => ({
  title: `רעיון ${n}`, pitch: `מה נוצר ברעיון ${n}.`, why_you: "כי זה מתחבר למה שסיפרת.", first_step: "לפתוח מסמך ולכתוב שלוש שורות.",
  tags: { domain: `עולם ${n}`, medium: `מדיה ${n}`, emotion: `רגש ${n}` }, ...extra,
});
const turn = (conv, ideas, title = "תן לי השראה", question = "איזה מהם מתחשק?") =>
  one("select public.save_inspiration_turn($1, $2, $3, $4, $5, $6, $7::jsonb) as r", [conv, "✨ תן לי השראה", "1. רעיון 1 ...", "gpt-test", title, question, JSON.stringify(ideas)]).then((r) => r.r);
const counts = (conv) => one("select (select count(*)::int from public.messages where conversation_id=$1) as m, (select count(*)::int from public.ideas where conversation_id=$1) as i", [conv]);

{
  const r = await asA(() => turn(convProject, [idea(1, { adds: "מוסיף קהל חדש", requires: "שעה" }), idea(2), idea(3)]));
  const msgs = (await asA(() => db.query("select id, role, content, model from public.messages where conversation_id=$1 order by seq", [convProject]))).rows;
  const ideas = (await asA(() => db.query("select * from public.ideas where conversation_id=$1 order by position", [convProject]))).rows;
  const conv = await asA(() => one("select title from public.conversations where id=$1", [convProject]));
  ok(msgs.length === 2 && msgs[0].role === "user" && msgs[1].role === "assistant" && msgs[1].model === "gpt-test", "a turn writes the question then the answer (by seq)");
  ok(ideas.length === 3 && ideas.every((i) => i.message_id === msgs[1].id && i.project_id === project && i.user_id === A), "three ideas are attached to the answer, with the conversation's project");
  ok(ideas.map((i) => i.position).join(",") === "1,2,3" && ideas[0].title === "רעיון 1" && ideas[2].domain === "עולם 3" && ideas[0].question === "איזה מהם מתחשק?", "positions, fields, tags and the question are stored");
  ok(ideas[0].adds === "מוסיף קהל חדש" && ideas[1].adds === null, "adds/requires are stored when given and null otherwise");
  ok(conv.title === "תן לי השראה", "the first turn names the conversation");
  ok(Array.isArray(r?.ideas) && r.ideas.length === 3 && !("user_id" in r.ideas[0]) && !("conversation_id" in r.ideas[0]) && r.messages.length === 2,
    "the reply carries the messages and the ideas, without internal ids (K6)");
}
{
  await asA(() => turn(convProject, [idea(4), idea(5), idea(6)], "שם אחר"));
  const conv = await asA(() => one("select title from public.conversations where id=$1", [convProject]));
  ok(conv.title === "תן לי השראה", "a later turn does not rename the conversation");
  const home = await asA(() => turn(convHome, [idea(7), idea(8), idea(9)]));
  const homeIdeas = (await asA(() => db.query("select project_id from public.ideas where conversation_id=$1", [convHome]))).rows;
  ok(home?.ideas?.length === 3 && homeIdeas.every((i) => i.project_id === null), "a home conversation stores ideas without a project");
}
{
  const before = await asA(() => counts(convProject));
  const r = await asB(() => turn(convProject, [idea(1), idea(2), idea(3)]));
  const after = await asA(() => counts(convProject));
  ok(r === null && after.m === before.m && after.i === before.i, "another user's conversation: null, and nothing is written");
  const two = await asA(() => fails(() => turn(convProject, [idea(1), idea(2)])));
  const long = await asA(() => fails(() => turn(convProject, [idea(1), idea(2), idea(3, { title: "א".repeat(81) })])));
  const after2 = await asA(() => counts(convProject));
  ok(two !== null && long !== null && after2.m === before.m && after2.i === before.i,
    `two ideas, or an idea over the cap, fail the whole turn — no messages or ideas are left behind (${two} / ${long})`);
  const anonExec = (await one("select has_function_privilege('anon', 'public.save_inspiration_turn(uuid, text, text, text, text, text, jsonb)', 'execute') as e")).e;
  ok(anonExec === false, "anon cannot execute save_inspiration_turn");
}

// ---------- מי רואה ומעדכן רעיונות ----------
{
  const { id: target, title: originalTitle } = await asA(() => one("select id, title from public.ideas where conversation_id=$1 order by created_at, position limit 1", [convProject]));
  const seenByB = await asB(() => db.query("select count(*)::int as n from public.ideas where user_id=$1", [A])).then((r) => r.rows[0].n);
  const seenByAnon = await asAnon(() => db.query("select count(*)::int as n from public.ideas")).then((r) => r.rows[0].n);
  ok(seenByB === 0 && seenByAnon === 0, "another user and anon see none of A's ideas");

  await asA(() => db.query("update public.ideas set feedback='less', saved_at=now() where id=$1", [target]));
  const back = await asA(() => one("select feedback, saved_at, title from public.ideas where id=$1", [target]));
  ok(back.feedback === "less" && back.saved_at !== null, "the owner can set feedback and save to the shelf");
  const badFeedback = await asA(() => fails(() => db.query("update public.ideas set feedback='love' where id=$1", [target])));
  ok(badFeedback !== null, "feedback outside more/less is refused");
  const titleErr = await asA(() => fails(() => db.query("update public.ideas set title='שונה' where id=$1", [target])));
  ok(titleErr !== null && (await asA(() => one("select title from public.ideas where id=$1", [target]))).title === originalTitle, `the owner cannot change an idea's text (${titleErr})`);
  const insErr = await asA(() => fails(() => db.query(
    "insert into public.ideas(user_id, conversation_id, message_id, position, title, pitch, why_you, first_step, domain, medium, emotion, question) select $1, conversation_id, message_id, 1, 't','p','w','f','d','m','e','q' from public.ideas where id=$2", [A, target])));
  const delErr = await asA(() => fails(() => db.query("delete from public.ideas where id=$1", [target])));
  ok(insErr !== null && delErr !== null, `the client can neither insert nor delete ideas directly (${insErr} / ${delErr})`);
  const bUpdate = await asB(() => db.query("update public.ideas set feedback='more' where id=$1 returning id", [target]));
  ok(bUpdate.rows.length === 0 && (await asA(() => one("select feedback from public.ideas where id=$1", [target]))).feedback === "less", "another user cannot update A's idea");
}

// ---------- סוג התקציב ----------
{
  const r = await asA(() => one("select public.reserve_ai_budget('inspiration', 20000) as r"));
  ok(r.r && r.r.ok === true, "the budget accepts the new kind 'inspiration'");
}
