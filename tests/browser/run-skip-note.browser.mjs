/*
 * D6 בעמוד הריצה (app/runs/[id], ‏components/runs/RunSteps.tsx), מול API מדומה: שלב שדולג כי המצגת נערכה אחרי הביקורת מציג את
 * ההסבר (skipNote מ-RUN_SKIP_MESSAGES), ושלב שדולג כי הביקורת עברה ממשיך להציג את הטקסט הרגיל. הנתיב עצמו — שמחזיר את skipNote
 * מהשורות במסד — נבדק ב-tests/e2e/runs.e2e.mjs.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/run-skip-note.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const RUN_ID = "66666666-6666-4666-8666-666666666666";
const NOTE = "דולג — המצגת נערכה אחרי הביקורת, ולכן התיקון לא הוחל, כדי לא לדרוס את העריכה שלך";
const PLAIN = "דולג — הביקורת לא ביקשה תיקון";

const step = (key, label, status, extra = {}) => ({
  id: `${key}-0000-4000-8000-000000000000`.slice(0, 36), key, label, status, conditional: key === "fix" || key === "review_2", artifact: null,
  error: null, skipNote: null, costMicros: null, warnings: [], names: null, chosenName: null, review: null, ...extra,
});
const run = (steps) => ({
  id: RUN_ID, projectId: "77777777-7777-4777-8777-777777777777", conversationId: null, template: "launch", templateLabel: "השקה",
  goal: "השקה של בית קפה", status: "succeeded", error: null, estimateMicros: 100000, spentMicros: 50000,
  createdAt: "2026-12-10T10:00:00Z", finishedAt: "2026-12-10T10:05:00Z", steps,
});

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  let current = run([
    step("deck", "מצגת", "succeeded"),
    step("review", "ביקורת", "succeeded", { review: { verdict: "revise", criteria: [], issues: [] } }),
    step("fix", "תיקון", "skipped", { skipNote: NOTE }),
    step("review_2", "ביקורת שנייה", "skipped", { skipNote: NOTE }),
  ]);
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === `/api/runs/${RUN_ID}` && route.request().method() === "GET") return json(200, { run: current });
    return json(404, { error: "not mocked: " + path });
  });

  await page.goto(`${BASE}/runs/${RUN_ID}`);
  const fix = page.getByRole("listitem", { name: "תיקון" });
  await fix.waitFor();
  ok(await fix.getByText(NOTE).isVisible(), "שלב התיקון שדולג כי המצגת נערכה — מציג את ההסבר");
  ok(await fix.getByText(PLAIN).count() === 0, "ולא את הטקסט \"הביקורת לא ביקשה תיקון\"");
  ok(await page.getByRole("listitem", { name: "ביקורת שנייה" }).getByText(NOTE).isVisible(), "גם הביקורת השנייה שדולגה איתו מציגה את ההסבר");

  // דילוג רגיל (הביקורת עברה, בלי skipNote) — הטקסט הרגיל נשאר
  current = run([
    step("deck", "מצגת", "succeeded"),
    step("review", "ביקורת", "succeeded", { review: { verdict: "pass", criteria: [], issues: [] } }),
    step("fix", "תיקון", "skipped"),
    step("review_2", "ביקורת שנייה", "skipped"),
  ]);
  await page.reload();
  await page.getByRole("listitem", { name: "תיקון" }).waitFor();
  ok(await page.getByText(PLAIN).count() === 2 && await page.getByText(NOTE).count() === 0, "דילוג כי הביקורת עברה — הטקסט הרגיל, בלי ההסבר של D6");
  ok(errors.length === 0, `בלי שגיאות בדף (${errors.join(" | ")})`);
} finally {
  await browser.close();
}
