/*
 * בדיקות לחישוב העלות (lib/ai/cost.ts) ולזיהוי אדמין (lib/ai/admin.ts) — שלב 7, המכסה לפי עלות. קוד טהור, בלי מסד.
 *     npm test   (או: node --test tests/ai/cost.test.ts)
 * השמירה והסגירה עצמן במסד — tests/db/budget.sql.mjs; המנוע שסוגר לפי סכום הסבבים — tests/ai/chat-engine.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_PRICES, PRICE_LIST_DATE, TEXT_PRICES, imageCostMicros, imageUsage, sumCosts, textCostMicros } from "../../lib/ai/cost.ts";
import { adminUserIds, isAdmin } from "../../lib/ai/admin.ts";
import type { AiUsage } from "../../lib/ai/model.ts";

const usage = (u: Partial<AiUsage>): AiUsage => ({
  model: "gpt-6.2-sol", prompt_tokens: 0, completion_tokens: 0, reasoning_tokens: null, cached_tokens: null, cache_write_tokens: null, finish_reason: "stop", ...u,
});

test("המחירון: מתוארך, והמחירים של הדף הרשמי (9.12.2026)", () => {
  assert.equal(PRICE_LIST_DATE, "2026-12-09");
  assert.deepEqual(
    { input: TEXT_PRICES["gpt-6.2-sol"].input, cached: TEXT_PRICES["gpt-6.2-sol"].cached, write: TEXT_PRICES["gpt-6.2-sol"].cacheWrite, output: TEXT_PRICES["gpt-6.2-sol"].output },
    { input: 2, cached: 0.1, write: 2.5, output: 10 },
  );
  assert.deepEqual(IMAGE_PRICES["gpt-image-2.6-sunburst"], { textInput: 5, textCached: 1.25, imageInput: 8, imageOutput: 30 });
});

test("textCostMicros: קלט רגיל, מטמון, כתיבה למטמון ופלט — כל אחד במחיר שלו; המטמון והכתיבה חלק מהקלט", () => {
  // תור אמיתי מ-stage6-tools: קלט 6,173, מתוכם 2,968 מהמטמון ו-3,199 נכתבו → 6 רגילים
  assert.equal(textCostMicros(usage({ prompt_tokens: 6173, cached_tokens: 2968, cache_write_tokens: 3199, completion_tokens: 400 })), Math.ceil(6 * 2 + 2968 * 0.1 + 3199 * 2.5 + 400 * 10));
  // chat.completions: אין דיווח על כתיבה — כל מה שלא מהמטמון בקלט רגיל
  assert.equal(textCostMicros(usage({ prompt_tokens: 1000, cached_tokens: 600, completion_tokens: 100 })), 400 * 2 + 600 * 0.1 + 100 * 10);
  // חשיבה היא חלק מהפלט, ולא נספרת פעמיים
  assert.equal(textCostMicros(usage({ prompt_tokens: 10, completion_tokens: 5, reasoning_tokens: 4 })), 70);
});

test("textCostMicros: מעל 272K טוקני קלט — כל הבקשה בשורה של הקשר ארוך", () => {
  assert.equal(textCostMicros(usage({ prompt_tokens: 272_000, completion_tokens: 0 })), 272_000 * 2);
  assert.equal(textCostMicros(usage({ prompt_tokens: 272_001, completion_tokens: 1 })), 272_001 * 4 + 15);
});

test("textCostMicros: עלות לא ידועה היא null ולא אפס — מודל בלי מחיר, שימוש חסר, או פירוק שלא מסתדר", () => {
  assert.equal(textCostMicros(usage({ model: "gpt-6.2-sol-2026-11-01", prompt_tokens: 10, completion_tokens: 5 })), null, "שם מדויק בלבד, בלי ניחוש לפי קידומת");
  assert.equal(textCostMicros(usage({ model: null, prompt_tokens: 10, completion_tokens: 5 })), null);
  assert.equal(textCostMicros(usage({ prompt_tokens: null })), null);
  assert.equal(textCostMicros(usage({ completion_tokens: null })), null);
  assert.equal(textCostMicros(usage({ prompt_tokens: 10, cached_tokens: 8, cache_write_tokens: 5, completion_tokens: 1 })), null, "מטמון וכתיבה יותר מהקלט");
});

test("imageUsage ו-imageCostMicros: התשובה האמיתית של המחולל (9.12.2026) — 19 טוקני טקסט, 1,132 טוקני פלט ≈ 0.034$", () => {
  const response = { model: "gpt-image-2.6-sunburst", data: [{ b64_json: "x" }], usage: { input_tokens: 19, input_tokens_details: { image_tokens: 0, text_tokens: 19 }, output_tokens: 1132, output_tokens_details: { image_tokens: 1132, text_tokens: 0 }, total_tokens: 1151 } };
  const u = imageUsage("gpt-image-2.6-sunburst", response);
  assert.deepEqual(u, { model: "gpt-image-2.6-sunburst", textInput: 19, imageInput: 0, output: 1132 });
  assert.equal(imageCostMicros(u!), 19 * 5 + 1132 * 30);
  // בלי usage, או בצורה לא צפויה — null (U3), ולא עלות 0
  assert.equal(imageUsage("gpt-image-2.6-sunburst", { data: [] }), null);
  assert.equal(imageUsage("gpt-image-2.6-sunburst", { usage: { input_tokens: "19", output_tokens: 1 } }), null);
  assert.equal(imageUsage("gpt-image-2.6-sunburst", null), null);
  assert.equal(imageCostMicros({ model: "gpt-image-1", textInput: 1, imageInput: 0, output: 1 }), null, "מודל בלי מחיר");
});

test("sumCosts: סכום, ועלות אחת לא ידועה הופכת את כל הסכום ללא ידוע", () => {
  assert.equal(sumCosts([70, 28]), 98);
  assert.equal(sumCosts([]), 0);
  assert.equal(sumCosts([70, null]), null);
});

test("ADMIN_USER_IDS: מזהים מופרדים בפסיקים, רווחים ואותיות גדולות לא משנים; ערך לא תקין נזרק; ריק — אין אדמינים", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const errors: string[] = [];
  const saved = console.error;
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  try {
    const env = { ADMIN_USER_IDS: ` ${A.toUpperCase()} ,, not-a-uuid ,${B}` };
    assert.deepEqual([...adminUserIds(env)].sort(), [A, B]);
    assert.equal(isAdmin(A, env), true);
    assert.equal(isAdmin(B.toUpperCase(), env), true);
    assert.equal(isAdmin("cccccccc-cccc-4ccc-8ccc-cccccccccccc", env), false);
    assert.ok(errors.some((e) => e.includes("1 ערכים")) && !errors.some((e) => e.includes("not-a-uuid")), "ערך לא תקין נרשם בלוג — בלי הערך עצמו");
  } finally {
    console.error = saved;
  }
  assert.equal(isAdmin(A, {}), false, "בלי המשתנה — אין אדמינים");
  assert.equal(isAdmin(A, { ADMIN_USER_IDS: "" }), false, "משתנה ריק — אין אדמינים");
  assert.equal(isAdmin("toString", { ADMIN_USER_IDS: A }), false);
});

test("התקציב: התקרה והסוגים בקוד זהים למה שהפונקציה במסד אוכפת (supabase/schema.sql)", async () => {
  const { readFileSync } = await import("node:fs");
  const { BUDGET_KINDS, DAILY_BUDGET_MICROS } = await import("../../lib/ai/budget-estimates.ts");
  const sql = readFileSync(new URL("../../supabase/schema.sql", import.meta.url), "utf8");
  const fn = sql.slice(sql.indexOf("create or replace function public.reserve_ai_budget"), sql.indexOf("revoke all on function public.reserve_ai_budget"));
  assert.ok(fn.includes(`spent + p_estimate > ${DAILY_BUDGET_MICROS}`), "התקרה של המשתמש בפונקציה שונה מ-DAILY_BUDGET_MICROS");
  const kinds = [...fn.matchAll(/p_kind not in \(([^)]*)\)/g)][0]?.[1].split(",").map((k) => k.trim().replace(/'/g, ""));
  assert.deepEqual(kinds, [...BUDGET_KINDS]);
  const check = [...sql.matchAll(/kind text not null check \(kind in \(([^)]*)\)\)/g)].map((m) => m[1].split(",").map((k) => k.trim().replace(/'/g, "")));
  assert.ok(check.some((list) => JSON.stringify(list) === JSON.stringify([...BUDGET_KINDS])), "ה-check של ai_cost_events.kind שונה מ-BUDGET_KINDS");
});
