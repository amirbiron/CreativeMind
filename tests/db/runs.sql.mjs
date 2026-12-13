/*
 * מריץ את supabase/schema.sql על Postgres אמיתי (PGlite) ובודק את הריצות של תבניות הזרימה (שלב 7): יצירה מהצעה שאושרה, תפיסת
 * השלב הבא לפי התלויות, עצירה לבחירה, תוצר שנוצר באותה טרנזקציה של סיום השלב, ביקורת שעוברת ומדלגת על סבב התיקון, סבב תיקון
 * שמעדכן את אותה מצגת, lease שפג (שלב של מודל חוזר לתור; שלב שיצא לספק — "תוצאה לא ידועה"), ניסיון חוזר בלחיצה, עצירה, ובעלות.
 * כל טענה נבדקת בקריאה חוזרת של המצב, ולא לפי ערך ההחזרה.
 *
 * הרצה: npm run test:db  (או: node tests/db/runs.sql.mjs [נתיב ל-schema.sql])
 * שתי תפיסות שרצות באמת במקביל — tests/db/runs-concurrency.mjs, מול Postgres אמיתי.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const schemaPath = process.argv[2] || fileURLToPath(new URL("../../supabase/schema.sql", import.meta.url));
const schema = readFileSync(schemaPath, "utf8").replace(/create extension if not exists pgcrypto;/, "");

const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const LEASE = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_LEASE = "aaaaaaaa-0000-4000-8000-000000000002";
const TOKEN = "exec-token-for-test";
// bytea כמו ש-claim_action_proposal שומר (sha256 של הטוקן); ‏PGlite מקבל bytea כ-Uint8Array (Buffer)
const sha = (s) => createHash("sha256").update(s, "utf8").digest();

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
await db.exec("grant usage on schema public to authenticated; grant select, insert, update, delete on all tables in schema public to authenticated;");

const as = (uid) => async (fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const asA = as(A), asB = as(B);
const one = (sql, params = []) => db.query(sql, params).then((r) => r.rows[0]);
const fails = async (fn) => { try { await fn(); return false; } catch { return true; } };

const project = (await one("insert into public.projects(user_id, title) values ($1, 'בית קפה') returning id", [A])).id;
const conv = (await one("insert into public.conversations(user_id, project_id) values ($1, $2) returning id", [A, project])).id;
/** הצעת run_workflow שהמשתמש כבר אישר (executing, עם ה-hash של טוקן הביצוע) — מה ש-claim_action_proposal משאיר */
const proposal = async () => (await one(`insert into public.action_proposals(user_id, conversation_id, project_id, tool, args, args_hash, status, expires_at, exec_token_hash)
  values ($1, $2, $3, 'run_workflow', '{"template":"launch"}', $4, 'executing', now() + interval '1 day', $5) returning id`,
  [A, conv, project, "a".repeat(64), sha(TOKEN)])).id;

/** השלבים של תבנית ההשקה, בצורה ש-lib/runs שולחת */
const LAUNCH_STEPS = [
  { seq: 1, key: "names", kind: "names", depends_on: [], requires_approval: true, input: { task: "שמות" } },
  { seq: 2, key: "deck", kind: "presentation", depends_on: ["names"], input: { count: 3 } },
  { seq: 3, key: "image_1", kind: "image", depends_on: ["deck"], input: { description: "קפה" } },
  { seq: 4, key: "review", kind: "review", depends_on: ["image_1"], input: {} },
  { seq: 5, key: "fix", kind: "fix", depends_on: ["review"], condition: "review_revise", input: {} },
  { seq: 6, key: "review_2", kind: "review", depends_on: ["fix"], condition: "review_revise", input: {} },
];
const create = (prop, token = TOKEN, steps = LAUNCH_STEPS) =>
  one("select public.create_workflow_run($1, $2, 'launch', '{\"template\":\"launch\"}', $3, 150000, '[\"director@1\"]') as id", [prop, token, JSON.stringify(steps)]).then((r) => r.id);
/** ריצה חדשה של המשתמש A: ההצעה נוצרת כבעלים של המסד (מדיניות ההכנסה של action_proposals אוסרת על משתמש להכניס hash של טוקן) */
const createRun = async (steps) => { const pp = await proposal(); return asA(() => create(pp, TOKEN, steps)); };
const claim = (run, lease = LEASE) => one("select public.claim_workflow_step($1, $2) as r", [run, lease]).then((r) => r.r);
const finish = (step, args) => one("select public.finish_workflow_step($1, $2, $3, $4, $5, $6, $7" + (args.skip ? ", $8" : "") + ") as r",
  [step, args.lease ?? LEASE, args.ok ?? true, JSON.stringify(args.output ?? {}), args.error ?? null, args.cost ?? 1000, args.artifact ? JSON.stringify(args.artifact) : null, ...(args.skip ? [args.skip] : [])]).then((r) => r.r);
const stepRow = (run, key) => one("select * from public.workflow_steps where run_id=$1 and key=$2", [run, key]);
const runRow = (run) => one("select * from public.workflow_runs where id=$1", [run]);

// יצירה: טוקן לא נכון — נזרק; טוקן נכון — ריצה עם כל השלבים
const p1 = await proposal();
ok(await asA(() => fails(() => create(p1, "wrong-token"))), "creating a run with a wrong execution token is rejected");
ok(await asB(() => fails(() => create(p1))), "another user cannot create a run from the caller's proposal");
const run = await asA(() => create(p1));
{
  const r = await runRow(run);
  const steps = await db.query("select key, kind, depends_on, condition, requires_approval, status from public.workflow_steps where run_id=$1 order by seq", [run]).then((x) => x.rows);
  ok(r.user_id === A && r.project_id === project && r.conversation_id === conv && r.status === "queued" && Number(r.estimate_micros) === 150000,
    "read back: the run belongs to the caller and the proposal's project, queued, with the estimate");
  ok(steps.length === 6 && steps.every((s) => s.status === "queued") && steps[1].depends_on[0] === "names" && steps[4].condition === "review_revise" && steps[0].requires_approval === true,
    "read back: all six steps, queued, with dependencies, the review condition and the approval point");
  ok((await asA(() => create(p1))) === run && (await one("select count(*)::int as n from public.workflow_runs")).n === 1, "creating again from the same proposal returns the same run, without a second one");
}

// בעלות: משתמש אחר לא רואה את הריצה ולא תופס בה שלב
ok((await asB(() => db.query("select count(*)::int as n from public.workflow_runs").then((x) => x.rows[0].n))) === 0, "another user does not see the run");
ok((await asB(() => claim(run))) === null, "another user cannot claim a step in the caller's run");

// תפיסה: השלב הראשון (בלי תלויות); תפיסה נוספת בזמן שהוא רץ — busy
const c1 = await asA(() => claim(run));
{
  const s = await stepRow(run, "names");
  ok(c1.status === "claimed" && c1.step.key === "names" && c1.step.attempt === 1, "claim returns the first step whose dependencies are met");
  ok(s.status === "running" && s.lease_owner === LEASE && s.attempt === 1 && (await runRow(run)).status === "running", "read back: the step is running with the lease, and the run is running");
  ok((await asA(() => claim(run, OTHER_LEASE))).status === "busy", "a second claim while a step runs returns busy");
}

// סיום עם lease של מישהו אחר — לא מעדכן
ok((await asA(() => finish(c1.step.id, { lease: OTHER_LEASE }))) === false && (await stepRow(run, "names")).status === "running", "finishing with someone else's lease does not update the step");

// שמות: סיום עם מסמך — השלב והריצה עוצרים לבחירה, והמסמך נוצר בפרויקט באותה פעולה
{
  const done = await asA(() => finish(c1.step.id, { output: { names: [{ name: "פינה" }] }, artifact: { type: "document", title: "שמות לבית הקפה", content: "1. פינה" } }));
  const s = await stepRow(run, "names");
  const doc = await one("select user_id, project_id, title, content from public.documents where id=$1", [s.artifact_id]);
  ok(done === true && s.status === "awaiting_approval" && s.artifact_type === "document" && (await runRow(run)).status === "awaiting_approval",
    "a step that needs approval waits after it succeeds, and so does the run");
  ok(doc && doc.user_id === A && doc.project_id === project && doc.title === "שמות לבית הקפה", "read back: the document was created in the run's project, in the same transaction");
  ok((await asA(() => claim(run))).status === "awaiting_approval", "claim while waiting for approval returns awaiting_approval and runs nothing");
}

// אישור: השם שנבחר נשמר, והריצה ממשיכה לשלב הבא
{
  ok((await asB(() => one("select public.approve_workflow_step($1, $2) as r", [c1.step.id, '{"name":"זר"}']).then((r) => r.r))) === false, "another user cannot approve the step");
  const approved = await asA(() => one("select public.approve_workflow_step($1, $2) as r", [c1.step.id, '{"name":"פינה"}']).then((r) => r.r));
  const s = await stepRow(run, "names");
  ok(approved === true && s.status === "succeeded" && s.approval.name === "פינה" && (await runRow(run)).status === "running", "approval stores the choice, the step succeeds and the run goes on");
}

// מצגת: תוצר חדש בפרויקט
const c2 = await asA(() => claim(run));
let deckId;
{
  ok(c2.status === "claimed" && c2.step.key === "deck", "the next claim takes the deck, whose dependency is now met");
  await asA(() => finish(c2.step.id, { artifact: { type: "presentation", title: "פינה", slides: [{ title: "א", bullets: [], notes: "" }] } }));
  const s = await stepRow(run, "deck");
  deckId = s.artifact_id;
  const deck = await one("select user_id, project_id, title, jsonb_array_length(slides) as n from public.presentations where id=$1", [deckId]);
  ok(s.status === "succeeded" && deck.user_id === A && deck.project_id === project && deck.n === 1, "read back: the presentation was created in the project and the step succeeded");
}

// תמונה: dispatched לפני הספק; lease שפג במצב הזה — "תוצאה לא ידועה", הריצה נכשלת, ואין ניסיון חוזר אוטומטי
const c3 = await asA(() => claim(run));
{
  const dispatched = await asA(() => one("select public.mark_workflow_step_dispatched($1, $2) as r", [c3.step.id, LEASE]).then((r) => r.r));
  ok(dispatched === true && (await stepRow(run, "image_1")).status === "dispatched", "the image step moves to dispatched before calling the provider");
  await db.query("update public.workflow_steps set lease_until = now() - interval '1 second' where id=$1", [c3.step.id]);
  const after = await asA(() => claim(run));
  const s = await stepRow(run, "image_1");
  ok(after.status === "failed" && s.status === "outcome_unknown" && s.error_code === "outcome_unknown" && (await runRow(run)).status === "failed",
    "an expired lease on a dispatched step marks it outcome_unknown and fails the run — no automatic retry");
}

// ניסיון חוזר בלחיצה: השלב חוזר לתור והריצה ל-running; תמונה של משתמש אחר נדחית; תמונה של הקורא נרשמת
{
  ok((await asA(() => one("select public.retry_workflow_step($1) as r", [c3.step.id]).then((r) => r.r))) === true, "retry puts the failed step back in the queue");
  const again = await asA(() => claim(run));
  ok(again.status === "claimed" && again.step.key === "image_1" && again.step.attempt === 1 && (await runRow(run)).error_code === null, "after retry the same step is claimed again, and the run's error is cleared");
  const bAsset = (await one("insert into public.assets(user_id, asset_type, storage_path, file_name, mime_type) values ($1, 'image', 'b/x.png', 'x.png', 'image/png') returning id", [B])).id;
  const aAsset = (await one("insert into public.assets(user_id, project_id, asset_type, storage_path, file_name, mime_type) values ($1, $2, 'image', 'a/x.png', 'x.png', 'image/png') returning id", [A, project])).id;
  ok(await asA(() => fails(() => finish(again.step.id, { artifact: { type: "asset", id: bAsset } }))), "recording another user's image as the step's output is rejected");
  ok((await stepRow(run, "image_1")).status === "running", "read back: after the rejected finish the step is still running (nothing half-written)");
  await asA(() => finish(again.step.id, { artifact: { type: "asset", id: aAsset } }));
  ok((await stepRow(run, "image_1")).artifact_id === aAsset, "the caller's image is recorded as the step's output");
}

// ביקורת שעברה: סבב התיקון (fix, review_2) מדולג, והריצה מסתיימת
{
  const c4 = await asA(() => claim(run));
  await asA(() => finish(c4.step.id, { output: { verdict: "pass", issues: [] } }));
  const fix = await stepRow(run, "fix");
  const r2 = await stepRow(run, "review_2");
  const r = await runRow(run);
  ok(fix.status === "skipped" && r2.status === "skipped", "a passing review skips the fix round");
  ok(r.status === "succeeded" && r.finished_at !== null, "read back: with every step done, the run succeeded");
  ok((await asA(() => claim(run))).status === "succeeded", "claim on a finished run returns succeeded and runs nothing");
}

// ריצה שנייה: ביקורת שמבקשת תיקון — סבב התיקון רץ ומעדכן את אותה מצגת, בלי ליצור חדשה
const p2 = await proposal();
const run2 = await asA(() => create(p2));
{
  const deckSteps = [
    { seq: 1, key: "deck", kind: "presentation", depends_on: [], input: {} },
    { seq: 2, key: "review", kind: "review", depends_on: ["deck"], input: {} },
    { seq: 3, key: "fix", kind: "fix", depends_on: ["review"], condition: "review_revise", input: {} },
    { seq: 4, key: "review_2", kind: "review", depends_on: ["fix"], condition: "review_revise", input: {} },
  ];
  const run3 = await createRun(deckSteps);
  const d = await asA(() => claim(run3));
  // D3: מה שנשלח למודל כהקשר נשמר עם המצגת כשהיא נוצרת
  const manifest = { v: 1, entries: [{ kind: "brief", id: project, revision: 2, contentHash: "c".repeat(64), parts: ["goal"] }] };
  // outline — השדות של המצגת כולה (Presentation Studio V2): נשמרים בעמודה שלהם
  const outline1 = { governing_thought: "מחשבה 1", arc: "narrative", live: true, assumptions: [] };
  await asA(() => finish(d.step.id, { artifact: { type: "presentation", title: "גרסה 1", slides: [], outline: outline1, source_manifest: manifest } }));
  const created = (await stepRow(run3, "deck")).artifact_id;
  // jsonb שומר מפתחות בסדר משלו — משווים בלי תלות בסדר
  const sameJson = (a, b) => { const c = (v) => (Array.isArray(v) ? v.map(c) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, c(v[k])])) : v); return JSON.stringify(c(a)) === JSON.stringify(c(b)); };
  ok(sameJson((await one("select source_manifest from public.presentations where id=$1", [created])).source_manifest, manifest),
    "D3 read back: the run saved the context manifest with the new presentation");
  ok(sameJson((await one("select outline from public.presentations where id=$1", [created])).outline, outline1), "read back: the run saved the outline with the new presentation");
  const before = (await one("select count(*)::int as n from public.presentations")).n;
  const rv = await asA(() => claim(run3));
  await asA(() => finish(rv.step.id, { output: { verdict: "revise", issues: [{ severity: "major" }] } }));
  const fx = await asA(() => claim(run3));
  ok(fx.status === "claimed" && fx.step.key === "fix", "a review that asks for changes lets the fix step run");
  const byB = await asB(() => finish(fx.step.id, { artifact: { type: "presentation", id: created, title: "x", slides: [], base: { title: "גרסה 1", slides: [] } } }));
  ok(byB === false && (await stepRow(run3, "fix")).status === "running" && (await one("select title from public.presentations where id=$1", [created])).title === "גרסה 1",
    "another user cannot finish the fix step — nothing changes, and the presentation keeps its title");
  // D6: base — המצגת כפי שהשלב קרא אותה; זהה למה שבמסד, ולכן העדכון עובר
  const outline2 = { governing_thought: "מחשבה 2", arc: "pyramid", live: false, assumptions: ["לקריאה"] };
  await asA(() => finish(fx.step.id, { artifact: { type: "presentation", id: created, title: "גרסה 2", slides: [{ title: "ב", blocks: [], notes: "" }], outline: outline2, base: { title: "גרסה 1", slides: [] } } }));
  const deck = await one("select title, jsonb_array_length(slides) as n, revision from public.presentations where id=$1", [created]);
  ok(deck.title === "גרסה 2" && deck.n === 1 && (await one("select count(*)::int as n from public.presentations")).n === before, "read back: the fix updated the same presentation, and no new one was created");
  // מונה השמירות (Presentation Studio V2, שלב 1): התיקון הוא שמירה, ולכן עורך שפתוח על גרסה 1 יקבל התנגשות ולא ידרוס אותו
  ok(deck.revision === 2, `read back: the fix moved the presentation's revision from 1 to 2 (${deck.revision})`);
  ok(sameJson((await one("select outline from public.presentations where id=$1", [created])).outline, outline2), "read back: the fix replaced the outline");
  ok((await stepRow(run3, "fix")).artifact_id === created, "the fix step records the presentation it updated");
  ok(sameJson((await one("select source_manifest from public.presentations where id=$1", [created])).source_manifest, manifest),
    "D3 read back: the fix (an update) kept the manifest saved at creation");
  void run2;
}

// D6: המצגת נערכה בזמן שסבב התיקון עבד — העדכון המותנה לא דורס, השלב והביקורת השנייה מדולגים (deck_changed), והריצה מסתיימת
{
  const steps = [
    { seq: 1, key: "deck", kind: "presentation", depends_on: [], input: {} },
    { seq: 2, key: "review", kind: "review", depends_on: ["deck"], input: {} },
    { seq: 3, key: "fix", kind: "fix", depends_on: ["review"], condition: "review_revise", input: {} },
    { seq: 4, key: "review_2", kind: "review", depends_on: ["fix"], condition: "review_revise", input: {} },
  ];
  const setup = async () => {
    const run = await createRun(steps);
    const d = await asA(() => claim(run));
    await asA(() => finish(d.step.id, { artifact: { type: "presentation", title: "גרסה 1", slides: [{ title: "א", bullets: [], notes: "" }] } }));
    const deck = (await stepRow(run, "deck")).artifact_id;
    const rv = await asA(() => claim(run));
    await asA(() => finish(rv.step.id, { output: { verdict: "revise", issues: [{ severity: "major", fix: "x" }] } }));
    const fx = await asA(() => claim(run));
    return { run, deck, fx };
  };
  const base = { title: "גרסה 1", slides: [{ title: "א", bullets: [], notes: "" }] };

  // 1. עריכה בזמן שהמודל עבד: העדכון המותנה נכשל
  {
    const { run, deck, fx } = await setup();
    await asA(() => db.query("update public.presentations set title = 'עריכה ידנית' where id = $1", [deck]));
    const r = await asA(() => finish(fx.step.id, { cost: 2500, output: { fixed: 1 }, artifact: { type: "presentation", id: deck, title: "גרסה 2", slides: [], base } }));
    const after = await one("select title, jsonb_array_length(slides) as n, revision from public.presentations where id=$1", [deck]);
    const fix = await stepRow(run, "fix"); const r2 = await stepRow(run, "review_2");
    ok(r === true && after.title === "עריכה ידנית" && after.n === 1, "D6: the presentation changed while the fix ran — the update is refused, and the user's edit stays");
    ok(after.revision === 1, `D6: a refused fix does not move the revision (${after.revision})`);
    ok(fix.status === "skipped" && fix.error_code === "deck_changed" && fix.artifact_id === null && Number(fix.cost_micros) === 2500,
      `D6: the fix step is skipped with deck_changed, and its cost is still recorded (${fix.status}/${fix.error_code}/${fix.cost_micros})`);
    ok(r2.status === "skipped" && r2.error_code === "deck_changed" && (await runRow(run)).status === "succeeded", "D6: the second review is skipped too, and the run finishes");
  }
  // 2. השלב עצמו מצא שהמצגת השתנתה מאז הביקורת (p_skip_reason) — אותו סוף, בלי תוצר
  {
    const { run, deck, fx } = await setup();
    const r = await asA(() => finish(fx.step.id, { cost: null, output: { skipped: "deck_changed" }, skip: "deck_changed" }));
    const fix = await stepRow(run, "fix");
    ok(r === true && fix.status === "skipped" && fix.error_code === "deck_changed" && (await stepRow(run, "review_2")).status === "skipped" && (await runRow(run)).status === "succeeded"
      && (await one("select title from public.presentations where id=$1", [deck])).title === "גרסה 1", "D6: a step skipped by the code (p_skip_reason) — skipped with the reason, the run finishes, nothing written");
  }
  // 3. בלי base — אין מסלול עדכון לא מותנה
  {
    const { run, deck, fx } = await setup();
    let refused = false;
    try { await asA(() => finish(fx.step.id, { artifact: { type: "presentation", id: deck, title: "גרסה 2", slides: [] } })); } catch (e) { refused = /invalid artifact/.test(String(e.message)); }
    ok(refused && (await stepRow(run, "fix")).status === "running" && (await one("select title from public.presentations where id=$1", [deck])).title === "גרסה 1",
      "D6: an update without base is refused — no unconditional overwrite path, and nothing changes");
  }
}

// lease שפג על שלב של מודל בלבד: חוזר לתור (ניסיון שני); אחרי שני ניסיונות — נכשל עם timeout
{
  const run4 = await createRun([{ seq: 1, key: "deck", kind: "presentation", depends_on: [], input: {} }]);
  const first = await asA(() => claim(run4));
  await db.query("update public.workflow_steps set lease_until = now() - interval '1 second' where id=$1", [first.step.id]);
  const second = await asA(() => claim(run4));
  ok(second.status === "claimed" && second.step.attempt === 2, "an expired lease on a model-only step puts it back in the queue for a second attempt");
  await db.query("update public.workflow_steps set lease_until = now() - interval '1 second' where id=$1", [first.step.id]);
  const third = await asA(() => claim(run4));
  const s = await stepRow(run4, "deck");
  ok(third.status === "failed" && s.status === "failed" && s.error_code === "timeout", "after two attempts an expired lease fails the step with timeout");
  ok((await asA(() => finish(first.step.id, {}))) === false, "a late finish from the expired lease does not change the failed step");
}

// כשל בשלב: השלב והריצה נכשלים עם הקוד
{
  const run5 = await createRun([{ seq: 1, key: "deck", kind: "presentation", depends_on: [], input: {} }]);
  const c = await asA(() => claim(run5));
  await asA(() => finish(c.step.id, { ok: false, error: "presentation_quota", artifact: null }));
  const s = await stepRow(run5, "deck");
  const r = await runRow(run5);
  ok(s.status === "failed" && s.error_code === "presentation_quota" && r.status === "failed" && r.error_code === "presentation_quota", "a failed step fails the run with its error code");
}

// עצירה: שלבים שלא התחילו מבוטלים; שלב שכבר רץ נרשם כשהוא מסתיים, אבל הריצה נשארת cancelled
{
  const run6 = await createRun([
    { seq: 1, key: "deck", kind: "presentation", depends_on: [], input: {} },
    { seq: 2, key: "review", kind: "review", depends_on: ["deck"], input: {} },
  ]);
  const c = await asA(() => claim(run6));
  ok((await asB(() => one("select public.cancel_workflow_run($1) as r", [run6]).then((r) => r.r))) === null, "another user cannot cancel the run");
  const st = await asA(() => one("select public.cancel_workflow_run($1) as r", [run6]).then((r) => r.r));
  ok(st === "cancelled" && (await stepRow(run6, "review")).status === "cancelled", "cancel marks the run and its not-started steps cancelled");
  await asA(() => finish(c.step.id, { artifact: { type: "presentation", title: "x", slides: [] } }));
  ok((await stepRow(run6, "deck")).status === "succeeded" && (await runRow(run6)).status === "cancelled", "a step that was already running is recorded, and the run stays cancelled");
  ok((await asA(() => claim(run6))).status === "cancelled", "claim on a cancelled run returns cancelled and runs nothing");
}

// כתיבה ישירה מהלקוח: אין
{
  const changed = await asA(() => db.query("update public.workflow_steps set status = 'succeeded' where run_id = $1", [run]).then((x) => x.affectedRows ?? 0));
  ok(changed === 0, "the client cannot update steps directly");
  ok(await asA(() => fails(() => db.query("insert into public.workflow_runs(user_id, project_id, template, plan) values ($1, $2, 'launch', '{}')", [A, project]))), "the client cannot insert runs directly");
}

// D3: העמודה source_manifest במצגות ובלוחות הסיפור — רק אובייקט בצורה { v: 1, entries: [...] }, או null
{
  const good = JSON.stringify({ v: 1, entries: [] });
  for (const table of ["presentations", "storyboards"]) {
    const cols = table === "presentations" ? "user_id, project_id, title, slides" : "user_id, project_id, title, scenes";
    const insert = (manifest) => asA(() => db.query(`insert into public.${table}(${cols}, source_manifest) values ($1, $2, 'מ', '[]', $3) returning source_manifest`, [A, project, manifest]));
    ok((await insert(good)).rows[0].source_manifest.v === 1, `D3 ${table}: a manifest in the right shape is saved`);
    ok((await insert(null)).rows[0].source_manifest === null, `D3 ${table}: null (no AI generation, or before D3) is allowed`);
    // בלי v או בלי entries: בדיקה על שדה חסר מחזירה NULL, ו-CHECK מקבל NULL כעובר (U4) — ולכן הם במפורש כאן
    for (const bad of [JSON.stringify({ v: 2, entries: [] }), JSON.stringify({ v: 1 }), JSON.stringify({ entries: [] }), JSON.stringify({ v: 1, entries: {} }), JSON.stringify([1])]) {
      ok(await fails(() => insert(bad)), `D3 ${table}: a malformed manifest is refused (${bad})`);
    }
  }
}
