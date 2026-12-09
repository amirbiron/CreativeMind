/*
 * בדיקה בדפדפן אמיתי (Playwright + Chromium) של מה ששלב 4 הוסיף לממשק, מול הנתיבים האמיתיים: שרת Next (build ו-next
 * start) עם השרת המדומה של Supabase ו-OpenAI (tests/e2e/fake-backend.mjs). בלי מוקים של ה-API בדפדפן — מלבד פתיחת
 * שיחה חדשה בעמוד הבית, שהשרת המדומה לא שומר — כדי לראות מה המשתמש רואה כשהתשובה באמת מגיעה בזרם.
 *
 * - התשובה מופיעה בחלקים: "העוזר חושב...", ואז הטקסט גדל על המסך לפני שהתשובה הסתיימה (OpenAI המדומה מחכה
 *   STREAM_GAP_MS בין החתיכות). בדיקה בשרת לא יכולה לראות את זה — רק הדפדפן מרנדר.
 * - בריף הפרויקט: הסיכום, הפתיחה, השמירה, ושמירה מלשונית ישנה (409) — הטיוטה נשארת והדף מציע לטעון מחדש.
 * - צורת הפנייה בהגדרות: מה שנטען מהפרופיל מסומן, ומה שנבחר נשלח בשמירה.
 *
 * הרצה: אותו build ואותו שרת כמו tests/e2e/ai-routes.e2e.mjs (ראו שם), ואז:
 *     node tests/e2e/copilot-ui.e2e.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { CONVERSATION_ID, FAST_STREAM, FAST_STREAM_GAP_MS, FAST_STREAM_PARTS, PROJECT_ID, USER_ID, startFakeBackend } from "./fake-backend.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

// אותה עוגיית סשן כמו ב-ai-routes.e2e.mjs
const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })), "e2e"].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };

const fake = await startFakeBackend(FAKE_PORT);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  const host = new URL(BASE).hostname;
  await context.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: host, path: "/" }]);

  // --- עמוד הבית: התשובה בזרם ---
  const page = await context.newPage();
  await page.route("**/api/conversations", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: CONVERSATION_ID, title: "שיחה חדשה" } }) })
    : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [] }) }));
  await page.goto(BASE + "/");
  await page.getByLabel("תיאור הרעיון").fill("שלום");
  await page.getByLabel("פרופיל עבודה").selectOption("deep");
  await page.getByRole("button", { name: /מתחילים ליצור/ }).click();
  await page.getByText("העוזר חושב...").waitFor();
  ok(true, "לפני הטקסט הראשון מוצג 'העוזר חושב...'");

  // דוגמים את הבועה של התשובה שבדרך עד שהתשובה נשמרת: הטקסט צריך לגדול בכמה שלבים
  const seen = [];
  const started = Date.now();
  while (Date.now() - started < 5000) {
    const partial = await page.locator('[aria-busy="true"] article').allTextContents();
    if (partial.length) seen.push(partial[0]);
    if (await page.getByText("תשובה מהמודל המדומה").count() && !(await page.locator('[aria-busy="true"]').count())) break;
    await page.waitForTimeout(25);
  }
  const distinct = [...new Set(seen)];
  ok(distinct.length >= 2, `הטקסט גדל על המסך בזמן הזרם (${distinct.length} מצבים שונים: ${distinct.map((t) => JSON.stringify(t.replace(/^העוזר/, ""))).join(" ← ")})`);
  ok(distinct.every((t, i) => i === 0 || t.length > distinct[i - 1].length), "כל מצב ארוך מהקודם — הטקסט מצטבר");
  await page.getByText("תשובה מהמודל המדומה").waitFor();
  ok(await page.locator('[aria-busy="true"]').count() === 0, "אחרי completed הבועה הזמנית התחלפה בהודעה שנשמרה");
  // משלב 6 העוזרים ב-Responses API: ההוראות בהודעת developer הראשונה, וההקשר אחריה
  const sent = fake.log.filter((c) => c.path === "/v1/responses").at(-1)?.body;
  const developer = sent?.input?.[0]?.role === "developer" ? String(sent.input[0].content) : "";
  ok(sent?.stream === true && /<behavior>/.test(developer) && /Explore the problem before solving/.test(developer),
    "הבקשה יצאה בזרם, עם הוראת הפרופיל שנבחר (עבודה עמוקה)");
  ok(/grammatical_gender/.test(sent?.input?.[1]?.content ?? ""), "הודעת ההקשר נשלחה אחרי ההוראות");
  await page.close();

  // --- זרם מהיר, כמו של מודל אמיתי: חתיכה כל FAST_STREAM_GAP_MS — פחות מההשהיה של הרינדור. הטקסט עדיין צריך לגדול ---
  const fastPage = await context.newPage();
  await fastPage.route("**/api/conversations", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: CONVERSATION_ID, title: "שיחה חדשה" } }) })
    : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [] }) }));
  await fastPage.goto(BASE + "/");
  // טבעת המיקוד של בורר הפרופיל, כשמגיעים אליו במקלדת (outline-none היה מבטל אותה)
  // מתחילת העמוד, במקלדת בלבד, עד שמגיעים לבורר (הוא לפני תיבת הטקסט בסדר המעבר)
  await fastPage.locator("body").click({ position: { x: 5, y: 5 } });
  let ring = null;
  for (let i = 0; i < 40 && !ring; i++) {
    await fastPage.keyboard.press("Tab");
    ring = await fastPage.evaluate(() => {
      const el = document.activeElement;
      return el?.tagName === "SELECT" ? { style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth } : null;
    });
  }
  ok(ring?.style === "solid" && ring.width === "2px", `בורר הפרופיל: טבעת מיקוד נראית כשמגיעים אליו במקלדת (${JSON.stringify(ring)})`);

  await fastPage.getByLabel("תיאור הרעיון").fill(FAST_STREAM);
  await fastPage.getByRole("button", { name: /מתחילים ליצור/ }).click();
  const fastSeen = [];
  const fastStarted = Date.now();
  while (Date.now() - fastStarted < 8000) {
    const partial = await fastPage.locator('[aria-busy="true"] article').allTextContents();
    if (partial.length) fastSeen.push(partial[0]);
    if (fastSeen.length && !(await fastPage.locator('[aria-busy="true"]').count())) break;
    await fastPage.waitForTimeout(20);
  }
  const fastDistinct = [...new Set(fastSeen)];
  ok(fastDistinct.length >= 3, `זרם מהיר (חתיכה כל ${FAST_STREAM_GAP_MS}ms): הטקסט גדל על המסך בזמן הזרם, ולא נשאר בחתיכה הראשונה (${fastDistinct.length} מצבים)`);
  await fastPage.getByText(FAST_STREAM_PARTS.at(-1).trim()).waitFor();
  await fastPage.close();

  // --- בריף הפרויקט ---
  const a = await context.newPage();
  await a.goto(BASE + `/projects/${PROJECT_ID}`);
  await a.getByText("3 מתוך 6 שדות מולאו").waitFor();
  ok(true, "הסיכום מראה כמה שדות מולאו (3 מתוך 6)");
  const b = await context.newPage();
  await b.goto(BASE + `/projects/${PROJECT_ID}`);
  await b.getByText("3 מתוך 6 שדות מולאו").waitFor();

  await a.getByRole("button", { name: "עריכת הבריף" }).click();
  await a.getByLabel("קהל").fill("תושבי השכונה");
  // השמירה מתעכבת, וכותבים בשדה אחר בזמן שהיא בדרך: מה שנכתב בינתיים לא נמחק כשהתשובה חוזרת
  await a.route("**/api/projects/*/brief", async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  });
  await a.getByRole("button", { name: /שמירת הבריף/ }).click();
  await a.getByLabel("מסר מרכזי").fill("נכתב בזמן השמירה");
  await a.getByText("הבריף נשמר").waitFor();
  const save = fake.log.filter((c) => c.path === "/rest/v1/rpc/save_project_brief").at(-1)?.body;
  ok(save?.p_audience === "תושבי השכונה", "השמירה שלחה את השדה שנערך");
  ok(await a.getByLabel("מסר מרכזי").inputValue() === "נכתב בזמן השמירה" && await a.getByRole("button", { name: /שמירת הבריף/ }).isEnabled(),
    "עריכה בזמן השמירה נשארת בטופס, ואפשר לשמור אותה");

  // לשונית שנטענה לפני השמירה: השרת מסרב, הטיוטה נשארת, ומוצעת טעינה מחדש
  await b.getByRole("button", { name: "עריכת הבריף" }).click();
  // התקרה נספרת בתווים, כמו בשרת: 999 אותיות ואמוג'י הם 1,000 — מותר (maxLength היה סופר את האמוג'י כשניים וחוסם)
  await b.getByLabel("מטרה").fill("א".repeat(1001));
  ok(await b.getByText("ארוך מדי: 1,001 תווים").isVisible() && !(await b.getByRole("button", { name: /שמירת הבריף/ }).isEnabled()),
    "מעל 1,000 תווים: הודעה ליד השדה, והשמירה מושבתת");
  await b.getByLabel("מטרה").fill("א".repeat(999) + "😀");
  ok(await b.getByText(/ארוך מדי/).count() === 0 && (await b.getByLabel("מטרה").inputValue()).endsWith("😀"), "999 אותיות ואמוג'י: בלי הודעה, והאמוג'י לא נחתך");
  await b.getByLabel("טון").fill("רשמי");
  await b.getByRole("button", { name: /שמירת הבריף/ }).click();
  await b.getByText("הבריף השתנה בלשונית אחרת").waitFor();
  ok(await b.getByLabel("טון").inputValue() === "רשמי", "אחרי הסירוב הטיוטה עדיין בטופס");
  ok(await b.getByRole("button", { name: /טעינת הגרסה העדכנית/ }).count() === 1, "מוצע לטעון את הגרסה העדכנית");
  await b.getByRole("button", { name: /טעינת הגרסה העדכנית/ }).click();
  await b.getByText("נטענה הגרסה העדכנית").waitFor();
  ok(await b.getByLabel("קהל").inputValue() === "תושבי השכונה", "הטעינה מחדש מביאה את מה שנשמר בלשונית האחרת");
  await a.close();
  await b.close();

  // --- צורת הפנייה בהגדרות ---
  const s = await context.newPage();
  await s.goto(BASE + "/settings");
  await s.getByRole("button", { name: "נקבה" }).waitFor();
  ok(await s.getByRole("button", { name: "נקבה" }).getAttribute("aria-pressed") === "true", "צורת הפנייה מהפרופיל (נקבה) מסומנת");
  await s.getByRole("button", { name: "זכר" }).click();
  await s.getByRole("button", { name: /שמירה/ }).click();
  await s.getByText("נשמר").waitFor();
  const upsert = fake.log.filter((c) => c.path === "/rest/v1/profiles" && c.method === "POST").at(-1)?.body;
  const row = Array.isArray(upsert) ? upsert[0] : upsert;
  ok(row?.address_form === "male", "הבחירה נשלחה בשמירה (male)");
  await s.close();
} finally {
  await browser.close();
  fake.close();
}
