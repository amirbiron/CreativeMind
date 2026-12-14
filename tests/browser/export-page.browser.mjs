/*
 * הייצוא ל-PowerPoint בתוך ה-iframe האטום (Presentation Studio V2, שלב 4א; lib/studio/design/export-page.ts), בדפדפן אמיתי, בלי שרת
 * האפליקציה: מסמך הייצוא נבנה בהרכבה האמיתית (assembleDeck במצב ייצוא), ונטען ב-sandbox="allow-scripts" מעמוד שמוגש ב-https://app.local
 * — כמו בעורך. הספרייה מוגשת מ-public/vendor, הגופנים לפי fontFile (כמו הנתיב של האפליקציה), והתמונה ממקור אחר, עם CORS.
 *
 * נבדק, על הקובץ שחוזר (ואחרי תיקון הכיוון, pptx-post.ts):
 * - הבאגים של הניסוי (tests/export.browser.test.mjs בענף claude/presentation-v2-ad-test): pseudo-element ב-grid מימין לשמאל יוצא בחצי
 *   הימני; רשימה שמסודרת ב-grid לא הופכת לרשימה ממוספרת; רווח בין טקסט לאלמנט שכן נשמר.
 * - כל הטקסט של השקופיות יוצא כטקסט שאפשר לערוך, וכל פסקה בעברית — rtl="1".
 * - הגופנים: בדיוק הקבצים של המשקלים שהטקסט משתמש בהם (400 ו-700, ובמצגת שנייה — 300 ו-800 בלבד), ושני גופנים מוטמעים; המסמך מחזיר
 *   את המקומות שביקש, והבדיקה על הקובץ (finishPptx) מוצאת את כולם. וקובץ גופן שלא הורד — הקובץ עדיין חוזר, והבדיקה מדווחת על המשפחה.
 * - הערות המרצה בקובץ, ולא על השקופית; והתמונה בקובץ.
 * - ספרייה שלא נטענה — הודעת שגיאה מהמסמך, ולא שתיקה.
 * - הממצאים של הסקירה של PR #38, על קובץ אמיתי: התיקונים בספרייה (public/vendor/dom-to-pptx/2.1.3/README.md) — רשימה
 *   בעברית מיושרת לימין, מעבר צבע בזווית הנכונה, טקסט במעבר צבע שאינו שקוף, pseudo-element שיוצא פעם אחת, תמונה שלא נטענה מדווחת ותמונה
 *   שחתוכה לגמרי לא יוצאת; והתיקונים אצלנו — יישור מול !important, :last-child שלא זז בגלל ההערות, תווים שאסורים ב-XML (ובגללם
 *   נשארו כמה a:pPr בפסקה), טקסט מוסתר שלא
 *   קובע את המשקל, והמשקל הקרוב כמו בדפדפן (400 מתוך 300 ו-500 ← 500).
 * - המשקל (שלב 4ב): ההמרה ל-JPEG רצה כאן במקודד האמיתי של הדפדפן — אותה פונקציה של העורך (jpeg.ts), שנשלחת לעמוד כטקסט. צילום אטום
 *   ← JPEG, ואותו צילום בשתי שקופיות נשמר פעם אחת; צילום עם פינות מעוגלות נשאר PNG; רקע במעבר צבע ← JPEG; האיכות מול ה-PNG — PSNR
 *   של 40 לפחות; וכל הקשרים מצביעים על קובץ שקיים.
 *     node tests/browser/export-page.browser.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import JSZip from "jszip";
import { withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { slideTexts } from "../../lib/studio/design/design.ts";
import { DOM_TO_PPTX_PATH, exportScript } from "../../lib/studio/design/export-page.ts";
import { FONT_ROUTE, exportFontPlan, fontFile } from "../../lib/studio/design/font-faces.ts";
import { finishPptx } from "../../lib/studio/design/pptx-post.ts";
import { JPEG_QUALITY, pngToJpegInBrowser } from "../../lib/studio/design/jpeg.ts";
import { domWindow } from "../../lib/studio/design/sanitize.ts";
import { MOCK_DIRECTION } from "./design-mocks.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const ORIGIN = "https://app.local";
const PHOTO = readFileSync(new URL("../fixtures/photo.jpg", import.meta.url));
const BUNDLE = readFileSync(new URL(`../../public${DOM_TO_PPTX_PATH}`, import.meta.url));
const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const st = (title, blocks, notes = "") => ({ title, notes, visual_brief: VB, blocks });
const ASSET = "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31";
const xmlTools = { parse: (s) => new domWindow.DOMParser().parseFromString(s, "application/xml"), serialize: (d) => new domWindow.XMLSerializer().serializeToString(d) };
const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";

// המצגת הראשונה: שלוש שקופיות — grid עם pseudo-element ורשימה, רווחים בין אלמנטים שכנים, ותמונה עם הערות מרצה
const deck = withOutlineIds({
  title: "ייצוא", governing_thought: "x", arc: "pyramid", live: true, assumptions: [],
  slides: [
    st("לפני ואחרי", [{ type: "points", items: [{ text: "שלב ראשון" }, { text: "שלב שני" }] }]),
    st("ומשלימים את הלומדות עד סוף השבוע", [{ type: "statement", text: "עלה ל־680,400 דולר בתוך שנה" }]),
    st("תמונה", [{ type: "statement", text: "שלום עולם והמשך" }], "הערה לשקופית שלוש"),
  ],
});
const [GRID, SPACES, PHOTO_SLIDE] = deck.slides.map((s) => s.id);
const scope = (id) => `section[data-slide="${id}"]`;
const html = {
  [GRID]: `<h1 class="t">לפני ואחרי</h1><div class="box"><p style="grid-column:1">לפני</p><p style="grid-column:2">אחרי</p></div><ol><li>שלב ראשון</li><li>שלב שני</li></ol>`,
  [SPACES]: `<h1 class="h">ומשלימים את הלומדות <span class="d">עד סוף השבוע</span></h1><p class="p1"><span>עלה ל־</span><span>680,400 <span class="c">דולר</span></span> בתוך שנה</p>`,
  [PHOTO_SLIDE]: `<h1>תמונה</h1><p class="p2">שלום <b>עולם</b> והמשך</p><img data-asset="${ASSET}" data-el="pic">`,
};
const css = {
  [GRID]: `${scope(GRID)} .t{margin:40px 100px;font-size:60px;font-weight:300}${scope(GRID)} .box{position:absolute;inset:200px 100px 500px 100px;display:grid;grid-template-columns:1fr 1fr}
${scope(GRID)} .box::before{content:'';grid-column:1;grid-row:1;background:#F2E5CF}${scope(GRID)} .box p{grid-row:1;margin:0;font-size:40px}
${scope(GRID)} ol{position:absolute;inset:650px 100px 100px 100px;margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(2,1fr)}${scope(GRID)} li{font-size:36px}`,
  [SPACES]: `${scope(SPACES)} .h{position:absolute;top:80px;right:100px;margin:0;font-size:60px;font-weight:700}${scope(SPACES)} .d{display:inline-block;padding-left:28px}
${scope(SPACES)} .p1{position:absolute;top:300px;right:100px;margin:0;font-size:40px}${scope(SPACES)} .c{font-size:30px}`,
  [PHOTO_SLIDE]: `${scope(PHOTO_SLIDE)} .p2{position:absolute;top:300px;right:100px;margin:0;font-size:40px}${scope(PHOTO_SLIDE)} img{position:absolute;bottom:0;left:0;width:800px;height:500px;object-fit:cover}`,
};
const design = (d, cssBy) => ({
  v: 1, direction: MOCK_DIRECTION, direction_hash: "0".repeat(64), css: "",
  slides: Object.fromEntries(d.slides.map((s) => [s.id, { html: `<section class="slide" data-slide="${s.id}" dir="rtl">${html[s.id] ?? `<h1>${s.title}</h1>`}</section>`, css: cssBy[s.id] ?? "", content_hash: slideContentHash(s) }])),
});
// המצגת השנייה: רק משקלים 300 ו-800 — לכל מקום של PowerPoint נבחר המשקל שבשימוש, לא 400 ו-700
const light = withOutlineIds({ title: "משקלים", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: [st("כותרת כבדה", [{ type: "statement", text: "גוף דק" }])] });
const lightCss = { [light.slides[0].id]: `${scope(light.slides[0].id)} h1{font-weight:800;font-size:90px;margin:80px}${scope(light.slides[0].id)} p{font-weight:300;font-size:40px;margin:0 80px}` };
html[light.slides[0].id] = `<h1>כותרת כבדה</h1><p>גוף דק</p>`;

/** מייצא מסמך בעמוד של https://app.local; מחזיר את ההודעה מהמסמך ואת קובצי הגופנים שהורדו (רק ההטמעה — התצוגה משתמשת ב-data:) */
async function exportIn(browser, srcdoc, n, { bundle = true, failFont = null } = {}) {
  const page = await browser.newPage();
  const fonts = [];
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    const cors = { "access-control-allow-origin": "*" };
    if (u.origin === "https://storage.local" && u.pathname === "/photo.jpg") return route.fulfill({ status: 200, contentType: "image/jpeg", headers: cors, body: PHOTO });
    // תמונה שלא נטענת: הבקשה נכשלת ברשת. לא "בלי CORS" — תשובה מ-route.fulfill של Playwright עברה את הטעינה של הספרייה (crossOrigin,
    // ‏Origin: null) גם בלי access-control-allow-origin (נמדד), כך שהיא לא מדמה כשל
    if (u.origin === "https://storage.local" && u.pathname === "/broken.jpg") return route.abort();
    if (u.origin !== ORIGIN) return route.abort();
    if (u.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body><iframe id="f" sandbox="allow-scripts" width="1920" height="${1080 * n}"></iframe></body></html>` });
    if (u.pathname === DOM_TO_PPTX_PATH && bundle) return route.fulfill({ status: 200, contentType: "text/javascript", body: BUNDLE });
    const m = new RegExp(`^${FONT_ROUTE}/([^/]+)/([^/]+)$`).exec(u.pathname);
    const file = m && m[2] !== failFont && fontFile(m[1], m[2]);
    if (file) { fonts.push(m[2]); return route.fulfill({ status: 200, contentType: "font/woff", headers: cors, body: readFileSync(file) }); }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto(ORIGIN + "/");
  const got = page.evaluate(() => new Promise((resolve) => window.addEventListener("message", (e) => {
    if (e.source !== document.getElementById("f").contentWindow) return;
    if (e.data?.type === "cm-pptx" && e.data.data instanceof ArrayBuffer) {
      const b = new Uint8Array(e.data.data); let s = "";
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      resolve({ type: e.data.type, origin: e.origin, token: e.data.token, b64: btoa(s), fonts: e.data.fonts, missingVisuals: e.data.missingVisuals });
    } else if (e.data?.type === "cm-pptx-error") resolve({ type: e.data.type, origin: e.origin, token: e.data.token, message: e.data.message });
  })));
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, srcdoc);
  let timer;
  const msg = await Promise.race([got, new Promise((r) => { timer = setTimeout(() => r({ type: "timeout" }), 120_000); })]).finally(() => clearTimeout(timer));
  await page.close();
  return { msg, fonts };
}

const paragraphs = (xml) => [...xmlTools.parse(xml).getElementsByTagNameNS(A_NS, "p")].map((p) => {
  const pPr = [...p.childNodes].find((c) => c.localName === "pPr");
  const text = [...p.getElementsByTagNameNS(A_NS, "*")].filter((x) => x.localName === "t" || x.localName === "br").map((x) => (x.localName === "br" ? " " : x.textContent)).join("");
  return { text, rtl: pPr?.getAttribute("rtl") === "1", algn: pPr?.getAttribute("algn") ?? null };
}).filter((p) => p.text.trim());

const browser = await chromium.launch();
try {
  // ההמרה ל-JPEG בדפדפן: הפונקציה של העורך, כטקסט, בעמוד משלה; ‏finishPptx (ב-Node) קוראת לה דרכו
  const jpegPage = await browser.newPage();
  await jpegPage.setContent("<!doctype html><body></body>");
  await jpegPage.evaluate((src) => { window.__toJpeg = (0, eval)(`(${src})`); }, pngToJpegInBrowser.toString());
  const toB64 = (buf) => Buffer.from(buf).toString("base64");
  const toBuf = (b64) => { const b = Buffer.from(b64, "base64"); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const pageBytes = 'const fromB64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };';
  const images = {
    toJpeg: async (png) => {
      const out = await jpegPage.evaluate(async ([s, q, helpers]) => {
        (0, eval)(helpers + "; window.__fromB64 = fromB64;");
        const r = await window.__toJpeg(window.__fromB64(s), q);
        if (!r) return null;
        const b = new Uint8Array(r); let t = "";
        for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return btoa(t);
      }, [toB64(png), JPEG_QUALITY, pageBytes]);
      return out === null ? null : toBuf(out);
    },
  };
  // PSNR בין שתי תמונות באותו גודל, אחרי פענוח בדפדפן (על ערוצי הצבע)
  const psnr = (a, b) => jpegPage.evaluate(async ([x, y, helpers]) => {
    (0, eval)(helpers + "; window.__fromB64 = fromB64;");
    const px = async (s, type) => { const bmp = await createImageBitmap(new Blob([window.__fromB64(s)], { type })); const c = new OffscreenCanvas(bmp.width, bmp.height); const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0); return ctx.getImageData(0, 0, bmp.width, bmp.height).data; };
    const [p, q] = [await px(x, "image/png"), await px(y, "image/jpeg")];
    if (p.length !== q.length) return -1;
    let se = 0, n = 0;
    for (let i = 0; i < p.length; i += 4) for (let k = 0; k < 3; k++) { const d = p[i + k] - q[i + k]; se += d * d; n++; }
    return se === 0 ? Infinity : 10 * Math.log10((255 * 255) / (se / n));
  }, [toB64(a), toB64(b), pageBytes]);
  const first = assembleDeck({ deck, design: design(deck, css), images: new Map([[ASSET, "https://storage.local/photo.jpg"]]), exportFor: { origin: ORIGIN } });
  const { msg, fonts } = await exportIn(browser, first.document, deck.slides.length);
  ok(msg.type === "cm-pptx" && msg.origin === "null" && msg.token === first.token, `הקובץ חזר מהמסמך — מהמקור "null" ועם ה-token שלו (${msg.type}${msg.message ? `: ${msg.message}` : ""})`);
  if (msg.type === "cm-pptx") {
    const done = await finishPptx(Buffer.from(msg.b64, "base64"), xmlTools, msg.fonts, images);
    const zip = await JSZip.loadAsync(done.data);
    const slideXml = async (i) => zip.file(`ppt/slides/slide${i}.xml`).async("string");
    const [x1, x2, x3] = [await slideXml(1), await slideXml(2), await slideXml(3)];
    const pres = await zip.file("ppt/presentation.xml").async("string");

    // הבאגים של הניסוי
    const slideW = Number(/<p:sldSz cx="(\d+)"/.exec(pres)?.[1]);
    // בדיוק צורה אחת: ה-pseudo-element שהפכנו לאלמנט, ולא גם המקורי של הספרייה (שיוצא בקצה השמאלי — התיקון 6 בספרייה)
    const bgs = [...x1.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).filter((s) => /srgbClr val="F2E5CF"/i.test(s));
    const bgX = bgs.length === 1 ? Number(/<a:off x="(-?\d+)"/.exec(bgs[0])?.[1]) : NaN;
    ok(bgX > slideW / 2 - slideW * 0.05, `pseudo-element ב-grid מימין לשמאל יוצא פעם אחת, בחצי הימני (${bgs.length} צורות, x=${bgX}, רוחב ${slideW})`);
    ok(!/buAutoNum/.test(x1), "רשימה שמסודרת ב-grid לא יוצאת כרשימה ממוספרת");
    const spaced = paragraphs(x2).map((p) => p.text).join(" ").replace(/\s+/g, " ") + " " + paragraphs(x3).map((p) => p.text).join(" ").replace(/\s+/g, " ");
    const lost = ["הלומדות עד סוף", "680,400 דולר", "דולר בתוך שנה", "שלום עולם והמשך"].filter((t) => !spaced.includes(t));
    ok(lost.length === 0, `רווח בין טקסט לאלמנט שכן נשמר (${JSON.stringify(lost)})`);

    // כל הטקסט כטקסט, ועברית מימין לשמאל
    const all = [x1, x2, x3].map((x) => paragraphs(x).map((p) => p.text).join(" ")).map((t) => t.replace(/\s+/g, " "));
    const missing = deck.slides.flatMap((s, i) => slideTexts(s).filter((t) => !all[i].includes(t.replace(/\s+/g, " "))).map((t) => `${i + 1}: ${t}`));
    ok(missing.length === 0, `כל הטקסט של השקופיות יוצא כטקסט שאפשר לערוך (${JSON.stringify(missing)})`);
    const heb = [x1, x2, x3].flatMap(paragraphs).filter((p) => /[\u0590-\u05FF]/.test(p.text));
    ok(heb.length > 0 && heb.every((p) => p.rtl), `כל פסקה בעברית — rtl="1" (${heb.filter((p) => p.rtl).length}/${heb.length})`);
    // היישור: טקסט עברי ביישור ברירת המחדל (start) יוצא מיושר לימין, ולא לשמאל — הספרייה ממפה start ל-left
    ok(heb.every((p) => p.algn !== "l"), `אף פסקה בעברית לא מיושרת לשמאל (${JSON.stringify([...new Set(heb.map((p) => p.algn))])})`);

    // הגופנים: 300 (הכותרת בשקופית 1), 400 ו-700 בשימוש — המקום הרגיל מקבל את 400, והמודגש את 700
    const embedded = Object.keys(zip.files).filter((f) => /^ppt\/fonts\/.+\.fntdata$/.test(f));
    ok(JSON.stringify([...new Set(fonts)].sort()) === JSON.stringify(["heebo-hebrew-400-normal.woff", "heebo-hebrew-700-normal.woff", "heebo-latin-400-normal.woff", "heebo-latin-700-normal.woff"]),
      `הורדו בדיוק הקבצים של 400 ו-700, ולא כל המשקלים (${[...new Set(fonts)].join(", ")})`);
    ok(embedded.length === 2, `שני גופנים מוטמעים — רגיל ומודגש (${embedded.length})`);
    ok(JSON.stringify(msg.fonts) === JSON.stringify([{ name: "Heebo", bold: false }, { name: "Heebo", bold: true }]) && done.missing.length === 0,
      `המסמך מחזיר את המקומות שביקש, והבדיקה על הקובץ מוצאת את כולם (${JSON.stringify(msg.fonts)}; חסרים: ${JSON.stringify(done.missing)})`);

    // הערות המרצה, והתמונה
    const notesFiles = Object.keys(zip.files).filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f));
    const notesText = (await Promise.all(notesFiles.map((f) => zip.file(f).async("string")))).join(" ");
    ok(notesText.includes("הערה לשקופית שלוש") && !x3.includes("הערה לשקופית שלוש"), "הערות המרצה בקובץ, ולא על השקופית");
    ok((x3.match(/<p:pic>/g) ?? []).length === 1, "התמונה של הנכס בקובץ");
  }

  // המשקלים בשימוש בלבד: 300 ו-800
  const second = assembleDeck({ deck: light, design: design(light, lightCss), images: new Map(), exportFor: { origin: ORIGIN } });
  const lightRun = await exportIn(browser, second.document, 1);
  ok(lightRun.msg.type === "cm-pptx" && JSON.stringify([...new Set(lightRun.fonts)].sort()) === JSON.stringify(["heebo-hebrew-300-normal.woff", "heebo-hebrew-800-normal.woff", "heebo-latin-300-normal.woff", "heebo-latin-800-normal.woff"]),
    `בלי 400 ו-700 בטקסט — לכל מקום המשקל שבשימוש: 300 ו-800 (${[...new Set(lightRun.fonts)].join(", ")})`);

  // קובץ גופן שלא הורד (404): הספרייה בולעת את זה, והקובץ חוזר — והבדיקה על הקובץ מדווחת על המשפחה
  const noBold = await exportIn(browser, assembleDeck({ deck: light, design: design(light, lightCss), images: new Map(), exportFor: { origin: ORIGIN } }).document, 1, { failFont: "heebo-latin-800-normal.woff" });
  const noBoldDone = noBold.msg.type === "cm-pptx" ? await finishPptx(Buffer.from(noBold.msg.b64, "base64"), xmlTools, noBold.msg.fonts, images) : null;
  ok(noBoldDone && JSON.stringify(noBoldDone.missing) === JSON.stringify(["Heebo"]), `קובץ גופן שלא הורד — הקובץ חוזר, והמשפחה מדווחת כחסרה (${noBold.msg.type}: ${JSON.stringify(noBoldDone?.missing)})`);

  // הממצאים של הסקירה של PR #38
  const review = withOutlineIds({ title: "סקירה", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: [
    st("רשימה", [{ type: "statement", text: "א" }], "הערה עם\u000bטאב אנכי"),
    st("מעבר", [{ type: "statement", text: "ב" }]),
    st("מבנה", [{ type: "statement", text: "ג" }], "הערה למבנה"),
    st("תמונות", [{ type: "statement", text: "ד" }]),
  ] });
  const [RA, RB, RC, RD] = review.slides.map((x) => x.id);
  const BROKEN = "0b1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c32", CLIPPED = "1b1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c33";
  Object.assign(html, {
    [RA]: `<h1 class="t">רשימה</h1><ul class="l"><li>פריט ראשון</li><li>פריט שני</li></ul><p class="m">שלום <b>עולם</b> והמשך</p><p class="imp">יישור עם important</p><p class="vt">שורה\u000bשבורה</p>`,
    [RB]: `<div class="g"></div><h1 class="gt">טקסט במעבר</h1><div class="box"><p>תוכן</p></div>`,
    [RC]: `<h1>מבנה</h1><p class="last">פסקה אחרונה</p>`,
    [RD]: `<h1>תמונות</h1><img data-asset="${BROKEN}" data-el="broken"><div class="clip"><img data-asset="${CLIPPED}" data-el="out"></div>`,
  });
  const reviewCss = {
    [RA]: `${scope(RA)} .t{margin:20px 100px;font-size:50px}${scope(RA)} .l{position:absolute;top:150px;right:100px;width:800px;margin:0;font-size:36px}${scope(RA)} .m{position:absolute;top:400px;right:100px;margin:0;font-size:36px}${scope(RA)} .imp{position:absolute;top:500px;right:100px;width:900px;margin:0;font-size:36px;text-align:start!important}${scope(RA)} .vt{position:absolute;top:600px;right:100px;margin:0;font-size:36px}`,
    [RB]: `${scope(RB)} .g{position:absolute;inset:0 0 540px 0;background:linear-gradient(90deg,#FF0000,#0000FF)}${scope(RB)} .gt{position:absolute;top:600px;right:100px;margin:0;font-size:80px;background:linear-gradient(90deg,#FF0000,#0000FF);-webkit-background-clip:text;background-clip:text;color:transparent}${scope(RB)} .box{position:absolute;top:800px;right:100px;width:600px;height:200px;display:grid}${scope(RB)} .box::before{content:''!important;background:#00FF00;width:100px;height:100px;grid-area:1/1}`,
    [RC]: `${scope(RC)} > p:last-child{color:#FF0000!important}${scope(RC)} p{position:absolute;top:300px;right:100px;margin:0;font-size:40px;color:#000000}`,
    [RD]: `${scope(RD)} img[data-el="broken"]{position:absolute;top:200px;left:100px;width:400px;height:250px}${scope(RD)} .clip{position:absolute;top:500px;left:100px;width:400px;height:300px;overflow:hidden}${scope(RD)} img[data-el="out"]{position:absolute;top:0;left:600px;width:300px;height:200px}`,
  };
  const reviewDoc = assembleDeck({ deck: review, design: design(review, reviewCss), images: new Map([[BROKEN, "https://storage.local/broken.jpg"], [CLIPPED, "https://storage.local/photo.jpg"]]), exportFor: { origin: ORIGIN } });
  const rv = await exportIn(browser, reviewDoc.document, review.slides.length);
  ok(rv.msg.type === "cm-pptx", `הסקירה: הקובץ חזר (${rv.msg.type}${rv.msg.message ? `: ${rv.msg.message}` : ""})`);
  if (rv.msg.type === "cm-pptx") {
    const rawZip = await JSZip.loadAsync(Buffer.from(rv.msg.b64, "base64"));
    const raw = async (n) => rawZip.file(n).async("string");
    const [r1, r2, r3, r4] = [await raw("ppt/slides/slide1.xml"), await raw("ppt/slides/slide2.xml"), await raw("ppt/slides/slide3.xml"), await raw("ppt/slides/slide4.xml")];
    const notesXml = await Promise.all(Object.keys(rawZip.files).filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f)).map((f) => raw(f)));
    const invalid = (x) => xmlTools.parse(x).getElementsByTagName("parsererror").length > 0;
    ok(![r1, r2, r3, r4, ...notesXml].some(invalid), "הסקירה: כל השקופיות וההערות הן XML תקין, גם עם U+000B בטקסט ובהערות");
    ok(notesXml.some((n) => n.includes("הערה עם טאב אנכי")) && paragraphs(r1).some((p) => p.text === "שורה שבורה"), "הסקירה: התו האסור הפך לרווח — בהערות ובשקופית");
    const pPrs = [r1, r2, r3].flatMap((x) => [...x.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => [(m[1].match(/<a:pPr\b/g) ?? []).length, (m[1].match(/<a:r>/g) ?? []).length]));
    // a:pPr אחד בפסקה: pptxgenjs כותבת אחד לכל קטע, והנרמול של הספרייה (cleanParagraphProperties ב-dist) ממזג אותם — אבל רק בחלק שנקרא
    // כ-XML. עם תו אסור השקופית לא נקראה, והפסקה נשארה עם כמה (נמדד: 5 בפסקה של 5 קטעים)
    ok(pPrs.some(([, r]) => r > 1) && pPrs.every(([n]) => n <= 1), `הסקירה: a:pPr אחד לכל היותר בפסקה, גם בפסקה עם כמה קטעים (${JSON.stringify(pPrs)})`);
    const done = await finishPptx(Buffer.from(rv.msg.b64, "base64"), xmlTools, rv.msg.fonts, images);
    const fixed = await JSZip.loadAsync(done.data);
    const f1 = await fixed.file("ppt/slides/slide1.xml").async("string");
    const algn = (text) => [...xmlTools.parse(f1).getElementsByTagNameNS(A_NS, "p")].filter((p) => p.textContent.includes(text)).map((p) => [...p.childNodes].find((c) => c.localName === "pPr")?.getAttribute("algn"));
    ok(JSON.stringify(algn("פריט")) === '["r","r"]', `הסקירה: רשימת תבליטים בעברית מיושרת לימין (${JSON.stringify(algn("פריט"))})`);
    ok(JSON.stringify(algn("important")) === '["r"]', `הסקירה: text-align: start !important מיושר לימין (${JSON.stringify(algn("important"))})`);
    const svg = await Promise.all(Object.keys(rawZip.files).filter((f) => /^ppt\/media\/.+\.svg$/.test(f)).map((f) => raw(f)));
    const grad = svg.map((x) => /<linearGradient[^>]*x1="([\d.]+)%" y1="([\d.]+)%" x2="([\d.]+)%" y2="([\d.]+)%"/.exec(x)).find(Boolean)?.slice(1).map(Number);
    ok(grad && grad[0] === 0 && grad[2] === 100 && grad[1] === 50 && grad[3] === 50, `הסקירה: linear-gradient(90deg) משמאל לימין (${JSON.stringify(grad)})`);
    const gt = [...r2.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => m[1]).find((x) => x.includes("במעבר")) ?? "";
    ok(/srgbClr val="FF0000"/.test(gt) && !/<a:alpha val="0"\/>/.test(gt), "הסקירה: טקסט במעבר צבע יוצא בצבע החלופי, ולא שקוף");
    const green = [...r2.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].filter((m) => /00FF00/i.test(m[0])).length;
    ok(green === 1, `הסקירה: pseudo-element עם content: '' !important יוצא פעם אחת (${green})`);
    const last = paragraphs(r3).find((p) => p.text === "פסקה אחרונה");
    const lastXml = [...r3.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => m[1]).find((x) => x.includes("אחרונה")) ?? "";
    ok(last && /srgbClr val="FF0000"/.test(lastXml) && notesXml.some((n) => n.includes("הערה למבנה")), "הסקירה: :last-child של המעצב חל גם כשיש הערות, וההערות בקובץ");
    ok(JSON.stringify(rv.msg.missingVisuals) === "[4]" && (r4.match(/<p:pic>/g) ?? []).length === 0,
      `הסקירה: תמונה שלא נטענה מדווחת (שקופית 4), ותמונה שחתוכה לגמרי לא יוצאת ולא מדווחת (${JSON.stringify(rv.msg.missingVisuals)}; ${(r4.match(/<p:pic>/g) ?? []).length} תמונות)`);
  }

  // טקסט מוסתר לא קובע את המשקל: 300 ו-800 גלויים, ו-400 רק בטקסט מוסתר (display, ‏visibility, ‏opacity)
  const hiddenDeck = withOutlineIds({ title: "מוסתר", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: [st("כותרת כבדה", [{ type: "statement", text: "גוף דק" }])] });
  const HS = hiddenDeck.slides[0].id;
  html[HS] = `<h1>כותרת כבדה</h1><p>גוף דק</p><p class="h1">${"טקסט מוסתר ארוך ".repeat(20)}</p><p class="h2">${"עוד טקסט ".repeat(20)}</p><p class="h3">${"ועוד ".repeat(20)}</p>`;
  const hiddenCss = { [HS]: `${scope(HS)} h1{font-weight:800;font-size:90px;margin:80px}${scope(HS)} p{font-weight:300;font-size:40px;margin:0 80px}${scope(HS)} p[class]{font-weight:400}${scope(HS)} .h1{display:none}${scope(HS)} .h2{visibility:hidden}${scope(HS)} .h3{opacity:0}` };
  const hiddenRun = await exportIn(browser, assembleDeck({ deck: hiddenDeck, design: design(hiddenDeck, hiddenCss), images: new Map(), exportFor: { origin: ORIGIN } }).document, 1);
  ok(hiddenRun.msg.type === "cm-pptx" && JSON.stringify([...new Set(hiddenRun.fonts)].sort()) === JSON.stringify(["heebo-hebrew-300-normal.woff", "heebo-hebrew-800-normal.woff", "heebo-latin-300-normal.woff", "heebo-latin-800-normal.woff"]),
    `טקסט מוסתר לא קובע את המשקל — 300 ו-800, ולא 400 (${[...new Set(hiddenRun.fonts)].join(", ")})`);

  // המשקל הקרוב כמו בדפדפן: תוכנית עם 300 ו-500 בלבד, וטקסט ב-400 ← 500 (נמדד ב-Chromium; הקוד הקודם בחר 300)
  const weightDeck = withOutlineIds({ title: "משקל", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: [st("רגיל", [{ type: "statement", text: "טקסט" }])] });
  const WS = weightDeck.slides[0].id;
  html[WS] = `<h1>רגיל</h1><p>טקסט</p>`;
  const weightAssembled = assembleDeck({ deck: weightDeck, design: design(weightDeck, { [WS]: `${scope(WS)} h1,${scope(WS)} p{font-weight:400;font-size:60px;margin:80px}` }), images: new Map(), exportFor: { origin: ORIGIN } });
  const fullPlan = exportFontPlan(["Heebo"], ORIGIN);
  const original = exportScript(weightAssembled.token, { plan: fullPlan, lang: "he-IL", notes: {} });
  const narrowed = exportScript(weightAssembled.token, { plan: { Heebo: { 300: fullPlan.Heebo["300"], 500: fullPlan.Heebo["500"] } }, lang: "he-IL", notes: {} });
  ok(weightAssembled.document.includes(original), "המשקל הקרוב: סקריפט הייצוא של ההרכבה הוא בדיוק זה שמוחלף");
  const weightRun = await exportIn(browser, weightAssembled.document.replace(original, narrowed), 1);
  ok(weightRun.msg.type === "cm-pptx" && JSON.stringify([...new Set(weightRun.fonts)].sort()) === JSON.stringify(["heebo-hebrew-500-normal.woff", "heebo-latin-500-normal.woff"]),
    `המשקל הקרוב כמו בדפדפן: 400 מתוך 300 ו-500 ← 500 (${[...new Set(weightRun.fonts)].join(", ")})`);

  // המשקל (שלב 4ב): צילום מלא בשתי שקופיות, צילום עם פינות מעוגלות, גרף, ורקע במעבר צבע — ההמרה במקודד האמיתי של הדפדפן
  const DATA = { type: "data", unit: "%", series: [{ label: "מכירות", points: [{ label: "ינו", value: 10 }, { label: "פבר", value: 30 }, { label: "מרץ", value: 20 }] }], source: "x", takeaway: "עלייה" };
  const weight = withOutlineIds({ title: "משקל", governing_thought: "x", arc: "pyramid", live: true, assumptions: [], slides: [
    st("צילום", [{ type: "statement", text: "א" }]), st("שוב", [{ type: "statement", text: "ב" }]), st("עגול", [{ type: "statement", text: "ג" }]),
    { title: "גרף", notes: "", visual_brief: VB, blocks: [DATA] }, st("מעבר", [{ type: "statement", text: "ה" }]),
  ] });
  const W = weight.slides.map((x) => x.id);
  const chartId = weight.slides[3].blocks[0].id;
  Object.assign(html, {
    [W[0]]: `<h1>צילום</h1><img data-asset="${ASSET}" data-el="p1">`, [W[1]]: `<h1>שוב</h1><img data-asset="${ASSET}" data-el="p2">`,
    [W[2]]: `<h1>עגול</h1><img data-asset="${ASSET}" data-el="p3">`, [W[3]]: `<h1>גרף</h1><figure data-chart="${chartId}" data-el="c1" data-spec='{"type":"bar"}'></figure>`,
    [W[4]]: `<div class="g"></div><h1>מעבר</h1>`,
  });
  const weightCss = {
    [W[0]]: `${scope(W[0])} img{position:absolute;inset:0;width:1920px;height:1080px}`, [W[1]]: `${scope(W[1])} img{position:absolute;inset:0;width:1920px;height:1080px}`,
    [W[2]]: `${scope(W[2])} img{position:absolute;top:100px;left:100px;width:800px;height:600px;border-radius:60px}`,
    [W[3]]: `${scope(W[3])} figure{position:absolute;top:200px;left:200px;width:1200px;height:700px;margin:0}`,
    [W[4]]: `${scope(W[4])} .g{position:absolute;inset:0;background:linear-gradient(90deg,#FF0000,#0000FF)}`,
  };
  const wRun = await exportIn(browser, assembleDeck({ deck: weight, design: design(weight, weightCss), images: new Map([[ASSET, "https://storage.local/photo.jpg"]]), exportFor: { origin: ORIGIN } }).document, weight.slides.length);
  ok(wRun.msg.type === "cm-pptx", `המשקל: הקובץ חזר (${wRun.msg.type}${wRun.msg.message ? `: ${wRun.msg.message}` : ""})`);
  if (wRun.msg.type === "cm-pptx") {
    const raw = Buffer.from(wRun.msg.b64, "base64");
    const before = await JSZip.loadAsync(raw);
    const light = await finishPptx(raw, xmlTools, wRun.msg.fonts, images);
    const after = await JSZip.loadAsync(light.data);
    const mediaOf = (z) => Object.keys(z.files).filter((f) => f.startsWith("ppt/media/") && !z.files[f].dir).sort();
    const targets = async (z, n) => [...xmlTools.parse(await z.file(`ppt/slides/_rels/slide${n}.xml.rels`).async("string")).getElementsByTagName("Relationship")].map((r) => r.getAttribute("Target")).filter((t) => t.includes("media/"));
    const [t1, t2, t3, t4, t5] = [await targets(after, 1), await targets(after, 2), await targets(after, 3), await targets(after, 4), await targets(after, 5)];
    ok(t1.length === 1 && /\.jpeg$/.test(t1[0]) && JSON.stringify(t1) === JSON.stringify(t2), `המשקל: הצילום ← JPEG, ושתי השקופיות מצביעות על אותו קובץ (${t1} / ${t2})`);
    ok(t3.length === 1 && /\.png$/.test(t3[0]), `המשקל: צילום עם פינות מעוגלות (שקוף בפינות) נשאר PNG (${t3})`);
    ok(t5.some((t) => /\.jpeg$/.test(t)) && t5.some((t) => /\.svg$/.test(t)), `המשקל: רקע במעבר צבע ← JPEG, וה-SVG שלו נשאר (${t5})`);
    const missingTargets = [];
    for (const name of Object.keys(after.files).filter((f) => /^ppt\/slides\/_rels\/.+\.rels$/.test(f))) for (const t of await targets(after, Number(/slide(\d+)/.exec(name)[1]))) if (!after.file("ppt/" + t.replace(/^\.\.\//, ""))) missingTargets.push(`${name}: ${t}`);
    ok(missingTargets.length === 0 && /Extension="jpeg" ContentType="image\/jpeg"/.test(await after.file("[Content_Types].xml").async("string")), `המשקל: כל הקשרים מצביעים על קובץ שקיים, וסוג התוכן של jpeg רשום (${JSON.stringify(missingTargets)})`);
    // האיכות: כל JPEG מול ה-PNG שממנו הומר
    const scores = [];
    for (const f of mediaOf(before).filter((n) => n.endsWith(".png"))) {
      const j = f.replace(/\.png$/, ".jpeg");
      if (after.file(j)) scores.push(await psnr(await before.file(f).async("uint8array"), await after.file(j).async("uint8array")));
    }
    ok(scores.length >= 2 && scores.every((x) => x >= 40), `המשקל: כל תמונה שהומרה — PSNR של 40 לפחות מול ה-PNG (${scores.map((x) => (Number.isFinite(x) ? x.toFixed(1) : "∞")).join(", ")})`);
    const bytes = async (z) => (await Promise.all(mediaOf(z).map((f) => z.file(f).async("uint8array")))).reduce((a, b) => a + b.length, 0);
    const [b0, b1] = [await bytes(before), await bytes(after)];
    ok(light.media.deduped >= 1 && light.media.failed === 0 && b1 < b0 / 4, `המשקל: התמונות ${(b0 / 1e6).toFixed(2)}MB ← ${(b1 / 1e6).toFixed(2)}MB (${JSON.stringify(light.media)})`);
    // הטקסט בשקופיות לא השתנה — רק הקשרים
    const textOf = async (z, n) => paragraphs(await z.file(`ppt/slides/slide${n}.xml`).async("string")).map((p) => p.text).join("|");
    ok((await textOf(before, 1)) === (await textOf(after, 1)) && (await textOf(before, 4)) === (await textOf(after, 4)), "המשקל: הטקסט בשקופיות לא השתנה");
  }

  // ספרייה שלא נטענה: המסמך מדווח, ולא שותק
  const broken = await exportIn(browser, assembleDeck({ deck: light, design: design(light, lightCss), images: new Map(), exportFor: { origin: ORIGIN } }).document, 1, { bundle: false });
  ok(broken.msg.type === "cm-pptx-error" && /dom-to-pptx did not load/.test(broken.msg.message ?? ""), `בלי הספרייה — הודעת שגיאה מהמסמך (${broken.msg.type}: ${broken.msg.message})`);
} finally {
  await browser.close();
}
