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
export async function exportPptx(browser, deck, { rtlFix, weights = null, materialize = true }) {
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
    if (materialize) await page.evaluate(prepareDomForExport);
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

/**
 * pseudo-elements ← אלמנטים אמיתיים, לפני הייצוא (החלטה אחרי ה-Spike). dom-to-pptx לא יכולה למדוד pseudo-element (אין לו
 * getBoundingClientRect), ולכן היא ממקמת אותו לפי הקצה השמאלי של ההורה (getPseudoElementRect ב-dist/dom-to-pptx.mjs). ב-grid מימין
 * לשמאל הוא מתהפך — נמדד ב-Spike, שקופית 2 של C. אחרי ההמרה יש לו תיבה אמיתית, והספרייה מודדת אותה כמו כל אלמנט.
 *
 * שני שלבים, בסדר הזה:
 * 1. הקפאה: הסגנון המחושב של כל אלמנט בשקופיות נכתב לתוכו (inline). בלי זה, הוספת אלמנט הייתה משנה אילו אלמנטים תופסים
 *    סלקטורים כמו :first-child או :nth-child של המודל, והפריסה הייתה זזה.
 * 2. המרה: לכל ::before / ::after עם content (אחרי ה-sanitizer זה רק ריק — קישוט), נוסף span עם הסגנון המחושב של ה-pseudo, באותו
 *    מקום (ילד ראשון / אחרון), וה-pseudo המקורי מבוטל.
 * 3. רשימות: dom-to-pptx הופכת כל ol/ul לרשימה של PowerPoint (שורה 6791 ב-dist/dom-to-pptx.mjs), וב-ol תמיד עם מספור
 *    ("nodeTag === 'ol'" ← type: number, גם כש-list-style הוא none). היא בודקת flex/grid רק על ה-li (isComplexHierarchy), לא על
 *    הרשימה עצמה — ולכן תהליך שהמודל סידר ב-grid אופקי נפרש לרשימה ממוספרת אנכית (נמדד: Spike, ‏A שקופית 3, אחרי שהמונה הוסר).
 *    רשימה שמסודרת כ-grid/flex, או שאין לה סימני תבליט נראים, הופכת ל-div עם הסגנון המוקפא. רשימת תבליטים אנכית אמיתית נשארת.
 * רצה בתוך הדף (page.evaluate), ולכן עצמאית — בלי סגירות ובלי ייבוא. מחזירה כמה pseudo-elements וכמה רשימות הומרו.
 */
export function prepareDomForExport() {
  const els = [...document.querySelectorAll("section.slide"), ...document.querySelectorAll("section.slide *")].filter((el) => el.namespaceURI === "http://www.w3.org/1999/xhtml");
  // אוספים הכול לפני שמשנים משהו: גם את הסגנון של האלמנטים וגם את זה של ה-pseudo-elements
  const plan = els.map((el) => {
    const pseudos = [];
    for (const [pseudo, flag] of [["::before", "b"], ["::after", "a"]]) {
      const cs = getComputedStyle(el, pseudo);
      if (cs.content === "none" || cs.content === "normal" || cs.display === "none") continue;
      const snapshot = {};
      for (let i = 0; i < cs.length; i++) snapshot[cs[i]] = cs.getPropertyValue(cs[i]);
      pseudos.push({ flag, snapshot });
    }
    return { el, style: getComputedStyle(el), pseudos };
  });
  const frozen = plan.map((x) => { const o = {}; for (let i = 0; i < x.style.length; i++) o[x.style[i]] = x.style.getPropertyValue(x.style[i]); return o; });
  plan.forEach((x, i) => { for (const [p, v] of Object.entries(frozen[i])) x.el.style.setProperty(p, v); });
  const off = document.createElement("style");
  off.textContent = '[data-cm-mat~="b"]::before{content:none!important}[data-cm-mat~="a"]::after{content:none!important}';
  document.head.appendChild(off);
  let n = 0;
  for (const { el, pseudos } of plan) {
    for (const { flag, snapshot } of pseudos) {
      const span = document.createElement("span");
      for (const [p, v] of Object.entries(snapshot)) if (p !== "content") span.style.setProperty(p, v);
      span.setAttribute("data-cm", "pseudo");
      if (flag === "b") el.insertBefore(span, el.firstChild); else el.appendChild(span);
      el.setAttribute("data-cm-mat", `${el.getAttribute("data-cm-mat") ?? ""} ${flag}`.trim());
      n++;
    }
  }
  // רשימות — אחרי ההקפאה, כך שהסגנון שה-ol/li קיבלו מהדפדפן (ריווח, שוליים) כבר כתוב עליהם
  let lists = 0;
  const swap = (el) => {
    const div = document.createElement("div");
    for (const a of [...el.attributes]) div.setAttribute(a.name, a.value);
    div.setAttribute("data-cm-list", el.tagName.toLowerCase());
    while (el.firstChild) div.appendChild(el.firstChild);
    el.replaceWith(div);
    return div;
  };
  for (const list of [...document.querySelectorAll("section.slide ol, section.slide ul")]) {
    if (!list.isConnected) continue;
    const items = [...list.children].filter((c) => c.tagName === "LI");
    const laidOut = /^(inline-)?(grid|flex)$/.test(getComputedStyle(list).display);
    const markers = items.some((li) => { const c = getComputedStyle(li); return c.display === "list-item" && c.listStyleType !== "none"; });
    if (!laidOut && markers) continue;
    items.forEach(swap);
    swap(list);
    lists++;
  }
  return { pseudo: n, lists };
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
      // a:br הוא מעבר שורה בתוך הפסקה: נספר כרווח, כמו שבירת שורה ב-HTML
      const text = [...p.getElementsByTagNameNS(A_NS, "*")].filter((n) => n.localName === "t" || n.localName === "br").map((n) => (n.localName === "br" ? " " : n.textContent)).join("");
      const pPr = [...p.childNodes].find((c) => c.localName === "pPr");
      return { text, rtl: pPr?.getAttribute("rtl") === "1", algn: pPr?.getAttribute("algn") ?? null };
    }).filter((p) => p.text.trim());
    const heb = paras.filter((p) => HEBREW.test(p.text));
    const allText = norm(paras.map((p) => p.text).join(" "));
    const allTextNoSpace = allText.replace(/\s/g, "");
    const expected = expectedStrings(content.slides[i]);
    // טקסט שנשבר לשורות נפרדות (a:br) או לתיבות נפרדות עדיין נחשב — משווים בלי רווחים
    const found = expected.filter((s) => allTextNoSpace.includes(norm(s).replace(/\s/g, "")));
    // ועם רווחים: ההשוואה בלי רווחים לא יכולה לתפוס רווח שנעלם בין מילים ("הלומדותעד", שלב 2). גבול בין פסקאות או תיבות
    // מותר בכל מקום (גם "הייעודי" ו-"," בתיבות נפרדות), אבל רווח בטקסט הצפוי חייב להיות רווח או גבול, לא כלום
    const SEP = "\u0001";
    const joined = paras.map((p) => norm(p.text)).join(SEP);
    const spaced = (str) => new RegExp([...norm(str)].map((c) => (/\s/.test(c) ? `[\\s${SEP}]+` : `${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${SEP}?`)).join(""), "u");
    const exact = expected.filter((s) => spaced(s).test(joined));
    const algn = {};
    for (const p of heb) algn[p.algn ?? "(none=left)"] = (algn[p.algn ?? "(none=left)"] ?? 0) + 1;
    slides.push({
      slide: i + 1, textBoxes: textShapes.length, pictures: pics,
      expectedTexts: expected.length, editableTexts: found.length, missingAsText: expected.filter((s) => !found.includes(s)).map((s) => s.slice(0, 40)),
      exactTexts: exact.length, spaceLost: found.filter((s) => !exact.includes(s)).map((s) => s.slice(0, 60)),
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
