/*
 * שלב 7 בדפדפן אמיתי (Playwright + Chromium), מול הנתיבים האמיתיים והשרת המדומה (tests/e2e/fake-backend.mjs): מה שהמשתמש רואה
 * מהבקשה בשיחה ועד ריצה שהסתיימה. בלי מוקים של ה-API בדפדפן.
 *
 * - הכרטיס של propose_plan, והכרטיס של run_workflow שמופיע מתחתיו מיד אחרי האישור (בלי טעינה מחדש) — עם התוכנית והערכת העלות.
 * - רשימת הריצות בעמוד הפרויקט מתעדכנת כשריצה נוצרת.
 * - עמוד הריצה מקדם את הריצה לבד, עוצר לבחירת שם (מההצעות או שם אחר), וממשיך לבד עד הסוף; דוח הביקורת והקישורים לתוצרים.
 * - הקישור למצגת פותח אותה בסטודיו המצגות.
 * - רענון באמצע לא מאבד מקום; עצירה מהעמוד; ביקורת שמבקשת תיקון; חסר מידע; עמוד תבניות העבודה.
 *
 * הרצה: אותו build ואותו שרת כמו tests/e2e/ai-routes.e2e.mjs (ראו שם), ואז:
 *     BASE=http://127.0.0.1:3100 node tests/e2e/runs-ui.e2e.mjs
 */
import { createRequire } from "node:module";
import { PROJECT_ID, TOOL_ANSWER, USER_ID, startFakeBackend } from "./fake-backend.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })), "e2e"].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };

const fake = await startFakeBackend(FAKE_PORT);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  await context.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: new URL(BASE).hostname, path: "/" }]);

  // ---------- השיחה בפרויקט ----------
  const proj = await context.newPage();
  await proj.goto(BASE + `/projects/${PROJECT_ID}`);
  await proj.getByText("עדיין אין ריצות. בקשו מהעוזר להכין תוכנית.").waitFor();
  ok(true, "עמוד הפרויקט: רשימת הריצות ריקה, עם הסבר");
  await proj.locator("aside button").nth(1).click();
  const answers = proj.getByText(TOOL_ANSWER);
  const send = async (text) => {
    const before = await answers.count();
    await proj.getByLabel("הודעה").fill(text);
    await proj.getByRole("button", { name: /שליחה/ }).click();
    await answers.nth(before).waitFor();
    await proj.locator('[aria-busy="true"]').waitFor({ state: "detached" });
  };

  await send("בואי נשיק את בית הקפה הצעת-תוכנית");
  const planBtn = proj.getByRole("button", { name: "הכנת התוכנית" });
  ok(await planBtn.isEnabled() && await proj.getByRole("heading", { name: "הכנת תוכנית עבודה" }).isVisible(), "כרטיס propose_plan: 'הכנת התוכנית', בלחיצה אחת");
  await planBtn.click();
  await proj.getByText("התוכנית מוכנה. אפשר לעבור עליה ולאשר אותה בכרטיס שמתחת.").waitFor();
  // הכרטיס הוא region בשם הכותרת שלו (aria-labelledby ב-ProposalCard)
  const runCard = proj.getByRole("region", { name: "הפעלת התוכנית: השקה: שמות, מצגת ותמונות" });
  await runCard.waitFor();
  ok(await runCard.getByText("דורשת אישור מפורש").isVisible() && await runCard.getByText(/^עד \d+% מהתקציב היומי$/).isVisible() && await runCard.getByText(/^שמות ← מצגת ← תמונה ראשונה/).isVisible(),
    "כרטיס run_workflow מופיע מתחת מיד — אישור מפורש, השלבים והערכת העלות");
  await runCard.getByRole("button", { name: "אישור והפעלה" }).click();
  await runCard.getByText("הריצה התחילה.").waitFor();
  const runHref = await runCard.getByRole("link", { name: "לעמוד הריצה" }).getAttribute("href");
  ok(/^\/runs\/[0-9a-f-]{36}$/.test(runHref ?? ""), `אחרי האישור: "הריצה התחילה", עם קישור לעמוד הריצה (${runHref})`);
  await proj.locator(`aside a[href="${runHref}"]`).waitFor();
  ok(await proj.locator(`aside a[href="${runHref}"]`).getByText("השקה: שמות, מצגת ותמונות").isVisible(), "רשימת הריצות בעמוד הפרויקט התעדכנה בלי טעינה מחדש");

  // ---------- עמוד הריצה ----------
  await runCard.getByRole("link", { name: "לעמוד הריצה" }).click();
  const run = proj;
  await run.getByText("איזה שם ממשיך איתנו?").waitFor();
  ok(await run.getByRole("radio").count() === 5 && await run.getByText("מחכה לבחירה שלכם").first().isVisible(), "עמוד הריצה: השמות רצו לבד, והעמוד עוצר לבחירה — ארבע הצעות ו'שם אחר'");
  const choose = run.getByRole("button", { name: "ממשיכים עם השם הזה" });
  ok(await choose.isDisabled(), "בלי בחירה הכפתור מושבת");
  // רענון באמצע העצירה — העמוד חוזר לאותו מקום
  await run.reload();
  await run.getByText("איזה שם ממשיך איתנו?").waitFor();
  ok(true, "רענון בזמן העצירה: העמוד חוזר לבחירה, בלי לאבד את מה שרץ");
  await run.getByRole("textbox", { name: "השם שלכם" }).fill("קפה פינה");
  ok(await run.getByRole("radio", { name: "שם אחר" }).isChecked() && await choose.isEnabled(), "הקלדה בשדה של שם אחר בוחרת את האפשרות");
  await choose.click();
  await run.getByText("הסתיימה", { exact: true }).waitFor({ timeout: 30000 });
  ok(await run.getByText("שם שבחרתם בעצמכם:").isVisible() && await run.getByText("קפה פינה", { exact: true }).isVisible(), "אחרי הבחירה: השם שנבחר מוצג בשלב השמות");
  ok(await run.getByText("המצגת עומדת בקריטריונים.").isVisible() && await run.getByText("דולג — הביקורת לא ביקשה תיקון").count() === 2, "הריצה הסתיימה לבד: הביקורת עברה, וסבב התיקון דולג");
  ok(await run.getByRole("link", { name: "לגלריית התמונות" }).count() === 2 && await run.getByRole("link", { name: "פתיחת המסמך" }).count() === 1, "קישורים לתוצרים: שתי תמונות ומסמך השמות");
  ok(await run.getByRole("button", { name: /עצירה/ }).count() === 0, "ריצה שהסתיימה — בלי כפתור עצירה");
  const deckHref = await run.getByRole("link", { name: "פתיחה בסטודיו המצגות" }).getAttribute("href");
  await run.getByRole("link", { name: "פתיחה בסטודיו המצגות" }).click();
  await run.waitForURL((u) => u.pathname === "/presentations");
  await run.getByRole("option", { name: "מצגת" }).waitFor({ state: "attached" });
  await run.waitForFunction(() => (document.querySelector('[aria-label="מצגות שמורות"]'))?.value !== "");
  ok(await run.getByLabel("שם המצגת").inputValue() === "מצגת" && await run.getByLabel("מצגות שמורות").inputValue() === deckHref?.split("id=")[1],
    "הקישור פותח את המצגת של הריצה בסטודיו המצגות");

  // ---------- ביקורת שמבקשת תיקון ----------
  await run.goto(BASE + `/projects/${PROJECT_ID}`);
  await run.locator("aside button").nth(1).click();
  await send("השקה עם ביקורת תוכנית-מחמירה");
  await run.getByRole("button", { name: "הכנת התוכנית" }).last().click();
  const strictCard = run.getByRole("region", { name: /^הפעלת התוכנית/ }).last();
  await strictCard.waitFor();
  await strictCard.getByRole("button", { name: "אישור והפעלה" }).click();
  await strictCard.getByRole("link", { name: "לעמוד הריצה" }).click();
  await run.getByRole("radio", { name: /פינה/ }).check();
  await run.getByRole("button", { name: "ממשיכים עם השם הזה" }).click();
  await run.getByText("הסתיימה", { exact: true }).waitFor({ timeout: 30000 });
  ok(await run.getByText("הביקורת מצאה דברים לתקן.").isVisible() && await run.getByText("תיקון: להוסיף קריאה לפעולה בסוף").isVisible() && await run.getByText("המצגת עומדת בקריטריונים.").isVisible(),
    "ביקורת מחמירה: הבעיה והתיקון מוצגים, ואחרי סבב התיקון הביקורת השנייה עברה");

  // ---------- עצירה מהעמוד ----------
  await run.goto(BASE + `/projects/${PROJECT_ID}`);
  await run.locator("aside button").nth(1).click();
  await send("עוד השקה הצעת-תוכנית");
  await run.getByRole("button", { name: "הכנת התוכנית" }).last().click();
  const stopCard = run.getByRole("region", { name: /^הפעלת התוכנית/ }).last();
  await stopCard.waitFor();
  await stopCard.getByRole("button", { name: "אישור והפעלה" }).click();
  await stopCard.getByRole("link", { name: "לעמוד הריצה" }).click();
  await run.getByText("איזה שם ממשיך איתנו?").waitFor();
  await run.getByRole("button", { name: /עצירה/ }).click();
  await run.getByText("נעצרה", { exact: true }).waitFor();
  ok(await run.getByText("איזה שם ממשיך איתנו?").count() === 0 && await run.getByText("בוטל").count() >= 5, "עצירה: הבחירה נעלמת, והשלבים שלא רצו מסומנים 'בוטל'");

  // ---------- חסר מידע ----------
  await run.goto(BASE + `/projects/${PROJECT_ID}`);
  await run.locator("aside button").nth(1).click();
  await send("תוכנית בלי קהל תוכנית-חסרה");
  await run.getByRole("button", { name: "הכנת התוכנית" }).last().click();
  await run.getByText("כדי לבנות תוכנית חסרים כמה פרטים:").waitFor();
  ok(await run.getByText("מי הקהל של ההשקה?").isVisible() && await run.getByText("אפשר לענות בשיחה, והעוזר יכין תוכנית חדשה.").isVisible(), "חסר מידע: השאלה בכרטיס, ומה עושים עכשיו");

  // ---------- תבניות העבודה ----------
  await run.goto(BASE + "/workflows");
  await run.getByRole("heading", { name: "תבניות עבודה" }).waitFor();
  ok(await run.getByText("שמות ← אתם בוחרים שם ← מצגת ← תמונה ראשונה ← תמונה שנייה ← ביקורת").isVisible() && await run.getByText("מצגת ← ביקורת", { exact: true }).isVisible(), "עמוד תבניות העבודה: שתי התבניות והשלבים שלהן");
  await run.locator(`a[href="${runHref}"]`).waitFor();
  ok(await run.locator('a[href^="/runs/"]').count() === 3, "עמוד תבניות העבודה: הריצות האחרונות מכל הפרויקטים");
} finally {
  await browser.close();
  fake.close();
}
