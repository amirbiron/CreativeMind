/*
 * התצוגה של העיצוב בעורך המצגות (Presentation Studio V2, שלב 3א; components/studio/SlideStage.tsx), בדפדפן אמיתי מול האפליקציה הבנויה.
 * השרת מדומה (design-mocks.mjs), אבל המסמך הוא של ההרכבה האמיתית (assembleDeck), והמדידה רצה בתוך iframe אטום אמיתי — מה שבדיקת שרת
 * לא יכולה לראות (דפוס בדיקות 2): ה-sandbox, ה-CSP של המסמך, ה-postMessage והבדיקה של המקור בצד המקבל.
 *
 * נבדק: המדידה מגיעה ומוצאת פגם אמיתי (כותרת שגולשת בשקופית 2, מ-CSS שהבדיקה מוסיפה) — ורק בה; הערה ונקודה מעבירות שקופית; הודעה
 * מזויפת מהעמוד עצמו או מ-iframe אחר נדחית; עריכה אחרי העיצוב מסמנת את השקופית, ושולחת הרכבה אחת אחרי שההקלדה נרגעת; והמסגרת ממלאת
 * את הרוחב. הגלישה בשקופית 2 מפעילה גם את התיקון האוטומטי (שלב 3ב); כאן הוא לא משפר כלום (design-mocks.mjs), והעיצוב נשאר — הזרימה שלו
 * נבדקת ב-fix-flow.browser.mjs.
 *     node tests/browser/slide-stage.browser.mjs        (מול שרת שרץ על 3100 — ראו tests/browser/README)
 */
import { designReply, mockDesign } from "./design-mocks.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const GEN = {
  title: "השקה", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: [],
  slides: [
    { title: "פתיחה", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "שעה ביום חוזרת אליכם" }] },
    { title: "הכותרת שגולשת", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "הסבר קצר" }] },
    { title: "סיום", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "נסו היום" }] },
  ],
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const renders = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [] });
    const body = JSON.parse(req.postData() || "{}");
    if (body.action === "generate") return json(200, { deck: GEN, warnings: [], manifest: null });
    if (body.action === "design") {
      // פגם אמיתי בשקופית 2: כותרת גדולה בתיבה נמוכה עם overflow:hidden — המדידה צריכה למצוא גלישה, והשאר נקיות
      const design = mockDesign(body.deck);
      const id = body.deck.slides[1].id;
      design.slides[id].css = `section[data-slide="${id}"] h1{height:60px;overflow:hidden;font-size:140px;line-height:1.2;margin:0}`;
      return json(200, { design, warnings: [] });
    }
    if (body.action === "render") renders.push(body);
    const reply = designReply(body);
    return reply ? json(200, reply) : json(404, { error: "לא נמצא" });
  });

  await page.goto(BASE + "/presentations");
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  const stage = page.locator("[data-stage]");
  await page.locator('[data-stage="measured"]').waitFor();
  const frame = page.locator('iframe[title="תצוגת השקופית"]');

  // ה-iframe: אטום, עם CSP במסמך
  ok(await frame.getAttribute("sandbox") === "allow-scripts", "sandbox=\"allow-scripts\" בלבד — בלי allow-same-origin");
  const srcdoc = await frame.getAttribute("srcdoc");
  ok(/http-equiv="Content-Security-Policy" content="default-src 'none'/.test(srcdoc ?? ""), "במסמך יש CSP שמתחיל ב-default-src 'none'");

  // המדידה מצאה את הגלישה בשקופית 2, ורק שם
  const notes = page.getByLabel("הערות על השקופיות");
  await notes.waitFor();
  const noteTexts = await notes.getByRole("listitem").allInnerTexts();
  ok(noteTexts.length === 1 && /^שקופית 2: .*טקסט גולש/.test(noteTexts[0]), `המדידה מוצאת את הגלישה בשקופית 2 בלבד (${JSON.stringify(noteTexts)})`);

  // הערה מעבירה לשקופית שלה; נקודה מעבירה; המסגרת זזה
  await notes.getByRole("button", { name: /שקופית 2/ }).click();
  ok(await page.getByLabel("כותרת", { exact: true }).inputValue() === "הכותרת שגולשת", "לחיצה על הערה פותחת את השקופית שלה בעורך");
  ok((await frame.getAttribute("style") ?? "").includes("translateY(-1080px)"), "המסגרת מוזזת לשקופית 2");
  await page.getByRole("group", { name: "מעבר בין שקופיות" }).getByRole("button", { name: "שקופית 3" }).click();
  ok(await page.getByLabel("כותרת", { exact: true }).inputValue() === "סיום", "נקודה פותחת את השקופית שלה");
  ok((await frame.getAttribute("style") ?? "").includes("translateY(-2160px)"), "המסגרת מוזזת לשקופית 3");

  // המסגרת ממלאת את הרוחב של התיבה (הקטנה ל-scale)
  const [boxW, frameW] = await page.evaluate(() => {
    const f = document.querySelector('iframe[title="תצוגת השקופית"]');
    return [f.parentElement.getBoundingClientRect().width, f.getBoundingClientRect().width];
  });
  ok(Math.abs(boxW - frameW) < 1.5, `המסגרת ברוחב התיבה (${frameW.toFixed(1)} מול ${boxW.toFixed(1)})`);

  // הודעה מזויפת — מהעמוד עצמו ומ-iframe אחר, עם ה-token הנכון ועם גלישה בשקופית 3 — לא נכנסת
  const token = srcdoc.match(/token: "([0-9a-f]+)"/)?.[1];
  const slide3 = renders.at(-1).deck.slides[2].id;
  const fake = { type: "cm-measure", token, report: { slides: [{ id: slide3, overlaps: [], bleed: [], shown: "סיום", texts: [{ id: "h1#0", tag: "h1", text: "x", box: null, textBox: null, inkBox: null, fontSize: 10, fontWeight: "400", overflow: true, clipped: false, outOfBounds: false, contrast: { status: "unchecked", reason: "x" }, font: { family: "Heebo", loaded: true, faces: 1 } }] }], fonts: [] } };
  await page.evaluate((msg) => {
    // אות השלמה: מאזין של הבדיקה, שנרשם אחרי המאזין של SlideStage (שנרשם ב-mount) — ולכן כל הודעה מגיעה אליו אחרי שהרכיב כבר
    // טיפל בה. שתי ההודעות נספרות כאן, ואז ממתינים שהעדכונים של React ייכנסו לפני הבדיקה
    window.__fakeSeen = 0;
    window.addEventListener("message", (e) => { if (e.data && e.data.fake === true) window.__fakeSeen++; });
    window.postMessage(msg, "*");
    const other = document.createElement("iframe");
    other.setAttribute("sandbox", "allow-scripts");
    other.srcdoc = `<script>parent.postMessage(${JSON.stringify(msg)}, "*")<\/script>`;
    document.body.appendChild(other);
  }, { ...fake, fake: true });
  await page.waitForFunction(() => window.__fakeSeen === 2, null, { timeout: 10_000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await notes.getByRole("listitem").allInnerTexts();
  ok(token && after.length === 1 && !after.some((t) => t.startsWith("שקופית 3")), `הודעה מהעמוד או מ-iframe אחר נדחית (${JSON.stringify(after)})`);

  // עריכה אחרי העיצוב: הקלדה רצופה שולחת הרכבה אחת, והשקופית מסומנת כ"השתנתה אחרי העיצוב"
  await page.getByRole("group", { name: "מעבר בין שקופיות" }).getByRole("button", { name: "שקופית 1" }).click();
  const before = renders.length;
  await page.getByLabel("כותרת", { exact: true }).pressSequentially(" חדשה", { delay: 40 });
  await notes.getByText(/^שקופית 1:/).waitFor();
  // ההערה מגיעה עם המסמך החדש, והמדידה שלו עוד רצה; אחרי שהיא מסתיימת — לא אמורה להיות עוד הרכבה בדרך
  await page.locator('[data-stage="measured"]').waitFor({ timeout: 30_000 });
  ok(renders.length === before + 1, `הקלדה רצופה — הרכבה אחת אחריה, ולא אחת לכל תו (${renders.length - before})`);
  const first = await notes.getByRole("listitem").filter({ hasText: /^שקופית 1:/ }).innerText();
  ok(/^שקופית 1: הטקסט השתנה אחרי העיצוב/.test(first), `שקופית שנערכה אחרי העיצוב מסומנת (${first})`);
  ok(await stage.getAttribute("data-stage") === "measured", "אחרי ההרכבה החדשה המדידה מגיעה שוב");
} finally {
  await browser.close();
}
