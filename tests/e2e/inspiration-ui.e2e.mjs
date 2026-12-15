/*
 * פיצ'ר ההשראה בדפדפן אמיתי (Playwright + Chromium), מול הנתיבים האמיתיים: שרת Next (build ו-next start) עם השרת המדומה
 * (tests/e2e/fake-backend.mjs ו-fake-inspiration.mjs). בלי מוקים של ה-API בדפדפן — מלבד פתיחת שיחה חדשה, שהשרת המדומה לא שומר
 * (כמו ב-copilot-ui.e2e.mjs).
 *
 * - הגדרות: כרטיס "הפרופיל היצירתי שלי" — טעינה, שמירה, טעינה מחדש, ושמירה מעותק ישן (409) שלא דורסת ומציעה לטעון. וטעינה
 *   שנכשלת (המסד בלי העמודות, כמו בייצור ב-10.12): השגיאה נשארת, התיבה נעולה, ו"נסו שוב" טוען כשהמסד מוכן.
 * - מסך הבית: "מעבדת רעיונות" כבר לא קיימת; "תן לי השראה" מהתיבה ומהאריח; שלושה כרטיסים בלי הטקסט הגולמי; "לא בכיוון" ו"שמירה
 *   למדף" (הלוך וחזור), "עוד מהכיוון הזה", "בוא נתחיל" (הודעה לעוזר), והטקסט שבתיבה כ"הרגע".
 * - המדף (/ideas): הרעיון השמור, הסרה, ו"בוא נתחיל" שפותח את הבית עם ההודעה בתיבה.
 * - עמוד פרויקט: הכפתור עובד גם בלי שיחה פעילה, והכרטיסים כוללים "מה זה מוסיף לפרויקט".
 * - פריסה: שלוש עמודות בדסקטופ, אחת מתחת לשנייה בטלפון, בלי גלילה לרוחב.
 *
 * הרצה: אותו build ואותו שרת כמו tests/e2e/ai-routes.e2e.mjs, ואז:
 *     node tests/e2e/inspiration-ui.e2e.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { CONVERSATION_ID, PROJECT_ID, USER_ID, startFakeBackend } from "./fake-backend.mjs";
import { PROJECT_CONVERSATION_ID } from "./fake-inspiration.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })), "e2e"].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };
const cookieValue = "base64-" + b64url(JSON.stringify(session));

const fake = await startFakeBackend(FAKE_PORT);
const browser = await chromium.launch();
const inspirationCalls = () => fake.log.filter((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content ?? "").includes("אתה שותף יצירה"));
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  await context.addCookies([{ name: "sb-127-auth-token", value: cookieValue, domain: new URL(BASE).hostname, path: "/" }]);
  const consoleErrors = [];

  // ---------- הגדרות: הפרופיל לא נטען (כמו בייצור כשהקוד עלה לפני המסד, 10.12) ----------
  // השגיאה נשארת, התיבה נעולה (אין גרסה לשמור מולה, אז אין להקליד טקסט שלא יישמר), ו"נסו שוב" טוען כשהמסד מוכן
  {
    const page = await context.newPage();
    const pageErrors = [];
    page.on("console", (m) => { if (m.type() === "error") pageErrors.push(`${m.text()} @ ${m.location().url}`); });
    fake.inspiration.schema.profileColumns = false;
    await page.goto(BASE + "/settings");
    const failed = page.getByText("טעינת הפרופיל היצירתי נכשלה.");
    await failed.waitFor();
    const box = page.getByRole("textbox", { name: "הפרופיל היצירתי", exact: true });
    const retry = page.getByRole("button", { name: "נסו שוב" });
    ok(await box.isDisabled() && await page.getByRole("button", { name: "שמירת הפרופיל" }).isDisabled() && await retry.isVisible(),
      "a failed load locks the box and the save button, and offers 'נסו שוב'");
    fake.inspiration.schema.profileColumns = true;
    await retry.click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="הפרופיל היצירתי"]')?.hasAttribute("disabled"));
    ok(await failed.count() === 0 && await retry.count() === 0 && !(await page.getByRole("button", { name: "שמירת הפרופיל" }).isDisabled()),
      "'נסו שוב' loads the profile once the database is ready, and the error goes away");
    ok(pageErrors.length > 0 && pageErrors.every((e) => e.includes("500") && e.includes("/api/account/creative-profile")),
      `the only console errors are the intended 500s of the profile load (${pageErrors.slice(0, 2).join(" | ")})`);
    await page.close();
  }

  // ---------- הגדרות: הפרופיל היצירתי ----------
  {
    const page = await context.newPage();
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    await page.goto(BASE + "/settings");
    const box = page.getByRole("textbox", { name: "הפרופיל היצירתי", exact: true });
    await box.waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="הפרופיל היצירתי"]')?.hasAttribute("disabled"));
    ok(await page.getByText("«ספרו ל-CreativeMind קצת על עצמכם").count() === 1, "the creative profile card shows the explanation text");
    await box.fill("מעצבת מוצר, אוהבת טיפוגרפיה");
    await page.getByRole("button", { name: "שמירת הפרופיל" }).click();
    await page.getByText("הפרופיל היצירתי נשמר.").waitFor();
    await page.reload();
    await page.waitForFunction(() => (document.querySelector('[aria-label="הפרופיל היצירתי"]'))?.value === "מעצבת מוצר, אוהבת טיפוגרפיה");
    ok(true, "after reload the saved profile is in the box");

    // לשונית אחרת שמרה בינתיים (גרסה 2): השמירה כאן נדחית, הטקסט נשאר, ואפשר לטעון את העדכני
    const other = await page.evaluate(async () => (await fetch("/api/account/creative-profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "מלשונית אחרת", baseVersion: 1 }) })).status);
    await box.fill("עריכה שלי");
    await page.getByRole("button", { name: "שמירת הפרופיל" }).click();
    await page.getByText("עודכן בינתיים בלשונית אחרת", { exact: false }).waitFor();
    ok(other === 200 && (await box.inputValue()) === "עריכה שלי", "a stale save shows the conflict and keeps what the user typed");
    await page.getByRole("button", { name: "טעינת הגרסה העדכנית" }).click();
    await page.waitForFunction(() => (document.querySelector('[aria-label="הפרופיל היצירתי"]'))?.value === "מלשונית אחרת");
    ok(fake.inspiration.profile.text === "מלשונית אחרת", "loading the newer version replaces the box only on request");
    await page.close();
  }

  // ---------- מסך הבית ----------
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await page.route("**/api/conversations", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: CONVERSATION_ID, title: "שיחה חדשה" } }) })
    : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [] }) }));
  await page.goto(BASE + "/");
  ok(await page.getByText("מעבדת רעיונות").count() === 0, "'מעבדת רעיונות' is gone from the home screen");
  ok(await page.getByRole("button", { name: /תן לי השראה/ }).count() >= 2, "'תן לי השראה' is in the creation box and as a tile");

  const cards = page.locator('[aria-label="רעיונות"] article');
  const callsBefore = inspirationCalls().length;
  await page.locator(".mk-field-box").getByRole("button", { name: /תן לי השראה/ }).click();
  await page.getByText("מחפשים רעיונות שיתאימו לך...").waitFor();
  await cards.nth(2).waitFor();
  ok(await cards.count() === 3 && inspirationCalls().length === callsBefore + 1, "a click shows three idea cards");
  ok(await page.getByText("איזה מהם מתחשק?").count() === 1, "the closing question is shown under the cards");
  ok(await page.getByText("**1.").count() === 0 && await page.getByText("למה זה מתאים: כי").count() === 0, "the raw answer text is not shown twice");
  const firstTitle = (await cards.nth(0).locator("h3").textContent()) ?? "";
  ok(/רעיון \d+-1/.test(firstTitle), `the card shows the idea's title (${firstTitle})`);

  // לא בכיוון — הלוך וחזור
  const secondLess = cards.nth(1).getByRole("button", { name: /לא בכיוון/ });
  await secondLess.click();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="רעיונות"] article')[1]?.querySelector('[aria-pressed="true"]')?.textContent?.includes("סומן"));
  // המעבר (transition-opacity) נמשך 150ms: מודדים אחרי שהוא נגמר — מה שהמשתמש רואה
  await page.waitForTimeout(400);
  const opacity = await cards.nth(1).evaluate((el) => getComputedStyle(el).opacity);
  ok(fake.inspiration.ideas.find((i) => i.position === 2)?.feedback === "less" && Number(opacity) < 1, `'not in this direction' is saved and the card is dimmed (opacity ${opacity})`);
  await cards.nth(1).getByRole("button", { name: /סומן: לא בכיוון/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="רעיונות"] article')[1]?.querySelector('button[aria-pressed="false"]')?.textContent?.includes("לא בכיוון"));
  ok(fake.inspiration.ideas.find((i) => i.position === 2)?.feedback === null, "a second click undoes it");

  // שמירה למדף
  await cards.nth(0).getByRole("button", { name: /שמירה למדף/ }).click();
  await cards.nth(0).getByRole("button", { name: /נשמר במדף/ }).waitFor();
  ok(fake.inspiration.ideas.find((i) => i.title === firstTitle)?.saved_at, "saving to the shelf is stored");

  // פריסה: שלוש עמודות בדסקטופ
  const tops = await cards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  ok(new Set(tops).size === 1, `desktop: the three cards sit in one row (${tops.join(",")})`);

  // עוד מהכיוון הזה
  await cards.nth(0).getByRole("button", { name: /עוד מהכיוון הזה/ }).click();
  await cards.nth(5).waitFor();
  const moreReq = inspirationCalls().at(-1).body;
  ok(moreReq.messages[1].content.includes(`<אהבתי>\n{"title":"${firstTitle}"`) && await page.getByText(`✨ עוד מהכיוון של „${firstTitle}”`).count() === 1,
    "'more like this' asks again with the liked idea and shows its own message");

  // הטקסט שבתיבה כ"הרגע", והתיבה מתנקה
  await page.getByLabel("תיאור הרעיון").fill("משהו עם מוזיקה");
  await page.locator(".mk-field-box").getByRole("button", { name: /תן לי השראה/ }).click();
  await cards.nth(8).waitFor();
  ok(inspirationCalls().at(-1).body.messages[1].content.includes('<הרגע>\n"משהו עם מוזיקה"') && (await page.getByLabel("תיאור הרעיון").inputValue()) === "", "the text in the box goes as the moment, and the box is cleared");

  // בוא נתחיל — הודעה לעוזר, שעונה בזרם
  const responsesBefore = fake.log.filter((c) => c.path === "/v1/responses").length;
  await cards.nth(0).getByRole("button", { name: /בוא נתחיל/ }).click();
  await page.getByText("תשובה מהמודל המדומה").last().waitFor();
  const responses = fake.log.filter((c) => c.path === "/v1/responses");
  const lastInput = JSON.stringify(responses.at(-1)?.body?.input ?? []);
  ok(responses.length === responsesBefore + 1 && lastInput.includes(`בוא נתחיל עם הרעיון „${firstTitle}”`), "'let's start' sends the idea to the assistant");
  // הרעיון עובר כנתון (<chosen_idea> בהודעת ההקשר), וההודעה של המשתמש קצרה — בלי הצעד הראשון (החלטה של אמיר, 15.12.2026)
  const startInput = responses.at(-1)?.body?.input ?? [];
  const chosen = /<chosen_idea trust="verified">\n(.+)\n<\/chosen_idea>/.exec(String(startInput[1]?.content ?? ""));
  ok(chosen && JSON.parse(chosen[1]).title === firstTitle && startInput.at(-1)?.content === `בוא נתחיל עם הרעיון „${firstTitle}”`,
    "'let's start' sends the idea as <chosen_idea> data, and the user's message is the short one");

  // ---------- המדף ----------
  await page.goto(BASE + "/ideas");
  const shelfCard = page.locator(`article[aria-label="${firstTitle}"]`);
  await shelfCard.waitFor();
  ok(await shelfCard.count() === 1, "the saved idea is on the shelf");
  await shelfCard.getByRole("button", { name: /בוא נתחיל/ }).click();
  await page.waitForURL(BASE + "/");
  await page.waitForFunction((t) => document.querySelector('[aria-label="תיאור הרעיון"]')?.value === t, `בוא נתחיל עם הרעיון „${firstTitle}”`);
  ok(true, "'let's start' on the shelf opens home with the short message in the box (not sent)");
  // הרעיון מוצמד לשליחה — תווית מעל התיבה; השליחה מעבירה אותו לעוזר כנתון, והתווית יורדת. מחכים לקריאה חדשה למודל ולא לטקסט
  // של התשובה: התשובה המדומה כבר יכולה להיות על המסך מתור קודם, ואז ההמתנה הייתה נגמרת לפני שהשליחה יצאה בכלל
  const modelTurns = () => fake.log.filter((c) => c.path === "/v1/responses");
  const nextTurn = async (before) => {
    for (let i = 0; i < 300 && modelTurns().length <= before; i++) await new Promise((r) => setTimeout(r, 100));
    return modelTurns()[before]?.body?.input ?? null;
  };
  const attached = page.getByText(`רעיון מצורף: ${firstTitle}`);
  const beforeShelf = modelTurns().length;
  ok(await attached.isVisible() && beforeShelf === responses.length, "the idea is attached above the box, and nothing was sent yet");
  await page.getByRole("button", { name: /מתחילים ליצור|שליחה/ }).click();
  const shelfInput = await nextTurn(beforeShelf);
  const shelfChosen = /<chosen_idea trust="verified">\n(.+)\n<\/chosen_idea>/.exec(String(shelfInput?.[1]?.content ?? ""));
  ok(shelfChosen && JSON.parse(shelfChosen[1]).title === firstTitle && shelfInput.at(-1)?.content === `בוא נתחיל עם הרעיון „${firstTitle}”`,
    "sending from home passes the attached idea as <chosen_idea>");
  // התווית יורדת אחרי שהתשובה הגיעה. בדיקה נפרדת, שלא עוצרת את הריצה: כשהרעיון לא נשלח, היא נשארת — וזה כשל, לא תקיעה
  const tagGone = await attached.waitFor({ state: "detached", timeout: 15_000 }).then(() => true, () => false);
  ok(tagGone, "the tag goes away after the reply");
  // הסרת התווית לפני השליחה — ההודעה יוצאת בלי הרעיון
  await page.goto(BASE + "/ideas");
  await page.locator(`article[aria-label="${firstTitle}"]`).getByRole("button", { name: /בוא נתחיל/ }).click();
  await page.waitForURL(BASE + "/");
  await page.getByRole("button", { name: `הסרת הרעיון המצורף „${firstTitle}”` }).click();
  ok(await page.getByText(`רעיון מצורף: ${firstTitle}`).count() === 0, "the attached idea can be removed");
  const beforeDetached = modelTurns().length;
  await page.getByRole("button", { name: /מתחילים ליצור|שליחה/ }).click();
  const detachedInput = await nextTurn(beforeDetached);
  ok(detachedInput && !String(detachedInput[1]?.content ?? "").includes("<chosen_idea") && detachedInput.at(-1)?.content === `בוא נתחיל עם הרעיון „${firstTitle}”`,
    "after removing it, the message goes without the idea");
  await page.goto(BASE + "/ideas");
  await page.locator(`article[aria-label="${firstTitle}"]`).getByRole("button", { name: /הסרה מהמדף/ }).click();
  await page.getByText("המדף עדיין ריק").waitFor();
  ok(!fake.inspiration.ideas.find((i) => i.title === firstTitle)?.saved_at, "removing from the shelf is stored and the shelf is empty");

  // ---------- עמוד פרויקט ----------
  {
    const p = await context.newPage();
    p.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    // שיחה חדשה בפרויקט — השרת המדומה לא שומר שיחות, ולכן היא מוחזרת מכאן (כמו בעמוד הבית); השאר עובר לנתיב האמיתי
    await p.route(`**/api/workspace/${PROJECT_ID}`, async (route) => {
      const body = route.request().postDataJSON?.();
      if (route.request().method() === "POST" && body?.action === "new") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: PROJECT_CONVERSATION_ID, title: "שיחה חדשה" } }) });
      }
      return route.continue();
    });
    await p.goto(BASE + "/projects/" + PROJECT_ID);
    await p.getByRole("button", { name: /תן לי השראה/ }).click();
    const projectCards = p.locator('[aria-label="רעיונות"] article');
    await projectCards.nth(2).waitFor();
    ok(await projectCards.count() === 3 && await projectCards.nth(0).getByText("מה זה מוסיף לפרויקט").count() === 1, "project: works without an active conversation, and cards show what it adds");
    ok(inspirationCalls().at(-1).body.messages[0].content.includes("מצב: עמוד פרויקט"), "project: the project mode instruction is sent");
    await p.close();
  }

  // ---------- טלפון: הכרטיסים אחד מתחת לשני, בלי גלילה לרוחב ----------
  {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await phone.addCookies([{ name: "sb-127-auth-token", value: cookieValue, domain: new URL(BASE).hostname, path: "/" }]);
    const m = await phone.newPage();
    await m.route("**/api/conversations", (route) => route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversation: { id: CONVERSATION_ID, title: "שיחה חדשה" } }) })
      : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversations: [] }) }));
    await m.goto(BASE + "/");
    await m.locator(".mk-field-box").getByRole("button", { name: /תן לי השראה/ }).click();
    const mc = m.locator('[aria-label="רעיונות"] article');
    await mc.nth(2).waitFor();
    const mt = await mc.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(mt[0] < mt[1] && mt[1] < mt[2], `phone: the cards stack (${mt.join(",")})`);
    ok(overflow <= 0, `phone: no horizontal scroll (${overflow}px)`);
    await phone.close();
  }

  // ה-409 של בדיקת ההתנגשות בהגדרות מכוון; כל שגיאה אחרת נכשלת
  const unexpected = consoleErrors.filter((e) => !e.includes("409"));
  ok(unexpected.length === 0, `no console errors besides the intended 409 (${unexpected.slice(0, 3).join(" | ")})`);
} finally {
  await browser.close();
  await fake.close();
}
