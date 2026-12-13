/*
 * המדידה בתוך ה-iframe (lib/studio/design/measure-page.ts) על מקרים שבדיקת שרת לא יכולה לראות, כי הם תלויים בפריסה אמיתית. בלי שרת
 * האפליקציה: המסמך נבנה בהרכבה האמיתית (assembleDeck), ונטען ב-iframe אטום (sandbox="allow-scripts", ‏srcdoc) בעמוד ריק — כמו בעורך —
 * והדוח חוזר ב-postMessage.
 *
 * כל שקופית בודקת תיקון אחד (סקירת CodeRabbit על PR #36): אלמנט שחותך את הטקסט של עצמו (clipped); גובה עם !important בעיצוב — הגלישה
 * עדיין נמדדת; טקסט בתוך אב שקוף — הניגודיות "לא נבדקה" ולא "עברה"; ‏<small> בתוך כותרת גדולה בתחתית השקופית — הדיו שלו לפי הגופן שלו,
 * ולא "יוצא מהשקופית"; ו-section שהעיצוב נתן לו גובה 1500 — השקופית שאחריו עדיין מתחילה ב-1080 (התא הקבוע).
 *
 * ומהסקירה של PR #37 (שלב 3ב): section.slide מקונן עם אותו data-slide — רשומה אחת לשקופית, והטקסט שבתוכו (שנחתך) נמדד בה; והטקסט שהשקופית
 * מציגה (shown) — בלי מה שהוסתר ב-display:none, ‏visibility:hidden, שקיפות של אב וגודל אפס.
 *     node tests/browser/measure.browser.mjs
 */
import { createRequire } from "node:module";
import { withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { MOCK_DIRECTION } from "./design-mocks.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const slide = (title) => ({ title, notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "גוף" }] });
const deck = withOutlineIds({ title: "מדידה", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: ["חיתוך", "חשוב", "שקיפות", "קטן", "גבוה", "אחרי", "מקונן", "מוסתר"].map(slide) });
const [CLIP, IMPORTANT, OPACITY, SMALL, TALL, AFTER, NESTED, HIDDEN] = deck.slides.map((s) => s.id);
const scope = (id) => `section[data-slide="${id}"]`;
const html = {
  [CLIP]: `<h1 data-el="t">חיתוך</h1><p>גוף</p>`,
  [IMPORTANT]: `<h1 data-el="t">חשוב</h1><p>גוף</p>`,
  [OPACITY]: `<h1>שקיפות</h1><div class="box"><p data-el="faint">גוף</p></div>`,
  [SMALL]: `<h1 data-el="t">קטן<small>שורה קטנה בתחתית</small></h1><p>גוף</p>`,
  [TALL]: `<h1>גבוה</h1><p>גוף</p>`,
  [AFTER]: `<h1 data-el="t">אחרי</h1><p>גוף</p>`,
  [NESTED]: `<h1 data-el="t">מקונן</h1><section class="slide" data-slide="${NESTED}"><p data-el="inner">טקסט פנימי</p></section><p>גוף</p>`,
  [HIDDEN]: `<h1>מוסתר</h1><p>גוף</p><p class="none">בלי תצוגה</p><p class="vis">בלי נראות</p><div class="fade"><p>שקוף לגמרי</p></div><p class="zero">גודל אפס</p>`,
};
const css = {
  [CLIP]: `${scope(CLIP)} h1{height:60px;overflow:hidden;font-size:140px;line-height:1.2;margin:0}`,
  [IMPORTANT]: `${scope(IMPORTANT)} h1{height:60px!important;font-size:140px;line-height:1.2;margin:0}`,
  [OPACITY]: `${scope(OPACITY)} .box{opacity:.3}`,
  [SMALL]: `${scope(SMALL)} h1{position:absolute;bottom:12px;inset-inline-start:120px;margin:0;font-size:160px;line-height:1}${scope(SMALL)} h1 small{display:block;font-size:24px;line-height:1.2}`,
  [TALL]: `${scope(TALL)}{height:1500px}`,
  [AFTER]: "",
  [NESTED]: `${scope(NESTED)} [data-el="inner"]{height:20px;overflow:hidden;font-size:120px;line-height:1.2;margin:0}`,
  [HIDDEN]: `${scope(HIDDEN)} .none{display:none}${scope(HIDDEN)} .vis{visibility:hidden}${scope(HIDDEN)} .fade{opacity:0}${scope(HIDDEN)} .zero{font-size:0}`,
};
const design = {
  v: 1, direction: MOCK_DIRECTION, direction_hash: "0".repeat(64), css: "",
  slides: Object.fromEntries(deck.slides.map((s) => [s.id, { html: `<section class="slide" data-slide="${s.id}" dir="rtl">${html[s.id]}</section>`, css: css[s.id], content_hash: slideContentHash(s) }])),
};
const { document: srcdoc, token } = assembleDeck({ deck, design, images: new Map() });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.setContent(`<!doctype html><html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="border:0"></iframe>
<script>window.__report=null;window.addEventListener("message",(e)=>{if(e.source===document.getElementById("f").contentWindow&&e.data&&e.data.token===${JSON.stringify(token)})window.__report=e.data;});</script></body></html>`);
  await page.evaluate(({ srcdoc, n }) => { const f = document.getElementById("f"); f.width = "1920"; f.height = String(1080 * n); f.srcdoc = srcdoc; }, { srcdoc, n: deck.slides.length });
  await page.waitForFunction(() => window.__report !== null, null, { timeout: 30_000 });
  const msg = await page.evaluate(() => window.__report);
  ok(msg.type === "cm-measure", `הדוח הגיע (${msg.type}${msg.message ? `: ${msg.message}` : ""})`);
  const text = (slideId, id) => msg.report.slides.find((s) => s.id === slideId)?.texts.find((t) => t.id === id);

  const clip = text(CLIP, "t");
  ok(clip?.overflow === true && clip?.clipped === true, `אלמנט שחותך את הטקסט של עצמו — גולש וגם נחתך (${JSON.stringify({ overflow: clip?.overflow, clipped: clip?.clipped })})`);
  const imp = text(IMPORTANT, "t");
  ok(imp?.overflow === true, `height עם !important בעיצוב — הגלישה עדיין נמדדת (${imp?.overflow})`);
  const faint = text(OPACITY, "faint");
  ok(faint?.contrast?.status === "unchecked" && faint.contrast.reason === "ancestor opacity", `טקסט בתוך אב שקוף — הניגודיות "לא נבדקה" (${JSON.stringify(faint?.contrast)})`);
  const small = text(SMALL, "t");
  ok(small?.outOfBounds === false, `‏<small> בתחתית כותרת גדולה — הדיו לפי הגופן שלו, לא "יוצא מהשקופית" (${JSON.stringify(small?.inkBox)})`);

  // התא הקבוע: השקופית שאחרי ה-section הגבוה מתחילה ב-1080 × המיקום שלה, והדוח שלה נקי
  const frame = page.frames().find((f) => f !== page.mainFrame());
  const tops = await frame.evaluate(() => [...document.querySelectorAll("body > .cm-cell > section.slide")].map((s) => Math.round(s.getBoundingClientRect().top)));
  ok(JSON.stringify(tops) === JSON.stringify(deck.slides.map((_, i) => i * 1080)), `כל שקופית מתחילה בכפולה של 1080, גם אחרי section בגובה 1500 (${tops.join(",")})`);
  const after = text(AFTER, "t");
  ok(after && !after.overflow && !after.clipped && !after.outOfBounds && after.box?.y >= 0 && after.box.y < 1080, `השקופית שאחרי נמדדת מול התא שלה (${JSON.stringify(after?.box)})`);

  // section.slide מקונן עם אותו data-slide: רשומה אחת לכל שקופית, והטקסט הפנימי — שנחתך — נמדד ברשומה של השקופית
  const ids = msg.report.slides.map((s) => s.id);
  ok(ids.length === deck.slides.length && new Set(ids).size === ids.length, `רשומה אחת לכל שקופית, בלי מזהה כפול (${ids.length} רשומות, ${new Set(ids).size} מזהים)`);
  const inner = text(NESTED, "inner");
  ok(inner?.clipped === true, `הטקסט שבתוך ה-section המקונן נמדד בשקופית שלו, עם החיתוך (${JSON.stringify(inner && { clipped: inner.clipped })})`);

  // הטקסט שהשקופית מציגה: מה שהוסתר ב-CSS לא נכלל, ומה שמוצג — כן
  const shown = msg.report.slides.find((s) => s.id === HIDDEN)?.shown ?? "";
  const gone = ["בלי תצוגה", "בלי נראות", "שקוף לגמרי", "גודל אפס"].filter((t) => shown.includes(t));
  ok(shown.includes("מוסתר") && shown.includes("גוף") && gone.length === 0, `shown — בלי הטקסט שהוסתר ב-CSS (${JSON.stringify(shown)})`);
} finally {
  await browser.close();
}
