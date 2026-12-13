/**
 * רינדור ומדידה בשני המסלולים (בריף 2.3).
 * מסלול 1: Playwright, הקשר חדש לכל מצגת, JavaScript כבוי, כל בקשה נחסמת ונרשמת. המדידה רצה מ-Playwright.
 * מסלול 2: עמוד הורה שלנו + iframe עם srcdoc ו-sandbox="allow-scripts" בלי allow-same-origin. הסקריפט שלנו (עם nonce)
 *          מריץ את אותה פונקציית מדידה ומחזיר דו"ח ב-postMessage. ההורה מקבל רק הודעה מה-iframe הזה, ממקור אטום ("null"),
 *          ובצורה הצפויה.
 */
import crypto from "node:crypto";
import { buildDocument } from "./document.mjs";
import { measureInPage } from "./measure.mjs";

const SLIDE_W = 1920, SLIDE_H = 1080;

/** מסלול 1. מחזיר { report, blockedRequests, consoleErrors }. screenshots — { dir, prefix } או null */
export async function renderPath1(browser, deck, { screenshots = null } = {}) {
  const html = buildDocument(deck, { mode: "path1" });
  const n = deck.slides.length;
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: SLIDE_W, height: SLIDE_H * n }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const blockedRequests = [];
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await page.route("**/*", (route) => { blockedRequests.push(route.request().url()); return route.abort(); });
  try {
    await page.setContent(html, { waitUntil: "load" });
    const report = await page.evaluate(measureInPage, {});
    const files = [];
    if (screenshots) {
      for (let i = 0; i < n; i++) {
        const file = `${screenshots.dir}/${screenshots.prefix}${i + 1}.png`;
        await page.locator(`section[data-slide="${deck.slides[i].id}"]`).screenshot({ path: file });
        files.push(file);
      }
    }
    return { report, blockedRequests, consoleErrors, files };
  } finally {
    await ctx.close();
  }
}

/** עמוד ההורה במסלול 2: בלי CSP משלו (ה-srcdoc יורש את המדיניות של ההורה; כאן ההורה הוא כלי הבדיקה, וה-CSP של ה-iframe בתוכו) */
export const PARENT = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">
<iframe id="f" sandbox="allow-scripts" style="border:0;display:block"></iframe>
<script>
  window.__result = null; window.__rejected = [];
  const f = document.getElementById("f");
  window.addEventListener("message", (e) => {
    if (e.source !== f.contentWindow) { window.__rejected.push("source"); return; }
    if (e.origin !== "null") { window.__rejected.push("origin:" + e.origin); return; }
    const d = e.data;
    if (!d || typeof d !== "object" || d.type !== "cm-measure" || typeof d.report !== "object" || !Array.isArray(d.report.slides)) {
      window.__rejected.push("shape"); return;
    }
    window.__result = d.report;
  });
</script></body></html>`;

/** הסקריפט שלנו בתוך ה-iframe: אותה פונקציית מדידה, ואז postMessage להורה */
function iframeScript() {
  return `(${measureInPage.toString()})({}).then(function (report) {
    parent.postMessage({ type: "cm-measure", report: report }, "*");
  }, function (err) { parent.postMessage({ type: "cm-error", message: String(err) }, "*"); });`;
}

/** מסלול 2. מחזיר { report, blockedRequests, rejectedMessages, screenshot } */
export async function renderPath2(browser, deck, { screenshot = null, extraBody = "" } = {}) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const srcdoc = buildDocument(deck, { mode: "path2", nonce, script: iframeScript(), bodyExtra: extraBody });
  const n = deck.slides.length;
  const ctx = await browser.newContext({ javaScriptEnabled: true, viewport: { width: SLIDE_W, height: SLIDE_H * n }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const blockedRequests = [];
  await page.route("**/*", (route) => { blockedRequests.push(route.request().url()); return route.abort(); });
  try {
    await page.setContent(PARENT, { waitUntil: "load" });
    await page.evaluate(({ srcdoc, w, h }) => {
      const f = document.getElementById("f");
      f.width = String(w); f.height = String(h);
      f.srcdoc = srcdoc;
    }, { srcdoc, w: SLIDE_W, h: SLIDE_H * n });
    await page.waitForFunction(() => window.__result !== null, null, { timeout: 60_000 });
    const report = await page.evaluate(() => window.__result);
    const rejectedMessages = await page.evaluate(() => window.__rejected);
    if (screenshot) await page.locator("#f").screenshot({ path: screenshot });
    return { report, blockedRequests, rejectedMessages };
  } finally {
    await ctx.close();
  }
}
