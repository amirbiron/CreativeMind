/*
 * D1 בדפדפן: מזהה יציב לכל שקופית ולכל סצנה בעורכים (/presentations, ‏/storyboards), מול API מדומה ב-Playwright. מה שנבדק הוא מה
 * שנשלח בשמירה — המזהה נשאר עם התוכן שלו אחרי עריכה, מחיקה והזזה, שקופית או סצנה חדשה מקבלת מזהה בדפדפן, ומצגת ישנה (מלפני
 * D1, בלי מזהים) מקבלת מזהים כשהיא נפתחת.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/studio-ids.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// מצגת שנשמרה לפני D1 — בלי מזהי שקופיות
const LEGACY = { id: "11111111-1111-4111-8111-111111111111", title: "מצגת ישנה", theme: "light", project_id: null, slides: [{ title: "ישנה א", bullets: [], notes: "" }, { title: "ישנה ב", bullets: [], notes: "" }] };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const saves = { presentations: [], storyboards: [] };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/images") return json(200, { images: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [LEGACY] });
    if (path === "/api/storyboards" && req.method() === "GET") return json(200, { stories: [] });
    if (path === "/api/presentations" || path === "/api/storyboards") {
      const body = JSON.parse(req.postData() || "{}");
      if (path === "/api/presentations") { saves.presentations.push(body); return json(200, { presentation: { id: "p1", ...body.deck, theme: body.theme, project_id: null } }); }
      saves.storyboards.push(body);
      return json(200, { story: { id: "s1", ...body.story, project_id: null } });
    }
    return json(404, { error: "לא נמצא" });
  });

  // ---------- מצגות ----------
  await page.goto(BASE + "/presentations");
  await page.getByLabel("כותרת", { exact: true }).waitFor();
  const save = async () => { await page.getByRole("button", { name: "שמירה" }).click(); await page.getByText("המצגת נשמרה").waitFor(); return saves.presentations.at(-1).deck.slides; };
  const titleBox = page.getByLabel("כותרת", { exact: true });
  await page.getByRole("button", { name: "שקופית", exact: true }).click();
  await titleBox.fill("שנייה");
  await page.getByRole("button", { name: "שקופית", exact: true }).click();
  await titleBox.fill("שלישית");
  const first = await save();
  const ids = first.map((s) => s.id);
  ok(first.length === 3 && ids.every((x) => UUID.test(x)) && new Set(ids).size === 3, `מצגת: לכל שקופית מזהה ייחודי כבר בדפדפן (${ids.map((x) => x?.slice(0, 8)).join(", ")})`);
  ok(first.map((s) => s.title).join(",") === "שקופית ראשונה,שנייה,שלישית", "מצגת: הכותרות במקום");

  // עריכה ומחיקה: מוחקים את השנייה, ועורכים את השלישית אחרי המחיקה — המזהים והתוכן של השאר לא מתערבבים
  await page.getByRole("button", { name: /שנייה/ }).click();
  await page.getByRole("button", { name: "הסרת שקופית" }).click();
  await page.getByRole("button", { name: /שלישית/ }).click();
  await titleBox.fill("שלישית אחרי עריכה");
  const second = await save();
  ok(JSON.stringify(second.map((s) => s.id)) === JSON.stringify([ids[0], ids[2]]), "מצגת: אחרי מחיקה — המזהים של השקופיות שנשארו לא השתנו");
  ok(second.map((s) => s.title).join(",") === "שקופית ראשונה,שלישית אחרי עריכה", "מצגת: העריכה נכנסה לשקופית הנכונה, עם המזהה שלה");

  // מצגת ישנה בלי מזהים — מקבלת מזהים כשהיא נפתחת
  await page.getByLabel("מצגות שמורות").selectOption(LEGACY.id);
  await page.getByRole("button", { name: /ישנה ב/ }).waitFor();
  const legacy = await save();
  ok(legacy.length === 2 && legacy.every((s) => UUID.test(s.id)) && legacy[0].id !== legacy[1].id, "מצגת ישנה בלי מזהים: נפתחת עם מזהים, ונשמרת איתם");

  // ---------- לוחות סיפור ----------
  await page.goto(BASE + "/storyboards");
  // שדה הכותרת של כל סצנה: textarea בתוך התווית שלו, בלי aria-label — ולכן השם הנגיש שלו כולל גם את הערך שבשדה, וחיפוש מדויק לפי
  // השם לא מוצא אותו. מאתרים לפי טקסט התווית
  const titles = page.locator('label:has(> span.mk-label:text-is("כותרת")) textarea');
  await titles.first().waitFor();
  const saveStory = async () => { await page.getByRole("button", { name: "שמירה" }).click(); await page.getByText("הסיפור נשמר").waitFor(); return saves.storyboards.at(-1).story.scenes; };
  await titles.first().fill("סצנה א");
  await page.getByRole("button", { name: "סצנה חדשה" }).click();
  await titles.nth(1).fill("סצנה ב");
  await page.getByRole("button", { name: "סצנה חדשה" }).click();
  await titles.nth(2).fill("סצנה ג");
  const scenes = await saveStory();
  const sceneIds = scenes.map((s) => s.id);
  ok(scenes.length === 3 && sceneIds.every((x) => UUID.test(x)) && new Set(sceneIds).size === 3, "לוח סיפור: לכל סצנה מזהה ייחודי כבר בדפדפן");
  // הזזה: הסצנה הראשונה יורדת למקום השני — המזהה זז איתה
  await page.getByRole("button", { name: "איחור" }).first().click();
  const moved = await saveStory();
  ok(JSON.stringify(moved.map((s) => s.id)) === JSON.stringify([sceneIds[1], sceneIds[0], sceneIds[2]]) && moved.map((s) => s.title).join(",") === "סצנה ב,סצנה א,סצנה ג",
    "לוח סיפור: הזזה מזיזה את הסצנה עם המזהה שלה");
  // מחיקה של האמצעית — המזהים של השאר לא משתנים, והתוכן לא מתערבב
  await page.getByRole("button", { name: "הסרה" }).nth(1).click();
  const removed = await saveStory();
  ok(JSON.stringify(removed.map((s) => s.id)) === JSON.stringify([sceneIds[1], sceneIds[2]]) && removed.map((s) => s.title).join(",") === "סצנה ב,סצנה ג",
    "לוח סיפור: אחרי מחיקה — הסצנות שנשארו שומרות מזהה ותוכן");
  ok(await titles.nth(1).inputValue() === "סצנה ג", "לוח סיפור: שדה הכותרת בכרטיס השני מציג את הסצנה הנכונה");
} finally {
  await browser.close();
}
