/**
 * הניסוי השלישי, שלב ג: בדיקה חזותית קצרה (out/ad-test-3/PLAN.md, "אחרי הבחירה"). האם הגיוון בכיוון האמנותי עובר לשקופיות.
 * לבקרה ול-J, ולכל אחד משלושת התכנים: הכיוון מחזרה 1, ושתי שקופיות בלבד — הפתיחה ושקופית השיא הראשונה.
 * המעצב מקבל את אותה בקשה של שלב 2 (designMessages), רק עם התוכן מצומצם לשתי השקופיות; בלי נכסים (לתכנים האלה אין).
 * הרינדור והבדיקות האוטומטיות — אותו צינור של שלב 2 (prepareDeck, ‏renderPath1). בלי מצגות מלאות.
 * הפלט: out/ad-test-3/visual/{variant}/{deck}/ (העיצוב, הצילומים, הדו"ח) ו-visual/{variant}.png — גיליון לכל חלופה:
 * שורה לכל תוכן, הפתיחה מימין והשיא משמאל. שימוש: node scripts/ad-test-3c.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { designMessages, normalizeDesign } from "../src/design.mjs";
import { callJson } from "../src/llm.mjs";
import { defectsFromReport } from "../src/measure.mjs";
import { prepareDeck } from "../src/pipeline.mjs";
import { chromium } from "../src/pw.mjs";
import { renderPath1 } from "../src/render.mjs";
import { CONTENTS } from "./ad-test.mjs";
import { DECKS3, OUT3 } from "./ad-test-3.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VIS = path.join(OUT3, "visual");
// H לא נכלל: הוא נכשל בהכללה על הבריפים החדשים (עולם אחד ב-6 כיוונים), ולכן ההשוואה היא בין J המוביל לבקרה
const VARIANTS = ["base", "J"];
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const py = (...args) => execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), ...args], { encoding: "utf8" }).trim();
const directionFile = (v, k) => (v === "base" ? path.join(ROOT, "out", "ad-test", "base", `${k}-r1.json`) : path.join(OUT3, v, `${k}-r1.json`));

/** התוכן מצומצם לשתי שקופיות: הפתיחה, ושקופית השיא הראשונה (או האחרונה, אם אין שיא) */
export function twoSlides(deck) {
  const peak = deck.slides.find((s, i) => i > 0 && s.visual_brief?.energy === "peak") ?? deck.slides[deck.slides.length - 1];
  return { ...deck, slides: [deck.slides[0], peak] };
}

async function designOne(browser, v, k) {
  const dir = path.join(VIS, v, k);
  fs.mkdirSync(dir, { recursive: true });
  const dirJson = readJson(directionFile(v, k));
  const deck = twoSlides(CONTENTS[k].deck);
  const designFile = path.join(dir, "design.json");
  let design;
  if (fs.existsSync(designFile)) design = readJson(designFile);
  else {
    const { json } = await callJson({ outDir: VIS, meta: { role: "slide-designer", arm: k, phase: `visual-${v}` }, answerTokens: 12000, messages: designMessages(dirJson, deck, []) });
    design = normalizeDesign(json);
    fs.writeFileSync(designFile, JSON.stringify(design, null, 2) + "\n");
  }
  const prep = prepareDeck({ arm: "A", design, content: deck, direction: dirJson, assets: {} });
  const r = await renderPath1(browser, prep.deck, { screenshots: { dir, prefix: "slide-" } });
  const slides = deck.slides.map((s, i) => {
    const sr = r.report.slides.find((x) => x.id === s.id);
    const measured = sr ? defectsFromReport(sr) : [{ check: "not-rendered" }];
    return { order: i + 1, id: s.id, title: s.title, measured, pipeline: prep.findings[s.id] ?? [] };
  });
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ variant: v, deck: k, slides }, null, 2) + "\n");
  return r.files;
}

async function main() {
  const browser = await chromium.launch();
  try {
    for (const v of VARIANTS) {
      const files = [];
      // שלושת התכנים במקביל, החלופות אחת אחרי השנייה
      const perDeck = await Promise.all(DECKS3.map((k) => designOne(browser, v, k)));
      for (const f of perDeck) files.push(...f);
      py("sheet", path.join(VIS, `${v}.png`), ...files);
      py("jpg", path.join(VIS, `${v}.png`), path.join(VIS, `${v}.jpg`));
      console.log(`${v}: ${files.length} slides`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
