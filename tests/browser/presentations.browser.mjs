/*
 * מדידה בדפדפן של עורך המצגות (/presentations), עם API מדומה ב-Playwright: תקרת הנקודות בשקופית (5) בעורך —
 * הדבקה של 7 שורות משאירה 5, התווית אומרת 5, ומה שנשלח בשמירה הוא מה שמוצג.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/presentations.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const saves = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [] });
    if (path === "/api/presentations") {
      const body = JSON.parse(req.postData() || "{}");
      saves.push(body);
      return json(200, { presentation: { id: "p1", ...body.deck, theme: body.theme, project_id: null } });
    }
    return json(404, { error: "לא נמצא" });
  });
  await page.goto(BASE + "/presentations");
  const box = page.getByLabel("נקודות");
  await box.waitFor();

  const label = await page.locator("label", { has: box }).locator(".mk-label").textContent();
  ok(label === "נקודות (נקודה בכל שורה, עד 5)", `התווית אומרת 5 (${label})`);

  // הדבקה אמיתית מהלוח: אירוע paste עם 7 שורות
  const seven = Array.from({ length: 7 }, (_, i) => `נקודה ${i + 1}`).join("\n");
  await box.focus();
  await page.evaluate((text) => document.execCommand("insertText", false, text), seven);
  const value = await box.inputValue();
  ok(value.split("\n").length === 5 && value.endsWith("נקודה 5"), `הדבקה של 7 שורות משאירה 5 (${JSON.stringify(value)})`);
  const preview = await page.locator(".aspect-video li").allTextContents();
  ok(preview.length === 5, `התצוגה המקדימה מציגה 5 נקודות (${preview.length})`);

  await page.getByRole("button", { name: /שמירה/ }).click();
  await page.getByText("המצגת נשמרה").waitFor();
  ok(saves.at(-1)?.deck?.slides?.[0]?.bullets?.length === 5, "השמירה שולחת את אותן 5 נקודות");
  await page.close();
} finally {
  await browser.close();
}
