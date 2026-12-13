/*
 * מדידה בדפדפן: עמודי המצגות ולוחות הסיפור שולחים את הפרויקט שנבחר בבורר גם ביצירה, ולא רק בשמירה — דרך הבורר
 * האמיתי בעמוד, עם API מדומה ב-Playwright. מה השרת עושה עם הפרויקט נבדק ב-tests/e2e/ai-routes.e2e.mjs.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/studio-project.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { readFileSync } from "node:fs";
import { designReply } from "./design-mocks.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

// מצגת במבנה DeckOutline v2, מהדוגמה המשותפת (tests/fixtures/deck-outline.json)
const SAMPLE = JSON.parse(readFileSync(new URL("../fixtures/deck-outline.json", import.meta.url), "utf8"));
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const STUDIOS = [
  {
    label: "מצגות", path: "/presentations", api: "/api/presentations", list: { presentations: [] },
    fill: async (page) => { await page.getByLabel("נושא המצגת").fill("ים"); },
    button: /יצירה באמצעות AI/,
    reply: { deck: { ...SAMPLE, title: "מצגת", slides: [{ ...SAMPLE.slides[0], title: "א" }] } },
  },
  {
    label: "לוחות סיפור", path: "/storyboards", api: "/api/storyboards", list: { stories: [] },
    fill: async (page) => { await page.getByLabel("רעיון").fill("ים"); },
    button: /יצירת לוח סיפור/,
    reply: { story: { title: "סיפור", characters: "", scenes: [{ title: "ס", description: "", dialogue: "", visual: "" }] } },
  },
];

const browser = await chromium.launch();
try {
  for (const studio of STUDIOS) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
    const generated = [];
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (path === "/api/projects") return json(200, { projects: [{ id: PROJECT_ID, title: "בית קפה בחיפה", status: "active" }] });
      if (path === "/api/images") return json(200, { images: [] });
      if (path === studio.api && req.method() === "GET") return json(200, studio.list);
      if (path === studio.api) {
        const body = JSON.parse(req.postData() || "{}");
        if (body.action === "generate") generated.push(body);
        if (path === "/api/presentations" && designReply(body)) return json(200, designReply(body));
        return json(200, studio.reply);
      }
      return json(404, { error: "לא נמצא" });
    });
    await page.goto(BASE + studio.path);
    await page.getByRole("option", { name: "בית קפה בחיפה" }).waitFor({ state: "attached" });

    // ממתינים לתשובה של בקשת היצירה עצמה, ולא למצב של הכפתור — הוא יכול להיות פנוי עוד לפני שהבקשה יצאה
    const generate = () => Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === studio.api && r.request().method() === "POST"),
      page.getByRole("button", { name: studio.button }).click(),
    ]);
    await studio.fill(page);
    await generate();
    ok(generated.at(-1)?.projectId === "", `${studio.label}: בלי פרויקט נבחר נשלח projectId ריק (${JSON.stringify(generated.at(-1)?.projectId)})`);

    await page.getByLabel("פרויקט").selectOption(PROJECT_ID);
    await generate();
    ok(generated.length === 2 && generated.at(-1)?.projectId === PROJECT_ID, `${studio.label}: הפרויקט שנבחר בבורר נשלח ביצירה`);
    await page.close();
  }
} finally {
  await browser.close();
}
