/*
 * הייצוא ל-PowerPoint מהעורך (Presentation Studio V2, שלב 4א; app/presentations/page.tsx, ‏components/studio/ExportButton.tsx), בדפדפן
 * אמיתי מול האפליקציה הבנויה. ה-API מדומה (design-mocks.mjs), אבל מסמך הייצוא הוא של ההרכבה האמיתית, והוא טוען את הספרייה מ-public
 * ואת קובצי הגופנים מהנתיב האמיתי של האפליקציה (app/presentation-fonts) — מתוך ה-iframe האטום, כמו בייצור.
 *
 * נבדק: הנתיב של הגופנים (CORS, סוג, 404 לקובץ שאינו ברשימה) והקובץ של הספרייה; הורדה בשם של המצגת, עם rtl="1" בעברית וגופנים מוטמעים;
 * מצבי הכפתור (מתכווץ לעיגול בזמן הייצוא, וי כשהקובץ ירד, וחוזר) והנעילה של השמירה בזמן הייצוא; ההודעה — ואם יש הערות על השקופיות,
 * איפה; ושגיאה מהשרת — הודעה, בלי הורדה, והכפתור חוזר.
 *     node tests/browser/export-flow.browser.mjs        (מול שרת שרץ על 3100 — ראו tests/browser/README)
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import JSZip from "jszip";
import { designReply, mockDesign } from "./design-mocks.mjs";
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
  let failExport = false;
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
    if (body.action === "export") { exports.push(body); if (failExport) return json(400, { error: "עיצוב לא תקין" }); }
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
