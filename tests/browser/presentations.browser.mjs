/*
 * מדידה בדפדפן של עורך המצגות (/presentations; Presentation Studio V2, שלב 2א — מבנה הבלוקים), עם API מדומה ב-Playwright. נבדק מה
 * שמוצג ומה שנשלח בשמירה:
 * - כל שבעת סוגי הבלוקים מוצגים, כל אחד עם השדות שלו;
 * - עריכה של טקסט נכנסת לבלוק ולפריט הנכונים, והמזהים נשארים;
 * - שדה רשות שהתרוקן נשלח כחסר (לא כמחרוזת ריקה, שהשרת דוחה);
 * - שדה חובה ריק: הודעה, ושום בקשה לא יוצאת;
 * - התקרות בשדות הן של המבנה (OUTLINE_LIMITS): 200, ‏500 ו-3000 תווים;
 * - ערך בגרף מתעדכן רק כשהוקלד מספר סופי;
 * - בלי ייצוא ובלי ערכת צבעים עד שלבים 3–4 (החלטה של אמיר, 13.12.2026);
 * - אחרי העיצוב, כשהמדידה מוצאת פגם — תיקון אחד (שלב 3ב; הזרימה עצמה — fix-flow.browser.mjs).
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/presentations.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { designReply } from "./design-mocks.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
// מצגת עם כל שבעת סוגי הבלוקים, כמו שה-Architect מחזיר (בלי מזהים — העורך מצמיד אותם)
const GEN = {
  title: "השקה", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: [],
  slides: [
    { title: "פתיחה", notes: "לדבר לאט", visual_brief: VB, blocks: [
      { type: "statement", text: "שעה ביום הולכת לאיבוד" },
      { type: "quote", text: "אין לי זמן", attribution: "מנהלת צוות" },
    ] },
    { title: "הנתון", notes: "", visual_brief: VB, blocks: [
      { type: "stat", value: "62%", label: "מהזמן", context: "בשבוע עבודה", source: "סקר פנימי" },
      { type: "points", items: [{ text: "אחת" }, { text: "שתיים" }] },
    ] },
    { title: "לפני ואחרי", notes: "", visual_brief: VB, blocks: [
      { type: "comparison", columns: [{ label: "היום", items: [{ text: "ידני" }] }, { label: "אחרי", items: [{ text: "אוטומטי" }] }], verdict: "פחות טעויות" },
    ] },
    { title: "איך", notes: "", visual_brief: VB, blocks: [{ type: "process", steps: [{ label: "חיבור" }, { label: "הגדרה", detail: "פעם אחת" }] }] },
    { title: "המגמה", notes: "", visual_brief: VB, blocks: [
      { type: "data", unit: "שעות", source: "דוח", takeaway: "עולה", series: [{ label: "חיסכון", points: [{ label: "ינואר", value: 1.5 }, { label: "פברואר", value: 3 }] }] },
    ] },
  ],
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const saves = [];
  const designs = [];
  const renders = [];
  // כשמוצב — בקשת העיצוב הבאה נכשלת פעם אחת (500), כדי לבדוק שהתוכן נשאר ושאפשר לנסות שוב
  let failNextDesign = false;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [] });
    if (path === "/api/presentations") {
      const body = JSON.parse(req.postData() || "{}");
      if (body.action === "generate") return json(200, { deck: GEN, warnings: [], manifest: null });
      if (body.action === "design" && failNextDesign) { failNextDesign = false; designs.push("design-failed"); return json(500, { error: "העיצוב נכשל" }); }
      // התצוגה (render, שלב 3א) נספרת בנפרד: היא נשלחת שוב אחרי כל עריכה, ואינה חלק מסדר הבקשות של היצירה
      if (body.action === "render") { renders.push(body); return json(200, designReply(body)); }
      if (designReply(body)) { designs.push(body.action); return json(200, designReply(body)); }
      saves.push(body);
      return json(200, { presentation: { id: "aaaaaaaa-0000-4000-8000-0000000000aa", revision: 1 } });
    }
    return json(404, { error: "לא נמצא" });
  });
  await page.goto(BASE + "/presentations");
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  await page.getByLabel("משפט (1)", { exact: true }).waitFor();
  const slideButton = (title) => page.getByRole("button", { name: new RegExp(title) });
  const save = async () => {
    const n = saves.length;
    await page.getByRole("button", { name: "שמירה", exact: true }).click();
    await page.getByText("המצגת נשמרה", { exact: true }).waitFor();
    if (saves.length !== n + 1) throw new Error("השמירה לא נשלחה");
    return saves.at(-1).deck;
  };

  // שלוש הבקשות (שלב 2ב): אחרי התוכן — הכיוון, ואז העיצוב; העיצוב מוצג (שלב 3א), ונשמר עם המצגת
  await page.getByRole("heading", { name: /^העיצוב: כיוון לבדיקה/ }).waitFor();
  ok(await page.getByText("5 מתוך 5 שקופיות עוצבו", { exact: true }).isVisible(), "ליד שם הכיוון — כמה שקופיות עוצבו");
  await page.locator('[data-stage="measured"]').waitFor();
  ok(renders.length >= 1 && renders[0].design?.v === 1 && renders[0].deck?.slides?.length === 5, `התצוגה נבנית מהמצגת ומהעיצוב שבעורך (${renders.length})`);
  // העיצוב המדומה של שקופית 5 הוא כותרת ופסקאות בלי גרף, וההרכבה מסמנת "chart-missing" — פגם אמיתי, ולכן אחרי המדידה העורך שולח תיקון
  // אחד (שלב 3ב). התיקון המדומה לא משפר כלום, והשקופית נשארת בגרסה הקודמת. ממתינים להודעה לפני שבודקים את הסדר
  const fixNote = "בשקופית 5 התיקון לא עבר את הבדיקה, ונשארה הגרסה הקודמת.";
  await page.getByRole("status").getByText(fixNote).waitFor({ timeout: 30_000 });
  ok(designs.join(",") === "direction,design,fix", `אחרי התוכן נשלחים הכיוון, העיצוב, ואחרי המדידה — תיקון לשקופית עם הפגם (${designs.join(",")})`);
  ok(await page.getByLabel("שלבי היצירה").count() === 0, "בסוף היצירה תצוגת השלבים נעלמת");

  // בלי ייצוא ובלי ערכת צבעים
  ok(await page.getByRole("button", { name: /ייצוא PowerPoint/ }).count() === 0 && await page.getByLabel("ערכת עיצוב").count() === 0, "אין ייצוא ואין ערכת צבעים (עד שלבים 3–4)");

  // כל סוג בלוק מוצג עם השדות שלו
  const legends = [];
  for (const title of ["פתיחה", "הנתון", "לפני ואחרי", "איך", "המגמה"]) {
    await slideButton(title).click();
    legends.push(...await page.locator("fieldset legend").allTextContents());
  }
  ok(legends.join(",") === "משפט,ציטוט,נתון,נקודות,השוואה,תהליך,נתונים לגרף", `כל שבעת סוגי הבלוקים מוצגים (${legends.join(",")})`);
  ok(await page.getByLabel("סדרה 1, ערך 2").inputValue() === "3", "שדה של ערך בגרף מציג את המספר");

  // עריכה של טקסט: הנקודה השנייה בשקופית "הנתון" (שקופית עם שני בלוקים — התוויות ממוספרות לפי הבלוק)
  await slideButton("הנתון").click();
  await page.getByLabel("נקודה 2 (2)").fill("שתיים אחרי עריכה");
  // שדה רשות שמתרוקן — "הקשר" של הנתון
  await page.getByLabel("הקשר (רשות) (1)").fill("");
  const first = await save();
  const stat = first.slides[1].blocks[0];
  const points = first.slides[1].blocks[1];
  ok(points.items[1].text === "שתיים אחרי עריכה" && points.items[0].text === "אחת", "העריכה נכנסה לפריט הנכון, והפריט השני לא השתנה");
  ok(!("context" in stat) && stat.value === "62%", "שדה רשות שהתרוקן נשלח כחסר, ולא כמחרוזת ריקה");
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  ok(uuid.test(first.slides[1].id) && uuid.test(points.id) && uuid.test(points.items[1].id), "לשקופית, לבלוק ולפריט יש מזהים");
  const savedDesign = saves.at(-1).design;
  ok(savedDesign?.v === 1 && Object.keys(savedDesign.slides).sort().join(",") === first.slides.map((x) => x.id).sort().join(","), "העיצוב נשלח בשמירה, עם שקופית לכל מזהה");
  const second = await save();
  ok(second.slides[1].blocks[1].items[1].id === points.items[1].id, "המזהים נשארים בין שמירות");

  // ערך בגרף: רק מספר סופי מתעדכן
  await slideButton("המגמה").click();
  const value = page.getByLabel("סדרה 1, ערך 1");
  await value.fill("");
  await value.fill("7.5");
  const third = await save();
  ok(third.slides[4].blocks[0].series[0].points[0].value === 7.5, `ערך שהוקלד כמספר נשמר (${third.slides[4].blocks[0].series[0].points[0].value})`);
  await value.fill("");
  const fourth = await save();
  ok(fourth.slides[4].blocks[0].series[0].points[0].value === 7.5, "שדה מספרי ריק לא מאפס את הערך");

  // התקרות של המבנה
  ok(await page.getByLabel("כותרת", { exact: true }).getAttribute("maxlength") === "200", "כותרת השקופית: עד 200 תווים");
  ok(await page.getByLabel("המסקנה", { exact: true }).getAttribute("maxlength") === "500", "שדה טקסט: עד 500 תווים");
  ok(await page.getByLabel("הערות מרצה").getAttribute("maxlength") === "3000", "הערות מרצה: עד 3000 תווים");

  // שדה חובה ריק: הודעה, ושום בקשה לא יוצאת
  await slideButton("פתיחה").click();
  await page.getByLabel("משפט (1)").fill("   ");
  const before = saves.length;
  await page.getByRole("button", { name: "שמירה", exact: true }).click();
  await page.getByText("יש בשקופית שדה ריק או ארוך מדי. מלאו או קצרו אותו, ואז שמרו.").waitFor();
  ok(saves.length === before, "שדה חובה ריק: השמירה לא נשלחת");

  // העיצוב נכשל: התוכן נשאר, הודעה, וכפתור "עיצוב" מנסה שוב ומצליח
  failNextDesign = true;
  designs.length = 0;
  await page.getByLabel("נושא המצגת").fill("השקה שנייה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  await page.getByText("העיצוב נכשל", { exact: true }).waitFor();
  ok(await page.getByLabel("משפט (1)").isVisible() && await page.getByLabel("תצוגת העיצוב").count() === 0, "עיצוב שנכשל: התוכן נשאר בעורך, בלי עיצוב ובלי תצוגה");
  await page.getByRole("button", { name: "עיצוב", exact: true }).click();
  await page.getByRole("status").getByText(fixNote).waitFor({ timeout: 30_000 });
  ok(designs.join(",") === "direction,design-failed,direction,design,fix", `"עיצוב" שולח שוב את הכיוון ואת העיצוב, וגם העיצוב הזה מקבל תיקון (${designs.join(",")})`);
  ok(await page.getByRole("button", { name: "עיצוב", exact: true }).count() === 0, "כשיש עיצוב, הכפתור נעלם");
} finally {
  await browser.close();
}
