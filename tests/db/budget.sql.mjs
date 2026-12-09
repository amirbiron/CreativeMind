/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את התקציב היומי לפי עלות (שלב 7): שמירה בצד, סגירה לפי העלות
 * בפועל, התקרה של המשתמש ($1) והתקרה הכללית ($10), חלון 24 השעות, ומה שמשתמש יכול לעשות מהדפדפן — לא לקרוא את הטבלה, לא
 * לכתוב אליה ישירות, לא לסגור שורה של מישהו אחר, ולא להעביר הערכה שלילית. כל טענה נבדקת בקריאה חוזרת של המצב.
 *
 * הרצה: npm run test:db  (או: node tests/db/budget.sql.mjs [נתיב ל-schema.sql])
 *
 * מה שלא נבדק כאן: שתי שמירות שרצות באמת במקביל — ל-PGlite יש חיבור אחד. זה נבדק ב-tests/db/budget-concurrency.mjs מול
 * Postgres אמיתי (PG_TEST_URL).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";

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
insert into auth.users(id, email) values ('${A}','a@x'), ('${B}','b@x'), ('${C}','c@x');
`);
await db.exec(schema);
await db.exec(schema);
ok(true, "schema.sql ran twice end to end");
// כמו ב-Supabase: הרשאות ברירת מחדל על טבלאות public למשתמש מחובר. ההגנה על הטבלה היא RLS בלי מדיניות
await db.exec("grant usage on schema public to authenticated; grant select, insert, update, delete on all tables in schema public to authenticated;");

const as = (uid) => async (fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
};
const asA = as(A), asB = as(B);
const reserve = (kind, est) => db.query("select public.reserve_ai_budget($1, $2) as r", [kind, est]).then((r) => r.rows[0].r);
const settle = (id, actual) => db.query("select public.settle_ai_budget($1, $2) as r", [id, actual]).then((r) => r.rows[0].r);
const status = () => db.query("select public.ai_budget_status() as r").then((r) => r.rows[0].r);
// קריאה כבעלים של המסד (לא כמשתמש) — מה שבאמת שמור
const row = (id) => db.query("select user_id, kind, reserved_micros, actual_micros, settled_at from public.ai_cost_events where id=$1", [id]).then((r) => r.rows[0]);
const count = (uid) => db.query("select count(*)::int as n from public.ai_cost_events where user_id=$1", [uid]).then((r) => r.rows[0].n);
const fails = async (fn) => { try { await fn(); return false; } catch { return true; } };

// שמירה בצד: שורה פתוחה עם ההערכה, ובלי עלות בפועל
const first = await asA(() => reserve("chat", 25000));
{
  const r = await row(first.id);
  ok(first.ok === true && typeof first.id === "string", "reserve returns ok with a reservation id");
  ok(r.user_id === A && r.kind === "chat" && Number(r.reserved_micros) === 25000 && r.actual_micros === null, "read back: an open row for the caller with the estimate");
}

// סגירה: העלות בפועל נשמרת, ופעם אחת בלבד
{
  const s = await asA(() => settle(first.id, 4800));
  const r = await row(first.id);
  ok(s === true && Number(r.actual_micros) === 4800 && r.settled_at !== null, "settle stores the actual cost");
  const again = await asA(() => settle(first.id, 1));
  ok(again === false && Number((await row(first.id)).actual_micros) === 4800, "settling twice is refused, and the first actual cost stays");
}

// משתמש אחר לא סוגר שורה שלא שלו
{
  const mine = await asA(() => reserve("document", 10000));
  const s = await asB(() => settle(mine.id, 0));
  ok(s === false && (await row(mine.id)).actual_micros === null, "another user cannot settle the caller's row");
  await asA(() => settle(mine.id, 3000));
}

// הסטטוס: מה שנסגר — לפי העלות בפועל (4,800 + 3,000), לא לפי ההערכה
{
  const s = await asA(() => status());
  ok(s.spent_micros === 7800 && s.limit_micros === 1000000, `status counts the actual cost of settled rows (${JSON.stringify(s)})`);
}

// התקרה של המשתמש: שורה פתוחה גדולה מקרבת אותו לתקרה; הערכה שתעבור אותה — סירוב, ושום שורה לא נוספת
{
  await db.query("insert into public.ai_cost_events(user_id, kind, reserved_micros) values ($1, 'storyboard', 980000)", [A]);
  const before = await count(A);
  const r = await asA(() => reserve("chat", 25000));
  ok(r.ok === false && r.reason === "user", "a reservation that would pass the user's daily budget is refused with reason 'user'");
  ok((await count(A)) === before, "read back: the refused reservation added no row");
  const small = await asA(() => reserve("document", 10000));
  ok(small.ok === true, "a smaller estimate that still fits is accepted");
}

// חלון של 24 שעות: שורה ישנה יותר לא נספרת
{
  await db.query("update public.ai_cost_events set created_at = now() - interval '25 hours' where user_id=$1", [A]);
  const r = await asA(() => reserve("storyboard", 70000));
  ok(r.ok === true, "rows older than 24 hours no longer count against the budget");
}

// התקרה הכללית: כשכל המשתמשים יחד קרובים ל-$10, גם משתמש שלא הוציא כלום מסורב — עם הסיבה 'global'
{
  await db.query("insert into public.ai_cost_events(user_id, kind, reserved_micros, actual_micros) select $1, 'image', 1000000, 1000000 from generate_series(1, 10)", [C]);
  const r = await asB(() => reserve("chat", 25000));
  ok(r.ok === false && r.reason === "global", "when everyone together reached the global cap, a new reservation is refused with reason 'global'");
  ok((await count(B)) === 0, "read back: no row was added for the refused user");
  await db.query("delete from public.ai_cost_events where user_id=$1", [C]);
}

// קלט לא תקין מהדפדפן: הערכה שלילית, אפס, מעל התקרה, וסוג לא מוכר — נזרקים, ושום שורה לא נוספת
{
  const before = await count(B);
  ok(await asB(() => fails(() => reserve("chat", -500000))), "a negative estimate is rejected (it would lower the sum)");
  ok(await asB(() => fails(() => reserve("chat", 0))), "a zero estimate is rejected");
  ok(await asB(() => fails(() => reserve("chat", 1000001))), "an estimate above the cap is rejected");
  ok(await asB(() => fails(() => reserve("anything", 25000))), "an unknown kind is rejected");
  ok((await count(B)) === before, "read back: none of the invalid reservations added a row");
}

// סגירה לא תקינה: סכום שלילי או ענק — מסורב, והשורה נשארת פתוחה
{
  const r = await asB(() => reserve("chat", 25000));
  ok(await asB(() => settle(r.id, -1)) === false && await asB(() => settle(r.id, 10000001)) === false && (await row(r.id)).actual_micros === null,
    "settling with a negative or huge amount is refused, and the row stays open");
}

// הטבלה עצמה סגורה ללקוח: לא קוראים, לא כותבים, לא מעדכנים
{
  const visible = await asA(() => db.query("select count(*)::int as n from public.ai_cost_events").then((r) => r.rows[0].n));
  ok(visible === 0, "the client sees no rows in the table");
  ok(await asA(() => fails(() => db.query("insert into public.ai_cost_events(user_id, kind, reserved_micros) values ($1, 'chat', 1000)", [A]))), "the client cannot insert rows directly");
  const changed = await asA(() => db.query("update public.ai_cost_events set actual_micros = 0 where user_id = $1", [A]).then((r) => r.affectedRows ?? 0));
  const open = await db.query("select count(*)::int as n from public.ai_cost_events where user_id=$1 and actual_micros = 0", [A]).then((r) => r.rows[0].n);
  ok(changed === 0 && open === 0, "the client cannot zero its own costs with a direct update");
}

// בלי משתמש מחובר: שמירה נזרקת, וסטטוס ריק. ‏set_config עם false נשאר בסשן גם אחרי reset role, ולכן מנקים את המזהה במפורש
await db.exec("set role authenticated; select set_config('request.jwt.claim.sub', '', false);");
ok(await fails(() => reserve("chat", 25000)), "without a signed-in user, reserve is rejected");
ok((await status()) === null, "without a signed-in user, status is empty");
await db.exec("reset role;");
