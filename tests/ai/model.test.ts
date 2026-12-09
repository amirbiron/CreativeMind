/*
 * בדיקות למודל הטקסט (lib/ai/model.ts): מה נשלח בכל קריאה, ושמירה שכל הקריאות למודל בקוד עוברות דרכו.
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 *
 * הבדיקה השנייה קוראת את קוד המקור של app/, ‏lib/ ו-scripts/: אם נתיב חדש (או ישן) יקרא ל-chat.completions.create בלי
 * textRequest, או ישלח temperature / max_tokens וכו' ישירות, היא נופלת ומצביעה על הקובץ. זו הדרך שבה החלפת המודל
 * ל-gpt-6.2-sol שברה נתיבים בפרודקשן, והבדיקה מונעת שזה יקרה שוב בשקט.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_TEXT_MODEL, REASONING_ALLOWANCE_TOKENS, aiUsage, logAiUsage, textRequest } from "../../lib/ai/model.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FORBIDDEN = ["temperature", "top_p", "logprobs", "top_logprobs", "max_tokens"];

test("textRequest: המודל ממשתנה הסביבה, חשיבה medium, ותקרה של התשובה ועוד 25,000 לחשיבה", () => {
  const saved = process.env.OPENAI_TEXT_MODEL;
  try {
    delete process.env.OPENAI_TEXT_MODEL;
    assert.equal(DEFAULT_TEXT_MODEL, "gpt-6.2-sol");
    assert.equal(REASONING_ALLOWANCE_TOKENS, 25000);
    assert.deepEqual(textRequest(1800), { model: DEFAULT_TEXT_MODEL, reasoning_effort: "medium", max_completion_tokens: 26800 });
    process.env.OPENAI_TEXT_MODEL = "some-other-model";
    const r = textRequest(4000);
    assert.deepEqual(r, { model: "some-other-model", reasoning_effort: "medium", max_completion_tokens: 29000 });
    for (const p of FORBIDDEN) assert.equal(p in r, false, p);
  } finally {
    if (saved === undefined) delete process.env.OPENAI_TEXT_MODEL; else process.env.OPENAI_TEXT_MODEL = saved;
  }
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

// הערות לא נספרות: מותר להסביר בהערה למה temperature לא נשלח. ‏"//" אחרי נקודתיים (כתובת URL) הוא לא הערה.
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("כל הקריאות למודל הטקסט עוברות דרך textRequest או responsesRequest ונרשמות ב-logAiUsage, ואף קובץ לא שולח פרמטרים שהמודל לא מקבל", () => {
  // גם scripts/: הסקריפט שבודק את json_object מול המודל האמיתי חייב לשלוח את אותה בקשה כמו הנתיבים
  const files = [...sourceFiles(join(ROOT, "app")), ...sourceFiles(join(ROOT, "lib")), ...sourceFiles(join(ROOT, "scripts"))];
  let calls = 0;
  const problems: string[] = [];
  for (const file of files) {
    const code = stripComments(readFileSync(file, "utf8"));
    const name = relative(ROOT, file);
    for (const p of FORBIDDEN) {
      if (new RegExp(`\\b${p}\\s*:`).test(code)) problems.push(`${name}: שולח ${p}`);
    }
    let fileCalls = 0;
    for (const m of code.matchAll(/chat\.completions\.create\(\s*\{/g)) {
      calls++;
      fileCalls++;
      const head = code.slice(m.index, m.index + 160);
      if (!head.includes("...textRequest(")) problems.push(`${name}: קריאה למודל בלי textRequest`);
      // gpt-6.2-sol דוחה כלים ב-chat.completions (lib/ai/model.ts, ‏responsesRequest) — כלים רק ב-responses.create
      const call = code.slice(m.index, m.index + 600);
      if (/\btools\s*:/.test(call)) problems.push(`${name}: כלים ב-chat.completions — המודל דוחה אותם שם; משתמשים ב-responses.create`);
    }
    // משלב 6 העוזרים קוראים ל-Responses API: גם שם דרך המדיניות המרכזית (responsesRequest)
    for (const m of code.matchAll(/responses\.create\(\s*\{/g)) {
      calls++;
      fileCalls++;
      const head = code.slice(m.index, m.index + 160);
      if (!head.includes("...responsesRequest(")) problems.push(`${name}: קריאה ל-responses.create בלי responsesRequest`);
    }
    // כל קריאה למודל נרשמת בלוג השימוש (logAiUsage ב-lib/ai/model.ts) — המכסה לפי עלות בשלב 7 נשענת על זה
    const usageLogs = [...code.matchAll(/\blogAiUsage\(/g)].length;
    if (usageLogs < fileCalls) problems.push(`${name}: ${fileCalls} קריאות למודל ורק ${usageLogs} רישומי שימוש (logAiUsage)`);
    // שלב 7: באתר (לא בסקריפטים — ערכת הבדיקות רצה מחוץ לתקציב) כל קריאה למודל מחשבת עלות, כדי שהתקציב ייסגר לפי העלות בפועל.
    // מנוע השיחה מחשב עלות לכל סבב בתוך הזרם, ולכן נספר בו מחשב אחד לכל קובץ
    if (!name.startsWith("scripts/") && fileCalls > 0 && !/\btextCostMicros\(/.test(code)) problems.push(`${name}: קריאה למודל בלי חישוב עלות (textCostMicros)`);
    // מי ששומר תקציב בצד גם סוגר אותו (אחרת נשארת ההערכה לתמיד)
    if (/\breserveBudget\(/.test(code) && !/\bsettleBudget\(/.test(code) && !name.endsWith("lib/ai/budget.ts")) problems.push(`${name}: reserveBudget בלי settleBudget`);
  }
  assert.deepEqual(problems, []);
  // מנוע השיחה, עורך המסמכים, מצגות, לוחות סיפור, מוח התמונות והריצות — אם המספר ירד, החיפוש כנראה הפסיק למצוא קריאות
  assert.ok(calls >= 5, `נמצאו רק ${calls} קריאות למודל`);
});

/** מריץ את fn ואוסף את מה שנרשם ב-console.info */
function captureInfo(fn: () => void): unknown[][] {
  const lines: unknown[][] = [];
  const saved = console.info;
  console.info = (...args: unknown[]) => { lines.push(args); };
  try { fn(); } finally { console.info = saved; }
  return lines;
}

const usageLine = (completion: unknown) => {
  const lines = captureInfo(() => logAiUsage("POST /api/presentations", completion));
  assert.equal(lines.length, 1, "שורה אחת לכל קריאה");
  assert.equal(lines[0][0], "[ai-usage]");
  return JSON.parse(String(lines[0][1]));
};

test("logAiUsage: שורה אחת עם הנתיב, המודל, הטוקנים (כולל חשיבה ומטמון) ו-finish_reason — בלי תוכן", () => {
  const line = usageLine({
    model: "gpt-6.2-sol-2026-11-01",
    choices: [{ index: 0, message: { role: "assistant", content: "תוכן סודי של המשתמש" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 812, completion_tokens: 3400, total_tokens: 4212, completion_tokens_details: { reasoning_tokens: 2900 }, prompt_tokens_details: { cached_tokens: 512 } },
  });
  assert.deepEqual(line, { route: "POST /api/presentations", model: "gpt-6.2-sol-2026-11-01", prompt_tokens: 812, completion_tokens: 3400, reasoning_tokens: 2900, cached_tokens: 512, cache_write_tokens: null, finish_reason: "stop" });
});

test("logAiUsage: תשובה בלי usage, או בלי completion_tokens_details — null ולא 0, ובלי לזרוק", () => {
  assert.deepEqual(usageLine({ model: "m", choices: [{ finish_reason: "length" }] }),
    { route: "POST /api/presentations", model: "m", prompt_tokens: null, completion_tokens: null, reasoning_tokens: null, cached_tokens: null, cache_write_tokens: null, finish_reason: "length" });
  const noDetails = usageLine({ model: "m", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  assert.equal(noDetails.prompt_tokens, 10);
  assert.equal(noDetails.completion_tokens, 5);
  assert.equal(noDetails.reasoning_tokens, null);
  assert.equal(noDetails.finish_reason, null);
});

test("logAiUsage: ערכים לא תקינים נרשמים כ-null", () => {
  for (const completion of [null, undefined, "x", 5, []]) {
    const line = usageLine(completion);
    assert.equal(line.model, null);
    assert.equal(line.prompt_tokens, null);
  }
  const weird = usageLine({ model: 7, choices: "x", usage: { prompt_tokens: "10", completion_tokens: -1, completion_tokens_details: { reasoning_tokens: Number.NaN }, prompt_tokens_details: null } });
  assert.deepEqual([weird.model, weird.prompt_tokens, weird.completion_tokens, weird.reasoning_tokens, weird.cached_tokens, weird.finish_reason], [null, null, null, null, null, null]);
});

test("aiUsage: תשובה של responses.create (העוזרים, משלב 6) — באותם שדות, ו-finish_reason נגזר מהסטטוס", () => {
  const response = (extra: Record<string, unknown>) => ({
    object: "response", model: "gpt-6.2-sol-2026-11-01", status: "completed", incomplete_details: null,
    output: [{ type: "message", role: "assistant", content: [] }],
    usage: { input_tokens: 2300, input_tokens_details: { cached_tokens: 2221, cache_write_tokens: 78 }, output_tokens: 90, output_tokens_details: { reasoning_tokens: 12 }, total_tokens: 2390 },
    ...extra,
  });
  assert.deepEqual(aiUsage(response({})), {
    model: "gpt-6.2-sol-2026-11-01", prompt_tokens: 2300, completion_tokens: 90, reasoning_tokens: 12, cached_tokens: 2221, cache_write_tokens: 78, finish_reason: "stop",
  });
  assert.equal(aiUsage(response({ output: [{ type: "function_call", name: "use_playbook", arguments: "{}", call_id: "c" }] })).finish_reason, "tool_calls");
  assert.equal(aiUsage(response({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } })).finish_reason, "length");
  assert.equal(aiUsage(response({ status: "incomplete", incomplete_details: { reason: "content_filter" } })).finish_reason, "content_filter");
  assert.equal(aiUsage(response({ status: "failed" })).finish_reason, "failed");
  // שדות חסרים — null ולא 0, כמו ב-chat.completions
  const bare = aiUsage({ object: "response", model: null });
  assert.deepEqual([bare.prompt_tokens, bare.cached_tokens, bare.cache_write_tokens, bare.finish_reason], [null, null, null, null]);
});
