/*
 * הרצת שלב בריצה (lib/runs/execute.ts, ‏executeNextStep): לכל סוג שלב — מה נשלח למודל, אילו שירותים רצו ובאיזה סדר, ומה נרשם
 * בסיום (finish_workflow_step: הצלחה או קוד כשל, הפלט, העלות והתוצר). המסד והמודל — הדמויות ב-tests/runs/fakes.ts.
 *     npm test   (או: node --test "tests/runs/*.test.ts")
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { executeNextStep } from "../../lib/runs/execute.ts";
import { loadProjectDocument } from "../../lib/runs/store.ts";
import type { WorkPlan } from "../../lib/runs/plan.ts";
import { isUuid } from "../../lib/uuid.ts";
import { contentHash } from "../../lib/provenance/build.ts";
import { deckFromColumns, outlineForModel } from "../../lib/studio/deck-outline.ts";
import { reviewedDeck } from "../../lib/runs/steps.ts";
import { DECK, DOC, OUTLINE, PROJECT, REPLY_COST, RUN, STEP, USER, deck, fakeDb, model, quietly, resetEnv, slides, type FakeDbOpts, type Row } from "./fakes.ts";

// עותק בלי אף מזהה, בכל רמה — כדי להשוות תוכן כשהמזהים מהשרת (שקופיות, בלוקים ופריטים)
const noIds = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === "id" ? undefined : x)));

const brief = { objective: "להשיק בית קפה", audience: "תושבי השכונה", message: "המקום הקבוע שלך", tone: "חם", constraints: "", success: "100 לקוחות בחודש" };
const LAUNCH: WorkPlan = {
  template: "launch", goal: "השקת בית קפה בשכונה", brief, deck: { count: 3, audience: "משקיעים" }, assumptions: [],
  names: { count: 4 },
  images: [{ description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape" }, { description: "חזית בית הקפה", style: "illustration", ratio: "square" }],
  acceptance: { names: ["קל להגייה", "בעברית"], deck: ["כותרות טענה", "קריאה לפעולה"], images: ["בלי טקסט", "אור טבעי"] },
};
const FROM_DOC: WorkPlan = {
  template: "deck_from_document", goal: "מצגת מהתוכנית העסקית", brief, deck: { count: 3, audience: "" }, assumptions: [],
  document: { id: DOC, title: "תוכנית עסקית" }, acceptance: { deck: ["נאמן למסמך", "שלוש שקופיות"] },
};

const claimed = (key: string, kind: string, input: Row = {}) => ({ status: "claimed", step: { id: STEP, key, kind, input, attempt: 1 } });
const stepRow = (key: string, kind: string, extra: Row = {}): Row => ({
  id: `step-${key}`, run_id: RUN, seq: 1, key, kind, status: "succeeded", input: {}, output: null, approval: null,
  artifact_type: null, artifact_id: null, cost_micros: null, error_code: null, condition: null, requires_approval: false, ...extra,
});
const runRow = (plan: WorkPlan): Row => ({ id: RUN, user_id: USER, project_id: PROJECT, template: plan.template, plan, status: "running", estimate_micros: 0 });

async function advance(opts: FakeDbOpts) {
  const fake = fakeDb(opts);
  const { value: outcome, errors } = await quietly(() => executeNextStep(fake.db, USER, RUN));
  return { outcome, ...fake, errors };
}

beforeEach(resetEnv);

// ---------- תפיסה

test("תפיסה: ריצה שלא של המשתמש — null; מצב שאין בו שלב לתפוס — עובר כמו שהוא, בלי לגעת בשום דבר", async () => {
  const none = await advance({ claim: null });
  assert.equal(none.outcome, null);
  for (const status of ["busy", "blocked", "awaiting_approval", "succeeded", "failed", "cancelled"]) {
    const r = await advance({ claim: { status } });
    assert.deepEqual(r.outcome, { status });
    assert.deepEqual(r.events, ["rpc:claim_workflow_step"]);
    assert.equal(model.requests.length, 0);
  }
});

// ---------- שמות

test("שמות: הכותב בזרימה מקבל את המטרה, הבריף, המספר והקריטריונים; הסיום רושם את השמות ומסמך בפרויקט, עם העלות", async () => {
  const r = await advance({ claim: claimed("names", "names", { count: 4 }), tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { status: "running" })] } });
  assert.deepEqual(r.outcome, { status: "ran", key: "names", ok: true });
  assert.equal(model.requests.length, 1);
  const req = model.requests[0];
  assert.equal(req.role, "writer");
  assert.equal(req.data?.goal, LAUNCH.goal);
  assert.deepEqual(req.data?.brief, brief);
  assert.deepEqual(req.data?.acceptance_criteria, LAUNCH.template === "launch" ? LAUNCH.acceptance.names : []);
  assert.match(String((req.data?.task as Row).instruction), /Propose 4 name options/);
  assert.deepEqual(req.data?.inputs, { project: { title: "בית קפה" } });
  assert.deepEqual(req.body.response_format, { type: "json_object" });

  assert.equal(r.finishes.length, 1);
  const f = r.finishes[0];
  assert.equal(f.p_step_id, STEP);
  assert.equal(f.p_ok, true);
  assert.equal(f.p_error_code, null);
  const out = f.p_output as { names: { name: string }[]; warnings: string[] };
  assert.deepEqual(out.names.map((x) => x.name), ["אורן", "פינה", "הבית", "שחר"]);
  assert.deepEqual(out.warnings, []);
  const art = f.p_artifact as { type: string; title: string; content: string };
  assert.equal(art.type, "document");
  assert.equal(art.title, "שמות: בית קפה");
  assert.match(art.content, /\*\*אורן\*\*/);
  assert.equal(f.p_cost, REPLY_COST);
  assert.ok(r.events.includes("rpc:reserve_ai_budget") && r.events.includes("rpc:settle_ai_budget"));
  // הלקוח של ה-lease: אותו מזהה בתפיסה ובסיום
  assert.equal(typeof f.p_lease_owner, "string");
});

test("שמות: מספר אחר ממה שהתבקש — הערה, לא כשל; תשובה שאינה JSON — invalid_output עם העלות, ובלי תוצר", async () => {
  model.replies.writer = JSON.stringify({ names: ["א1", "ב1", "ג1", "ד1", "ה1"].map((name) => ({ name, method: "m", why: "w", risk: "r" })) });
  const tables = { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { status: "running" })] };
  const more = await advance({ claim: claimed("names", "names"), tables });
  assert.deepEqual((more.finishes[0].p_output as { warnings: string[] }).warnings, ["התבקשו 4 שמות, והתקבלו 5."]);

  model.replies.writer = "לא JSON";
  const bad = await advance({ claim: claimed("names", "names"), tables });
  assert.deepEqual(bad.outcome, { status: "ran", key: "names", ok: false });
  const f = bad.finishes[0];
  assert.equal(f.p_ok, false);
  assert.equal(f.p_error_code, "invalid_output");
  assert.equal(f.p_cost, REPLY_COST);
  assert.equal(f.p_artifact, null);
  assert.ok(bad.errors.some((e) => e.includes("השמות לא תקינים (reply is not JSON)")), bad.errors.join(" | "));
  assert.ok(!bad.errors.some((e) => e.includes("לא JSON")), "התוכן עצמו לא נרשם בלוג (K7)");
});

test("שמות: התקציב היומי נוצל — budget (או global_quota), בלי קריאה למודל", async () => {
  const tables = { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { status: "running" })] };
  for (const [budget, code] of [["user", "budget"], ["global", "global_quota"]] as const) {
    const r = await advance({ claim: claimed("names", "names"), tables, budget });
    assert.equal(r.finishes[0].p_error_code, code);
    assert.equal(r.finishes[0].p_cost, null);
  }
  assert.equal(model.requests.length, 0);
});

// ---------- מצגת

test("מצגת בהשקה: מהשם שנבחר ומהבריף; מכסת המצגות והתקציב; התוצר — מצגת חדשה בפרויקט", async () => {
  const r = await advance({
    claim: claimed("deck", "presentation"),
    tables: {
      workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { approval: { name: "פינה" } }), stepRow("deck", "presentation", { status: "running" })],
      // בריף הפרויקט במסד (עמודות brief_*) — נשלח למודל, ונרשם ב-manifest (D3)
      projects: [{ id: PROJECT, user_id: USER, title: "בית קפה", description: "", status: "active", brief_version: 3, brief_goal: "להשיק בית קפה", brief_audience: "", brief_message: "", brief_tone: "חם", brief_constraints: "", brief_rejected: "" }],
    },
  });
  assert.deepEqual(r.outcome, { status: "ran", key: "deck", ok: true });
  const req = model.requests[0];
  assert.equal(req.role, "presentation");
  const topic = String(req.data?.topic);
  assert.match(topic, /^השקת בית קפה בשכונה\nהשם שנבחר: פינה\nמטרה: להשיק בית קפה/);
  assert.match(topic, /קריטריוני קבלה:\n- כותרות טענה\n- קריאה לפעולה$/);
  assert.ok(!topic.includes("מגבלות:"), "שדה ריק בבריף לא נכנס");
  assert.equal(req.data?.count, 3);
  assert.equal(req.data?.audience, "משקיעים");
  assert.equal((req.data?.project as Row).title, "בית קפה");
  assert.ok(!("source_document" in (req.data ?? {})) && !("revise" in (req.data ?? {})));
  assert.ok(r.events.indexOf("rpc:reserve_presentation_generation") < r.events.indexOf("rpc:reserve_ai_budget"));
  const f = r.finishes[0];
  // המזהים מהשרת (D1): לכל שקופית UUID משלה, והתוכן כמו שהמודל החזיר
  const { source_manifest: manifest, ...art } = f.p_artifact as { type: string; title: string; slides: { id: string }[]; source_manifest: unknown };
  // השדות של המצגת כולה נשמרים בעמודה outline (DeckOutline v2)
  assert.deepEqual(noIds(art), { type: "presentation", title: "בית הקפה השכונתי", slides: slides(3), outline: OUTLINE });
  assert.ok(art.slides.every((x) => isUuid(x.id)) && new Set(art.slides.map((x) => x.id)).size === 3, "מזהה ייחודי לכל שקופית");
  // D3: הבריף שנשלח נרשם עם המצגת — ה-hash הוא של שדה ה-brief כפי שהגיע למודל
  const sentBrief = (req.data?.project as Row).brief;
  assert.deepEqual(sentBrief, { goal: "להשיק בית קפה", tone: "חם" });
  assert.deepEqual(manifest, { v: 1, entries: [{ kind: "brief", id: PROJECT, revision: 3, contentHash: contentHash(sentBrief), parts: ["goal", "tone"] }] });
  assert.deepEqual(f.p_output, { title: "בית הקפה השכונתי", slides: 3, warnings: [] });
  assert.equal(f.p_cost, REPLY_COST);
});

test("מצגת בהשקה בלי שם שנבחר — name_missing, בלי קריאה למודל ובלי מכסה", async () => {
  for (const approval of [null, {}, { name: "   " }, { name: "א".repeat(61) }]) {
    const r = await advance({
      claim: claimed("deck", "presentation"),
      tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { approval }), stepRow("deck", "presentation", { status: "running" })] },
    });
    assert.equal(r.finishes[0].p_error_code, "name_missing");
    assert.ok(!r.events.includes("rpc:reserve_presentation_generation"));
  }
  assert.equal(model.requests.length, 0);
});

test("מצגת ממסמך: המסמך נטען מהמסד (של המשתמש ובפרויקט) ונשלח כ-source_document; נמחק — document_missing; ארוך מדי — document_too_long", async () => {
  const doc = { id: DOC, user_id: USER, project_id: PROJECT, title: "תוכנית עסקית", content: "בית קפה ברחוב הרצל, 40 מקומות.", revision: 4 };
  const base = { workflow_runs: [runRow(FROM_DOC)], workflow_steps: [stepRow("deck", "presentation", { status: "running" })] };
  const r = await advance({ claim: claimed("deck", "presentation"), tables: { ...base, documents: [doc] } });
  assert.deepEqual(r.outcome, { status: "ran", key: "deck", ok: true });
  assert.deepEqual(model.requests[0].data?.source_document, { title: "תוכנית עסקית", content: "בית קפה ברחוב הרצל, 40 מקומות." });
  assert.ok(!String(model.requests[0].data?.topic).includes("השם שנבחר"));
  // D3: המסמך נרשם כמקור — המזהה, הגרסה, וה-hash של מה שנשלח (הכותרת והתוכן). בלי בריף בפרויקט — בלי רשומת בריף
  assert.deepEqual((r.finishes[0].p_artifact as { source_manifest: unknown }).source_manifest, {
    v: 1, entries: [{ kind: "document", id: DOC, revision: 4, contentHash: contentHash({ title: "תוכנית עסקית", content: "בית קפה ברחוב הרצל, 40 מקומות." }) }],
  });

  const cases: [Row[], string][] = [
    [[], "document_missing"],
    [[{ ...doc, user_id: "99999999-9999-4999-8999-999999999999" }], "document_missing"],
    [[{ ...doc, project_id: "99999999-9999-4999-8999-999999999999" }], "document_missing"],
    [[{ ...doc, content: "א".repeat(60_001) }], "document_too_long"],
  ];
  model.requests = [];
  for (const [documents, code] of cases) {
    const x = await advance({ claim: claimed("deck", "presentation"), tables: { ...base, documents } });
    assert.equal(x.finishes[0].p_error_code, code);
  }
  assert.equal(model.requests.length, 0);
  // בדיוק בתקרה — עובר
  const edge = await advance({ claim: claimed("deck", "presentation"), tables: { ...base, documents: [{ ...doc, content: "א".repeat(60_000) }] } });
  assert.equal(edge.finishes[0].p_ok, true);
});

test("loadProjectDocument: גרסת המסמך (לרשומה ב-manifest) — מספר שלם; ערך אחר במסד הוא תקלה שנזרקת, ולא מסמך בלי גרסה", async () => {
  const doc = { id: DOC, user_id: USER, project_id: PROJECT, title: "ת", content: "ג", revision: 3 };
  const good = await loadProjectDocument(fakeDb({ tables: { documents: [doc] } }).db, USER, PROJECT, DOC);
  assert.deepEqual(good, { id: DOC, revision: 3, title: "ת", content: "ג" });
  for (const revision of [null, undefined, "3", 1.5]) {
    await assert.rejects(loadProjectDocument(fakeDb({ tables: { documents: [{ ...doc, revision }] } }).db, USER, PROJECT, DOC), /documents\.revision/, String(revision));
  }
});

// ---------- תמונה

test("תמונה: dispatched לפני המכסה, המוח והמחולל; התוצר — השורה ב-assets, עם הפרויקט", async () => {
  const input = { description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape", acceptance: ["בלי טקסט"] };
  const r = await advance({ claim: claimed("image_1", "image", input), tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("image_1", "image", { status: "running" })] } });
  assert.deepEqual(r.outcome, { status: "ran", key: "image_1", ok: true });
  const order = ["rpc:mark_workflow_step_dispatched", "rpc:reserve_image_generation", "rpc:reserve_ai_budget", "storage:upload", "table:assets", "rpc:finish_workflow_step"];
  assert.deepEqual(r.events.filter((e) => order.includes(e)), order);
  assert.deepEqual(model.requests.map((m) => m.role), ["image", "generator"]);
  const asset = r.inserts.find((i) => i.table === "assets")?.row;
  assert.equal(asset?.project_id, PROJECT);
  assert.equal((asset?.metadata as Row).prompt, "כוס קפה על שולחן עץ");
  const f = r.finishes[0];
  assert.deepEqual(f.p_artifact, { type: "asset", id: (r.tables.assets[0] as Row).id });
  assert.deepEqual(f.p_output, { warnings: [] });
  assert.equal(typeof f.p_cost, "number");
});

test("תמונה: ה-lease כבר לא של הקריאה (dispatched נכשל) — lease_lost, בלי מכסה, בלי מחולל ובלי סיום", async () => {
  const input = { description: "חזית", style: "illustration", ratio: "square" };
  const r = await advance({ claim: claimed("image_2", "image", input), dispatched: false, tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [] } });
  assert.deepEqual(r.outcome, { status: "lease_lost", key: "image_2" });
  assert.ok(!r.events.includes("rpc:reserve_image_generation"));
  assert.equal(r.finishes.length, 0);
  assert.equal(model.requests.length, 0);
});

test("תמונה: input לא תקין במסד — internal, בלי dispatched ובלי קריאה", async () => {
  for (const input of [{}, { description: "x", style: "neon", ratio: "square" }, { description: "x", style: "photo", ratio: "wide" }, { description: 5, style: "photo", ratio: "square" }]) {
    const r = await advance({ claim: claimed("image_1", "image", input), tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [] } });
    assert.equal(r.finishes[0].p_error_code, "internal");
    assert.ok(!r.events.includes("rpc:mark_workflow_step_dispatched"));
  }
});

test("מצגת: מבנה לא תקין בניסיון הראשון — ניסיון שני עם התשובה והבעיות, והמצגת נוצרת; שתי הקריאות באותה הזמנה של התקציב", async () => {
  const bad = JSON.stringify({ ...deck(3), governing_thought: "" });
  model.sequence.presentation = [bad, JSON.stringify(deck(3))];
  const r = await advance({
    claim: claimed("deck", "presentation"),
    tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { approval: { name: "פינה" } }), stepRow("deck", "presentation", { status: "running" })] },
  });
  assert.deepEqual(r.outcome, { status: "ran", key: "deck", ok: true });
  const calls = model.requests.filter((q) => q.role === "presentation");
  assert.equal(calls.length, 2, "שתי קריאות ל-Architect");
  const retry = calls[1].body.messages as { role: string; content: string }[];
  assert.deepEqual(retry.slice(0, 2), calls[0].body.messages, "אותה שיחה");
  assert.deepEqual(retry[2], { role: "assistant", content: bad }, "התשובה הקודמת חוזרת למודל");
  assert.deepEqual(JSON.parse(retry[3].content).schema_errors, ["governing_thought: empty"], "והבעיות — נתיב וסוג, בלי תוכן");
  assert.equal(r.finishes[0].p_cost, 2 * REPLY_COST, "העלות של השלב — שתי הקריאות");
  const budget = r.rpcCalls.filter((c) => c.name === "reserve_ai_budget" || c.name === "settle_ai_budget");
  assert.deepEqual(budget.map((c) => c.name), ["reserve_ai_budget", "settle_ai_budget"], "הזמנה אחת וסגירה אחת");
  assert.equal(budget[1].args.p_actual, 2 * REPLY_COST);
  assert.equal(r.rpcCalls.filter((c) => c.name === "reserve_presentation_generation").length, 1, "המכסה נספרת פעם אחת — זו מצגת אחת");
});

test("מצגת: גם הניסיון השני לא תקין — השלב נכשל ולא נשמרת מצגת; שתי הקריאות נספרות בתקציב", async () => {
  model.sequence.presentation = ["לא JSON", JSON.stringify({ ...deck(3), slides: [] })];
  const r = await advance({
    claim: claimed("deck", "presentation"),
    tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { approval: { name: "פינה" } }), stepRow("deck", "presentation", { status: "running" })] },
  });
  assert.equal(model.requests.filter((q) => q.role === "presentation").length, 2, "ניסיון אחד חוזר, לא יותר");
  assert.deepEqual(JSON.parse((model.requests[1].body.messages as { content: string }[])[3].content).schema_errors, ["response: not valid JSON"], "תשובה שאינה JSON היא בעיה שמקבלת ניסיון חוזר");
  assert.equal(r.finishes[0].p_ok, false);
  assert.equal(r.finishes[0].p_artifact, null, "בלי תוצר");
  assert.equal(r.rpcCalls.find((c) => c.name === "settle_ai_budget")?.args.p_actual, 2 * REPLY_COST);
});

// ---------- ביקורת ותיקון

// המצגת השמורה של הריצה, עם מזהי שקופיות (D1)
const DECK_SLIDE_IDS = ["d1d1d1d1-0000-4000-8000-000000000001", "d1d1d1d1-0000-4000-8000-000000000002"];
const deckRow = { id: DECK, user_id: USER, project_id: PROJECT, title: "בית הקפה השכונתי", slides: slides(2).map((x, i) => ({ id: DECK_SLIDE_IDS[i], ...x })), outline: OUTLINE };
const reviewTables = (extra: Row[] = []) => ({
  workflow_runs: [runRow(LAUNCH)],
  workflow_steps: [stepRow("names", "names", { approval: { name: "פינה" } }), stepRow("deck", "presentation", { artifact_type: "presentation", artifact_id: DECK }), ...extra],
  presentations: [deckRow],
});

test("ביקורת: הקשר נקי — הבקשה, הקריטריונים, הבריף, המצגת מהמסד והבדיקות בקוד; הדוח נשמר בשלב, בלי תוצר", async () => {
  model.replies.reviewer = JSON.stringify({ verdict: "pass", criteria: [{ criterion: "כותרות טענה", pass: false, evidence: "שקופית 2" }], issues: [] });
  // ה-input של השלב לא נקרא: הקריטריונים מהתוכנית בלבד (ערך אחר כאן — כדי שקריאה ממנו תיתפס)
  const r = await advance({ claim: claimed("review", "review", { target: "deck", acceptance: ["קריטריון שלא מהתוכנית", "עוד אחד"] }), tables: reviewTables() });
  assert.deepEqual(r.outcome, { status: "ran", key: "review", ok: true });
  const req = model.requests[0];
  assert.equal(req.role, "reviewer");
  assert.deepEqual(req.data?.request, { goal: LAUNCH.goal, task: 'A launch presentation for "פינה".' });
  assert.deepEqual(req.data?.acceptance_criteria, ["כותרות טענה", "קריאה לפעולה"]);
  // המצגת מגיעה ל-Reviewer בלי מזהי השקופיות (D1 — הם של השרת)
  // המצגת כמו שה-Architect החזיר אותה (DeckOutline v2), בלי מזהים — כולל השדות של המצגת כולה מהעמודה outline
  assert.deepEqual((req.data?.artifact as Row).deck, { title: deckRow.title, ...OUTLINE, slides: slides(2) });
  // התבקשו 3 שקופיות ונמצאו 2 — הבדיקה בקוד מגיעה ל-Reviewer
  assert.equal((req.data?.automated_checks as string[]).length, 1);
  const f = r.finishes[0];
  // הפסיקה נגזרת מהמבנה: קריטריון שנכשל — revise, גם כשהמודל כתב pass
  assert.equal((f.p_output as { verdict: string }).verdict, "revise");
  assert.equal(f.p_artifact, null);
});

test("ביקורת: המצגת לא נמצאה (נמחקה, של משתמש אחר, או לא מצגת) — deck_missing, בלי קריאה", async () => {
  const variants: Row[][] = [
    [],
    [{ ...deckRow, user_id: "99999999-9999-4999-8999-999999999999" }],
    [{ ...deckRow, slides: "לא מערך" }],
  ];
  for (const presentations of variants) {
    const r = await advance({ claim: claimed("review", "review"), tables: { ...reviewTables(), presentations } });
    assert.equal(r.finishes[0].p_error_code, "deck_missing");
  }
  assert.equal(model.requests.length, 0);
});

test("תיקון: הכותב מקבל את המצגת ואת הבעיות והקריטריונים שנכשלו; התוצר — עדכון של אותה מצגת", async () => {
  const report = {
    verdict: "revise",
    criteria: [{ criterion: "קריאה לפעולה", pass: false, evidence: "אין שקופית סיום" }, { criterion: "כותרות טענה", pass: true, evidence: "" }],
    issues: [{ severity: "major", location: "שקופית 1", evidence: "שוק", why: "כותרת נושא", fix: "לנסח כטענה" }, { severity: "minor", fix: 5 }],
  };
  const r = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
  assert.deepEqual(r.outcome, { status: "ran", key: "fix", ok: true });
  const revise = model.requests[0].data?.revise as { deck: unknown; issues: unknown[] };
  assert.deepEqual(revise.deck, { title: deckRow.title, ...OUTLINE, slides: slides(2) }, "בלי מזהים");
  assert.deepEqual(revise.issues, [
    { severity: "major", location: "שקופית 1", evidence: "שוק", why: "כותרת נושא", fix: "לנסח כטענה" },
    { failed_criterion: "קריאה לפעולה", evidence: "אין שקופית סיום" },
  ]);
  const f = r.finishes[0];
  const { base, ...art } = f.p_artifact as { type: string; id: string; title: string; slides: { id: string }[]; base: unknown };
  assert.equal(art.id, DECK);
  assert.deepEqual(noIds(art), { type: "presentation", title: "בית הקפה השכונתי", slides: slides(3), outline: OUTLINE });
  // D6: המצגת כפי שנקראה — לעדכון המותנה במסד
  assert.deepEqual(base, { title: deckRow.title, slides: deckRow.slides });
  // היו 2 שקופיות ועכשיו 3 — הזהות לא ברורה, וכל השקופיות מקבלות מזהים חדשים (החלטה של אמיר)
  assert.ok(art.slides.every((x) => isUuid(x.id) && !DECK_SLIDE_IDS.includes(x.id)));
  assert.equal((f.p_output as { fixed: number }).fixed, 2);
});

test("תיקון שלא שינה את מספר השקופיות: כל שקופית שומרת את המזהה שלה לפי מקום (D1)", async () => {
  model.replies.presentation = JSON.stringify({ ...deck(2), slides: [{ ...slides(1)[0], title: "טענה מתוקנת", notes: "" }, slides(2)[1]] });
  const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", location: "שקופית 1", fix: "לנסח כטענה" }] };
  const r = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
  const art = r.finishes[0].p_artifact as { slides: { id: string; title: string }[] };
  assert.deepEqual(art.slides.map((x) => x.id), DECK_SLIDE_IDS);
  assert.equal(art.slides[0].title, "טענה מתוקנת");
  // D3: עדכון של מצגת קיימת לא נוגע ב-manifest שנשמר כשהיא נוצרה — התוצר של התיקון בלי source_manifest
  assert.equal("source_manifest" in (r.finishes[0].p_artifact as object), false);
});

test("מזהים שהמודל החזיר לא נשמרים (D1): ביצירת המצגת, ובתיקון שבו מספר השקופיות השתנה — כל שקופית מקבלת מזהה מהשרת", async () => {
  const MODEL_ID = "aaaaaaaa-0000-4000-8000-000000000001";
  const withIds = (n: number) => JSON.stringify({ ...deck(n), slides: slides(n).map((x, i) => ({ id: i ? `aaaaaaaa-0000-4000-8000-00000000000${i + 1}` : MODEL_ID, ...x })) });
  model.replies.presentation = withIds(3);
  const made = await advance({
    claim: claimed("deck", "presentation"),
    tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [stepRow("names", "names", { approval: { name: "פינה" } }), stepRow("deck", "presentation", { status: "running" })] },
  });
  const created = (made.finishes[0].p_artifact as { slides: { id: string }[] }).slides;
  assert.ok(created.length === 3 && created.every((x) => isUuid(x.id) && !x.id.startsWith("aaaaaaaa-")), JSON.stringify(created));
  // תיקון: היו 2, המודל מחזיר 3 עם מזהים משלו
  const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", fix: "להוסיף שקופית סיום" }] };
  const fixed = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
  const after = (fixed.finishes[0].p_artifact as { slides: { id: string }[] }).slides;
  assert.ok(after.length === 3 && after.every((x) => isUuid(x.id) && !x.id.startsWith("aaaaaaaa-") && !DECK_SLIDE_IDS.includes(x.id)), JSON.stringify(after));
});

test("מצגת ישנה עם מזהה מטיפוס אחר (id: 1, id: null — נשמרה לפני D1): הביקורת והתיקון עובדים, ולא deck_missing; התיקון נותן מזהים תקינים", async () => {
  const legacy = { ...deckRow, slides: slides(2).map((x, i) => ({ id: i ? null : 1, ...x })) };
  model.replies.reviewer = JSON.stringify({ verdict: "pass", criteria: [], issues: [] });
  const reviewed = await advance({ claim: claimed("review", "review"), tables: { ...reviewTables(), presentations: [legacy] } });
  assert.deepEqual(reviewed.outcome, { status: "ran", key: "review", ok: true });
  assert.deepEqual((model.requests[0].data?.artifact as Row).deck, { title: deckRow.title, ...OUTLINE, slides: slides(2) }, "בלי המזהים הישנים");
  model.replies.presentation = JSON.stringify(deck(2));
  const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", fix: "לנסח כטענה" }] };
  const fixed = await advance({ claim: claimed("fix", "fix"), tables: { ...reviewTables([stepRow("review", "review", { output: report })]), presentations: [legacy] } });
  const after = (fixed.finishes[0].p_artifact as { slides: { id: string }[] }).slides;
  assert.ok(after.length === 2 && after.every((x) => isUuid(x.id)) && after[0].id !== after[1].id, JSON.stringify(after));
});

// ---------- D6: הביקורת רושמת מה בדקה, וסבב התיקון לא מתקן גרסה אחרת ולא דורס עריכה

// המצגת כפי שהיא נשלחת ל-Reviewer: מהעמודות שלה, בלי מזהים (outlineForModel)
const deckSeen = (row: { title: string; slides: unknown[]; outline: unknown }) => contentHash(outlineForModel(deckFromColumns(row) as never));

test("D6: הביקורת רושמת מה בדקה — מזהה המצגת וה-hash של מה שנשלח ל-Reviewer (בלי מזהי השקופיות)", async () => {
  model.replies.reviewer = JSON.stringify({ verdict: "pass", criteria: [], issues: [] });
  const r = await advance({ claim: claimed("review", "review"), tables: reviewTables() });
  const out = r.finishes[0].p_output as { verdict: string; reviewed: { artifact_id: string; content_hash: string } };
  assert.equal(out.verdict, "pass");
  assert.deepEqual(out.reviewed, { artifact_id: DECK, content_hash: deckSeen(deckRow) });
  assert.equal(out.reviewed.content_hash, contentHash((model.requests[0].data?.artifact as Row).deck), "אותו hash של מה שהמודל קיבל");
});

test("D6: סבב התיקון, כשהמצגת לא השתנתה מאז הביקורת — קורא למודל, ושולח base (המצגת כפי שנקראה) לעדכון המותנה", async () => {
  const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", fix: "לנסח כטענה" }], reviewed: { artifact_id: DECK, content_hash: deckSeen(deckRow) } };
  const r = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
  assert.equal(model.requests.length, 1);
  const f = r.finishes[0];
  assert.equal(f.p_skip_reason, undefined, "בלי סיבת דילוג");
  assert.deepEqual((f.p_artifact as { base: unknown }).base, { title: deckRow.title, slides: deckRow.slides });
});

test("D6: המצגת נערכה אחרי הביקורת (hash אחר או מצגת אחרת) — בלי קריאה למודל, השלב מדולג עם deck_changed ובלי תוצר", async () => {
  const variants = [
    { artifact_id: DECK, content_hash: "f".repeat(64) },
    { artifact_id: "99999999-9999-4999-8999-999999999999", content_hash: deckSeen(deckRow) },
  ];
  for (const reviewed of variants) {
    model.requests = [];
    const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", fix: "x" }], reviewed };
    const r = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
    assert.equal(model.requests.length, 0, "בלי קריאה למודל");
    const f = r.finishes[0];
    assert.equal(f.p_ok, true);
    assert.equal(f.p_skip_reason, "deck_changed");
    assert.equal(f.p_artifact, null);
    assert.equal(f.p_cost, null);
    assert.deepEqual(r.outcome, { status: "ran", key: "fix", ok: true });
  }
});

test("D6: ביקורת מלפני D6 (בלי reviewed) — סבב התיקון רץ כמו קודם; והעדכון המותנה במסד עדיין מגן", async () => {
  const report = { verdict: "revise", criteria: [], issues: [{ severity: "major", fix: "x" }] };
  const r = await advance({ claim: claimed("fix", "fix"), tables: reviewTables([stepRow("review", "review", { output: report })]) });
  assert.equal(model.requests.length, 1);
  assert.ok((r.finishes[0].p_artifact as { base?: unknown }).base, "base נשלח גם כאן");
});

test("reviewedDeck: קורא את reviewed מפלט הביקורת, ומחזיר null לצורה לא תקינה (U3)", () => {
  const h = "a".repeat(64);
  assert.deepEqual(reviewedDeck({ reviewed: { artifact_id: DECK, content_hash: h } }), { artifactId: DECK, contentHash: h });
  for (const bad of [null, "x", {}, { reviewed: null }, { reviewed: { artifact_id: DECK } }, { reviewed: { artifact_id: 5, content_hash: h } }, { reviewed: { artifact_id: DECK, content_hash: "XYZ" } }]) {
    assert.equal(reviewedDeck(bad), null, JSON.stringify(bad));
  }
});

// ---------- כשלים כלליים

test("חריגה באמצע (תקלה במסד) — internal, נרשם בלוג; הפרויקט נמחק — project_missing", async () => {
  const r = await advance({ claim: claimed("review", "review"), tables: reviewTables(), failTable: "presentations" });
  assert.equal(r.finishes[0].p_error_code, "internal");
  assert.ok(r.errors.some((e) => e.includes("[runs] run review") && e.includes("boom for test")), r.errors.join(" | "));

  const gone = await advance({ claim: claimed("names", "names"), tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [], projects: [] } });
  assert.equal(gone.finishes[0].p_error_code, "project_missing");
});

test("תוכנית שמורה שלא עוברת בדיקה — internal, בלי קריאה למודל", async () => {
  const r = await advance({ claim: claimed("names", "names"), tables: { workflow_runs: [{ ...runRow(LAUNCH), plan: { template: "launch" } }], workflow_steps: [] } });
  assert.equal(r.finishes[0].p_error_code, "internal");
  assert.equal(model.requests.length, 0);
  assert.ok(r.errors.some((e) => e.includes("התוכנית השמורה לא עוברת בדיקה")));
});

test("הסיום לא נרשם (ה-lease פג בזמן הביצוע) — lease_lost, ולא דיווח על הצלחה", async () => {
  const r = await advance({ claim: claimed("names", "names"), finished: false, tables: { workflow_runs: [runRow(LAUNCH)], workflow_steps: [] } });
  assert.deepEqual(r.outcome, { status: "lease_lost", key: "names" });
  assert.ok(r.errors.some((e) => e.includes("התוצאה לא נרשמה")));
});
