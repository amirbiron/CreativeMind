/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite — Postgres שקומפל ל-WASM) עם דמויות של הסכמות auth ו-storage
 * של Supabase, ובודק את טבלאות המסמכים: RLS, שמירה עם revision שמושווה תחת נעילה, תמונות מצב, שחזור, תקרות אורך
 * וקיצוץ ל-50 גרסאות. בודק את קריאה חוזרת של המצב אחרי כל כתיבה, ולא את ערך ההחזרה שלה.
 *
 * הרצה: npm run test:db  (או: node tests/db/documents.sql.mjs [נתיב ל-schema.sql])
 *
 * ריצת בקרה שבוצעה כשהבדיקה נכתבה: ארבע מוטציות על הסכמה — בלי השוואת revision, בלי קיצוץ, בלי בדיקת בעלות
 * בהוספת גרסה, ובלי RLS על documents — וכל אחת מהן הפילה בדיוק את הטענות שלה.
 * מה שלא נבדק כאן: PostgREST ו-supabase-js עצמם (הקריאות ל-rpc), שרצים רק מול פרויקט Supabase אמיתי.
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

// משתמש A יוצר פרויקט ומסמך
const docId = await as(A, async () => {
  const p = await db.query("insert into public.projects(user_id,title) values ($1,'פרויקט') returning id", [A]);
  const d = await db.query("insert into public.documents(user_id,project_id,title,content) values ($1,$2,'מסמך','שלום') returning id, revision", [A, p.rows[0].id]);
  ok(d.rows[0].revision === 1, "מסמך חדש מתחיל ב-revision 1");
  return d.rows[0].id;
});

// B לא רואה ולא שומר
await as(B, async () => {
  const r = await db.query("select id from public.documents where id=$1", [docId]);
  ok(r.rows.length === 0, "RLS: משתמש אחר לא רואה את המסמך");
  const s = await db.query("select public.save_document($1, 1, 'גנוב', 'x') as r", [docId]);
  ok(s.rows[0].r === null, "save_document של משתמש אחר מחזיר null");
  let refused = false;
  try { await db.query("insert into public.document_versions(document_id,user_id,title,content,reason) values ($1,$2,'t','c','manual')", [docId, B]); } catch { refused = true; }
  ok(refused, "RLS: משתמש אחר לא מוסיף גרסה למסמך שלא שלו");
});

await as(A, async () => {
  let s = await db.query("select public.save_document($1, 1, 'מסמך', 'שלום עולם') as r", [docId]);
  ok(s.rows[0].r.conflict === false && s.rows[0].r.revision === 2, "שמירה עם revision נכון מקדמת ל-2");
  s = await db.query("select public.save_document($1, 1, 'מסמך', 'עותק ישן') as r", [docId]);
  ok(s.rows[0].r.conflict === true && s.rows[0].r.revision === 2, "שמירה עם revision ישן מחזירה conflict ולא דורסת");
  let c = await db.query("select content from public.documents where id=$1", [docId]);
  ok(c.rows[0].content === "שלום עולם", "התוכן לא נדרס אחרי conflict");

  s = await db.query("select public.save_document($1, 2, 'מסמך', 'אחרי AI', 'manual', 'before_ai') as r", [docId]);
  ok(s.rows[0].r.revision === 3, "שמירה עם תמונות מצב");
  let v = await db.query("select reason, content from public.document_versions where document_id=$1 order by created_at, id", [docId]);
  ok(v.rows.length === 2 && v.rows[0].reason === "before_ai" && v.rows[0].content === "שלום עולם" && v.rows[1].reason === "manual" && v.rows[1].content === "אחרי AI",
    "before_ai שומר את הטקסט הקודם, ו-manual את החדש, בסדר הנכון");

  const verId = v.rows[0].id ?? (await db.query("select id from public.document_versions where document_id=$1 and reason='before_ai'", [docId])).rows[0].id;
  const r = await db.query("select public.restore_document_version($1, $2, 3, 'מסמך', 'טקסט מקומי') as r", [docId, verId]);
  ok(r.rows[0].r.revision === 4 && r.rows[0].r.content === "שלום עולם", "שחזור מחזיר את תוכן הגרסה ומקדם revision");
  v = await db.query("select reason, content from public.document_versions where document_id=$1 order by created_at desc, id desc limit 1", [docId]);
  ok(v.rows[0].reason === "before_restore" && v.rows[0].content === "טקסט מקומי", "לפני השחזור נשמר הטקסט המקומי");

  let refused = false;
  try { await db.query("select public.save_document($1, 4, 'מסמך', repeat('א', 200001)) as r", [docId]); } catch { refused = true; }
  ok(refused, "תוכן מעל 200,000 תווים נדחה (CHECK), לא נחתך");
  refused = false;
  try { await db.query("select public.save_document($1, 4, 'מסמך', 'x', 'invented') as r", [docId]); } catch { refused = true; }
  ok(refused, "סיבת גרסה שלא ברשימה נדחית");

  for (let i = 0; i < 60; i++) {
    await db.query("insert into public.document_versions(document_id,user_id,title,content,reason) values ($1,$2,'t',$3,'manual')", [docId, A, "v" + i]);
  }
  v = await db.query("select count(*)::int n, max(content) filter (where content='v59') last from public.document_versions where document_id=$1", [docId]);
  ok(v.rows[0].n === 50 && v.rows[0].last === "v59", "נשמרות 50 הגרסאות האחרונות, והחדשה ביותר ביניהן");

  refused = false;
  try { await db.query("update public.document_versions set content='שונה' where document_id=$1", [docId]); const u = await db.query("select count(*)::int n from public.document_versions where content='שונה'"); refused = u.rows[0].n === 0; } catch { refused = true; }
  ok(refused, "אין עדכון לגרסה קיימת");
});

// B מנסה לשייך מסמך משלו לפרויקט של A
await as(B, async () => {
  const pa = await db.query("select id from public.projects"); // RLS: B לא רואה פרויקטים של A
  ok(pa.rows.length === 0, "RLS: B לא רואה את הפרויקט של A");
});
const projA = (await db.query("select id from public.projects where user_id=$1", [A])).rows[0].id;
await as(B, async () => {
  let refused = false;
  try { await db.query("insert into public.documents(user_id,project_id,title) values ($1,$2,'x')", [B, projA]); } catch { refused = true; }
  ok(refused, "RLS: אי אפשר לשייך מסמך לפרויקט של משתמש אחר");
});

// גרסה אוטומטית (checkpoint_document): צילום של מה ששמור, רק כשהוא שונה מהגרסה האחרונה, בלי לשנות את revision; ותקרה נפרדת
const cpDoc = await as(A, async () => (await db.query("insert into public.documents(user_id,title,content) values ($1,'אוטומטי','א') returning id", [A])).rows[0].id);
await as(A, async () => {
  const rev = async () => (await db.query("select revision from public.documents where id=$1", [cpDoc])).rows[0].revision;
  const autos = async () => (await db.query("select count(*)::int n from public.document_versions where document_id=$1 and reason='auto'", [cpDoc])).rows[0].n;
  const before = await rev();
  let r = await db.query("select public.checkpoint_document($1) r", [cpDoc]);
  ok(r.rows[0].r.created === true && await autos() === 1, "גרסה אוטומטית ראשונה נוצרת (אין גרסה קודמת)");
  ok(await rev() === before, "גרסה אוטומטית לא משנה את revision — אין התנגשות מדומה בלשונית אחרת");
  r = await db.query("select public.checkpoint_document($1) r", [cpDoc]);
  ok(r.rows[0].r.created === false && await autos() === 1, "בלי שינוי מאז הגרסה האחרונה — לא נוצרת עוד גרסה");
  await db.query("select public.save_document($1,$2,'אוטומטי','ב')", [cpDoc, before]);
  r = await db.query("select public.checkpoint_document($1) r", [cpDoc]);
  const last = await db.query("select content, reason from public.document_versions where document_id=$1 order by created_at desc, id desc limit 1", [cpDoc]);
  ok(r.rows[0].r.created === true && last.rows[0].content === "ב" && last.rows[0].reason === "auto", "אחרי שינוי — גרסה אוטומטית של מה ששמור עכשיו");
  // גרסה ידנית זהה לטקסט הנוכחי: הגרסה האחרונה (מכל סוג) זהה, ולכן אין גרסה אוטומטית
  await db.query("insert into public.document_versions(document_id,user_id,title,content,reason) values ($1,$2,'אוטומטי','ב','manual')", [cpDoc, A]);
  r = await db.query("select public.checkpoint_document($1) r", [cpDoc]);
  ok(r.rows[0].r.created === false, "גרסה ידנית זהה לטקסט — אין גרסה אוטומטית כפולה");
});
await as(B, async () => {
  const r = await db.query("select public.checkpoint_document($1) r", [cpDoc]);
  ok(r.rows[0].r === null, "checkpoint_document של משתמש אחר מחזיר null");
});
{
  // בודקים את ההרשאה על הפונקציה עצמה: בסביבת הבדיקה ל-anon אין usage על public, ולכן קריאה הייתה נכשלת גם בלי ה-revoke
  // (ב-Supabase יש לו) — ובדיקה כזו הייתה עוברת מהסיבה הלא נכונה
  const r = await db.query("select has_function_privilege('anon', 'public.checkpoint_document(uuid)', 'execute') as anon, has_function_privilege('authenticated', 'public.checkpoint_document(uuid)', 'execute') as auth");
  ok(r.rows[0].anon === false && r.rows[0].auth === true, `checkpoint_document: מותרת ל-authenticated בלבד (anon=${r.rows[0].anon}, authenticated=${r.rows[0].auth})`);
}
await as(A, async () => {
  // תקרה נפרדת: 25 אוטומטיות ו-55 אחרות — נשארות 20 ו-50, ואוטומטיות לא דוחקות החוצה גרסאות ידניות
  for (let i = 0; i < 55; i++) await db.query("insert into public.document_versions(document_id,user_id,title,content,reason) values ($1,$2,'t',$3,'manual')", [cpDoc, A, "m" + i]);
  for (let i = 0; i < 25; i++) await db.query("insert into public.document_versions(document_id,user_id,title,content,reason) values ($1,$2,'t',$3,'auto')", [cpDoc, A, "a" + i]);
  const c = await db.query("select count(*) filter (where reason='auto')::int a, count(*) filter (where reason<>'auto')::int m, bool_or(content='m54') last_manual, bool_or(content='a24') last_auto from public.document_versions where document_id=$1", [cpDoc]);
  ok(c.rows[0].a === 20 && c.rows[0].last_auto, `נשמרות 20 הגרסאות האוטומטיות האחרונות (${c.rows[0].a})`);
  ok(c.rows[0].m === 50 && c.rows[0].last_manual, `25 אוטומטיות לא דחקו גרסאות אחרות: נשארו 50 (${c.rows[0].m})`);
});

// מחיקת מסמך מוחקת את הגרסאות שלו
await as(A, async () => {
  await db.query("delete from public.documents where id=$1", [docId]);
  const v = await db.query("select count(*)::int n from public.document_versions where document_id=$1", [docId]);
  ok(v.rows[0].n === 0, "מחיקת מסמך מוחקת את כל הגרסאות שלו");
});
