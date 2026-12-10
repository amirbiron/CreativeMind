/*
 * D1 בדפדפן: מזהה יציב לכל שקופית ולכל סצנה בעורכים (/presentations, ‏/storyboards), מול API מדומה ב-Playwright. מה שנבדק הוא מה
 * שנשלח בשמירה — המזהה נשאר עם התוכן שלו אחרי עריכה, מחיקה והזזה, שקופית או סצנה חדשה מקבלת מזהה בדפדפן, ומצגת ישנה (מלפני
 * D1, בלי מזהים) מקבלת מזהים כשהיא נפתחת.
 *
 * D3: ה-manifest שהיצירה מחזירה נשלח בשמירה הראשונה אחריה בלבד — לא בשמירה הבאה, ולא אחרי שנפתח תוצר שמור או חדש — ותמונת סצנה
 * מחוברת לסצנה לפי המזהה ונשלחת עם מזהה הסיפור (null כשהסיפור עוד לא נשמר).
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

// D3: סיפור שמור עם מזהי סצנות, ושתי תמונות בגלריה — אחת עם scene_id (התיאור שבה כבר לא זהה לסצנה), ואחת ישנה בלי scene_id
const STORY_ID = "22222222-2222-4222-8222-222222222222";
const S1 = "33333333-0000-4000-8000-000000000001", S2 = "33333333-0000-4000-8000-000000000002";
const SAVED_STORY = { id: STORY_ID, title: "סיפור שמור", characters: "", project_id: null, scenes: [
  { id: S1, title: "חוף", description: "", dialogue: "", visual: "חוף בשקיעה" },
  { id: S2, title: "יער", description: "", dialogue: "", visual: "יער בגשם" },
] };
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const ASSETS = [
  { id: "a1", url: PIXEL, metadata: { prompt: "חוף בשקיעה, גרסה קודמת", scene_id: S1 } },
  { id: "a2", url: PIXEL, metadata: { prompt: "יער בגשם" } },
];

// D3: ה-manifest שהיצירה המדומה מחזירה — הדפדפן לא קורא אותו, רק מחזיק ושולח בשמירה; לכן מספיק שהוא יחזור כמו שהוא
const MANIFEST_P = { v: 1, entries: [{ kind: "brief", id: "44444444-4444-4444-8444-444444444444", revision: 3, contentHash: "a".repeat(64), parts: ["goal"] }] };
const MANIFEST_S = { v: 1, entries: [{ kind: "brief", id: "44444444-4444-4444-8444-444444444444", revision: 5, contentHash: "c".repeat(64), parts: ["tone"] }] };
const GEN_DECK = { title: "מצגת שנוצרה", slides: [{ title: "נוצרה א", bullets: ["נקודה"], notes: "" }, { title: "נוצרה ב", bullets: ["נקודה"], notes: "" }] };
const GEN_SCENE = "55555555-0000-4000-8000-000000000001";
const GEN_STORY = { title: "סיפור שנוצר", characters: "", scenes: [{ id: GEN_SCENE, title: "נוצרה", description: "", dialogue: "", visual: "מגדלור בערפל" }] };

// מצגת שנשמרה לפני D1 — בלי מזהי שקופיות
const LEGACY = { id: "11111111-1111-4111-8111-111111111111", title: "מצגת ישנה", theme: "light", project_id: null, slides: [{ title: "ישנה א", bullets: [], notes: "" }, { title: "ישנה ב", bullets: [], notes: "" }] };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const saves = { presentations: [], storyboards: [], images: [] };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/images" && req.method() === "GET") return json(200, { images: ASSETS });
    if (path === "/api/images") { saves.images.push(JSON.parse(req.postData() || "{}")); return json(200, { ok: true, warnings: [] }); }
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [LEGACY] });
    if (path === "/api/storyboards" && req.method() === "GET") return json(200, { stories: [SAVED_STORY] });
    if (path === "/api/presentations" || path === "/api/storyboards") {
      const body = JSON.parse(req.postData() || "{}");
      if (body.action === "generate") return json(200, path === "/api/presentations" ? { deck: GEN_DECK, warnings: [], manifest: MANIFEST_P } : { story: GEN_STORY, warnings: [], manifest: MANIFEST_S });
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

  // ---------- D3: ה-manifest של מצגת — בשמירה הראשונה אחרי היצירה בלבד ----------
  // מחכים לבקשה עצמה (ולא רק להודעה), כדי שהגוף שנבדק יהיה של השמירה הזו בוודאות
  const postOf = (path, action) => (r) => r.method() === "POST" && new URL(r.url()).pathname === path && JSON.parse(r.postData() || "{}").action === action;
  const saveBody = async (path, doneText) => {
    const [req] = await Promise.all([page.waitForRequest(postOf(path, "save")), page.getByRole("button", { name: "שמירה" }).click()]);
    await page.getByText(doneText).waitFor();
    return JSON.parse(req.postData() || "{}");
  };
  const generateDeck = async () => {
    await page.getByLabel("נושא המצגת").fill("השקה של בית קפה");
    await Promise.all([page.waitForResponse((r) => postOf("/api/presentations", "generate")(r.request())), page.getByRole("button", { name: "יצירה באמצעות AI" }).click()]);
    await page.getByRole("button", { name: /נוצרה ב/ }).waitFor();
  };
  await generateDeck();
  const afterGen = await saveBody("/api/presentations", "המצגת נשמרה");
  ok(JSON.stringify(afterGen.manifest) === JSON.stringify(MANIFEST_P), "D3 מצגת: השמירה הראשונה אחרי היצירה שולחת את ה-manifest שהיצירה החזירה");
  const again = await saveBody("/api/presentations", "המצגת נשמרה");
  ok(!("manifest" in again), "D3 מצגת: שמירה נוספת — בלי manifest (כך שהעדכון לא נוגע במה שנרשם)");
  await generateDeck();
  await page.getByLabel("מצגות שמורות").selectOption(LEGACY.id);
  await page.getByRole("button", { name: /ישנה ב/ }).waitFor();
  ok(!("manifest" in await saveBody("/api/presentations", "המצגת נשמרה")), "D3 מצגת: יצירה ואז פתיחה של מצגת שמורה — השמירה בלי ה-manifest של היצירה");
  await generateDeck();
  await page.getByRole("button", { name: "מצגת חדשה" }).click();
  ok(!("manifest" in await saveBody("/api/presentations", "המצגת נשמרה")), "D3 מצגת: יצירה ואז מצגת חדשה — השמירה בלי ה-manifest של היצירה");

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

  // ---------- D3: תמונה מחוברת לסצנה לפי המזהה, גם אחרי עריכה של התיאור החזותי ----------
  await page.getByLabel("סיפורים שמורים").selectOption(STORY_ID);
  const cards = page.locator("article");
  await cards.nth(1).locator("img").waitFor();
  ok(await cards.nth(0).locator("img").count() === 1, "D3: התמונה עם scene_id מוצגת בסצנה שלה — גם כשהתיאור שבתמונה כבר לא זהה");
  ok(await cards.nth(1).locator("img").count() === 1, "D3: תמונה ישנה בלי scene_id מוצגת לפי התיאור, כמו לפני");
  const visual0 = page.locator('label:has(> span.mk-label:text-is("הנחיה חזותית")) textarea').first();
  await visual0.fill("חוף בשקיעה, עם סירה");
  ok(await cards.nth(0).locator("img").count() === 1, "D3: אחרי עריכה של התיאור החזותי — התמונה נשארת מחוברת לסצנה");
  await cards.nth(0).getByRole("button", { name: "יצירת תמונת סצנה" }).click();
  await page.getByText("התמונה נשמרה בגלריה.").waitFor();
  const sent = saves.images.at(-1);
  ok(sent?.prompt === "חוף בשקיעה, עם סירה" && sent?.source?.storyboardId === STORY_ID && sent?.source?.sceneId === S1, `D3: תמונת סצנה נשלחת עם מזהה הסיפור והסצנה (${JSON.stringify(sent?.source)})`);

  // ---------- D3: ה-manifest של לוח סיפור, ותמונת סצנה מסיפור שעוד לא נשמר ----------
  const generateStory = async () => {
    await page.getByLabel("רעיון").fill("סרט קצר על מגדלור");
    await Promise.all([page.waitForResponse((r) => postOf("/api/storyboards", "generate")(r.request())), page.getByRole("button", { name: "יצירת לוח סיפור" }).click()]);
    await page.locator('label:has(> span.mk-label:text-is("הנחיה חזותית")) textarea').first().and(page.locator("textarea", { hasText: "מגדלור בערפל" })).waitFor();
  };
  await generateStory();
  await cards.nth(0).getByRole("button", { name: "יצירת תמונת סצנה" }).click();
  await page.getByText("התמונה נשמרה בגלריה.").waitFor();
  const unsaved = saves.images.at(-1)?.source;
  ok(unsaved?.storyboardId === null && unsaved?.sceneId === GEN_SCENE, `D3: תמונת סצנה מסיפור שעוד לא נשמר — מזהה הסצנה, ומזהה הסיפור null (${JSON.stringify(unsaved)})`);
  const storyGen = await saveBody("/api/storyboards", "הסיפור נשמר");
  ok(JSON.stringify(storyGen.manifest) === JSON.stringify(MANIFEST_S), "D3 לוח סיפור: השמירה הראשונה אחרי היצירה שולחת את ה-manifest שהיצירה החזירה");
  ok(!("manifest" in await saveBody("/api/storyboards", "הסיפור נשמר")), "D3 לוח סיפור: שמירה נוספת — בלי manifest");
  await generateStory();
  await page.getByLabel("סיפורים שמורים").selectOption(STORY_ID);
  await cards.nth(1).locator("img").waitFor();
  ok(!("manifest" in await saveBody("/api/storyboards", "הסיפור נשמר")), "D3 לוח סיפור: יצירה ואז פתיחה של סיפור שמור — השמירה בלי ה-manifest של היצירה");
} finally {
  await browser.close();
}
