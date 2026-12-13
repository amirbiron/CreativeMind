/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את השמירה של מצגות (Presentation Studio V2, שלב 1): save_presentation
 * משווה את מונה השמירות תחת נעילת שורה ומקדם אותו, מחזירה התנגשות לעותק ישן בלי לדרוס, null למצגת של משתמש אחר, ושומרת על
 * ה-RLS של הטבלה (פרויקט של משתמש אחר נדחה). כל טענה נבדקת בקריאה חוזרת של השורה, ולא לפי ערך ההחזרה של השמירה.
 *
 * הרצה: npm run test:db  (או: node tests/db/presentations.sql.mjs [נתיב ל-schema.sql])
 *
 * מה שלא נבדק כאן: שתי שמירות באותו רגע (tests/db/presentations-concurrency.mjs, על שרת Postgres אמיתי), והעדכון של סבב התיקון
 * בריצה (tests/db/runs.sql.mjs).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");
await db.exec(schema);
console.log("ok  - schema.sql ran end to end");
await db.exec(`
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users(id, email) values ('11111111-1111-1111-1111-111111111111','a@x'), ('22222222-2222-2222-2222-222222222222','b@x');
`);
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

async function as(uid, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
// השורה כפי שהיא במסד, בלי RLS — הקריאה החוזרת לא תלויה במי ששמר
const row = async (id) => (await db.query("select title, slides, theme, project_id, outline, design, source_manifest, revision from public.presentations where id=$1", [id])).rows[0];
const save = (id, base, title, slides, theme = "light", project = null, outline = null, design = null) =>
  db.query("select public.save_presentation($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8::jsonb) as r",
    [id, base, title, JSON.stringify(slides), theme, project, outline === null ? null : JSON.stringify(outline), design === null ? null : JSON.stringify(design)]).then((q) => q.rows[0].r);

const slide = (title) => ({ id: "aaaaaaaa-0000-4000-8000-000000000001", title, bullets: [], notes: "" });
const manifest = { v: 1, entries: [] };

// A יוצר פרויקט ומצגת — מצגת חדשה מתחילה במונה 1, בלי outline ובלי design
const { presId, projA } = await as(A, async () => {
  const p = await db.query("insert into public.projects(user_id,title) values ($1,'פרויקט') returning id", [A]);
  const d = await db.query("insert into public.presentations(user_id,project_id,title,slides,source_manifest) values ($1,$2,'מצגת',$3::jsonb,$4::jsonb) returning id",
    [A, p.rows[0].id, JSON.stringify([slide("א")]), JSON.stringify(manifest)]);
  return { presId: d.rows[0].id, projA: p.rows[0].id };
});
let r0 = await row(presId);
ok(r0.revision === 1 && r0.outline === null && r0.design === null, "read back: a new presentation starts at revision 1, with no outline and no design");

// B: לא רואה, ושמירה שלו מחזירה null ולא משנה כלום
const projB = await as(B, async () => {
  const seen = await db.query("select id from public.presentations where id=$1", [presId]);
  ok(seen.rows.length === 0, "RLS: another user does not see the presentation");
  ok(await save(presId, 1, "גנוב", [slide("x")]) === null, "save_presentation by another user returns null");
  return (await db.query("insert into public.projects(user_id,title) values ($1,'של B') returning id", [B])).rows[0].id;
});
r0 = await row(presId);
ok(r0.title === "מצגת" && r0.revision === 1, "read back: another user's save changed nothing");

await as(A, async () => {
  // שמירה מהגרסה העדכנית: כל השדות מוחלפים, והמונה מתקדם
  let s = await save(presId, 1, "מצגת אחרי עריכה", [slide("ב")], "dark", projA, { governing_thought: "מחשבה" }, { css: "" });
  ok(s?.conflict === false && s.revision === 2, `a save from the current revision succeeds and returns revision 2 (${JSON.stringify(s)})`);
  let r = await row(presId);
  ok(r.title === "מצגת אחרי עריכה" && r.slides[0].title === "ב" && r.theme === "dark" && r.project_id === projA && r.revision === 2
    && r.outline?.governing_thought === "מחשבה" && r.design?.css === "", "read back: title, slides, theme, project, outline and design were saved, at revision 2");
  ok(JSON.stringify(r.source_manifest) === JSON.stringify(manifest), "read back: the save did not touch the manifest written at creation (D3)");

  // עותק ישן (לשונית אחרת שעוד מחזיקה את גרסה 1): התנגשות עם המונה העדכני, ושום דבר לא נדרס
  s = await save(presId, 1, "עותק ישן", [slide("ישן")]);
  ok(s?.conflict === true && s.revision === 2, `a save from an old revision returns a conflict with the current revision (${JSON.stringify(s)})`);
  r = await row(presId);
  ok(r.title === "מצגת אחרי עריכה" && r.slides[0].title === "ב" && r.revision === 2, "read back: the old copy did not overwrite the saved presentation");

  // מונה בסיס null: התנגשות, לא שמירה בלי בדיקה ("<>" היה נותן NULL, וה-if היה ממשיך לעדכון)
  s = await save(presId, null, "בלי מונה", [slide("x")]);
  r = await row(presId);
  ok(s?.conflict === true && r.title === "מצגת אחרי עריכה" && r.revision === 2, "a save with a null base revision is a conflict, and nothing is written");

  // פרויקט של משתמש אחר: ה-RLS של הטבלה חל גם בתוך הפונקציה, והעדכון נדחה
  let refused = false;
  try { await save(presId, 2, "לפרויקט זר", [slide("x")], "light", projB); } catch { refused = true; }
  r = await row(presId);
  ok(refused && r.project_id === projA && r.revision === 2, "a save into another user's project is refused (RLS), and nothing is written");

  // outline ו-design חייבים להיות אובייקט או null
  refused = false;
  try { await save(presId, 2, "מצגת", [slide("x")], "light", projA, ["לא אובייקט"]); } catch { refused = true; }
  ok(refused && (await row(presId)).revision === 2, "an outline that is not an object is refused (CHECK)");
  refused = false;
  try { await save(presId, 2, "מצגת", [slide("x")], "light", projA, null, "טקסט"); } catch { refused = true; }
  ok(refused && (await row(presId)).revision === 2, "a design that is not an object is refused (CHECK)");

  // שמירה שמנקה את הפרויקט, את ה-outline ואת ה-design (הכול מוחלף במה שנשלח)
  s = await save(presId, 2, "מצגת", [slide("ג")]);
  r = await row(presId);
  ok(s?.revision === 3 && r.project_id === null && r.outline === null && r.design === null && r.revision === 3, "read back: a save without a project, outline or design clears them, at revision 3");
});

// מצגת שלא קיימת: null, כמו מצגת של משתמש אחר
await as(A, async () => {
  ok(await save("99999999-9999-4999-8999-999999999999", 1, "x", []) === null, "save_presentation for a presentation that does not exist returns null");
});
// בלי משתמש מחובר: null. ה-sub נקבע ברמת החיבור (set_config עם false), ולכן מנקים אותו במפורש
await db.exec("select set_config('request.jwt.claim.sub', '', false);");
ok(await db.query("select public.save_presentation($1, 1, 'x', '[]'::jsonb, 'light', null) as r", [presId]).then((q) => q.rows[0].r) === null, "save_presentation without a signed-in user returns null");
