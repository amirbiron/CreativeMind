/*
 * הייצוא ל-PowerPoint מהעורך (Presentation Studio V2, שלב 4א; app/presentations/page.tsx, ‏components/studio/ExportButton.tsx), בדפדפן
 * אמיתי מול האפליקציה הבנויה. ה-API מדומה (design-mocks.mjs), אבל מסמך הייצוא הוא של ההרכבה האמיתית, והוא טוען את הספרייה מ-public
 * ואת קובצי הגופנים מהנתיב האמיתי של האפליקציה (app/presentation-fonts) — מתוך ה-iframe האטום, כמו בייצור.
 *
 * נבדק: הנתיב של הגופנים (CORS, סוג, 404 לקובץ שאינו ברשימה) והקובץ של הספרייה; הורדה בשם של המצגת, עם rtl="1" בעברית וגופנים מוטמעים;
 * מצבי הכפתור (מתכווץ לעיגול בזמן הייצוא, וי כשהקובץ ירד, וחוזר) והנעילה של השמירה בזמן הייצוא; ההודעה — ואם יש הערות על השקופיות,
 * איפה; ייצוא אחרי עריכה, לפני שהמדידה החדשה הגיעה — בלי שורת ההערות; גופן שלא הגיע, ותמונה שלא נטענה — הקובץ יורד, וההודעה אומרת
 * את זה (החלטות של אמיר, 14.12.2026); הודעה מהמסמך עם גופן שאינו ברשימה או עם שקופית שאינה במצגת — נדחית; ושגיאה מהשרת — הודעה, בלי
 * הורדה, והכפתור חוזר.
 *     node tests/browser/export-flow.browser.mjs        (מול שרת שרץ על 3100 — ראו tests/browser/README)
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import JSZip from "jszip";
import { designReply, mockDesign } from "./design-mocks.mjs";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { DOM_TO_PPTX_PATH } from "../../lib/studio/design/export-page.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const GEN = {
  title: "השקה: רבעון 4/2025", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: [],
  slides: [
    { title: "פתיחה", notes: "לדבר לאט", visual_brief: VB, blocks: [{ type: "statement", text: "שעה ביום חוזרת אליכם" }] },
    { title: "סיום", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "נסו היום" }] },
  ],
};

// Chromium ב-Linux כותב שם קובץ להורדה רק בקידוד של ה-locale: בלי locale של UTF-8 (כך בקונטיינר של הבדיקות, ‏LANG ריק) שם בעברית
// הופך ל-"download". נמדד: אותה הורדה — "download" ב-LANG ריק או ב-en_US.UTF-8 שלא מותקן, ו"השקה.pptx" ב-C.UTF-8. אצל משתמש
// (Windows, ‏macOS, ‏Linux עם UTF-8) השם עובר כמו שהוא
const browser = await chromium.launch({ env: { ...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" } });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 }, acceptDownloads: true });
  let failExport = false, badFonts = false, badSlides = false, missingImage = false, slowRender = false, withPhoto = false;
  // צילום אטום מלא בשקופית 1 (שלב 4ב): מקור אחר, עם CORS — כמו קישור חתום של Supabase
  const PHOTO = readFileSync(new URL("../fixtures/photo.jpg", import.meta.url));
  const ASSET = "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31";
  await page.route("https://storage.local/**", (route) => route.fulfill({ status: 200, contentType: "image/jpeg", headers: { "access-control-allow-origin": "*" }, body: PHOTO }));
  // חבילה אמיתית (עם ppt/presentation.xml): אם העורך היה מקבל את ההודעה עם הגופן הזר, הייתה הורדה — וכך הבדיקה נופלת רק על הדחייה עצמה
  const pkg = new JSZip();
  pkg.file("ppt/presentation.xml", '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
  const pkgB64 = Buffer.from(await pkg.generateAsync({ type: "uint8array" })).toString("base64");
  // מסמך ששולח את החבילה, עם השדות האחרים של ההודעה (fonts, ‏missingVisuals) כמו שהבדיקה רוצה
  const T = "b".repeat(32);
  const pkgDoc = (fields) => `<!doctype html><script>const d=Uint8Array.from(atob("${pkgB64}"),(c)=>c.charCodeAt(0)).buffer;parent.postMessage(Object.assign({type:"cm-pptx",token:"${T}",data:d},${JSON.stringify(fields)}),"*",[d]);</script>`;
  const exports = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [] });
    const body = JSON.parse(req.postData() || "{}");
    if (body.action === "generate") return json(200, { deck: GEN, warnings: [], manifest: null });
    if (body.action === "design") return json(200, { design: mockDesign(body.deck), warnings: [] });
    if (body.action === "export") {
      exports.push(body);
      if (failExport) return json(400, { error: "עיצוב לא תקין" });
      // מסמך ששולח קובץ עם רשימת גופנים שאינה מהרשימה הסגורה — העורך דוחה את ההודעה (fontSlots ב-measure-frame.ts). שאר השדות תקינים,
      // כך שהדחייה היא רק בגלל הגופן
      if (badFonts) return json(200, { token: T, document: pkgDoc({ fonts: [{ name: "Evil Sans", bold: false }], missingVisuals: [] }) });
      // מסמך שמדווח על שקופית שאינה במצגת (2 שקופיות) — נדחה (slideNumbers ב-measure-frame.ts)
      if (badSlides) return json(200, { token: T, document: pkgDoc({ fonts: [], missingVisuals: [5] }) });
      // המסמך האמיתי, עם צילום מלא בשקופית הראשונה של העיצוב שהעורך שלח
      if (withPhoto) {
        const first = body.deck.slides[0].id;
        const d = body.design.slides[first];
        const design = { ...body.design, slides: { ...body.design.slides, [first]: { ...d, html: d.html.replace("</section>", `<img data-asset="${ASSET}" data-el="hero"></section>`), css: `${d.css}section[data-slide="${first}"] img{position:absolute;inset:0;width:1920px;height:1080px}` } } };
        const r = assembleDeck({ deck: body.deck, design, images: new Map([[ASSET, "https://storage.local/photo.jpg"]]), exportFor: { origin: body.origin } });
        return json(200, { document: r.document, token: r.token });
      }
      // מסמך שמדווח שבשקופית 1 נשמטה תמונה (התיקון 5 בספרייה)
      if (missingImage) return json(200, { token: T, document: pkgDoc({ fonts: [], missingVisuals: [1] }) });
    }
    // המדידה של נוסח חדש מתעכבת — כדי לייצא לפני שהיא מגיעה
    if (body.action === "render" && slowRender) await new Promise((r) => setTimeout(r, 6000));
    const reply = designReply(body);
    return reply ? json(200, reply) : json(404, { error: "לא נמצא" });
  });

  // הנתיב של הגופנים והספרייה — מהאפליקציה הבנויה
  const font = await page.request.get(`${BASE}/presentation-fonts/heebo/heebo-hebrew-400-normal.woff`);
  ok(font.status() === 200 && font.headers()["access-control-allow-origin"] === "*" && font.headers()["content-type"] === "font/woff"
    && Buffer.compare(await font.body(), readFileSync(new URL("../../node_modules/@fontsource/heebo/files/heebo-hebrew-400-normal.woff", import.meta.url))) === 0,
    `הנתיב של הגופנים מגיש את הקובץ, עם CORS לכל מקור (${font.status()})`);
  const notFound = await Promise.all(["heebo/heebo-hebrew-400-normal.woff2", "heebo/..%2F..%2Fpackage.json", "alef/alef-hebrew-300-normal.woff"].map((p) => page.request.get(`${BASE}/presentation-fonts/${p}`).then((r) => r.status())));
  ok(notFound.every((s) => s === 404), `קובץ שאינו ברשימה — 404 (${notFound.join(",")})`);
  const lib = await page.request.get(BASE + DOM_TO_PPTX_PATH);
  ok(lib.status() === 200 && (await lib.body()).length > 3_000_000, `הספרייה מוגשת מ-public (${lib.status()})`);

  await page.goto(BASE + "/presentations");
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  await page.locator('[data-stage="measured"]').waitFor({ timeout: 30_000 });
  const button = page.locator("button[data-state]");
  const save = page.getByRole("button", { name: "שמירה", exact: true });

  // ייצוא: הכפתור מתכווץ לעיגול, השמירה נעולה, הקובץ יורד בשם של המצגת, והכפתור מסמן וי וחוזר
  const states = [];
  const watch = setInterval(async () => { try { states.push(await button.getAttribute("data-state")); } catch { /* הכפתור מתעדכן ברגע הדגימה — הדגימה הבאה תתפוס */ } }, 50);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  ok(download.suggestedFilename() === "השקה רבעון 4 2025.pptx", `הקובץ יורד בשם של המצגת (${download.suggestedFilename()})`);
  await page.getByText("המצגת יוצאה ל-PowerPoint.", { exact: true }).waitFor();
  ok(true, "ההודעה: המצגת יוצאה — בלי הערות, כי אין");
  await button.and(page.locator('[data-state="done"]')).waitFor({ timeout: 5_000 }).catch(() => {});
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  clearInterval(watch);
  ok(states.includes("running") && states.includes("done") && states.at(-1) === "idle", `הכפתור: ייצוא ← וי ← חוזר (${[...new Set(states)].join(" ← ")})`);
  const zip = await JSZip.loadAsync(readFileSync(await download.path()));
  const slide1 = await zip.file("ppt/slides/slide1.xml").async("string");
  ok(/שעה ביום חוזרת אליכם/.test(slide1) && /rtl="1"/.test(slide1), "בקובץ: הטקסט כטקסט, ופסקאות בעברית עם rtl=\"1\"");
  ok(Object.keys(zip.files).some((f) => /^ppt\/fonts\/.+\.fntdata$/.test(f)), "בקובץ: הגופנים מוטמעים — הורדו מהנתיב של האפליקציה, מתוך ה-iframe האטום");
  ok(exports.length === 1 && exports[0].origin === new URL(BASE).origin, `הבקשה נשלחת עם המקור של העורך (${exports[0]?.origin})`);

  // בזמן ייצוא: השמירה נעולה, והכפתור עיגול
  await page.route("**/api/presentations", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.action !== "export") return route.fallback();
    await new Promise((r) => setTimeout(r, 1500));
    return route.fallback();
  });
  const second = page.waitForEvent("download", { timeout: 120_000 });
  await button.click();
  await button.and(page.locator('[data-state="running"]')).waitFor();
  await page.waitForTimeout(600);
  const shrunk = await button.evaluate((b) => b.getBoundingClientRect().width);
  ok(await save.isDisabled() && shrunk < 60, `בזמן הייצוא — השמירה נעולה, והכפתור מתכווץ לעיגול (${Math.round(shrunk)}px)`);
  await second;
  await page.unroute("**/api/presentations");

  // הערות על השקופיות: עריכה אחרי העיצוב מסמנת את שקופית 1, וההודעה אומרת איפה
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  const title = page.getByLabel("כותרת", { exact: true });
  await title.press("End");
  await title.pressSequentially(" חדשה", { delay: 20 });
  await page.getByLabel("הערות על השקופיות").getByText(/^שקופית 1:/).waitFor({ timeout: 30_000 });
  await page.locator('[data-stage="measured"]').waitFor({ timeout: 30_000 });
  await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  await page.getByText("המצגת יוצאה ל-PowerPoint. בשקופית 1 יש הערות, והן יוצאו כמו שהן בתצוגה.", { exact: true }).waitFor();
  ok(true, "עם הערות — מייצאים, וההודעה אומרת באיזו שקופית");

  // תמונה שלא נטענה (המסמך מדווח על שקופית 1): הקובץ יורד, וההודעה אומרת איפה — לפני השורה של ההערות
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  missingImage = true;
  await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  await page.getByText("המצגת יוצאה ל-PowerPoint. בשקופית 1 חסרה תמונה שלא הצליחה להיטען. בשקופית 1 יש הערות, והן יוצאו כמו שהן בתצוגה.", { exact: true }).waitFor();
  missingImage = false;
  ok(true, "תמונה שלא נטענה — הקובץ יורד, וההודעה אומרת באיזו שקופית");

  // צילום אטום (שלב 4ב): העורך ממיר אותו ל-JPEG בקובץ שיורד, והקשר של השקופית מצביע על ה-JPEG
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  withPhoto = true;
  const [photoDl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  withPhoto = false;
  const photoZip = await JSZip.loadAsync(readFileSync(await photoDl.path()));
  const photoMedia = Object.keys(photoZip.files).filter((f) => f.startsWith("ppt/media/") && !photoZip.files[f].dir);
  const photoRel = (await photoZip.file("ppt/slides/_rels/slide1.xml.rels").async("string")).match(/Target="\.\.\/media\/([^"]+)"/g) ?? [];
  const jpegName = photoMedia.find((f) => f.endsWith(".jpeg"));
  const jpegBytes = jpegName ? await photoZip.file(jpegName).async("uint8array") : new Uint8Array();
  ok(jpegName && !photoMedia.some((f) => f.endsWith(".png")) && photoRel.length === 1 && photoRel[0].includes(jpegName.split("/").pop()) && jpegBytes[0] === 0xff && jpegBytes[1] === 0xd8,
    `צילום אטום — בקובץ שיורד הוא JPEG, והקשר של השקופית מצביע עליו (${photoMedia.join(", ")}; ${photoRel.join(", ")})`);

  // גופן שלא הגיע (הבקשות של ה-iframe לנתיב של הגופנים נכשלות): הספרייה בולעת את זה, אבל הבדיקה על הקובץ תופסת — הקובץ יורד, בלי
  // גופנים מוטמעים, וההודעה אומרת את זה לפני השורה של ההערות
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  await page.route("**/presentation-fonts/**", (route) => route.abort());
  const [noFonts] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  await page.getByText("המצגת יוצאה ל-PowerPoint, אבל לא כל הגופנים הוטמעו בקובץ (Heebo), ובמחשב שאין בו אותם היא תיראה אחרת. בשקופית 1 יש הערות, והן יוצאו כמו שהן בתצוגה.", { exact: true }).waitFor();
  const noFontsZip = await JSZip.loadAsync(readFileSync(await noFonts.path()));
  ok(!Object.keys(noFontsZip.files).some((f) => /^ppt\/fonts\//.test(f)) && /rtl="1"/.test(await noFontsZip.file("ppt/slides/slide1.xml").async("string")),
    "גופן שלא הגיע — הקובץ יורד (עם rtl, בלי גופנים), וההודעה אומרת שלא כל הגופנים הוטמעו");
  await page.unroute("**/presentation-fonts/**");

  // ייצוא אחרי עריכה, לפני שהמדידה של הנוסח החדש הגיעה: ההערות שידועות הן של הנוסח הקודם — ולכן בלי השורה עליהן, ולא שורה שאולי
  // לא נכונה (החלטה של אמיר, 14.12.2026). ההרכבה החדשה מתעכבת, אז המדידה בוודאות לא הגיעה כשהייצוא מתחיל. אחרי התרחיש הזה אין תרחיש
  // שתלוי בשורת ההערות, כך שלא צריך לחכות למדידה החדשה
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  slowRender = true;
  await title.pressSequentially(" שוב", { delay: 20 });
  await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), button.click()]);
  await page.getByText("המצגת יוצאה ל-PowerPoint.", { exact: true }).waitFor();
  ok(true, "ייצוא לפני שהמדידה של הנוסח החדש הגיעה — בלי שורת ההערות");
  slowRender = false;

  // הודעה מהמסמך עם גופן שאינו ברשימה: נדחית — הודעת כשל, בלי הורדה
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  badFonts = true;
  let rejectedDownload = false;
  const onBad = () => { rejectedDownload = true; };
  page.on("download", onBad);
  await button.click();
  await page.getByText("הייצוא ל-PowerPoint לא הצליח. נסו שוב.", { exact: true }).waitFor();
  await button.and(page.locator('[data-state="idle"]')).waitFor();
  page.off("download", onBad);
  badFonts = false;
  ok(!rejectedDownload, "הודעה מהמסמך עם גופן שאינו ברשימה — נדחית: הודעת כשל, בלי הורדה");

  // הודעה מהמסמך עם מספר שקופית שאינה במצגת: נדחית — הודעת כשל, בלי הורדה
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  badSlides = true;
  let slidesDownload = false;
  const onSlides = () => { slidesDownload = true; };
  page.on("download", onSlides);
  await button.click();
  await page.getByText("הייצוא ל-PowerPoint לא הצליח. נסו שוב.", { exact: true }).waitFor();
  await button.and(page.locator('[data-state="idle"]')).waitFor();
  page.off("download", onSlides);
  badSlides = false;
  ok(!slidesDownload, "הודעה מהמסמך עם מספר שקופית שאינה במצגת — נדחית: הודעת כשל, בלי הורדה");

  // שגיאה מהשרת: הודעה, בלי הורדה, והכפתור חוזר
  await button.and(page.locator('[data-state="idle"]')).waitFor({ timeout: 10_000 });
  failExport = true;
  let downloaded = false;
  page.once("download", () => { downloaded = true; });
  await button.click();
  await page.getByText("הייצוא ל-PowerPoint לא הצליח. נסו שוב. עיצוב לא תקין", { exact: true }).waitFor();
  await button.and(page.locator('[data-state="idle"]')).waitFor();
  ok(!downloaded, "שגיאה מהשרת — הודעה בעברית, בלי הורדה, והכפתור חוזר");
} finally {
  await browser.close();
}
