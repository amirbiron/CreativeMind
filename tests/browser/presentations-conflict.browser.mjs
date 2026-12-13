/*
 * מדידה בדפדפן של ההתנגשות בעורך המצגות (/presentations; Presentation Studio V2, שלב 1), עם API מדומה ב-Playwright שמחזיק "מסד"
 * קטן: מצגת אחת ומונה שמירות, ומחזיר 409 כמו הנתיב (app/api/presentations) כשהמונה שנשלח ישן. נבדק מה שהדפדפן שולח ומה שמוצג:
 * - מצגת שנפתחה נשמרת עם המונה שלה (baseRevision), ומצגת חדשה בלי מונה;
 * - אחרי שמירה העורך מאמץ את המונה החדש, כך שהשמירה הבאה עוברת;
 * - 409 מציג את ההתנגשות עם שתי האפשרויות, ולא את "המצגת נשמרה";
 * - "שמירת העותק שלי בכל זאת" שולחת את המונה מה-409, והשמירה עוברת;
 * - "טעינת הגרסה השמורה" מחליפה את מה שבעורך במה שבמסד, עם המונה העדכני.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/presentations-conflict.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { readFileSync } from "node:fs";
import { designReply } from "./design-mocks.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const P = "aaaaaaaa-0000-4000-8000-0000000000aa";
const S1 = "bbbbbbbb-0000-4000-8000-0000000000b1";
// ה"מסד" של ה-API המדומה: מה ששמור עכשיו, כולל המונה
// המצגת במבנה DeckOutline v2 (העמודות title, ‏slides ו-outline), מהדוגמה המשותפת (tests/fixtures/deck-outline.json)
const SAMPLE = JSON.parse(readFileSync(new URL("../fixtures/deck-outline.json", import.meta.url), "utf8"));
const OUTLINE = { governing_thought: SAMPLE.governing_thought, arc: SAMPLE.arc, live: SAMPLE.live, assumptions: SAMPLE.assumptions };
const db = { id: P, title: "מצגת", slides: [{ ...SAMPLE.slides[0], id: S1, title: "שקופית" }], outline: OUTLINE, project_id: null, revision: 3 };
// שמירה "ממקום אחר" (לשונית שנייה): משנה את מה ששמור ומקדמת את המונה, בלי שהעורך יודע
const saveElsewhere = (title) => { db.title = title; db.revision += 1; };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const saves = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [structuredClone(db)] });
    if (path === "/api/presentations") {
      const body = JSON.parse(req.postData() || "{}");
      // יצירה: מצגת חדשה מהדוגמה המשותפת (לא שמירה, ולכן לא נרשמת ב-saves)
      if (body.action === "generate") return json(200, { deck: { ...SAMPLE, title: "מצגת חדשה מהיצירה" }, warnings: [], manifest: null });
      if (designReply(body)) return json(200, designReply(body));
      saves.push(body);
      if (!body.id) return json(200, { presentation: { id: "cccccccc-0000-4000-8000-0000000000cc", revision: 1 } });
      // כמו הנתיב: עדכון רק מהמונה העדכני, אחרת 409 עם המונה העדכני
      if (body.baseRevision !== db.revision) return json(409, { error: "המצגת נשמרה במקום אחר.", code: "conflict", revision: db.revision });
      Object.assign(db, { title: body.deck.title, slides: body.deck.slides, revision: db.revision + 1 });
      return json(200, { presentation: { id: P, revision: db.revision } });
    }
    return json(404, { error: "לא נמצא" });
  });

  await page.goto(BASE + "/presentations?id=" + P);
  const name = page.getByLabel("שם המצגת");
  await page.waitForFunction(() => document.querySelector('[aria-label="שם המצגת"]')?.value === "מצגת");
  const saveButton = page.getByRole("button", { name: "שמירה", exact: true });
  const banner = page.getByRole("alert").filter({ hasText: "המצגת נשמרה במקום אחר" });
  const lastSave = () => saves.at(-1);
  // לחיצה על כפתור ששומר, ואז המתנה לבקשה עצמה ולתוצאה שלה במסך. ההמתנה לבקשה קודם: הודעת "המצגת נשמרה" מהשמירה הקודמת עוד
  // מוצגת עד שהלחיצה מנקה אותה, ובלי זה ההמתנה להודעה הייתה נגמרת מיד, על ההודעה הישנה
  async function saveVia(button, expect) {
    const n = saves.length;
    await button.click();
    for (let i = 0; i < 200 && saves.length <= n; i++) await new Promise((r) => setTimeout(r, 25));
    if (saves.length <= n) throw new Error("השמירה לא נשלחה");
    try {
      if (expect === "saved") await page.getByText("המצגת נשמרה", { exact: true }).waitFor({ timeout: 10000 });
      else await banner.waitFor({ timeout: 10000 });
    } catch {
      const shown = (await banner.count()) > 0 ? "ההתנגשות מוצגת" : "ההתנגשות לא מוצגת";
      ok(false, `expected ${expect === "saved" ? "a save" : "a conflict"} after the click (save #${saves.length}, baseRevision ${lastSave()?.baseRevision}; ${shown})`);
      throw new Error("עצירה: התוצאה במסך לא הגיעה");
    }
  }

  // 1. שמירה רגילה: המונה של המצגת שנפתחה נשלח, והעורך מאמץ את המונה החדש
  await name.fill("מצגת אחרי עריכה");
  await saveVia(saveButton, "saved");
  ok(lastSave()?.baseRevision === 3 && db.revision === 4, `an opened presentation is saved with its revision (${lastSave()?.baseRevision}), and the save goes through (${db.revision})`);
  await saveVia(saveButton, "saved");
  ok(lastSave()?.baseRevision === 4 && db.revision === 5, `after a save the editor adopts the new revision, so the next save goes through (${lastSave()?.baseRevision})`);

  // 2. שמירה ממקום אחר, ואז שמירה כאן: 409 — ההתנגשות מוצגת עם שתי האפשרויות, ולא "המצגת נשמרה"
  saveElsewhere("מהלשונית השנייה");
  await name.fill("העותק שלי");
  await saveVia(saveButton, "conflict");
  ok(lastSave()?.baseRevision === 5 && db.title === "מהלשונית השנייה", `a save from an old revision is refused, and the saved presentation is not overwritten (${db.title})`);
  ok(await page.getByText("המצגת נשמרה", { exact: true }).count() === 0, "after a conflict the editor does not say the presentation was saved");
  ok(await banner.getByRole("button", { name: "טעינת הגרסה השמורה" }).isVisible() && await banner.getByRole("button", { name: "שמירת העותק שלי בכל זאת" }).isVisible(),
    "the conflict shows both choices: load the saved version, or save my copy anyway");

  // 3. "שמירת העותק שלי בכל זאת": נשלח המונה מה-409, השמירה עוברת, וההתנגשות נעלמת
  await saveVia(banner.getByRole("button", { name: "שמירת העותק שלי בכל זאת" }), "saved");
  ok(lastSave()?.baseRevision === 6 && db.title === "העותק שלי" && db.revision === 7 && await banner.count() === 0,
    `"save my copy anyway" sends the revision from the 409 (${lastSave()?.baseRevision}), my copy is saved, and the conflict is gone`);

  // 4. שוב שמירה ממקום אחר, ואז "טעינת הגרסה השמורה": מה שבעורך מוחלף במה שבמסד, והשמירה הבאה יוצאת מהמונה העדכני
  saveElsewhere("עוד שינוי מהלשונית השנייה");
  await name.fill("שינוי שיימחק");
  await saveVia(saveButton, "conflict");
  await banner.getByRole("button", { name: "טעינת הגרסה השמורה" }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="שם המצגת"]')?.value === "עוד שינוי מהלשונית השנייה");
  ok(await banner.count() === 0 && db.title === "עוד שינוי מהלשונית השנייה", "\"load the saved version\" puts the saved presentation in the editor, and the conflict is gone");
  const before = saves.length;
  await saveVia(saveButton, "saved");
  ok(saves.length === before + 1 && lastSave()?.baseRevision === 8 && db.revision === 9, `after loading, the next save starts from the current revision (${lastSave()?.baseRevision})`);

  // 5. מצגת שנוצרה עכשיו (Presentation Studio V2: מצגת חדשה נוצרת ביצירה): נשמרת בלי מונה, כלומר נוצרת במסד
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="שם המצגת"]')?.value === "מצגת חדשה מהיצירה");
  await saveVia(saveButton, "saved");
  ok(!("baseRevision" in lastSave()) && !lastSave()?.id, "a new presentation is saved without a revision (it is created)");
} finally {
  await browser.close();
}
