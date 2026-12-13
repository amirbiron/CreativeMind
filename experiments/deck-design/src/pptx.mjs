/**
 * ייצוא ל-PowerPoint עם dom-to-pptx (בריף 3.4), ניתוח הקובץ, התיקון הקטן ל-RTL, ורינדור ב-LibreOffice.
 *
 * הייצוא רץ בעמוד שלנו ב-Playwright: ה-HTML אחרי ניקוי ומיזוג, אותה התאמת data-fit כמו ברינדור, ואז exportToPptx.
 * כל בקשה מהעמוד עוברת ב-route: רק קובצי הגופנים מהרשימה וה-bundle של dom-to-pptx מוגשים מהדיסק; כל השאר נחסם ונרשם.
 *
 * מה ידוע מקוד המקור של dom-to-pptx 2.1.3 (dist/dom-to-pptx.mjs), ולכן נבדק כאן:
 * - אין שם תמיכה ב-RTL: המילה rtl לא מופיעה בקוד, ו-"text-align: start" ממופה תמיד ל-left (שורה 7410).
 * - הערות מרצה: כל אלמנט עם data-pptx-notes בתוך השקופית (extractSpeakerNotesFromElement).
 * - גופנים: מזוהים מ-@font-face, נטענים ב-fetch ומומרים ל-.fntdata (ppt/fonts). כתובות data: מדולגות (extractFontUrl).
 *   מפענח ה-woff2 שבתוכה (WASM, ‏Emscripten embind) מריץ new Function, וה-CSP חוסם אותו (נמדד: "FAILED to embed 4 font variant(s)").
 *   לכן בעמוד הייצוא הגופנים מוגשים כ-TTF (scripts/fonts_to_ttf.py) — המפענח לא נטען, וה-CSP נשאר בלי unsafe-eval.
 *
 * "התיקון הקטן" (מותר בבריף רק אם הכשל הוא בכיוון בלבד) — שני חלקים, ושניהם מתועדים בדו"ח:
 * 1. לפני הייצוא: text-align המחושב start/end הופך ל-right/left מפורש (כדי ש-start לא יהפוך ל-left).
 * 2. אחרי הייצוא: rtl="1" על a:pPr בכל פסקה שיש בה אות עברית.
 * הקובץ הגולמי (בלי שני החלקים) נשמר ונמדד בנפרד.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import JSZip from "jszip";
import { buildDocument } from "./document.mjs";
import { ttfFilePath } from "./fonts.mjs";
import { measureInPage } from "./measure.mjs";
import { domWindow } from "./sanitize.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BUNDLE = path.join(ROOT, "node_modules", "dom-to-pptx", "dist", "dom-to-pptx.bundle.js");
const FONT_FILE = /^[a-z0-9-]+-(hebrew|latin)-\d+-normal\.ttf$/;
const HEBREW = /[֐-׿]/;

/**
 * מחזיר { buffer, log, blocked }. weights — המשקלים שהטקסט משתמש בהם בפועל לכל משפחה (מתוך דו"ח המדידה): ב-PowerPoint יש לכל
 * משפחה רק regular ו-bold, ו-dom-to-pptx מזהירה כשכמה משקלים מוצהרים "מתמוטטים" לאותו מקום. לכן מוצהרים רק המשקלים שבשימוש.
 */
export async function exportPptx(browser, deck, { rtlFix, weights = null }) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const html = buildDocument(deck, { mode: "export", nonce, weights, bodyExtra: `<script nonce="${nonce}" src="https://assets.local/dom-to-pptx.bundle.js"></script>` });
  const n = deck.slides.length;
  const ctx = await browser.newContext({ javaScriptEnabled: true, viewport: { width: 1920, height: 1080 * n }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const log = [];
  const blocked = [];
  page.on("console", (m) => log.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  const cors = { "Access-Control-Allow-Origin": "*" };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "https:" && url.hostname === "assets.local") {
      if (url.pathname === "/dom-to-pptx.bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", headers: cors, body: fs.readFileSync(BUNDLE) });
      const m = /^\/fonts\/([^/]+)$/.exec(url.pathname);
      if (m && FONT_FILE.test(m[1])) return route.fulfill({ status: 200, contentType: "font/ttf", headers: cors, body: fs.readFileSync(ttfFilePath(m[1])) });
    }
    blocked.push(route.request().url());
    return route.abort();
  });
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.waitForFunction(() => typeof window.domToPptx?.exportToPptx === "function", null, { timeout: 30_000 });
    await page.evaluate(measureInPage, {});
    if (rtlFix) {
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("section.slide *")) {
          const cs = getComputedStyle(el);
          if (cs.direction !== "rtl") continue;
          if (cs.textAlign === "start") el.style.textAlign = "right";
          else if (cs.textAlign === "end") el.style.textAlign = "left";
        }
      });
    }
    const b64 = await page.evaluate(async () => {
      const slides = [...document.querySelectorAll("section.slide")];
      const blob = await window.domToPptx.exportToPptx(slides, { skipDownload: true, width: 13.333, height: 7.5, autoEmbedFonts: true });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    });
    let buffer = Buffer.from(b64, "base64");
    if (rtlFix) buffer = await addRtlToHebrewParagraphs(buffer);
    return { buffer, log, blocked };
  } finally {
    await ctx.close();
  }
}

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";

/** rtl="1" על כל פסקה (a:p) שיש בה אות עברית. מוסיף a:pPr אם אין */
export async function addRtlToHebrewParagraphs(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new domWindow.DOMParser();
  const ser = new domWindow.XMLSerializer();
  for (const name of Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))) {
    const doc = parser.parseFromString(await zip.file(name).async("string"), "application/xml");
    for (const p of doc.getElementsByTagNameNS(A_NS, "p")) {
      const text = [...p.getElementsByTagNameNS(A_NS, "t")].map((t) => t.textContent).join("");
      if (!HEBREW.test(text)) continue;
      let pPr = [...p.childNodes].find((c) => c.localName === "pPr");
      if (!pPr) { pPr = doc.createElementNS(A_NS, "a:pPr"); p.insertBefore(pPr, p.firstChild); }
      pPr.setAttribute("rtl", "1");
    }
    zip.file(name, ser.serializeToString(doc));
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/**
 * ניתוח אוטומטי של הקובץ (בריף 3.4): לכל שקופית — כמה תיבות טקסט, כמה תמונות, כמה מהטקסט הצפוי יצא כטקסט ניתן לעריכה,
 * כמה פסקאות עבריות עם rtl="1", יישור; ולכל הקובץ — גופנים מוטמעים והערות מרצה.
 */
export async function analyzePptx(buffer, content, expectedStrings) {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new domWindow.DOMParser();
  const files = Object.keys(zip.files);
  const slideFiles = files.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const slides = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const doc = parser.parseFromString(await zip.file(slideFiles[i]).async("string"), "application/xml");
    const shapes = [...doc.getElementsByTagName("p:sp")];
    const textShapes = shapes.filter((s) => [...s.getElementsByTagNameNS(A_NS, "t")].some((t) => t.textContent.trim()));
    const pics = doc.getElementsByTagName("p:pic").length;
    const paras = [...doc.getElementsByTagNameNS(A_NS, "p")].map((p) => {
      const text = [...p.getElementsByTagNameNS(A_NS, "t")].map((t) => t.textContent).join("");
      const pPr = [...p.childNodes].find((c) => c.localName === "pPr");
      return { text, rtl: pPr?.getAttribute("rtl") === "1", algn: pPr?.getAttribute("algn") ?? null };
    }).filter((p) => p.text.trim());
    const heb = paras.filter((p) => HEBREW.test(p.text));
    const allText = norm(paras.map((p) => p.text).join(" "));
    const allTextNoSpace = allText.replace(/\s/g, "");
    const expected = expectedStrings(content.slides[i]);
    // טקסט שנשבר לשורות נפרדות (a:br) או לתיבות נפרדות עדיין נחשב — משווים בלי רווחים
    const found = expected.filter((s) => allTextNoSpace.includes(norm(s).replace(/\s/g, "")));
    const algn = {};
    for (const p of heb) algn[p.algn ?? "(none=left)"] = (algn[p.algn ?? "(none=left)"] ?? 0) + 1;
    slides.push({
      slide: i + 1, textBoxes: textShapes.length, pictures: pics,
      expectedTexts: expected.length, editableTexts: found.length, missingAsText: expected.filter((s) => !found.includes(s)).map((s) => s.slice(0, 40)),
      hebrewParagraphs: heb.length, hebrewRtl: heb.filter((p) => p.rtl).length, hebrewAlign: algn,
    });
  }
  const fonts = files.filter((f) => f.startsWith("ppt/fonts/"));
  const presXml = await zip.file("ppt/presentation.xml")?.async("string") ?? "";
  const embeddedNames = [...presXml.matchAll(/<p:font typeface="([^"]+)"/g)].map((m) => m[1]);
  const notesFiles = files.filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f));
  const notes = [];
  for (const f of notesFiles) {
    const x = await zip.file(f).async("string");
    notes.push([...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("").length);
  }
  return { slides, embeddedFontFiles: fonts.length, embeddedFontNames: [...new Set(embeddedNames)], notesSlides: notesFiles.length, notesChars: notes, bytes: buffer.length };
}

/** רינדור הקובץ ל-PNG ב-LibreOffice headless: ‏pptx ← pdf ← png (1920 רוחב). מחזיר את רשימת הקבצים */
export function renderWithLibreOffice(pptxPath, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(path.resolve(outDir), ".lo-"));
  execFileSync("soffice", [`-env:UserInstallation=file://${work}/profile`, "--headless", "--convert-to", "pdf", "--outdir", work, path.resolve(pptxPath)], { stdio: "pipe", timeout: 180_000 });
  const pdf = path.join(work, path.basename(pptxPath).replace(/\.pptx$/, ".pdf"));
  // 13.333 אינץ' × 144dpi = 1920px
  execFileSync("pdftoppm", ["-png", "-r", "144", pdf, path.join(outDir, "slide")], { stdio: "pipe", timeout: 120_000 });
  fs.rmSync(work, { recursive: true, force: true });
  return fs.readdirSync(outDir).filter((f) => /^slide-\d+\.png$/.test(f)).sort().map((f) => path.join(outDir, f));
}
