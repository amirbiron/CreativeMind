/**
 * השוואת שני מסלולי המדידה (בריף 2.3, הקריטריון: אותם ממצאים — גלישה, יציאה מהשקופית, גודל גופן סופי — על אותן שקופיות,
 * בסטייה של עד 2px). על v0 ו-v1 של כל זרוע, ועל כותרות ארוכות ב-C (שם data-fit באמת מקטין).
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "../src/pw.mjs";
import { DeckFile } from "../src/content.mjs";
import { defectsFromReport } from "../src/measure.mjs";
import { fileSha, prepareDeck } from "../src/pipeline.mjs";
import { renderPath1, renderPath2 } from "../src/render.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const content = DeckFile.parse(readJson(path.join(ROOT, "content", "deck.json")));
const dir = readJson(path.join(OUT, "direction.json"));
const meta = readJson(path.join(OUT, "assets", "assets.json"));
const assets = Object.fromEntries(Object.entries(meta).map(([k, v]) => {
  const buf = fs.readFileSync(path.join(OUT, v.file));
  return [k, { dataUrl: `data:image/jpeg;base64,${buf.toString("base64")}`, sha256: fileSha(buf) }];
}));
const longTitles = (factor) => {
  const c = structuredClone(content);
  const extra = " גם בלי עובד טכני, בלי תקציב גדול ובלי לשנות את הדרך שבה הצוות עובד היום, וגם כשהעסק קטן מאוד";
  for (const s of c.slides) { const target = Math.ceil(s.title.length * factor); for (const w of extra.trim().split(" ")) { if (s.title.length >= target) break; s.title += " " + w; } }
  return c;
};

const cases = [];
for (const arm of ["A", "B", "C"]) for (const v of ["v0", "v1"]) cases.push({ name: `${arm} ${v}`, arm, design: readJson(path.join(OUT, arm, `design.${v}.json`)), content });
cases.push({ name: "C v1, title +40%", arm: "C", design: readJson(path.join(OUT, "C", "design.v1.json")), content: longTitles(1.4) });
cases.push({ name: "C v1, title +100%", arm: "C", design: readJson(path.join(OUT, "C", "design.v1.json")), content: longTitles(2.0) });

const browser = await chromium.launch();
const results = [];
try {
  for (const c of cases) {
    const prep = prepareDeck({ arm: c.arm, design: c.design, content: c.content, direction: dir, assets });
    const p1 = await renderPath1(browser, prep.deck);
    const p2 = await renderPath2(browser, prep.deck);
    let maxDev = 0, over2 = 0, compared = 0, shrunk = 0;
    const mismatches = [];
    for (let i = 0; i < p1.report.slides.length; i++) {
      const a = p1.report.slides[i], b = p2.report.slides[i];
      const byId = new Map(b.texts.map((t) => [t.id, t]));
      for (const t of a.texts) {
        const u = byId.get(t.id);
        if (!u) { mismatches.push(`${a.id}/${t.id}: missing in path 2`); continue; }
        compared++;
        if (t.fit?.steps > 0) shrunk++;
        let dev = 0;
        for (const box of ["box", "inkBox"]) for (const k of ["x", "y", "w", "h"]) if (t[box] && u[box]) dev = Math.max(dev, Math.abs(t[box][k] - u[box][k]));
        dev = Math.max(dev, Math.abs(t.fontSize - u.fontSize));
        maxDev = Math.max(maxDev, dev);
        if (dev > 2) over2++;
        for (const k of ["overflow", "clipped", "outOfBounds"]) if (t[k] !== u[k]) mismatches.push(`${a.id}/${t.id}: ${k} ${t[k]} vs ${u[k]}`);
        if (t.contrast.status !== u.contrast.status) mismatches.push(`${a.id}/${t.id}: contrast ${t.contrast.status} vs ${u.contrast.status}`);
      }
      const d1 = defectsFromReport(a).map((d) => `${d.check}:${d.el}`).sort().join("|");
      const d2 = defectsFromReport(b).map((d) => `${d.check}:${d.el}`).sort().join("|");
      if (d1 !== d2) mismatches.push(`${a.id}: defects differ — path1 [${d1}] path2 [${d2}]`);
    }
    results.push({ name: c.name, compared, shrunk, maxDev: Math.round(maxDev * 10) / 10, over2, mismatches, blocked1: p1.blockedRequests.length, blocked2: p2.blockedRequests.length, rejected2: p2.rejectedMessages.length });
    console.log(c.name, JSON.stringify(results.at(-1)));
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "measure-paths.json"), JSON.stringify(results, null, 2) + "\n");
const ok = results.every((r) => r.maxDev <= 2 && r.mismatches.length === 0);
const md = [
  "# השוואת שני מסלולי המדידה",
  "",
  "**מסלול 1:** Playwright עם `javaScriptEnabled: false`. הדף לא מריץ שום קוד, והמדידה רצה מ-Playwright (`page.evaluate`) — נבדק שזה עובד גם כש-JavaScript כבוי, כולל `document.fonts.ready`, שינוי גודל גופן ו-`canvas.measureText`. CSP בדיוק כמו בבריף, וכל בקשה נחסמת ונרשמת. הקשר חדש לכל מצגת.",
  "",
  "**מסלול 2:** ‏iframe עם `srcdoc` ו-`sandbox=\"allow-scripts\"`, בלי `allow-same-origin`. ‏CSP עם `script-src 'nonce-…'` ו-`connect-src 'none'`. רק הסקריפט שלנו נושא nonce. הוא מריץ את אותה פונקציית התאמה ומדידה (אותו קוד בדיוק, `measureInPage`), ומחזיר דו\"ח ב-`postMessage`. ההורה מקבל רק הודעה מה-iframe הזה, ממקור `\"null\"`, ובצורה הצפויה.",
  "",
  `**קריטריון (אותם ממצאים, סטייה עד 2px):** ${ok ? "עבר בכל המקרים." : "**לא עבר** — פירוט בטבלה."}`,
  "",
  "| מקרה | אלמנטי טקסט שהושוו | מתוכם הוקטנו ב-data-fit | סטייה מקסימלית (px) | מעל 2px | ממצאים שונים | בקשות שנחסמו (1 / 2) |",
  "|---|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.name} | ${r.compared} | ${r.shrunk} | ${r.maxDev} | ${r.over2} | ${r.mismatches.length ? r.mismatches.join("; ").replace(/\|/g, "/") : "0"} | ${r.blocked1} / ${r.blocked2} |`),
  "",
  "הסטייה נמדדת על תיבת האלמנט, על גבולות הדיו ועל גודל הגופן הסופי. \"ממצאים שונים\" — כל הבדל בגלישה, בחיתוך, ביציאה מהשקופית, בניגודיות או ברשימת הפגמים.",
];
fs.writeFileSync(path.join(OUT, "measure-paths.md"), md.join("\n") + "\n");
console.log(ok ? "PASS" : "FAIL");
