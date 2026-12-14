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
 *     node tests/browser/export-page.browser.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import JSZip from "jszip";
import { withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { slideTexts } from "../../lib/studio/design/design.ts";
import { DOM_TO_PPTX_PATH } from "../../lib/studio/design/export-page.ts";
import { FONT_ROUTE, fontFile } from "../../lib/studio/design/font-faces.ts";
import { finishPptx } from "../../lib/studio/design/pptx-post.ts";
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
      resolve({ type: e.data.type, origin: e.origin, token: e.data.token, b64: btoa(s), fonts: e.data.fonts });
    } else if (e.data?.type === "cm-pptx-error") resolve({ type: e.data.type, origin: e.origin, token: e.data.token, message: e.data.message });
  })));
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, srcdoc);
  const msg = await Promise.race([got, new Promise((r) => setTimeout(() => r({ type: "timeout" }), 120_000))]);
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
  const first = assembleDeck({ deck, design: design(deck, css), images: new Map([[ASSET, "https://storage.local/photo.jpg"]]), exportFor: { origin: ORIGIN } });
  const { msg, fonts } = await exportIn(browser, first.document, deck.slides.length);
  ok(msg.type === "cm-pptx" && msg.origin === "null" && msg.token === first.token, `הקובץ חזר מהמסמך — מהמקור "null" ועם ה-token שלו (${msg.type}${msg.message ? `: ${msg.message}` : ""})`);
  if (msg.type === "cm-pptx") {
    const done = await finishPptx(Buffer.from(msg.b64, "base64"), xmlTools, msg.fonts);
    const zip = await JSZip.loadAsync(done.data);
    const slideXml = async (i) => zip.file(`ppt/slides/slide${i}.xml`).async("string");
    const [x1, x2, x3] = [await slideXml(1), await slideXml(2), await slideXml(3)];
    const pres = await zip.file("ppt/presentation.xml").async("string");

    // הבאגים של הניסוי
    const slideW = Number(/<p:sldSz cx="(\d+)"/.exec(pres)?.[1]);
    const bg = [...x1.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((s) => /srgbClr val="F2E5CF"/i.test(s));
    const bgX = bg ? Number(/<a:off x="(-?\d+)"/.exec(bg)?.[1]) : NaN;
    ok(bgX > slideW / 2 - slideW * 0.05, `pseudo-element ב-grid מימין לשמאל יוצא בחצי הימני (x=${bgX}, רוחב ${slideW})`);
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
  const noBoldDone = noBold.msg.type === "cm-pptx" ? await finishPptx(Buffer.from(noBold.msg.b64, "base64"), xmlTools, noBold.msg.fonts) : null;
  ok(noBoldDone && JSON.stringify(noBoldDone.missing) === JSON.stringify(["Heebo"]), `קובץ גופן שלא הורד — הקובץ חוזר, והמשפחה מדווחת כחסרה (${noBold.msg.type}: ${JSON.stringify(noBoldDone?.missing)})`);

  // ספרייה שלא נטענה: המסמך מדווח, ולא שותק
  const broken = await exportIn(browser, assembleDeck({ deck: light, design: design(light, lightCss), images: new Map(), exportFor: { origin: ORIGIN } }).document, 1, { bundle: false });
  ok(broken.msg.type === "cm-pptx-error" && /dom-to-pptx did not load/.test(broken.msg.message ?? ""), `בלי הספרייה — הודעת שגיאה מהמסמך (${broken.msg.type}: ${broken.msg.message})`);
} finally {
  await browser.close();
}
