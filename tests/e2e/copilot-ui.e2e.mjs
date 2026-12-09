/*
 * בדיקה בדפדפן אמיתי (Playwright + Chromium) של מה ששלב 4 הוסיף לממשק, מול הנתיבים האמיתיים: שרת Next (build ו-next
 * start) עם השרת המדומה של Supabase ו-OpenAI (tests/e2e/fake-backend.mjs). בלי מוקים של ה-API בדפדפן — מלבד פתיחת
 * שיחה חדשה בעמוד הבית, שהשרת המדומה לא שומר — כדי לראות מה המשתמש רואה כשהתשובה באמת מגיעה בזרם.
 *
 * - התשובה מופיעה בחלקים: "העוזר חושב...", ואז הטקסט גדל על המסך לפני שהתשובה הסתיימה (OpenAI המדומה מחכה
 *   STREAM_GAP_MS בין החתיכות). בדיקה בשרת לא יכולה לראות את זה — רק הדפדפן מרנדר.
 * - בריף הפרויקט: הסיכום, הפתיחה, השמירה, ושמירה מלשונית ישנה (409) — הטיוטה נשארת והדף מציע לטעון מחדש.
 * - צורת הפנייה בהגדרות: מה שנטען מהפרופיל מסומן, ומה שנבחר נשלח בשמירה.
 * - כרטיסי ההצעות (שלב 6): מושבתים בזמן שהתשובה נכתבת; אישור, ביטול, מכסת התמונות בכרטיס המפורש, פתיחת סטודיו עם טופס
 *   ממולא (גם אחרי "אחורה" לאותה הצעה), ועדכון בריף בעמוד הפרויקט — שנטען מחדש, לא דורס טיוטה שלא נשמרה, ולא נדרס
 *   בטעינה ישנה שחוזרת אחריו.
 *
 * הרצה: אותו build ואותו שרת כמו tests/e2e/ai-routes.e2e.mjs (ראו שם), ואז:
 *     node tests/e2e/copilot-ui.e2e.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { CONVERSATION_ID, FAST_STREAM, FAST_STREAM_GAP_MS, FAST_STREAM_PARTS, PROJECT_ID, TOOL_ANSWER, USER_ID, startFakeBackend } from "./fake-backend.mjs";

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

  // --- כרטיסי ההצעות (שלב 6) ---
  const home = await context.newPage();
  await home.route("**/api/conversations", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: CONVERSATION_ID, title: "שיחה חדשה" } }) })
    : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [] }) }));
  await home.goto(BASE + "/");
  const sendHome = async (text) => {
    await home.getByLabel("תיאור הרעיון").fill(text);
    await home.getByRole("button", { name: /מתחילים ליצור|שליחה/ }).click();
  };
  // הכרטיס מופיע כבר בזמן שהתשובה נכתבת — אבל מושבת, עד שהתור נשמר
  await sendHome("תכתוב מסמך הצעת-שמירה");
  const saveBtn = home.getByRole("button", { name: "שמירת המסמך" });
  await saveBtn.waitFor();
  ok(await saveBtn.isDisabled() && await home.getByText("אפשר לאשר כשהתשובה תסתיים.").isVisible(), "בזמן הזרם: הכרטיס מוצג, והאישור מושבת עם הסבר");
  await home.getByText(TOOL_ANSWER).waitFor();
  await home.locator('[aria-busy="true"]').waitFor({ state: "detached" });
  ok(await saveBtn.isEnabled(), "אחרי שהתור נשמר: הכרטיס מתחת לתשובה, והאישור פעיל");
  ok(await home.getByRole("heading", { name: "שמירת מסמך חדש: מסמך מהעוזר" }).isVisible() && await home.getByText("# כותרת").isVisible(), "הכרטיס מציג את השם ואת תחילת התוכן");
  await saveBtn.click();
  await home.getByText("המסמך נשמר.").waitFor();
  const docLink = await home.getByRole("link", { name: "פתיחת המסמך" }).getAttribute("href");
  ok(/^\/documents\/[0-9a-f-]{36}$/.test(docLink ?? ""), `אישור בלחיצה אחת: "המסמך נשמר", עם קישור למסמך (${docLink})`);
  ok(fake.log.filter((c) => c.method === "POST" && c.path === "/rest/v1/documents").length === 1, "נוצר מסמך אחד");

  // אישור מפורש: הכרטיס של התמונה מציג כמה נשארו; ביטול סוגר בלי לייצר
  await sendHome("תמונה הצעת-תמונה");
  const imageBtn = home.getByRole("button", { name: "יצירת התמונה" });
  await home.getByText(TOOL_ANSWER).nth(1).waitFor();
  await home.getByText("נשארו 5 תמונות היום. היצירה משתמשת באחת מהן.").waitFor();
  ok(await imageBtn.isEnabled() && await home.getByText("דורשת אישור מפורש").isVisible(), "אישור מפורש: הפרטים, ו\"נשארו 5 תמונות היום\"");
  const generationsBefore = fake.log.filter((c) => c.path === "/v1/images/generations").length;
  await home.locator("section", { has: imageBtn }).getByRole("button", { name: "ביטול" }).click();
  await home.getByText("ההצעה בוטלה.").waitFor();
  ok(fake.log.filter((c) => c.path === "/v1/images/generations").length === generationsBefore && await imageBtn.count() === 0, "ביטול: הכרטיס נסגר, והמחולל לא נקרא");

  // הצעה שבביצוע בלשונית אחרת: הכרטיס בלשונית השנייה מתעדכן לבד, בלי טעינה מחדש של הדף. המחולל המדומה מחזיק את התשובה עד
  // שהלשונית השנייה ראתה "מבצעים..." — רק אז הוא משוחרר, כך שהמצב "בביצוע" מובטח בזמן הטעינה, בלי תלות במהירות המכונה
  await sendHome("עוד תמונה הצעת-תמונה");
  await home.getByText(TOOL_ANSWER).nth(2).waitFor();
  fake.state.holdImages = true;
  await home.getByRole("button", { name: "יצירת התמונה" }).click();
  const other = await context.newPage();
  await other.route("**/api/conversations", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [{ id: CONVERSATION_ID, title: "השיחה המדומה" }] }) }));
  await other.goto(BASE + "/");
  await other.getByRole("button", { name: "השיחה המדומה" }).click();
  await other.getByText("מבצעים...").waitFor();
  // הסטטוס "בביצוע" נכתב ב-claim, לפני הפנייה למחולל — ולכן מחכים שהבקשה תגיע אליו, ולא בודקים ברגע אחד
  for (let i = 0; i < 100 && fake.heldImages() === 0; i++) await new Promise((r) => setTimeout(r, 100));
  ok(fake.heldImages() === 1 && await other.getByText("מבצעים...").isVisible(), "לשונית שנייה: ההצעה שבביצוע מוצגת כ\"מבצעים...\", והמחולל עדיין מחזיק את התשובה");
  fake.releaseImages();
  await other.getByText("התמונה נוצרה.").waitFor({ timeout: 20000 });
  ok(await other.getByText("מבצעים...").count() === 0, "לשונית שנייה: כשהביצוע הסתיים, הכרטיס התעדכן לבד — בלי לטעון את הדף");
  await other.close();
  await home.getByText("התמונה נוצרה.").waitFor({ timeout: 20000 });

  // פתיחת סטודיו: האישור מעביר לסטודיו, והטופס ממולא — "יצירה" נשארת לחיצה של המשתמש. הטעינה של הטופס מתעכבת, כדי לראות
  // שבזמן הזה השדות נעולים (תשובה מאוחרת לא תדרוס הקלדה)
  await sendHome("למצגת הצעת-סטודיו");
  const studioBtn = home.getByRole("button", { name: "פתיחת הסטודיו" });
  await home.getByText(TOOL_ANSWER).nth(3).waitFor();
  const aiCallsBefore = fake.log.filter((c) => c.path === "/v1/chat/completions").length;
  await home.route("**/api/proposals/*", async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  await studioBtn.click();
  await home.waitForURL(/\/presentations\?proposal=/);
  await home.getByText("ממלאים את הטופס מההצעה של העוזר...").waitFor();
  ok(await home.getByLabel("נושא המצגת").isDisabled() && await home.getByLabel("מצגות שמורות").isDisabled() && await home.getByRole("button", { name: /יצירה באמצעות AI/ }).isDisabled(),
    "בזמן שהטופס נטען מההצעה: הנושא, בחירת מצגת שמורה וכפתור היצירה נעולים");
  await home.getByText("הטופס מולא מההצעה של העוזר").waitFor();
  ok(await home.getByLabel("נושא המצגת").inputValue() === "השקת בית הקפה" && await home.getByLabel("נושא המצגת").isEnabled(), "הסטודיו נפתח, נושא המצגת ממולא מההצעה, והשדה נפתח לעריכה");
  ok(fake.log.filter((c) => c.path === "/v1/chat/completions").length === aiCallsBefore, "המצגת לא נוצרה לבד: מילוי בלבד");
  // "אחורה" לאותה הצעה בזמן שהעמוד נשאר טעון: המילוי רץ שוב — והשדות ננעלים שוב עד שהוא מסתיים. בלי זה המזהה נראה "גמור",
  // והטעינה החוזרת הייתה דורסת את השדות בלי הודעה. pushState מחוץ ל-Next מעדכן את useSearchParams, ו"אחורה" משחזר את הכתובת
  // בלי לטעון את הדף (node_modules/next/dist/client/components/app-router.js, ‏Next 15.5)
  await home.evaluate(() => window.history.pushState(null, "", "/presentations"));
  // הרינדור בלי ההצעה צריך להגיע לעמוד לפני החזרה — שני פריימים
  await home.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await home.goBack();
  await home.waitForURL(/\/presentations\?proposal=/);
  await home.getByText("ממלאים את הטופס מההצעה של העוזר...").waitFor({ timeout: 5000 });
  ok(await home.getByLabel("נושא המצגת").isDisabled(), "חזרה אחורה לאותה הצעה: המילוי רץ שוב, והשדות נעולים עד שהוא מסתיים");
  await home.getByText("ממלאים את הטופס מההצעה של העוזר...").waitFor({ state: "detached" });
  ok(await home.getByLabel("נושא המצגת").isEnabled() && await home.getByLabel("נושא המצגת").inputValue() === "השקת בית הקפה", "...וכשהוא מסתיים — השדות נפתחים, ממולאים");
  await home.close();

  // עמוד הפרויקט: עדכון בריף מכרטיס — הבריף נטען מחדש; וטיוטה שלא נשמרה לא נדרסת
  const proj = await context.newPage();
  await proj.goto(BASE + `/projects/${PROJECT_ID}`);
  await proj.getByText(/מתוך 6 שדות מולאו/).waitFor();
  await proj.locator("aside button").nth(1).click();
  const sendProject = async (text) => {
    await proj.getByLabel("הודעה").fill(text);
    await proj.getByRole("button", { name: /שליחה/ }).click();
  };
  // השיחה המדומה היא אותה שיחה של עמוד הבית, והטעינה מחזירה את ההודעות שכבר נשמרו בה — לכן מחכים לתשובה החדשה לפי המיקום
  const answers = proj.getByText(TOOL_ANSWER);
  const before = await answers.count();
  await sendProject("נעדכן מטרה הצעת-בריף");
  const briefBtn = proj.getByRole("button", { name: "עדכון הבריף" });
  await answers.nth(before).waitFor();
  await briefBtn.click();
  await proj.getByText("הבריף עודכן לפי ההצעה שאישרתם.").waitFor();
  await proj.getByRole("button", { name: "עריכת הבריף" }).click();
  ok(await proj.getByRole("textbox", { name: "מטרה", exact: true }).inputValue() === "להשיק בית קפה שכונתי", "אחרי האישור: הבריף בעמוד נטען מחדש, עם המטרה החדשה");
  await proj.getByRole("textbox", { name: "טון", exact: true }).fill("טיוטה שלא נשמרה");
  await sendProject("שוב הצעת-בריף");
  await answers.nth(before + 1).waitFor();
  await proj.getByRole("button", { name: "עדכון הבריף" }).click();
  await proj.getByText("העוזר עדכן את הבריף, והשינויים שבטופס עוד לא נשמרו").waitFor();
  ok(await proj.getByRole("textbox", { name: "טון", exact: true }).inputValue() === "טיוטה שלא נשמרה" && await proj.getByRole("button", { name: /טעינת הגרסה העדכנית/ }).count() === 1,
    "טיוטה שלא נשמרה: נשארת בטופס, ומוצע לטעון את הגרסה העדכנית");

  // הקלדה בזמן שהטעינה שהעוזר הפעיל עוד בדרך (הטעינה מתעכבת): התשובה שחוזרת לא דורסת את מה שנכתב בינתיים
  await proj.getByRole("button", { name: /טעינת הגרסה העדכנית/ }).click();
  await proj.getByText("נטענה הגרסה העדכנית").waitFor();
  await sendProject("ופעם שלישית הצעת-בריף");
  await answers.nth(before + 2).waitFor();
  await proj.route("**/api/projects/*/brief", async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const pendingBrief = proj.getByRole("button", { name: "עדכון הבריף" });
  await pendingBrief.click();
  await pendingBrief.waitFor({ state: "detached" });
  await proj.getByRole("textbox", { name: "טון", exact: true }).fill("נכתב בזמן הטעינה");
  await proj.getByText("העוזר עדכן את הבריף, והשינויים שבטופס עוד לא נשמרו").waitFor();
  ok(await proj.getByRole("textbox", { name: "טון", exact: true }).inputValue() === "נכתב בזמן הטעינה",
    "הקלדה בזמן שהטעינה בדרך: מה שנכתב נשאר, ומוצג מצב ההתנגשות במקום לדרוס");
  await proj.close();

  // כמה טעינות של הבריף בדרך בבת אחת: הטעינה הראשונה של הדף מוחזקת (הנתונים שלה נלקחים מיד — הבריף שלפני העדכון), ובינתיים
  // העוזר מעדכן את הבריף והטעינה החדשה חוזרת קודם. כשהתשובה הישנה משוחררת לבסוף — היא לא דורסת את החדשה
  const late = await context.newPage();
  let releaseStale;
  const staleGate = new Promise((r) => { releaseStale = r; });
  let staleFetched;
  const staleReady = new Promise((r) => { staleFetched = r; });
  let firstBriefGet = true;
  await late.route("**/api/projects/*/brief", async (route) => {
    if (route.request().method() !== "GET" || !firstBriefGet) return route.continue();
    firstBriefGet = false;
    const stale = await route.fetch();
    staleFetched();
    await staleGate;
    await route.fulfill({ response: stale });
  });
  await late.goto(BASE + `/projects/${PROJECT_ID}`);
  await staleReady;
  await late.locator("aside button").nth(1).click();
  await late.getByLabel("הודעה").fill("מטרה חדשה בריף-חדש");
  await late.getByRole("button", { name: /שליחה/ }).click();
  await late.getByRole("button", { name: "עדכון הבריף" }).click();
  await late.getByText("הבריף עודכן לפי ההצעה שאישרתם.").waitFor();
  await late.getByRole("button", { name: "עריכת הבריף" }).click();
  const lateGoal = late.getByRole("textbox", { name: "מטרה", exact: true });
  ok(await lateGoal.inputValue() === "לפתוח סניף שני", "טעינה ראשונה מוחזקת: הטעינה שהעוזר הפעיל חזרה קודם, עם המטרה החדשה");
  const staleArrived = late.waitForResponse((r) => r.url().endsWith("/brief") && r.request().method() === "GET");
  releaseStale();
  await (await staleArrived).finished();
  await late.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  ok(await lateGoal.inputValue() === "לפתוח סניף שני" && await late.getByText(/[1-6] מתוך 6 שדות מולאו/).isVisible(),
    "התשובה של הטעינה הראשונה הגיעה אחרונה, עם הבריף הישן — ולא דרסה את החדש");
  await late.close();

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
