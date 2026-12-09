/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את הצעות הפעולה של ה-Copilot (שלב 6 במפרט V2): מי יכול
 * ליצור הצעה ולראות אותה, שהלקוח לא מעדכן ולא מוחק שורות ישירות, שאישור נקשר ל-hash של הפרמטרים ולתוקף, שאישור כפול
 * מבצע פעם אחת, שסיום ושחרור דורשים את טוקן הביצוע של ה-claim, שחרור ביצוע שנעצר בלי תוצר, דחייה, קישור להודעה, ומכסת
 * התמונות שנשארה. בודק את המצב בקריאה חוזרת אחרי כל כתיבה.
 *
 * הרשאות: ב-Supabase הרשאות ברירת המחדל על טבלאות ב-public ניתנות כשהטבלה נוצרת, וה-revoke שב-schema.sql בא אחריהן.
 * לכן כאן ברירות המחדל מוגדרות **לפני** שהסכמה רצה — אחרת grant מאוחר היה מבטל את ה-revoke, והבדיקה הייתה עוברת על
 * הרשאה שלא קיימת בפרודקשן (בבדיקות הקודמות, שלא בודקות revoke, ה-grant בא אחרי).
 *
 * הרצה: npm run test:db  (או: node tests/db/proposals.sql.mjs [נתיב ל-schema.sql])
 *
 * מה שלא נבדק כאן: שני אישורים שרצים באמת במקביל — ל-PGlite יש חיבור אחד, ושתי הקריאות ב-Promise.all מתבצעות בזו אחר זו.
 * מה שכן נבדק: הקריאה השנייה רואה את ההצעה כבר ב-executing ולא מבצעת. הנעילה (for update) היא מה שמבטיח את זה גם תחת
 * מקביליות אמיתית, וזו התנהגות של Postgres. גם PostgREST ו-supabase-js לא נבדקים כאן.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const HASH = "a".repeat(64);
const OTHER_HASH = "b".repeat(64);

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
grant usage on schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
`);
// מסד שכבר רץ עליו שלב 6 לפני התיקון: הפונקציות בלי טוקן קיימות. ההרצה של הסכמה צריכה למחוק אותן, אחרת הן נשארות לצד החדשות
// (create or replace עם רשימת פרמטרים אחרת יוצר פונקציה נוספת) — ומשתמש יכול היה לשחרר הצעה בלי טוקן
await db.exec(`
create function public.finish_action_proposal(p_id uuid, p_ok boolean, p_result jsonb, p_error_code text) returns boolean language sql as $$ select true $$;
create function public.release_action_proposal(p_id uuid) returns boolean language sql as $$ select true $$;
`);
await db.exec(schema);
await db.exec(schema);
ok(true, "schema.sql ran twice end to end");

const as = (uid) => async (fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
};
const asA = as(A), asB = as(B);
const fails = async (fn) => { try { await fn(); return false; } catch { return true; } };
const rpc = (sql, params) => db.query(sql, params).then((r) => r.rows[0].r);
const row = (id) => db.query("select status, result, error_code, message_id, decided_at, finished_at from public.action_proposals where id=$1", [id]).then((r) => r.rows[0]);

// פרויקט ושיחה של A בפרויקט, שיחה של A בלי פרויקט, ושיחה של B
const project = (await db.query("insert into public.projects(user_id, title) values ($1, 'בית קפה') returning id", [A])).rows[0].id;
const convA = (await db.query("insert into public.conversations(user_id, project_id) values ($1, $2) returning id", [A, project])).rows[0].id;
const convHome = (await db.query("insert into public.conversations(user_id) values ($1) returning id", [A])).rows[0].id;
const convB = (await db.query("insert into public.conversations(user_id) values ($1) returning id", [B])).rows[0].id;

const insert = (values) => db.query(
  `insert into public.action_proposals(user_id, conversation_id, project_id, tool, args, args_hash, expires_at${values.status ? ", status" : ""})
   values ($1, $2, $3, $4, $5, $6, ${values.expires ?? "now() + interval '1 day'"}${values.status ? ", $7" : ""}) returning id`,
  [values.user, values.conversation, values.project ?? null, values.tool ?? "save_document", JSON.stringify(values.args ?? { title: "כותרת", content: "תוכן" }), values.hash ?? HASH, ...(values.status ? [values.status] : [])],
).then((r) => r.rows[0].id);

// ---------- יצירה ----------
const p1 = await asA(() => insert({ user: A, conversation: convA, project }));
ok(Boolean(p1), "A creates a pending proposal in their own project conversation");
ok((await row(p1)).status === "pending", "read back: the new proposal is pending");
ok(await asA(() => fails(() => insert({ user: A, conversation: convB }))), "A cannot create a proposal in B's conversation");
ok(await asA(() => fails(() => insert({ user: B, conversation: convA, project }))), "A cannot create a proposal on behalf of B");
ok(await asA(() => fails(() => insert({ user: A, conversation: convA }))), "the project must match the conversation's project (null in a project conversation is refused)");
ok(await asA(() => fails(() => insert({ user: A, conversation: convHome, project }))), "a project on a home conversation is refused");
ok(await asA(() => fails(() => insert({ user: A, conversation: convA, project, status: "done" }))), "a proposal cannot be created already done");
ok(await asA(() => fails(() => insert({ user: A, conversation: convA, project, expires: "now() + interval '30 days'" }))), "expiry more than 7 days ahead is refused");
ok(await asA(() => fails(() => insert({ user: A, conversation: convA, project, hash: "not-a-hash" }))), "args_hash must be a sha256 hex string");
ok(await asA(() => fails(() => insert({ user: A, conversation: convA, project, tool: "run_sql" }))), "an unknown tool is refused");
ok(await asA(() => fails(() => db.query(
  "insert into public.action_proposals(user_id, conversation_id, project_id, tool, args, args_hash, expires_at, exec_token_hash) values ($1, $2, $3, 'save_document', $4, $5, now() + interval '1 day', '\\x00')",
  [A, convA, project, JSON.stringify({ title: "כותרת", content: "תוכן" }), HASH]))), "a proposal cannot be created with an execution token hash");
for (const sig of ["finish_action_proposal(uuid, boolean, jsonb, text)", "release_action_proposal(uuid)"]) {
  ok((await db.query("select to_regprocedure($1) as r", [`public.${sig}`])).rows[0].r === null, `the old signature without a token is gone: ${sig}`);
}

// ---------- הלקוח לא מעדכן ולא מוחק ישירות ----------
ok(await asA(() => fails(() => db.query("update public.action_proposals set status='done' where id=$1", [p1]))), "A cannot update a proposal directly");
ok(await asA(() => fails(() => db.query("delete from public.action_proposals where id=$1", [p1]))), "A cannot delete a proposal directly");
ok((await row(p1)).status === "pending", "read back: still pending after the refused writes");

// ---------- בידוד ----------
ok((await asB(() => db.query("select id from public.action_proposals"))).rows.length === 0, "B sees none of A's proposals");
ok(await asB(() => rpc("select public.claim_action_proposal($1, $2) as r", [p1, HASH])) === null, "B's claim of A's proposal returns null");
ok(await asB(() => rpc("select public.reject_action_proposal($1) as r", [p1])) === null, "B's reject of A's proposal returns null");
ok((await row(p1)).status === "pending", "read back: B's attempts changed nothing");

// ---------- אישור: hash, אישור כפול, סיום ----------
{
  const mismatch = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p1, OTHER_HASH]));
  ok(mismatch.claimed === false && mismatch.mismatch === true, "a claim with different parameters (hash) is refused");
  ok((await row(p1)).status === "pending", "read back: a mismatched claim leaves the proposal pending");

  const [first, second] = await asA(() => Promise.all([
    rpc("select public.claim_action_proposal($1, $2) as r", [p1, HASH]),
    rpc("select public.claim_action_proposal($1, $2) as r", [p1, HASH]),
  ]));
  const claimed = [first, second].filter((r) => r.claimed === true);
  ok(claimed.length === 1, "two approvals of the same proposal: exactly one claim succeeds");
  ok(claimed[0].tool === "save_document" && claimed[0].args.title === "כותרת" && claimed[0].project_id === project && claimed[0].conversation_id === convA,
    "the successful claim returns the tool, the exact arguments, the project and the conversation");
  const token = claimed[0].exec_token;
  ok(typeof token === "string" && /^[0-9a-f-]{36}$/.test(token), "the successful claim returns an execution token");
  ok([first, second].filter((r) => "exec_token" in r).length === 1, "only the successful claim gets a token");
  const stored = (await asA(() => db.query("select exec_token_hash from public.action_proposals where id=$1", [p1]))).rows[0].exec_token_hash;
  ok(stored && Buffer.from(stored).toString("utf8") !== token && Buffer.from(stored).length === 32, "the row keeps only the sha256 of the token, not the token itself");
  ok([first, second].some((r) => r.claimed === false && r.status === "executing"), "the second approval sees it executing and does nothing");
  const r1 = await row(p1);
  ok(r1.status === "executing" && r1.decided_at !== null, "read back: executing, with a decision time");

  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, true, $3, null) as r", [p1, "00000000-0000-4000-8000-000000000000", JSON.stringify({ documentId: "evil" })])) === false, "finishing with a wrong token is refused");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, null, true, $2, null) as r", [p1, JSON.stringify({ documentId: "evil" })])) === false, "finishing without a token is refused");
  ok((await row(p1)).status === "executing", "read back: still executing after the refused finishes");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, true, $3, null) as r", [p1, token, JSON.stringify({ documentId: "d1" })])) === true, "finishing an executing proposal with its token succeeds");
  const r2 = await row(p1);
  ok(r2.status === "done" && r2.result.documentId === "d1" && r2.finished_at !== null, "read back: done, with the result");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, false, null, 'x') as r", [p1, token])) === false, "finishing again (same token) is refused");
  ok((await row(p1)).status === "done", "read back: still done");
  const again = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p1, HASH]));
  ok(again.claimed === false && again.status === "done", "approving a done proposal does nothing");
  ok(await asB(() => rpc("select public.finish_action_proposal($1, $2, true, null, null) as r", [p1, token])) === false, "B cannot finish A's proposal, even with the token");
}

// ---------- כשל בביצוע ----------
{
  const p = await asA(() => insert({ user: A, conversation: convHome, tool: "generate_image" }));
  const { exec_token: token } = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p, HASH]));
  // הצעה של A בביצוע: B לא יכול לסיים אותה, ושום דבר לא משתנה
  ok(await asB(() => rpc("select public.finish_action_proposal($1, $2, true, $3, null) as r", [p, token, JSON.stringify({ assetId: "x" })])) === false, "B cannot finish A's executing proposal");
  ok((await row(p)).status === "executing", "read back: still executing after B's attempt");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, false, null, 'quota') as r", [p, token])) === true, "finishing with failure succeeds");
  const r = await row(p);
  ok(r.status === "failed" && r.error_code === "quota" && r.result === null, "read back: failed, with the error code");
}

// ---------- שחרור: ביצוע שנעצר בלי תוצר חוזר ל-pending ----------
{
  const p = await asA(() => insert({ user: A, conversation: convHome, tool: "generate_image" }));
  ok(await asA(() => rpc("select public.release_action_proposal($1, $2) as r", [p, "00000000-0000-4000-8000-000000000000"])) === false, "releasing a pending proposal (not executing) is refused");
  const { exec_token: token } = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p, HASH]));
  ok(await asB(() => rpc("select public.release_action_proposal($1, $2) as r", [p, token])) === false, "B cannot release A's executing proposal, even with the token");
  // ההתקפה שהטוקן חוסם: הבעלים קורא ל-release ישירות (בלי הטוקן של השרת) בזמן שהשרת מבצע, כדי לאשר שוב ולקבל ביצוע כפול
  ok(await asA(() => rpc("select public.release_action_proposal($1, $2) as r", [p, "00000000-0000-4000-8000-000000000000"])) === false, "the owner cannot release an executing proposal without its token");
  ok(await asA(() => rpc("select public.release_action_proposal($1, null) as r", [p])) === false, "the owner cannot release with a null token");
  ok((await row(p)).status === "executing", "read back: still executing after the refused releases");
  ok(await asA(() => rpc("select public.release_action_proposal($1, $2) as r", [p, token])) === true, "releasing an executing proposal with its token succeeds");
  const r = await row(p);
  ok(r.status === "pending" && r.decided_at === null && r.result === null, "read back: pending again, with no decision time and no result");
  const claim = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p, HASH]));
  ok(claim.claimed === true && claim.exec_token !== token, "a released proposal can be approved again, with a new token");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, true, null, null) as r", [p, token])) === false, "the token of the earlier execution no longer works");
  ok(await asA(() => rpc("select public.finish_action_proposal($1, $2, true, null, null) as r", [p, claim.exec_token])) === true, "the new token finishes it");
  ok(await asA(() => rpc("select public.release_action_proposal($1, $2) as r", [p, claim.exec_token])) === false, "a done proposal cannot be released");
  ok((await row(p)).status === "done", "read back: still done");
}

// ---------- דחייה ----------
{
  const p = await asA(() => insert({ user: A, conversation: convHome }));
  ok(await asA(() => rpc("select public.reject_action_proposal($1) as r", [p])) === "rejected", "rejecting a pending proposal returns rejected");
  ok((await row(p)).status === "rejected", "read back: rejected");
  const claim = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p, HASH]));
  ok(claim.claimed === false && claim.status === "rejected", "a rejected proposal cannot be approved");
  ok(await asA(() => rpc("select public.reject_action_proposal($1) as r", [p1])) === "done", "rejecting a done proposal returns its status and changes nothing");
}

// ---------- תוקף ----------
{
  const p = await asA(() => insert({ user: A, conversation: convHome }));
  await db.query("update public.action_proposals set expires_at = now() - interval '1 minute' where id=$1", [p]);
  const claim = await asA(() => rpc("select public.claim_action_proposal($1, $2) as r", [p, HASH]));
  ok(claim.claimed === false && claim.status === "expired", "an expired proposal cannot be approved");
  ok((await row(p)).status === "expired", "read back: marked expired");
}

// ---------- קישור להודעה ----------
{
  const p = await asA(() => insert({ user: A, conversation: convA, project }));
  const msg = (await db.query("insert into public.messages(conversation_id, role, content) values ($1, 'assistant', 'תשובה') returning id", [convA])).rows[0].id;
  const userMsg = (await db.query("insert into public.messages(conversation_id, role, content) values ($1, 'user', 'שאלה') returning id", [convA])).rows[0].id;
  const otherMsg = (await db.query("insert into public.messages(conversation_id, role, content) values ($1, 'assistant', 'אחר') returning id", [convHome])).rows[0].id;
  ok(await asB(() => rpc("select public.attach_action_proposals($1, $2) as r", [[p], msg])) === 0, "B cannot attach A's proposal");
  ok(await asA(() => rpc("select public.attach_action_proposals($1, $2) as r", [[p], otherMsg])) === 0, "a message from another conversation is refused");
  ok(await asA(() => rpc("select public.attach_action_proposals($1, $2) as r", [[p], userMsg])) === 0, "a user message is refused");
  ok((await row(p)).message_id === null, "read back: not attached after the refusals");
  ok(await asA(() => rpc("select public.attach_action_proposals($1, $2) as r", [[p], msg])) === 1, "attaching to the assistant message of the same conversation succeeds");
  ok((await row(p)).message_id === msg, "read back: attached to the message");
  ok(await asA(() => rpc("select public.attach_action_proposals($1, $2) as r", [[p], msg])) === 0, "an attached proposal is not attached again");

  // הצעת המשך נוצרת כבר מקושרת (שלב 7: run_workflow מאישור של propose_plan) — באותם תנאים של הקישור
  const insertLinked = (message) => db.query(
    "insert into public.action_proposals(user_id, conversation_id, project_id, tool, args, args_hash, expires_at, message_id) values ($1, $2, $3, 'save_document', $4, $5, now() + interval '1 day', $6) returning id",
    [A, convA, project, JSON.stringify({ title: "כותרת", content: "תוכן" }), HASH, message]).then((r) => r.rows[0].id);
  ok(await asA(() => fails(() => insertLinked(otherMsg))), "creating a proposal linked to a message from another conversation is refused");
  ok(await asA(() => fails(() => insertLinked(userMsg))), "creating a proposal linked to a user message is refused");
  const bMsg = (await db.query("insert into public.messages(conversation_id, role, content) values ($1, 'assistant', 'של B') returning id", [convB])).rows[0].id;
  ok(await asA(() => fails(() => insertLinked(bMsg))), "creating a proposal linked to B's message is refused");
  const linked = await asA(() => insertLinked(msg));
  ok((await row(linked)).message_id === msg, "read back: a proposal created linked to the assistant message of the same conversation");
}

// ---------- מכסת התמונות ----------
{
  let q = await asA(() => rpc("select public.image_quota_remaining() as r"));
  ok(q.remaining === 5 && q.busy === false, "no images today: 5 remaining, not busy");
  await db.query("insert into public.image_quota_events(user_id, created_at) values ($1, now() - interval '2 hours'), ($1, now() - interval '1 minute')", [A]);
  q = await asA(() => rpc("select public.image_quota_remaining() as r"));
  ok(q.remaining === 3 && q.busy === true, "two images today, one a minute ago: 3 remaining, busy");
  ok((await asB(() => rpc("select public.image_quota_remaining() as r"))).remaining === 5, "B's quota is separate");
  ok(await asA(() => fails(() => db.query("select count(*) from public.image_quota_events"))), "the quota table itself stays closed to the client");
}

// ---------- מחיקת שיחה ----------
{
  await db.query("delete from public.conversations where id=$1", [convHome]);
  const left = (await db.query("select count(*)::int as n from public.action_proposals where conversation_id=$1", [convHome])).rows[0].n;
  ok(left === 0, "deleting a conversation deletes its proposals");
}
