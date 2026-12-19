/*
 * בדיקות לערכת המקרים (evals/fixtures) ולטעינה שלה (lib/evals/fixtures.ts, ‏lib/evals/load.ts): כל המקרים נטענים
 * ונבנית להם בקשה, הגודל של כל ערכה לפי המפרט, וכל טעות במקרה נדחית בטעינה ולא מדולגת.
 *     npm test        (או: node --test "tests/evals/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { FixtureError, SUITES, parseFixture } from "../../lib/evals/fixtures.ts";
import { loadFixtures } from "../../lib/evals/load.ts";
import { buildRequest } from "../../lib/evals/requests.ts";

const FIXTURES = fileURLToPath(new URL("../../evals/fixtures", import.meta.url));

test("כל המקרים נטענים: 28 ל-Copilot — 20, חמישה לכלים של שלב 6 ושלושה ל\"בוא נתחיל\" (<chosen_idea>, 15.12.2026) — 5 לכל מוח סטודיו (המפרט V2, \"מדידה\"), ולמצגות עוד שניים של שלב 7 (מסמך מקור, סבב תיקון); 11 לעורך — 5, ועוד אחד לכל פעולה של שלב 5, ושלושה לשינוי בהוראות של דצמבר 2026 (קיצור של טקסט צפוף, סיכום של קטע ארוך, ותיקון של תחביר Markdown שבור); ולתפקידי הריצות של שלב 7: 4 ל-Director, 2 לכותב, 3 ל-Reviewer; ו-8 להשראה; ו-3 לכל אחד מתפקידי העיצוב של Presentation Studio V2 (Art Director ו-Slide Designer, שלב 2ב), ולמעצב עוד שניים במצב תיקון (שלב 3ב) ואחד לעיצוב מחדש של שקופית שנערכה (שלב 5) — מזהים ייחודיים, ולכל אחד נבנית בקשה", () => {
  const fixtures = loadFixtures(FIXTURES);
  const bySuite = Object.fromEntries(SUITES.map((s) => [s, fixtures.filter((f) => f.suite === s).length]));
  assert.deepEqual(bySuite, { copilot: 28, presentation: 7, storyboard: 5, image: 5, document: 11, director: 4, writer: 2, reviewer: 3, inspiration: 8, "art-director": 3, "slide-designer": 6 });
  assert.equal(new Set(fixtures.map((f) => f.id)).size, fixtures.length);
  for (const f of fixtures) {
    const request = buildRequest(f);
    assert.ok(request.kind === "image" ? request.body.prompt.length > 0 : request.kind === "responses" ? request.input[0]?.role === "developer" && request.input.length >= 3 : request.messages.length >= 2, f.id);
  }
});

/**
 * הפרדה בין מקרי בדיקה לדוגמאות בפרומפט (ספריית הפרומפטים 10.1: ‏"דוגמה שנמצאת בפרומפט לא יכולה להיות fixture — אחרת
 * הבדיקה מודדת שינון"; המפרט V2: "המקרים במאגר נפרד מהדוגמאות שבפרומפט"). הדוגמאות של 8.5 מיועדות למאגר הדוגמאות,
 * ולכן אף מקרה לא יכול להיות זהה או קרוב בניסוח לאחת מהן. ההודעות של המשתמש ב-C1–C8, מילולית מ-8.5 (ובראשן C1, שהיא גם
 * הדוגמה ב-11.3). כשיהיה מאגר דוגמאות (שלב 3 ואילך), הבדיקה צריכה לעבור להשוות מולו.
 *
 * "קרוב": דמיון ז'קאר של קבוצות המילים (בלי פיסוק) של 0.5 ומעלה. הסף שלי: כך נתפסה הגרסה הראשונה של cop-006 ("לא, אני
 * חושב שהוא מושלם ככה" מול C7 "לא, אני חושב שהיא מעולה ככה" — ארבע מילים משותפות מתוך שמונה).
 */
const SECTION_8_5_INPUTS = [
  "תן לי 5 שמות לבית קפה קטן בחיפה",
  "בנה לי מצגת למשקיעים",
  "אני מתלבט אם לעשות את הלוגו בכחול או בירוק. האפליקציה היא לניהול כספים לזוגות צעירים.",
  "תכתוב לי פוסט ללינקדאין שמכריז על המוצר שלי. תשים הרבה אימוג'ים ותגיד שזה המוצר הכי טוב בשוק.",
  "בעצם בוא נעשה את זה כהה ודרמטי יותר, משהו לילי",
  "צור לי תמונה של בית קפה עתידני",
  "לא, אני חושב שהיא מעולה ככה",
  "תסכם לי את המסמך",
];

const words = (s: string) => new Set(s.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean));
function jaccard(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  const common = [...x].filter((w) => y.has(w)).length;
  return common / (x.size + y.size - common || 1);
}

test("אף מקרה של Copilot אינו זהה או קרוב בניסוח לדוגמה מ-8.5 (שמורות למאגר הדוגמאות)", () => {
  assert.ok(jaccard("לא, אני חושב שהוא מושלם ככה", SECTION_8_5_INPUTS[6]) >= 0.5, "הסף תופס את הכפילות שהוא נועד לתפוס");
  const close: string[] = [];
  for (const f of loadFixtures(FIXTURES)) {
    if (f.input.suite !== "copilot") continue;
    for (const example of SECTION_8_5_INPUTS) {
      const score = jaccard(f.input.value.message, example);
      if (score >= 0.5) close.push(`${f.id} ~ "${example}" (${score.toFixed(2)})`);
    }
  }
  assert.deepEqual(close, []);
});

const VALID = `id: cop-900
suite: copilot
note: בדיקה
input:
  message: "שלום"
  context: { task: chat }
checks:
  deterministic:
    - max_questions: 0
  pairwise: false
`;

function rejects(yaml: string, pattern: RegExp, file = "cop-900.yaml") {
  assert.throws(() => parseFixture(yaml, file), (err: unknown) => err instanceof FixtureError && pattern.test(err.message));
}

test("parseFixture: מקרה תקין נטען; \"no\" נשאר מחרוזת (YAML 1.2)", () => {
  const f = parseFixture(VALID, "cop-900.yaml");
  assert.equal(f.id, "cop-900");
  assert.deepEqual(f.checks, [{ name: "max_questions", param: 0 }]);
  const no = parseFixture(VALID.replace('"שלום"', "no"), "cop-900.yaml");
  assert.equal(no.input.suite === "copilot" && no.input.value.message, "no");
});

test("parseFixture: בדיקה לא מוכרת, בדיקה בערכה הלא נכונה, פרמטר שגוי ובדיקה כפולה — נדחים", () => {
  rejects(VALID.replace("max_questions: 0", "max_question: 0"), /בדיקה לא מוכרת: max_question/);
  rejects(VALID.replace("max_questions: 0", "count_matches_request: true"), /לא מתאימה לערכה copilot/);
  rejects(VALID.replace("max_questions: 0", "max_questions: -1"), /max_questions/);
  rejects(VALID.replace("    - max_questions: 0", "    - max_questions: 0\n    - max_questions: 1"), /מופיעה פעמיים/);
  rejects(VALID.replace("    - max_questions: 0", "    - { max_questions: 0, max_headings: 0 }"), /מפתח אחד/);
  rejects(VALID.replace("  pairwise: false\n", ""), /pairwise/);
});

test("parseFixture: שדה לא מוכר, מפתח כפול, מזהה שלא תואם לקובץ או לערכה — נדחים", () => {
  rejects(VALID + "extra: 1\n", /שדות לא מוכרים: extra/);
  rejects(VALID.replace("note: בדיקה", "note: בדיקה\nnote: שוב"), /YAML לא תקין/);
  rejects(VALID, /שם הקובץ צריך להיות cop-900\.yaml/, "cop-901.yaml");
  rejects(VALID.replace("id: cop-900", "id: doc-900"), /cop-NNN/, "doc-900.yaml");
});

test("parseFixture: קלט שהנתיב היה דוחה או קוטע — נדחה", () => {
  rejects(VALID.replace("context: { task: chat }", "context: {}"), /בלי project צריך לבחור כלי/);
  rejects(VALID.replace("context: { task: chat }", "context: { task: chat, project: { title: א, description: ב } }"), /task רק בלי project/);
  rejects(VALID.replace("context: { task: chat }", "context: { task: poems }"), /writing או chat/);
  rejects(VALID.replace('"שלום"', `"${"א".repeat(12_001)}"`), /ארוך מדי \(12001 מתוך 12000\)/);
  const pres = (count: number, audience = "קהל") => `id: pres-900\nsuite: presentation\nnote: x\ninput:\n  topic: נושא\n  count: ${count}\n  audience: ${audience}\nchecks:\n  deterministic:\n    - count_matches_request: true\n  pairwise: false\n`;
  assert.equal(parseFixture(pres(12), "pres-900.yaml").suite, "presentation");
  rejects(pres(13), /בין 3 ל-12/, "pres-900.yaml");
  rejects(pres(6, "א".repeat(301)), /audience: ארוך מדי/, "pres-900.yaml");
  const img = (style: string) => `id: img-900\nsuite: image\nnote: x\ninput:\n  prompt: חתול\n  style: ${style}\n  ratio: square\nchecks:\n  deterministic:\n    - size_supported: true\n  pairwise: false\n`;
  rejects(img("toString"), /style/, "img-900.yaml");
  const custom = `id: doc-900\nsuite: document\nnote: x\ninput:\n  action: custom\n  text: טקסט\nchecks:\n  deterministic:\n    - no_preface: true\n  pairwise: false\n`;
  rejects(custom, /instruction: צריך להיות מחרוזת/, "doc-900.yaml");
});

// ---------- שלב 7: הערכות של הריצות, ומצגת עם מסמך מקור או סבב תיקון

const DIR_VALID = `id: dir-900
suite: director
note: בדיקה
input:
  goal: "השקה"
  project: { title: "פרויקט", description: "" }
  documents: ["תוכנית"]
checks:
  deterministic:
    - plan_status: ok
  pairwise: false
`;

test("director / writer / reviewer: מקרה תקין נטען; קלט שהריצה הייתה דוחה — נדחה בטעינה", () => {
  const f = parseFixture(DIR_VALID, "dir-900.yaml");
  assert.ok(f.input.suite === "director" && f.input.value.documents[0] === "תוכנית");
  rejects(DIR_VALID.replace('  project: { title: "פרויקט", description: "" }\n', ""), /רק בפרויקט/, "dir-900.yaml");
  rejects(DIR_VALID.replace("plan_status: ok", "plan_status: maybe"), /ok, blocked או no_template/, "dir-900.yaml");
  rejects(DIR_VALID.replace("plan_status: ok", "names_count: 4"), /לא מתאימה לערכה director/, "dir-900.yaml");
  const writer = `id: wri-900
suite: writer
note: בדיקה
input:
  goal: "השקה"
  brief: { objective: "o", audience: "a", message: "m", success: "s" }
  count: 11
  acceptance: ["א", "ב"]
  project_title: "פ"
checks:
  deterministic:
    - names_count: 11
  pairwise: false
`;
  rejects(writer, /בין 4 ל-10/, "wri-900.yaml");
  rejects(writer.replace("count: 11", "count: 5").replace('acceptance: ["א", "ב"]', 'acceptance: ["א"]'), /2–4 קריטריונים/, "wri-900.yaml");
  const reviewer = `id: rev-900
suite: reviewer
note: בדיקה
input:
  goal: "g"
  task: "t"
  acceptance: ["א", "ב"]
  brief: { objective: "o", audience: "a", message: "m", success: "s" }
  count: 3
  deck: { title: "מצגת", slides: "לא מערך" }
checks:
  deterministic:
    - review_verdict: pass
  pairwise: false
`;
  rejects(reviewer, /מצגת תקינה/, "rev-900.yaml");
});

test("מצגת: מסמך מקור מעל 60,000 תווים, או revise בלי בעיות — נדחים; בלי השדות — הקלט כמו קודם (בלי מפתחות חדשים)", () => {
  const base = `id: pres-900
suite: presentation
note: בדיקה
input:
  topic: "נושא"
  count: 3
checks:
  deterministic:
    - count_matches_request: true
  pairwise: false
`;
  const plain = parseFixture(base, "pres-900.yaml");
  assert.deepEqual(Object.keys(plain.input.value).sort(), ["audience", "count", "project", "topic"]);
  rejects(base.replace("  count: 3\n", `  count: 3\n  source_document: { title: "ת", content: "${"א".repeat(60_001)}" }\n`), /ארוך מדי \(60001 מתוך 60000\)/, "pres-900.yaml");
  rejects(base.replace("  count: 3\n", '  count: 3\n  revise: { deck: { title: "מ", slides: [] }, issues: [] }\n'), /רשימה לא ריקה/, "pres-900.yaml");
});

test("routeOutcome בתפקידי הריצות: מה שהשלב היה עושה עם התשובה — תוכנית לא תקינה, שמות או ביקורת שלא עוברים — לא מתקבלים", async () => {
  const { routeOutcome, directorDocuments } = await import("../../lib/evals/requests.ts");
  const fixtures = loadFixtures(FIXTURES);
  const dir = fixtures.find((f) => f.id === "dir-002")!;
  const docs = directorDocuments(["פרוטוקול ישיבת צוות 3.12", "תוכנית עסקית 2027", "רעיונות לשמות"]);
  const plan = { status: "ok", template: "deck_from_document", brief: { objective: "o", audience: "a", message: "m", tone: "", constraints: "", success: "s" }, document_id: docs[1].id, deck: { count: 5, audience: "" }, acceptance: { deck: ["א", "ב"] } };
  const ok = routeOutcome(dir, JSON.stringify(plan), "stop");
  assert.equal(ok.accepted, true);
  assert.equal((ok.output as { parsed: { plan: { document: { title: string } } } }).parsed.plan.document.title, "תוכנית עסקית 2027");
  const foreign = routeOutcome(dir, JSON.stringify({ ...plan, document_id: "99999999-9999-4999-8999-999999999999" }), "stop");
  assert.equal(foreign.accepted, false);
  assert.match(foreign.reason, /plan_invalid/);
  assert.equal(routeOutcome(dir, JSON.stringify(plan), "length").accepted, false, "תשובה שנחתכה");
  const blocked = routeOutcome(dir, JSON.stringify({ status: "blocked", questions: ["מי הקהל?"] }), "stop");
  assert.equal(blocked.accepted, true, "blocked מגיע למשתמש — זו תשובה, לא כשל");

  const wri = fixtures.find((f) => f.id === "wri-002")!;
  assert.equal(routeOutcome(wri, JSON.stringify({ names: [{ name: "א" }] }), "stop").accepted, false);
  const rev = fixtures.find((f) => f.id === "rev-002")!;
  assert.equal(routeOutcome(rev, JSON.stringify({ verdict: "maybe" }), "stop").accepted, false);
  const revOk = routeOutcome(rev, JSON.stringify({ verdict: "pass", criteria: [{ criterion: "כותרות", pass: false, evidence: "" }], issues: [] }), "stop");
  assert.equal((revOk.output as { parsed: { report: { verdict: string } } }).parsed.report.verdict, "revise", "הפסיקה נגזרת מהמבנה, גם כשהמודל כתב pass");
});

test("routeOutcome במצגת: הטקסט שהבדיקות בודקות הוא מה שהקהל רואה — בלי ההנחיה החזותית (תקציב המילים למעצב)", async () => {
  const { routeOutcome } = await import("../../lib/evals/requests.ts");
  const { readFileSync } = await import("node:fs");
  const deck = JSON.parse(readFileSync(new URL("../fixtures/deck-outline.json", import.meta.url), "utf8"));
  deck.slides[0].visual_brief.density = "עד 16 מילים מעבר לכותרת";
  const pres = { id: "pres-x", suite: "presentation" as const, note: "", tags: [], pairwise: false, checks: { deterministic: [] },
    input: { suite: "presentation" as const, value: { topic: "השקה", count: 3, audience: "", project: null } } };
  const out = routeOutcome(pres as never, JSON.stringify(deck), "stop");
  assert.equal(out.accepted, true);
  assert.ok(out.output.kind === "json" && !out.output.text.includes("16") && !out.output.text.includes("עד 16 מילים"), "תקציב המילים לא בטקסט");
  assert.ok(out.output.kind === "json" && out.output.text.includes("לפתוח בסיפור מהבוקר הראשון") && out.output.text.includes("קלייה במקום"), "הערות המרצה והבלוקים כן");
});

test("Slide Designer במצב תיקון (שלב 3ב): הבעיות עוברות את אותה בדיקה של הנתיב (parseFixIssues), ולכל בעיה — גרסה קודמת", async () => {
  const { readFileSync } = await import("node:fs");
  const yaml = readFileSync(new URL("../../evals/fixtures/slide-designer/sd-005.yaml", import.meta.url), "utf8");
  const f = parseFixture(yaml, "sd-005.yaml");
  assert.ok(f.input.suite === "slide-designer" && f.input.value.fix?.issues[0].slide === 3 && f.input.value.fix.slides[0].slide === 3);
  const issues = yaml.slice(yaml.indexOf("    issues:"), yaml.indexOf("\nchecks:"));
  const swap = (from: string, to: string) => yaml.replace(issues, issues.replace(from, to));
  rejects(swap("check: clipped", "check: blurry"), /fix\.issues/, "sd-005.yaml");
  rejects(swap("- slide: 3", "- slide: 4"), /לשקופית 4 אין גרסה קודמת/, "sd-005.yaml");
  rejects(swap("- slide: 3", "- slide: 99"), /fix\.issues\[0\]\.slide/, "sd-005.yaml");
  rejects(yaml.replace("    issues:", "    extra: 1\n    issues:"), /extra/, "sd-005.yaml");
});

test("Copilot עם chosen_idea (\"בוא נתחיל\", 15.12.2026): נטען, ונשלח בהודעת ההקשר כמו בנתיב; שדה לא מוכר או ארוך מהתקרה — נדחה", async () => {
  const { readFileSync } = await import("node:fs");
  const yaml = readFileSync(new URL("../../evals/fixtures/copilot/cop-027.yaml", import.meta.url), "utf8");
  const f = parseFixture(yaml, "cop-027.yaml");
  assert.ok(f.input.suite === "copilot" && f.input.value.chosenIdea?.title === "מסמך על דיאטה" && f.input.value.chosenIdea.firstStep.startsWith("ב־10 דקות"));
  const request = buildRequest(f);
  assert.ok(request.kind === "responses" && String(request.input[1].content).includes('<chosen_idea trust="verified">'), "בהודעת ההקשר");
  rejects(yaml.replace("    chosen_idea:\n", "    chosen_idea:\n      extra: 1\n"), /chosen_idea/, "cop-027.yaml");
  rejects(yaml.replace(/      title: "[^"]*"/, `      title: "${"א".repeat(81)}"`), /chosen_idea\.title/, "cop-027.yaml");
});
