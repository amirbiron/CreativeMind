/*
 * בדיקות למודל הטקסט (lib/ai/model.ts): מה נשלח בכל קריאה, ושמירה שכל הקריאות למודל בקוד עוברות דרכו.
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 *
 * הבדיקה השנייה קוראת את קוד המקור של app/ ו-lib/: אם נתיב חדש (או ישן) יקרא ל-chat.completions.create בלי
 * textRequest, או ישלח temperature / max_tokens וכו' ישירות, היא נופלת ומצביעה על הקובץ. זו הדרך שבה החלפת המודל
 * ל-gpt-6.2-sol שברה נתיבים בפרודקשן, והבדיקה מונעת שזה יקרה שוב בשקט.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_TEXT_MODEL, REASONING_ALLOWANCE_TOKENS, textRequest } from "../../lib/ai/model.ts";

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

test("כל הקריאות למודל הטקסט עוברות דרך textRequest, ואף קובץ לא שולח פרמטרים שהמודל לא מקבל", () => {
  const files = [...sourceFiles(join(ROOT, "app")), ...sourceFiles(join(ROOT, "lib"))];
  let calls = 0;
  const problems: string[] = [];
  for (const file of files) {
    const code = stripComments(readFileSync(file, "utf8"));
    const name = relative(ROOT, file);
    for (const p of FORBIDDEN) {
      if (new RegExp(`\\b${p}\\s*:`).test(code)) problems.push(`${name}: שולח ${p}`);
    }
    for (const m of code.matchAll(/chat\.completions\.create\(\s*\{/g)) {
      calls++;
      const head = code.slice(m.index, m.index + 160);
      if (!head.includes("...textRequest(")) problems.push(`${name}: קריאה למודל בלי textRequest`);
    }
  }
  assert.deepEqual(problems, []);
  // מנוע השיחה, עורך המסמכים, מצגות, לוחות סיפור וסוכני יצירה — אם המספר ירד, החיפוש כנראה הפסיק למצוא קריאות
  assert.ok(calls >= 5, `נמצאו רק ${calls} קריאות למודל`);
});
