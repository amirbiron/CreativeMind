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

test("כל המקרים נטענים: 25 ל-Copilot — 20 ועוד חמישה לכלים של שלב 6 — 5 לכל מוח סטודיו (המפרט V2, \"מדידה\") ו-8 לעורך — 5 ועוד אחד לכל פעולה של שלב 5 — מזהים ייחודיים, ולכל אחד נבנית בקשה", () => {
  const fixtures = loadFixtures(FIXTURES);
  const bySuite = Object.fromEntries(SUITES.map((s) => [s, fixtures.filter((f) => f.suite === s).length]));
  assert.deepEqual(bySuite, { copilot: 25, presentation: 5, storyboard: 5, image: 5, document: 8 });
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
  rejects(VALID.replace("context: { task: chat }", "context: { task: poems }"), /writing, ideas או chat/);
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
