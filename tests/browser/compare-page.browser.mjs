/*
 * מדידה בדפדפן של דף ההשוואה העיוורת (lib/evals/compare-page.ts) — מה שרק דפדפן אוכף ומראה: ש-DOMPurify מנטרל HTML
 * זדוני בתשובה בשורת ההשמה (K4), שבחירה נשמרת במסמך הנכון עם הגוף הנכון ומקדמת לזוג הבא, שעדכון מהאחסון לא מוחק נימוק
 * שמוקלד (הבאג שתוקן בכתיבה), שבלי אחסון הדף אומר שלא נשמר, שהחצים עובדים מימין לשמאל, ושהפריסה תקינה בטאבלט
 * (שתי עמודות, תשובה א' מימין) ובטלפון (אחת מתחת לשנייה), בלי גלילה לרוחב. בסוף נטען גם הדף האמיתי שנבנה.
 *
 * ה-db של הדף מדומה: window.claude.use("db") מחזיר אובייקט עם collection().onSnapshot ו-doc().set, כמו בחוזה של
 * היכולת (describe_capabilities db). מה שלא נבדק כאן: ה-db האמיתי של claude.ai.
 *
 * הרצה (Playwright ו-Chromium מותקנים מראש בסשנים בענן; לא צריך שרת):
 *     node tests/browser/compare-page.browser.mjs
 */
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderComparePage } from "../../lib/evals/compare-page.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const EVIL = '<p>טקסט רגיל</p><img src="x" onerror="window.__pwned=1"><script>window.__pwned=2</script><a href="javascript:window.__pwned=3">קישור</a>';
const pair = (n) => ({
  pairId: `core--cop-00${n}`, round: "core", caseId: `cop-00${n}`, suite: "copilot",
  input: { fields: [{ label: "הודעה", value: `<b>שאלה ${n}</b>` }], history: n === 1 ? [{ role: "user", content: "קודם" }, { role: "assistant", content: "תשובה קודמת" }] : [] },
  first: n === 1 ? EVIL : `<p>תשובה ראשונה ${n}</p>`,
  second: `<ul><li>פריט ${n}</li></ul><pre><code>npm test</code></pre>`,
});
const page = renderComparePage({
  title: "השוואה לבדיקה",
  rounds: [{ id: "core", label: "סבב 1", pairs: [pair(1), pair(2), pair(3)] }, { id: "lang", label: "סבב 2", pairs: [] }],
  domPurify: readFileSync(require.resolve("dompurify/dist/purify.min.js"), "utf8"),
});
const dir = mkdtempSync(join(tmpdir(), "compare-page-"));
const file = join(dir, "page.html");
writeFileSync(file, page);
const url = pathToFileURL(file).href;

// db מדומה: כל set נרשם; ה-onSnapshot הראשון מגיע ריק ומאושר (fromCache: false), והבדיקה יכולה לשלוח עדכונים
const FAKE_DB = () => {
  window.__writes = [];
  window.claude = { use: async (name) => name !== "db" ? null : {
    collection: () => ({ onSnapshot: (next) => { window.__snap = next; setTimeout(() => next({ docs: [], metadata: { fromCache: false } }), 30); return () => {}; } }),
    doc: (path) => ({ set: async (body) => { window.__writes.push({ path, body }); } }),
  } };
};

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  await p.addInitScript(FAKE_DB);
  await p.goto(url);
  await p.waitForFunction(() => document.getElementById("status").dataset.kind === "ok");

  ok((await p.textContent("#counter")) === "זוג 1 מתוך 3", "הזוג הראשון מוצג");
  ok(await p.evaluate(() => typeof window.DOMPurify?.sanitize === "function"), "DOMPurify נטען מהסקריפט המוטמע");
  ok((await p.textContent("#fields dd")) === "<b>שאלה 1</b>" && (await p.$("#fields b")) === null, "שדה מהנתונים נכנס כטקסט, לא כ-HTML");
  ok((await p.textContent("#history")).includes("העוזר: תשובה קודמת"), "השיחה שקדמה מוצגת");

  const body = await p.innerHTML("#body-first");
  ok(await p.evaluate(() => window.__pwned === undefined), "HTML זדוני בתשובה לא רץ");
  ok(!/onerror|<script|javascript:/i.test(body) && body.includes("טקסט רגיל"), `DOMPurify הסיר onerror, ‏<script> ו-javascript: והשאיר את הטקסט (${body.length} תווים)`);
  ok((await p.$("#body-second pre")) !== null && (await p.$eval("#body-second pre", (e) => getComputedStyle(e).direction)) === "ltr", "בלוק קוד בתשובה מוצג משמאל לימין");

  // פריסה בטאבלט 12.9" לרוחב: שתי עמודות, תשובה א' מימין, בלי גלילה לרוחב
  const [a, b] = await Promise.all([p.$eval("#ans-first", (e) => e.getBoundingClientRect().toJSON()), p.$eval("#ans-second", (e) => e.getBoundingClientRect().toJSON())]);
  ok(Math.abs(a.top - b.top) < 2 && a.left > b.left, `טאבלט: התשובות זו לצד זו, א' מימין (א' ב-x=${Math.round(a.left)}, ב' ב-x=${Math.round(b.left)})`);
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth), "טאבלט: אין גלילה לרוחב");

  // נימוק שמוקלד לא נמחק כשמגיע עדכון מהאחסון (הצבעה על זוג אחר, ממכשיר אחר)
  await p.fill("#reason", "יותר ספציפית");
  await p.evaluate(() => window.__snap({ docs: [{ id: "core--cop-003", data: () => ({ choice: "tie", reason: "" }) }], metadata: { fromCache: false } }));
  ok((await p.inputValue("#reason")) === "יותר ספציפית", "עדכון מהאחסון לא מחק את הנימוק שמוקלד");
  ok((await p.textContent("#tabs")).includes("סבב 1 · 1/3"), "ההצבעה שהגיעה מהאחסון נספרה");

  // בחירה: נשמרת במסמך של הזוג, עם הנימוק, ומקדמת לזוג הבא שלא סומן
  await p.click('.choice[data-choice="second"]');
  await p.waitForFunction(() => window.__writes.length === 1);
  const w = await p.evaluate(() => window.__writes[0]);
  ok(w.path === "votes/core--cop-001" && w.body.choice === "second" && w.body.reason === "יותר ספציפית" && w.body.round === "core" && w.body.caseId === "cop-001" && typeof w.body.at === "string",
    `הבחירה נשמרה: ${JSON.stringify(w)}`);
  ok((await p.getAttribute('.choice[data-choice="second"]', "aria-pressed")) === "true" || (await p.textContent("#counter")) === "זוג 2 מתוך 3", "הבחירה מסומנת");
  await p.waitForFunction(() => document.getElementById("counter").textContent === "זוג 2 מתוך 3");
  ok(true, "אחרי הבחירה עבר לזוג הבא שלא סומן");
  ok((await p.inputValue("#reason")) === "", "בזוג חדש תיבת הנימוק ריקה");

  // מימין לשמאל: החץ השמאלי הוא "הבא", הימני "הקודם"
  await p.keyboard.press("ArrowLeft");
  ok((await p.textContent("#counter")) === "זוג 3 מתוך 3", "חץ שמאלי — הזוג הבא");
  await p.keyboard.press("ArrowRight");
  ok((await p.textContent("#counter")) === "זוג 2 מתוך 3", "חץ ימני — הזוג הקודם");

  // סבב ריק
  await p.evaluate(() => { location.hash = "lang"; });
  await p.waitForFunction(() => !document.getElementById("done").hidden);
  ok((await p.textContent("#done")) === "אין זוגות בסבב הזה.", "סבב בלי זוגות מציג הודעה");
  ok(errors.length === 0, `בלי שגיאות JavaScript (${errors.join(" | ")})`);

  // טלפון: התשובות זו מתחת לזו, בלי גלילה לרוחב
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => { location.hash = "core"; });
  await p.waitForFunction(() => document.getElementById("counter").textContent.startsWith("זוג"));
  const [a2, b2] = await Promise.all([p.$eval("#ans-first", (e) => e.getBoundingClientRect().toJSON()), p.$eval("#ans-second", (e) => e.getBoundingClientRect().toJSON())]);
  ok(b2.top >= a2.bottom - 1, "טלפון: תשובה ב' מתחת לתשובה א'");
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth), "טלפון: אין גלילה לרוחב");
  await ctx.close();

  // בלי אחסון: הדף אומר שלא נשמר, ולא מעמיד פנים
  const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  const p2 = await ctx2.newPage();
  await p2.addInitScript(() => { window.claude = { use: async () => null }; });
  await p2.goto(url);
  await p2.waitForFunction(() => document.getElementById("status").dataset.kind === "warn");
  await p2.click('.choice[data-choice="first"]');
  ok((await p2.textContent("#status")).includes("לא נשמר"), `בלי אחסון: "${await p2.textContent("#status")}"`);
  await ctx2.close();

  // הדף האמיתי שנבנה (אם קיים): נטען, בלי שגיאות, עם כל הזוגות
  const real = join(ROOT, "evals/comparisons/2026-12-09-stage3/page.html");
  if (existsSync(real)) {
    const ctx3 = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
    const p3 = await ctx3.newPage();
    const errs = [];
    p3.on("pageerror", (e) => errs.push(String(e)));
    await p3.addInitScript(FAKE_DB);
    await p3.goto(pathToFileURL(real).href);
    await p3.waitForFunction(() => document.getElementById("status").dataset.kind === "ok");
    const tabs = await p3.textContent("#tabs");
    ok(/0\/30/.test(tabs) && /0\/20/.test(tabs), `הדף של שלב 3: שני סבבים, 30 ו-20 זוגות (${tabs})`);
    ok((await p3.$$eval("#body-first *, #body-second *", (els) => els.length)) > 3, "הדף של שלב 3: התשובות מרונדרות");
    ok(errs.length === 0, `הדף של שלב 3: בלי שגיאות JavaScript (${errs.join(" | ")})`);
    await ctx3.close();
  }
} finally {
  await browser.close();
}
