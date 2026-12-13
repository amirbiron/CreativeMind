/*
 * בדיקות לקוד הטהור של הריצות (שלב 7): התוכנית והבדיקה שלה (lib/runs/plan.ts), השלבים של כל תבנית, הערכת העלות, והפענוח של
 * שלוש התשובות — ה-Director, השמות, והביקורת (lib/runs/*-prompt.ts). תשובה לא צפויה של המודל נעצרת כאן, ולא עוברת הלאה.
 *     npm test   (או: node --test "tests/runs/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { STEP_LABELS, TEMPLATE_FLOW, estimatePercent, parsePlan, planDetails, planEstimateMicros, planSteps, type WorkPlan } from "../../lib/runs/plan.ts";
import { parseDirectorReply } from "../../lib/runs/director-prompt.ts";
import { namesDocument, parseNames } from "../../lib/runs/writer-prompt.ts";
import { parseReview } from "../../lib/runs/reviewer-prompt.ts";

const DOC = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "תוכנית עסקית" };
const brief = { objective: "להשיק בית קפה", audience: "תושבי השכונה", message: "המקום הקבוע שלך", tone: "חם", constraints: "", success: "100 לקוחות בחודש" };
const launchReply = {
  status: "ok", template: "launch", brief,
  names: { count: 6 }, deck: { count: 5, audience: "משקיעים" },
  images: [{ description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape" }, { description: "חזית בית הקפה", style: "illustration", ratio: "square" }],
  acceptance: { names: ["קל להגייה", "בעברית"], deck: ["כותרות טענה", "קריאה לפעולה"], images: ["בלי טקסט", "אור טבעי"] },
  assumptions: [{ text: "הקהל צעיר", impact: "טון קליל" }],
};
const ctx = { goal: "השקת בית קפה", documents: [DOC] };

test("parseDirectorReply: תוכנית השקה תקינה — עם המטרה מההצעה, לא מהמודל", () => {
  const r = parseDirectorReply(JSON.stringify({ ...launchReply, goal: "מטרה שהמודל המציא" }), "stop", ctx);
  assert.equal(r.status, "ok");
  const plan = (r as { plan: WorkPlan }).plan;
  assert.equal(plan.goal, "השקת בית קפה");
  assert.equal(plan.template, "launch");
});

test("parseDirectorReply: מצגת ממסמך — רק מסמך מהרשימה, והשם מהרשימה ולא מהמודל", () => {
  const ok = parseDirectorReply(JSON.stringify({ status: "ok", template: "deck_from_document", brief, document_id: DOC.id, deck: { count: 4, audience: "" }, acceptance: { deck: ["א", "ב"] } }), "stop", ctx);
  assert.equal(ok.status, "ok");
  assert.deepEqual((ok as { plan: { document: unknown } }).plan.document, DOC);
  const foreign = parseDirectorReply(JSON.stringify({ status: "ok", template: "deck_from_document", brief, document_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", deck: { count: 4, audience: "" }, acceptance: { deck: ["א", "ב"] } }), "stop", ctx);
  assert.deepEqual(foreign, { status: "invalid", error: "document_id is not one of the listed documents" });
});

test("parseDirectorReply: blocked עם 1–2 שאלות, no_template עם סיבה; כל השאר — invalid", () => {
  assert.deepEqual(parseDirectorReply('{"status":"blocked","questions":["מי הקהל?"]}', "stop", ctx), { status: "blocked", questions: ["מי הקהל?"] });
  assert.equal(parseDirectorReply('{"status":"blocked","questions":["א","ב","ג"]}', "stop", ctx).status, "invalid");
  assert.deepEqual(parseDirectorReply('{"status":"no_template","reason":"סרטון — אין תבנית"}', "stop", ctx), { status: "no_template", reason: "סרטון — אין תבנית" });
  assert.equal(parseDirectorReply("not json", "stop", ctx).status, "invalid");
  assert.equal(parseDirectorReply(JSON.stringify(launchReply), "length", ctx).status, "invalid", "תשובה שנקטעה");
  assert.equal(parseDirectorReply(JSON.stringify({ ...launchReply, template: "video" }), "stop", ctx).status, "invalid");
});

test("parsePlan: גבולות — שתי תמונות בדיוק, 2–4 קריטריונים, סגנון ויחס מהרשימות, מספרים בטווח", () => {
  const base = { ...launchReply, goal: "g" };
  assert.equal(parsePlan(base).ok, true);
  const bad = (patch: Record<string, unknown>) => parsePlan({ ...base, ...patch });
  assert.equal(bad({ images: [launchReply.images[0]] }).ok, false);
  assert.equal(bad({ acceptance: { ...launchReply.acceptance, deck: ["רק אחד"] } }).ok, false);
  assert.equal(bad({ images: [{ ...launchReply.images[0], style: "anime" }, launchReply.images[1]] }).ok, false);
  assert.equal(bad({ deck: { count: 20, audience: "" } }).ok, false);
  assert.equal(bad({ names: { count: 2 } }).ok, false);
  assert.equal(bad({ brief: { ...brief, objective: "" } }).ok, false, "מטרה חסרה");
  assert.equal(bad({ brief: { ...brief, message: "א".repeat(601) } }).ok, false, "סירוב, לא חיתוך");
});

test("planSteps: השלבים והתלויות קבועים בקוד; סבב התיקון מותנה בביקורת; עצירה אחרי השמות", () => {
  const plan = (parseDirectorReply(JSON.stringify(launchReply), "stop", ctx) as { plan: WorkPlan }).plan;
  const steps = planSteps(plan);
  assert.deepEqual(steps.map((s) => s.key), ["names", "deck", "image_1", "image_2", "review", "fix", "review_2"]);
  assert.deepEqual(steps.map((s) => s.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(steps[0].requires_approval, true);
  assert.deepEqual(steps[1].depends_on, ["names"]);
  assert.deepEqual(steps.filter((s) => s.condition === "review_revise").map((s) => s.key), ["fix", "review_2"]);
  // כל תלות מצביעה על שלב קודם — אין מעגלים, ואין תלות בשלב שלא קיים
  for (const s of steps) for (const d of s.depends_on) assert.ok(steps.find((x) => x.key === d && x.seq < s.seq), `${s.key} → ${d}`);
});

test("הערכת העלות: סכום ההערכות של השלבים, כולל סבב התיקון — ובכרטיס כאחוז מהתקציב היומי", () => {
  const launch = (parseDirectorReply(JSON.stringify(launchReply), "stop", ctx) as { plan: WorkPlan }).plan;
  // כותב 20,000 + מצגת 75,000 + 2 תמונות × 60,000 + ביקורת 20,000 + תיקון 75,000 + ביקורת 20,000 (BUDGET_ESTIMATES, מהמדידה;
  // המצגת — ה-Architect של Presentation Studio V2, ‏presentation@4)
  assert.equal(planEstimateMicros(launch), 330_000);
  assert.equal(estimatePercent(330_000), 33);
  assert.equal(estimatePercent(330_001), 34, "מעוגל למעלה");
  assert.ok(planDetails(launch).some((d) => d.label === "עלות משוערת" && d.value === "עד 33% מהתקציב היומי"));
  const fromDoc = (parseDirectorReply(JSON.stringify({ status: "ok", template: "deck_from_document", brief, document_id: DOC.id, deck: { count: 4, audience: "" }, acceptance: { deck: ["א", "ב"] } }), "stop", ctx) as { plan: WorkPlan }).plan;
  // מצגת 75,000 + ביקורת 20,000 + תיקון 75,000 + ביקורת 20,000
  assert.equal(planEstimateMicros(fromDoc), 190_000);
  assert.ok(planDetails(fromDoc).some((d) => d.label === "מסמך המקור" && d.value === DOC.title));
});

test("parseNames: 4–10 שמות שונים, לכל אחד שם עד 60 תווים; כל השאר — כשל עם סיבה טכנית", () => {
  const names = Array.from({ length: 6 }, (_, i) => ({ name: `שם ${i}`, method: "תיאורי", why: "ברור", risk: "גנרי" }));
  const r = parseNames(JSON.stringify({ names, assumptions: ["קול חם"] }), "stop");
  assert.equal(r.ok, true);
  assert.equal((r as { names: unknown[] }).names.length, 6);
  assert.equal(parseNames(JSON.stringify({ names: names.slice(0, 3) }), "stop").ok, false);
  assert.equal(parseNames(JSON.stringify({ names: [...names, names[0]] }), "stop").ok, false, "שם כפול");
  assert.equal(parseNames(JSON.stringify({ names: [{ name: "א".repeat(61) }, ...names] }), "stop").ok, false);
  assert.equal(parseNames("{", "stop").ok, false);
  assert.equal(parseNames(JSON.stringify({ names }), "length").ok, false);
});

test("namesDocument: מסמך Markdown עם השמות, והתזכורת לבדוק זמינות", () => {
  const doc = namesDocument("בית קפה", [{ name: "פינה", method: "תיאורי", why: "קצר", risk: "נפוץ" }]);
  assert.equal(doc.title, "שמות: בית קפה");
  assert.match(doc.content, /1\. \*\*פינה\*\* — תיאורי\. קצר\n {3}סיכון: נפוץ/);
  assert.match(doc.content, /כדאי לבדוק זמינות ורישום/);
});

test("parseReview: הפסיקה נגזרת מהמבנה — בעיה חמורה או קריטריון שנכשל הם revise, גם כשהמודל כתב pass", () => {
  const issue = { severity: "major", location: "שקופית 2", evidence: "כותרת נושא", why: "לא טענה", fix: "לנסח כטענה" };
  const pass = parseReview(JSON.stringify({ verdict: "pass", criteria: [{ criterion: "א", pass: true, evidence: "" }], issues: [] }), "stop");
  assert.equal(pass.ok && pass.report.verdict, "pass");
  const contradicts = parseReview(JSON.stringify({ verdict: "pass", criteria: [], issues: [issue] }), "stop");
  assert.equal(contradicts.ok && contradicts.report.verdict, "revise", "pass עם בעיה major");
  const failedCriterion = parseReview(JSON.stringify({ verdict: "pass", criteria: [{ criterion: "א", pass: false, evidence: "" }], issues: [] }), "stop");
  assert.equal(failedCriterion.ok && failedCriterion.report.verdict, "revise");
  const onlyMinor = parseReview(JSON.stringify({ verdict: "revise", criteria: [], issues: [{ ...issue, severity: "minor" }] }), "stop");
  assert.equal(onlyMinor.ok && onlyMinor.report.verdict, "pass", "revise בלי שום דבר לתקן");
  assert.equal(parseReview(JSON.stringify({ verdict: "maybe", criteria: [], issues: [] }), "stop").ok, false);
  assert.equal(parseReview(JSON.stringify({ verdict: "revise", criteria: [], issues: [{ ...issue, severity: "preference" }] }), "stop").ok, false);
  assert.equal(parseReview(JSON.stringify({ verdict: "revise", criteria: [], issues: [{ ...issue, fix: "" }] }), "stop").ok, false, "בעיה בלי תיקון");
});

test("TEMPLATE_FLOW: השלבים במילים בעמוד תבניות העבודה — באותו סדר של planSteps (בלי סבב התיקון), ועצירת השמות אחרי השמות", () => {
  const launch = parseDirectorReply(JSON.stringify(launchReply), "stop", ctx);
  const fromDoc = parseDirectorReply(JSON.stringify({ status: "ok", template: "deck_from_document", brief, document_id: DOC.id, deck: { count: 4, audience: "" }, acceptance: { deck: ["א", "ב"] } }), "stop", ctx);
  for (const r of [launch, fromDoc]) {
    assert.equal(r.status, "ok");
    const plan = (r as { plan: WorkPlan }).plan;
    const expected = planSteps(plan).filter((s) => !s.condition).flatMap((s) => [STEP_LABELS[s.key], ...(s.requires_approval ? ["אתם בוחרים שם"] : [])]);
    assert.deepEqual(TEMPLATE_FLOW[plan.template], expected);
  }
});
