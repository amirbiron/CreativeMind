/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את השיחות עם הזיכרון: סדר ההודעות לפי seq, מילוי seq
 * להודעות שכבר היו במסד לפני השינוי, הטריגר שמעדכן את updated_at של שיחה, ו-RLS על שיחות בלי פרויקט (שיחות עמוד הבית).
 * בודק את המצב בקריאה חוזרת אחרי כל כתיבה, ולא את ערך ההחזרה שלה.
 *
 * הרצה: npm run test:db  (או: node tests/db/conversations.sql.mjs [נתיב ל-schema.sql])
 *
 * למה צריך seq בכלל — נמדד כאן: שתי שורות שנשמרות באותה פקודה מקבלות created_at זהה (בדיקה ראשונה למטה).
 * ריצת בקרה שבוצעה כשהבדיקה נכתבה: ארבע מוטציות על הסכמה — מילוי בלי סדר התפקידים, בלי הטריגר, BY DEFAULT במקום
 * ALWAYS, ובלי setval אחרי המילוי — וכל אחת מהן הפילה בדיוק את הטענות שלה.
 * מה שלא נבדק כאן: PostgREST ו-supabase-js עצמם, שרצים רק מול פרויקט Supabase אמיתי.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");
// החלק של השיחות עם הזיכרון — כדי לבנות מסד "ישן" בלי seq, למלא בו הודעות, ורק אז להריץ את החלק החדש
const MARKER = "-- שיחות עם זיכרון: סדר ההודעות, ומועד העדכון של שיחה.";
if (!schema.includes(MARKER)) throw new Error("הסימן של חלק השיחות לא נמצא ב-schema.sql");
const [schemaBefore, schemaAfter] = [schema.slice(0, schema.indexOf(MARKER)), schema.slice(schema.indexOf(MARKER))];

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

async function freshDb() {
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
  return db;
}

async function grants(db) {
  await db.exec(`
  grant usage on schema public to authenticated;
  grant select, insert, update, delete on all tables in schema public to authenticated;
  `);
}

function as(db, uid) {
  return async (fn) => {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
    try { return await fn(); } finally { await db.exec("reset role;"); }
  };
}

async function rejects(db, sql, params) {
  try { await db.query(sql, params); return false; } catch { return true; }
}

// --- מסד חדש: הסכמה רצה פעמיים (כמו הרצה חוזרת ב-SQL Editor אחרי עדכון) ---
{
  const db = await freshDb();
  await db.exec(schema);
  await db.exec(schema);
  console.log("ok  - schema.sql ran twice end to end");
  await grants(db);
  const asA = as(db, A), asB = as(db, B);

  const convId = await asA(async () => {
    const c = await db.query("insert into public.conversations(user_id, project_id, title) values ($1, null, 'שיחה חדשה') returning id", [A]);
    const id = c.rows[0].id;
    // שאלה ותשובה באותה פקודה — כמו שהשרת שומר אותן
    await db.query("insert into public.messages(conversation_id, role, content) values ($1,'user','שאלה 1'), ($1,'assistant','תשובה 1')", [id]);
    await db.query("insert into public.messages(conversation_id, role, content) values ($1,'user','שאלה 2'), ($1,'assistant','תשובה 2')", [id]);
    return id;
  });

  await asA(async () => {
    const t = await db.query("select count(distinct created_at)::int n from public.messages where conversation_id=$1 and content in ('שאלה 1','תשובה 1')", [convId]);
    ok(t.rows[0].n === 1, "שאלה ותשובה מאותה פקודה מקבלות created_at זהה — ולכן הסדר לא יכול לבוא מהשעה");
    const r = await db.query("select content from public.messages where conversation_id=$1 order by seq", [convId]);
    ok(r.rows.map((x) => x.content).join("|") === "שאלה 1|תשובה 1|שאלה 2|תשובה 2", "לפי seq: כל שאלה לפני התשובה שלה, והזוגות לפי הסדר");
    const n = await db.query("select count(distinct seq)::int n from public.messages where conversation_id=$1", [convId]);
    ok(n.rows[0].n === 4, "לכל הודעה seq משלה");
    ok(await rejects(db, "insert into public.messages(conversation_id, role, content, seq) values ($1,'user','עקיפה',1)", [convId]),
      "לקוח לא יכול לקבוע seq בעצמו (GENERATED ALWAYS)");
  });

  // הטריגר: הודעה חדשה מעדכנת את updated_at של השיחה
  await asA(async () => {
    await db.query("update public.conversations set updated_at='2000-01-01' where id=$1", [convId]);
    await db.query("insert into public.messages(conversation_id, role, content) values ($1,'user','שאלה 3')", [convId]);
    const u = await db.query("select updated_at from public.conversations where id=$1", [convId]);
    ok(u.rows[0].updated_at.getUTCFullYear() > 2000, "הודעה חדשה מעדכנת את updated_at של השיחה");
  });

  // RLS: משתמש אחר לא רואה ולא כותב לשיחת עמוד הבית של A
  await asB(async () => {
    const c = await db.query("select id from public.conversations where id=$1", [convId]);
    ok(c.rows.length === 0, "B לא רואה את השיחה של A");
    const m = await db.query("select id from public.messages where conversation_id=$1", [convId]);
    ok(m.rows.length === 0, "B לא רואה את ההודעות של A");
    ok(await rejects(db, "insert into public.messages(conversation_id, role, content) values ($1,'user','פריצה')", [convId]),
      "B לא יכול להוסיף הודעה לשיחה של A");
  });
  await asA(async () => {
    const m = await db.query("select count(*)::int n from public.messages where conversation_id=$1", [convId]);
    ok(m.rows[0].n === 5, "השיחה של A נשארה עם חמש ההודעות שלה בלבד");
  });
}

// --- מסד ישן: הודעות שנשמרו לפני שהיה seq, ואז מריצים את החלק החדש ---
{
  const db = await freshDb();
  await db.exec(schemaBefore);
  await db.exec(`
  insert into public.conversations(id, user_id, title) values ('33333333-3333-3333-3333-333333333333', '${A}', 'ישנה');
  -- זוג ראשון באותה שעה בדיוק, והתשובה נכנסה פיזית לפני השאלה: הסדר חייב לבוא מהתפקיד ולא מסדר השורות בדיסק
  insert into public.messages(conversation_id, role, content, created_at) values
   ('33333333-3333-3333-3333-333333333333','assistant','תשובה ישנה 1','2026-01-01 10:00:00+00'),
   ('33333333-3333-3333-3333-333333333333','user','שאלה ישנה 1','2026-01-01 10:00:00+00'),
   ('33333333-3333-3333-3333-333333333333','user','שאלה ישנה 2','2026-01-01 10:05:00+00'),
   ('33333333-3333-3333-3333-333333333333','assistant','תשובה ישנה 2','2026-01-01 10:05:00+00');
  `);
  await db.exec(schemaAfter);
  console.log("ok  - החלק החדש רץ על מסד עם הודעות קיימות");
  const r = await db.query("select content, seq from public.messages order by seq");
  ok(r.rows.map((x) => x.content).join("|") === "שאלה ישנה 1|תשובה ישנה 1|שאלה ישנה 2|תשובה ישנה 2",
    "הודעות קיימות ממוספרות לפי השעה, ובשעה זהה השאלה לפני התשובה");
  await db.exec("insert into public.messages(conversation_id, role, content) values ('33333333-3333-3333-3333-333333333333','user','שאלה חדשה')");
  const last = await db.query("select content, seq from public.messages order by seq desc limit 1");
  ok(last.rows[0].content === "שאלה חדשה" && Number(last.rows[0].seq) === 5, "הודעה חדשה אחרי המילוי ממשיכה את המספור (5), בלי להתנגש");
}
