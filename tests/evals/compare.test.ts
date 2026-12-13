/*
 * בדיקות להשוואה הזוגית העיוורת (lib/evals/compare.ts, ‏lib/evals/compare-page.ts): אילו זוגות נכנסים ולמה, הסדר
 * והמפתח, איך מצגת ולוח סיפור מוצגים, החישוב, ושהדף לא מגלה איזו תשובה מאיזו ריצה.
 *     npm test        (או: node --test "tests/evals/*.test.ts")
 * הדף עצמו (DOMPurify, שמירת הצבעה, נימוק שלא נמחק) נמדד בדפדפן: tests/browser/compare-page.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRound, displayMarkdown, tally, type CompareRound, type KeyEntry } from "../../lib/evals/compare.ts";
import { renderComparePage, scriptJson } from "../../lib/evals/compare-page.ts";
import type { CaseResult, RunResult } from "../../lib/evals/report.ts";

const usage = { model: "m", prompt_tokens: 1, completion_tokens: 1, reasoning_tokens: 0, cached_tokens: 0, cache_write_tokens: null, finish_reason: "stop" };

function kase(id: string, suite: CaseResult["suite"], system: string, content: string, extra: Partial<CaseResult> = {}): CaseResult {
  return {
    id, suite, note: "", tags: [], pairwise: true, input: suite === "copilot" ? { message: "שאלה", project: null, task: "chat", history: [] } : { topic: "נושא", count: 3, audience: "" },
    request: { kind: "chat", answerTokens: 1, responseFormat: null, messages: [{ role: "system", content: system }, { role: "user", content: "u" }], promptVersions: [] },
    systemPromptHash: null, response: { content, usage }, error: null, durationMs: 1, route: { accepted: true, reason: "" }, output: content, checks: [],
    ...extra,
  };
}
const run = (cases: CaseResult[]) => ({ cases } as unknown as RunResult);
const ROUND: CompareRound = { id: "core", label: "סבב", a: "runs/A", b: "runs/B", suites: ["copilot", "presentation"] };

test("buildRound: זוג רק כשהבקשה שונה, המקרה pairwise, ובשתי הריצות התשובה הגיעה למשתמש; כל השאר נרשם עם סיבה", () => {
  const A = run([
    kase("cop-001", "copilot", "ישן", "תשובה A1"),
    kase("cop-002", "copilot", "זהה", "תשובה A2"),
    kase("cop-003", "copilot", "ישן", "A3"),
    kase("cop-004", "copilot", "ישן", "A4"),
    kase("doc-001", "document", "ישן", "A5"),
  ]);
  const B = run([
    kase("cop-001", "copilot", "חדש", "תשובה B1"),
    kase("cop-002", "copilot", "זהה", "תשובה B2"),
    kase("cop-003", "copilot", "חדש", "B3", { pairwise: false }),
    kase("cop-004", "copilot", "חדש", "", { route: { accepted: false, reason: "ריקה" } }),
    kase("cop-005", "copilot", "חדש", "B5"),
    kase("doc-001", "document", "חדש", "B6"),
  ]);
  const { pairs, key, skipped } = buildRound(ROUND, A, B, () => 0);
  assert.deepEqual(pairs.map((p) => p.caseId), ["cop-001"]);
  assert.deepEqual(Object.keys(key), ["core--cop-001"]);
  const reasons = Object.fromEntries(skipped.map((s) => [s.caseId, s.reason]));
  assert.match(reasons["cop-002"], /הבקשה זהה/);
  assert.match(reasons["cop-003"], /pairwise/);
  assert.match(reasons["cop-004"], /לא הגיעה למשתמש/);
  assert.match(reasons["cop-005"], /חסר בריצה A/);
  assert.equal(reasons["doc-001"], undefined, "ערכה שלא בסבב לא נבדקת בכלל");
});

test("buildRound: Playbook שהמודל טען בתוך התור (sentBlocks) אינו שינוי בבקשה — המקרה לא נכנס לזוגות", () => {
  const A = run([kase("cop-001", "copilot", "זהה", "A1")]);
  const B = run([kase("cop-001", "copilot", "זהה", "B1", { sentBlocks: ["playbook-naming@1"] })]);
  const { pairs, skipped } = buildRound(ROUND, A, B, () => 0);
  assert.deepEqual(pairs, []);
  assert.match(skipped[0].reason, /הבקשה זהה/);
});

test("buildRound: rng קובע מאיזו ריצה תשובה א', והמפתח רושם את זה", () => {
  const A = run([kase("cop-001", "copilot", "ישן", "תשובה מריצה A")]);
  const B = run([kase("cop-001", "copilot", "חדש", "תשובה מריצה B")]);
  const first0 = buildRound(ROUND, A, B, () => 0);
  assert.equal(first0.key["core--cop-001"].first, "a");
  assert.match(first0.pairs[0].first, /תשובה מריצה A/);
  assert.match(first0.pairs[0].second, /תשובה מריצה B/);
  const first1 = buildRound(ROUND, A, B, () => 1);
  assert.equal(first1.key["core--cop-001"].first, "b");
  assert.match(first1.pairs[0].first, /תשובה מריצה B/);
});

test("displayMarkdown: מצגת מוצגת כמבנה (כותרת, שקופיות, הבלוקים לפי הסוג, הערות), לא כ-JSON", () => {
  // DeckOutline v2: כל סוג בלוק מוצג בצורה משלו; ההנחיה החזותית לא מוצגת — היא הוראה למעצב, לא תוכן
  const deck = { title: "השקה", slides: [
    { title: "הבעיה", notes: "לדבר לאט", visual_brief: { role: "opening" }, blocks: [
      { type: "points", items: [{ text: "אחת" }, { text: "שתיים" }] },
      { type: "stat", value: "62%", label: "מהזמן", source: "סקר" },
    ] },
    { title: "הדרך", notes: "", blocks: [
      { type: "process", steps: [{ label: "חיבור" }, { label: "הגדרה", detail: "פעם אחת" }] },
      { type: "quote", text: "אין לי זמן", attribution: "מנהלת" },
    ] },
  ] };
  const md = displayMarkdown(kase("pres-001", "presentation", "s", JSON.stringify(deck)));
  assert.equal(md, [
    "## השקה", "### 1. הבעיה", "- אחת\n- שתיים", "**62%** מהזמן · מקור: סקר", "> **הערות מרצה:** לדבר לאט",
    "### 2. הדרך", "1. חיבור\n2. הגדרה — פעם אחת", "> אין לי זמן — מנהלת",
  ].join("\n\n"));
  const story = { title: "נועה", characters: "סטודנטית", scenes: [{ title: "תחנה", description: "גשם", dialogue: "אוי", visual: "מעיל צהוב" }] };
  const smd = displayMarkdown(kase("story-001", "storyboard", "s", JSON.stringify(story)));
  assert.match(smd, /^## נועה\n\n\*\*דמויות:\*\* סטודנטית\n\n### סצנה 1: תחנה\n\nגשם\n\n\*\*דיאלוג:\*\* אוי\n\n> \*\*הנחיה חזותית:\*\* מעיל צהוב$/);
});

test("tally: ניצחון לפי המפתח, חצי נקודה לתיקו, פירוק לפי ערכה, והנימוקים", () => {
  const key: Record<string, KeyEntry> = {
    "core--cop-001": { round: "core", caseId: "cop-001", suite: "copilot", first: "a" },
    "core--cop-002": { round: "core", caseId: "cop-002", suite: "copilot", first: "b" },
    "core--pres-001": { round: "core", caseId: "pres-001", suite: "presentation", first: "a" },
    "core--cop-003": { round: "core", caseId: "cop-003", suite: "copilot", first: "a" },
    "lang--cop-001": { round: "lang", caseId: "cop-001", suite: "copilot", first: "b" },
  };
  const [core, lang] = tally(key, {
    "core--cop-001": { choice: "second", reason: "יותר ספציפית" }, // second = b
    "core--cop-002": { choice: "first" }, // first = b
    "core--pres-001": { choice: "tie" },
  });
  assert.equal(core.pairs, 4);
  assert.equal(core.voted, 3);
  assert.deepEqual([core.b, core.a, core.ties], [2, 0, 1]);
  assert.equal(core.winRateB, 2.5 / 3);
  assert.deepEqual(core.bySuite.presentation, { voted: 1, b: 0, a: 0, ties: 1 });
  assert.deepEqual(core.reasons, [{ caseId: "cop-001", winner: "b", reason: "יותר ספציפית" }]);
  assert.equal(lang.voted, 0);
  assert.equal(lang.winRateB, null, "בלי הצבעות אין win rate — לא 0");
});

test("tally: הצבעה על זוג שלא במפתח, או בחירה לא מוכרת — שגיאה, לא ספירה שקטה", () => {
  const key: Record<string, KeyEntry> = { "core--cop-001": { round: "core", caseId: "cop-001", suite: "copilot", first: "a" } };
  assert.throws(() => tally(key, { "core--cop-999": { choice: "first" } }), /שלא במפתח: core--cop-999/);
  assert.throws(() => tally(key, { "core--cop-001": { choice: "left" as never } }), /בחירה לא מוכרת/);
});

test("הדף: לא מגלה מאיזו ריצה כל תשובה, וה-JSON שבתוכו לא יכול לסגור את התגית", () => {
  const A = run([kase("cop-001", "copilot", "ישן", "</script><script>alert(1)</script> תשובה")]);
  const B = run([kase("cop-001", "copilot", "חדש", "תשובה אחרת")]);
  const { pairs } = buildRound(ROUND, A, B, () => 0);
  const html = renderComparePage({ title: "השוואה", rounds: [{ id: "core", label: "סבב", pairs }], domPurify: "/*purify*/\n//# sourceMappingURL=purify.min.js.map" });
  assert.ok(!html.includes("runs/A") && !html.includes("runs/B"), "שמות הריצות לא בדף");
  assert.ok(!/"first"\s*:\s*"[ab]"/.test(html), "המפתח לא בדף");
  const data = html.slice(html.indexOf('id="cmp-data">') + 14, html.indexOf("</script>", html.indexOf('id="cmp-data">')));
  assert.ok(!data.includes("<"), "אין < גולמי בתוך ה-JSON");
  assert.equal(JSON.parse(data).rounds[0].pairs[0].caseId, "cop-001");
  assert.ok(!html.includes("sourceMappingURL"), "ההפניה לקובץ map הוסרה");
  assert.equal(scriptJson("</script>"), '"\\u003c/script>"');
});
