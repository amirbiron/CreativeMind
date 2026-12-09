/*
 * הדרך מהשיחה לריצה (שלב 7): ביצוע של הצעת propose_plan — ה-Creative Director בונה תוכנית, והשרת יוצר ממנה הצעת run_workflow
 * מקושרת לאותה הודעה; ביצוע של run_workflow — יצירת הריצה (createRun) עם השלבים מהקוד; והתצוגה של התוצאה בכרטיס (toDto).
 * המסד והמודל — הדמויות ב-tests/runs/fakes.ts; הכללים של המסד עצמו (מדיניות היצירה, create_workflow_run) — ב-tests/db.
 *     npm test   (או: node --test "tests/runs/*.test.ts")
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { executeProposal } from "../../lib/ai/tools/execute.ts";
import { argsHash, toDto } from "../../lib/ai/tools/proposals.ts";
import { parsePlan, planEstimateMicros, planSteps, type WorkPlan } from "../../lib/runs/plan.ts";
import { DOC, PROJECT, RUN, USER, fakeDb, model, quietly, resetEnv, type FakeDbOpts, type Row } from "./fakes.ts";

const PROPOSAL = "77777777-7777-4777-8777-777777777777";
const CONVERSATION = "88888888-8888-4888-8888-888888888888";
const MESSAGE = "99999999-9999-4999-8999-999999999999";
const TOKEN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const brief = { objective: "להשיק בית קפה", audience: "תושבי השכונה", message: "המקום הקבוע שלך", tone: "חם", constraints: "", success: "100 לקוחות בחודש" };
const launchReply = {
  status: "ok", template: "launch", brief, names: { count: 6 }, deck: { count: 5, audience: "משקיעים" },
  images: [{ description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape" }, { description: "חזית בית הקפה", style: "illustration", ratio: "square" }],
  acceptance: { names: ["קל להגייה", "בעברית"], deck: ["כותרות טענה", "קריאה לפעולה"], images: ["בלי טקסט", "אור טבעי"] },
  assumptions: [],
};
const planProposal: Row = { id: PROPOSAL, user_id: USER, conversation_id: CONVERSATION, project_id: PROJECT, tool: "propose_plan", message_id: MESSAGE };

beforeEach(resetEnv);

async function proposePlan(opts: FakeDbOpts = {}, projectId: string | null = PROJECT) {
  const fake = fakeDb({ ...opts, tables: { action_proposals: [planProposal], ...opts.tables } });
  const { value, errors } = await quietly(() => executeProposal(fake.db, USER, {
    id: PROPOSAL, tool: "propose_plan", args: { goal: "  השקה של בית קפה  " }, serverContext: {}, projectId, conversationId: CONVERSATION, execToken: TOKEN,
  }));
  return { outcome: value, errors, ...fake };
}

test("propose_plan: תוכנית תקינה — הצעת run_workflow נוצרת כבר מקושרת להודעה של ההצעה, עם המטרה מההצעה ולא מהמודל", async () => {
  model.replies.director = JSON.stringify({ ...launchReply, goal: "מטרה שהמודל המציא" });
  const r = await proposePlan();
  assert.equal(r.outcome.ok, true);
  const result = (r.outcome as { result: Row }).result;
  assert.equal(result.plan_status, "ready");
  const created = r.inserts.filter((i) => i.table === "action_proposals");
  assert.equal(created.length, 1);
  const row = created[0].row;
  assert.equal(result.next_proposal_id, row.id);
  assert.equal(row.tool, "run_workflow");
  assert.equal(row.message_id, MESSAGE, "נוצרת מקושרת — בלי כתיבה שנייה לקישור");
  assert.equal(row.conversation_id, CONVERSATION);
  assert.equal(row.project_id, PROJECT);
  assert.equal((row.args as Row).goal, "השקה של בית קפה");
  assert.equal(row.args_hash, argsHash(row.args));
  assert.ok(parsePlan(row.args).ok, "מה שנשמר עובר את אותה בדיקה שהביצוע יעשה");
  assert.ok(!r.events.includes("rpc:attach_action_proposals"));
});

test("propose_plan: ה-Director מקבל את המטרה, הפרויקט והמסמכים של המשתמש בפרויקט בלבד", async () => {
  const docs = [
    { id: DOC, user_id: USER, project_id: PROJECT, title: "תוכנית עסקית" },
    { id: "d2", user_id: "someone-else", project_id: PROJECT, title: "של מישהו אחר" },
    { id: "d3", user_id: USER, project_id: "other-project", title: "מפרויקט אחר" },
  ];
  model.replies.director = JSON.stringify({ status: "blocked", questions: ["מי הקהל?"] });
  const r = await proposePlan({ tables: { documents: docs } });
  const req = model.requests.find((m) => m.role === "director");
  assert.equal(req?.data?.goal, "השקה של בית קפה");
  assert.deepEqual(req?.data?.documents, [{ id: DOC, title: "תוכנית עסקית" }]);
  assert.equal((req?.data?.project as Row).title, "בית קפה");
  assert.deepEqual((r.outcome as { result: Row }).result, { plan_status: "blocked", questions: ["מי הקהל?"] });
  assert.equal(r.inserts.length, 0, "בלי תוכנית — בלי הצעה חדשה");
});

test("propose_plan: אין תבנית מתאימה — הסיבה בתוצאה; תשובה לא תקינה — plan_invalid; תקציב — budget; שיחה בלי פרויקט — project_missing", async () => {
  model.replies.director = JSON.stringify({ status: "no_template", reason: "צריך סרטון, ואין תבנית לסרטונים" });
  assert.deepEqual(((await proposePlan()).outcome as { result: Row }).result, { plan_status: "no_template", reason: "צריך סרטון, ואין תבנית לסרטונים" });

  model.replies.director = JSON.stringify({ ...launchReply, images: [launchReply.images[0]] });
  const invalid = await proposePlan();
  assert.deepEqual(invalid.outcome, { ok: false, errorCode: "plan_invalid" });
  assert.ok(invalid.errors.some((e) => e.includes("התוכנית של ה-Director לא תקינה")));
  assert.equal(invalid.inserts.length, 0);

  model.requests = [];
  assert.deepEqual((await proposePlan({ budget: "user" })).outcome, { ok: false, errorCode: "budget" });
  assert.deepEqual((await proposePlan({ budget: "global" })).outcome, { ok: false, errorCode: "global_quota" });
  assert.deepEqual((await proposePlan({}, null)).outcome, { ok: false, errorCode: "project_missing" });
  assert.equal(model.requests.length, 0);
});

// ---------- run_workflow

const FROM_DOC = {
  template: "deck_from_document", goal: "מצגת מהתוכנית", brief, document: { id: DOC, title: "תוכנית עסקית" },
  deck: { count: 4, audience: "" }, acceptance: { deck: ["נאמן למסמך", "ארבע שקופיות"] },
};

async function runWorkflow(documents: Row[], args: Row = FROM_DOC) {
  const fake = fakeDb({ tables: { documents }, rpc: { create_workflow_run: () => RUN } });
  const { value } = await quietly(() => executeProposal(fake.db, USER, {
    id: PROPOSAL, tool: "run_workflow", args, serverContext: {}, projectId: PROJECT, conversationId: CONVERSATION, execToken: TOKEN,
  }));
  return { outcome: value, ...fake };
}

test("run_workflow: יוצר ריצה עם השלבים וההערכה מהקוד, טוקן הביצוע וגרסאות הבלוקים; מחזיר את עמוד הריצה", async () => {
  const r = await runWorkflow([{ id: DOC, user_id: USER, project_id: PROJECT, title: "תוכנית עסקית", content: "תוכן", revision: 1 }]);
  assert.deepEqual(r.outcome, { ok: true, result: { runId: RUN, url: `/runs/${RUN}` } });
  const call = r.rpcCalls.find((c) => c.name === "create_workflow_run");
  const plan = parsePlan(FROM_DOC);
  assert.ok(plan.ok);
  assert.equal(call?.args.p_proposal_id, PROPOSAL);
  assert.equal(call?.args.p_token, TOKEN);
  assert.equal(call?.args.p_template, "deck_from_document");
  assert.deepEqual(call?.args.p_steps, planSteps(plan.value as WorkPlan));
  assert.equal(call?.args.p_estimate, planEstimateMicros(plan.value as WorkPlan));
  const versions = call?.args.p_versions as string[];
  assert.ok(["creative-director@1", "presentation@3", "quality-reviewer@1"].every((v) => versions.includes(v)), versions.join(", "));
  assert.ok(!versions.includes("flow-writer@1"), "במצגת ממסמך אין שלב שמות");
});

test("run_workflow: המסמך נמחק, עבר פרויקט או ארוך מדי — הריצה לא נוצרת", async () => {
  const doc = { id: DOC, user_id: USER, project_id: PROJECT, title: "תוכנית עסקית", content: "תוכן", revision: 1 };
  for (const [documents, code] of [
    [[], "document_missing"],
    [[{ ...doc, project_id: "other" }], "document_missing"],
    [[{ ...doc, content: "א".repeat(60_001) }], "document_too_long"],
  ] as [Row[], string][]) {
    const r = await runWorkflow(documents);
    assert.deepEqual(r.outcome, { ok: false, errorCode: code });
    assert.ok(!r.events.includes("rpc:create_workflow_run"));
  }
});

// ---------- התצוגה בכרטיס

const proposalRow = (over: Row): Row => ({
  id: PROPOSAL, tool: "propose_plan", args: { goal: "השקה" }, args_hash: "a".repeat(64), status: "done", message_id: MESSAGE,
  result: null, error_code: null, expires_at: new Date(Date.now() + 3600_000).toISOString(), decided_at: null, ...over,
});

test("toDto: התוצאה של propose_plan — מוכנה (עם מזהה ההצעה הבאה), חסר מידע (השאלות), אין תבנית (הסיבה); כל השאר — בלי", () => {
  const ready = toDto(proposalRow({ result: { plan_status: "ready", next_proposal_id: RUN } }));
  assert.deepEqual([ready?.planStatus, ready?.notes, ready?.nextProposalId], ["ready", [], RUN]);
  const blocked = toDto(proposalRow({ result: { plan_status: "blocked", questions: ["מי הקהל?", 5, " "] } }));
  assert.deepEqual([blocked?.planStatus, blocked?.notes, blocked?.nextProposalId], ["blocked", ["מי הקהל?"], null]);
  const none = toDto(proposalRow({ result: { plan_status: "no_template", reason: "אין תבנית לסרטונים" } }));
  assert.deepEqual([none?.planStatus, none?.notes], ["no_template", ["אין תבנית לסרטונים"]]);

  const empty = [null, [], null];
  for (const row of [
    proposalRow({ result: { plan_status: "ready", next_proposal_id: "not-a-uuid" } }),
    proposalRow({ status: "executing", result: { plan_status: "ready", next_proposal_id: RUN } }),
    proposalRow({ result: { plan_status: "weird" } }),
    proposalRow({ tool: "save_document", args: { title: "כותרת", content: "תוכן" }, result: { plan_status: "ready", next_proposal_id: RUN } }),
  ]) {
    const d = toDto(row);
    const expected = row.result && (row.result as Row).next_proposal_id === "not-a-uuid" ? ["ready", [], null] : empty;
    assert.deepEqual([d?.planStatus, d?.notes, d?.nextProposalId], expected);
  }
});
