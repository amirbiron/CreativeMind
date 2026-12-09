/*
 * מדידה בדפדפן של תשובות העוזר כ-Markdown — העמודים האמיתיים (/ ו-/projects/[id]), עם API מדומה ב-Playwright.
 * בודק את מה שהמשתמש רואה: שהתשובה מרונדרת (כותרת, רשימות, הדגשה, טבלה, בלוק קוד), שהכיוון של כל בלוק נקבע לפי
 * האותיות שבו ולא לפי האות הראשונה (components/chat/ChatMessage.tsx, lib/markdown/plugins/block-dir.ts), ש-HTML
 * זדוני מנוטרל, שתשובה ארוכה לא שוברת את הפריסה בדסקטופ ובמובייל, ושהכפתור "הוספה למשטח היצירה" מעתיק את ה-Markdown
 * הגולמי. הכיוון נמדד גם בגיאומטריה (איפה הטקסט מתחיל ונגמר), ולא רק לפי direction מחושב.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/chat-markdown.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { fulfillChatStream } from "./chat-stream-mock.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const SHOT = process.env.SHOT; // תיקייה לצילומי מסך (אופציונלי)
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const PROJECT_ID = "22222222-2222-4222-8222-222222222222";

// התשובות של המודל המדומה, לפי ההודעה שנשלחה
const ANSWERS = {
  md: [
    "CodeKeeper הוא כלי לשמירת קוד, עם **הדגשה** ו-`npm install`.",
    "",
    "This paragraph is entirely in English, with a period at the end.",
    "",
    "## כותרת משנה",
    "",
    "1. פריט ראשון",
    "2. React הוא ספרייה לבניית ממשקים.",
    "3. עוד פריט",
    "",
    "- Install the app, then run it.",
    "- התקנה מהטרמינל",
    "",
    "| שם | ערך |",
    "|---|---|",
    "| שפה | TypeScript |",
    "",
    "```js",
    "const answer = 42;",
    "```",
    "",
    "> ציטוט קצר",
  ].join("\n"),
  xss: '<img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>\n\n[לחצו](javascript:window.__xss=3) <svg onload="window.__xss=4">',
  long: [
    "תשובה ארוכה עם מילה ארוכה מאוד: " + "א".repeat(400),
    "",
    "| עמודה ראשונה | עמודה שנייה | עמודה שלישית | עמודה רביעית | עמודה חמישית | עמודה שישית |",
    "|---|---|---|---|---|---|",
    "| ערך ארוך במיוחד בתא | ערך ארוך במיוחד בתא | ערך ארוך במיוחד בתא | ערך ארוך במיוחד בתא | ערך ארוך במיוחד בתא | ערך ארוך במיוחד בתא |",
    "",
    "```",
    "const veryLongLine = " + "\"x\" + ".repeat(80) + "\"end\";",
    "```",
    "",
    ...Array.from({ length: 30 }, (_, i) => `- שורה מספר ${i + 1} ברשימה ארוכה`),
  ].join("\n"),
};

function mockApi(page) {
  const state = { messages: [], requests: [] };
  let n = 0;
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const pair = (prompt) => [
    { id: `u${++n}`, role: "user", content: prompt },
    { id: `a${++n}`, role: "assistant", content: ANSWERS[prompt] ?? `תשובה ל: ${prompt}` },
  ];
  page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    state.requests.push({ method, path: url.pathname, body });
    if (url.pathname === "/api/account") return json(route, 200, { email: "a@x" });
    if (url.pathname === "/api/projects") return json(route, 200, { projects: [] });
    if (url.pathname === "/api/documents") return json(route, 200, { documents: [] });
    if (url.pathname === "/api/conversations" && method === "GET") return json(route, 200, { conversations: [] });
    if (url.pathname === "/api/conversations" && method === "POST") return json(route, 200, { conversation: { id: "c1", title: "שיחה חדשה" } });
    if (url.pathname === "/api/conversations/c1" && method === "POST") {
      const p = pair(body.prompt);
      state.messages.push(...p);
      return fulfillChatStream(route, p);
    }
    if (url.pathname === `/api/projects/${PROJECT_ID}/brief`) return json(route, 200, { brief: { goal: "", audience: "", message: "", tone: "", constraints: "", rejected: "" }, version: 0 });
    // רשימת הריצות של הפרויקט (שלב 7) נטענת בעמוד הפרויקט
    if (url.pathname === "/api/runs" && url.searchParams.get("projectId") === PROJECT_ID) return json(route, 200, { runs: [] });
    if (url.pathname === `/api/workspace/${PROJECT_ID}`) {
      if (method === "GET") return json(route, 200, { project: { id: PROJECT_ID, title: "פרויקט", description: "" }, conversations: [{ id: "c1", title: "שיחה" }] });
      if (body.action === "load") return json(route, 200, { messages: state.messages });
      if (body.action === "send") {
        const p = pair(body.prompt);
        state.messages.push(...p);
        return fulfillChatStream(route, p);
      }
    }
    return json(route, 404, { error: "לא נמצא" });
  });
  return state;
}

const bubbles = (page) => page.locator('[aria-label="השיחה"] article');

/**
 * כיוון וגיאומטריה של בלוק: direction מחושב, ואיפה השורה הראשונה שלו נמצאת ביחס לקופסה. בבלוק RTL היא מתחילה
 * בקצה הימני; ב-LTR בשמאלי. ככה נתפס גם מקרה שבו direction נכון אבל היישור לא (או להפך).
 * getClientRects מחזיר מלבנים בסדר ה-DOM ולא בסדר החזותי (בשורה "CodeKeeper הוא..." המלבן הראשון הוא החלק העברי,
 * שנמצא משמאל ל-CodeKeeper), ולכן נמדד כל מה שבשורה הראשונה: המלבנים שהחלק העליון שלהם בגובה של הראשון.
 */
async function blockInfo(locator) {
  return locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (!rects.length) return { dir: style.direction, attr: el.getAttribute("dir"), gapRight: null, gapLeft: null };
    const top = Math.min(...rects.map((r) => r.top));
    const line = rects.filter((r) => r.top - top < 6);
    return {
      dir: style.direction,
      attr: el.getAttribute("dir"),
      gapRight: Math.round(box.right - Math.max(...line.map((r) => r.right))),
      gapLeft: Math.round(Math.min(...line.map((r) => r.left)) - box.left),
    };
  });
}

const browser = await chromium.launch();
try {
  // --- עמוד הבית, דסקטופ ---
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  mockApi(page);
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.goto(BASE + "/");
  await page.getByText("שיחות אחרונות").waitFor();

  const send = async (text, button = /מתחילים ליצור|שליחה/) => {
    await page.getByLabel("תיאור הרעיון").fill(text);
    await page.getByRole("button", { name: button }).first().click();
  };

  await send("md");
  const answer = bubbles(page).nth(1).locator(".md-content");
  await answer.locator("h2").waitFor();
  ok(true, "תשובת העוזר מרונדרת כ-Markdown: יש כותרת");
  ok(await answer.locator("strong").first().textContent() === "הדגשה", "הדגשה מוצגת כהדגשה, בלי כוכביות");
  ok(!(await answer.textContent()).includes("**") && !(await answer.textContent()).includes("##"), "אין כוכביות וסולמיות גולמיות בתשובה");
  ok(await answer.locator("ol > li").count() === 3 && await answer.locator("ul > li").count() === 2, "רשימה ממוספרת ורשימת תבליטים");
  ok(await answer.locator("table th").count() === 2, "טבלה");
  ok(await answer.locator(".code-block pre code").count() === 1, "בלוק קוד, במסגרת עם פס כותרת");
  ok((await answer.locator("code:not(pre code)").first().getAttribute("dir")) === "auto", "קוד בשורה עם dir=auto, כמו בעורך");
  ok(await answer.locator("blockquote").count() === 1, "ציטוט");

  // כיוון: כל בלוק לפי האותיות שבו
  const p1 = await blockInfo(answer.locator("p").nth(0));
  ok(p1.dir === "rtl" && p1.attr === null, `פסקה עברית שמתחילה ב-CodeKeeper: מימין לשמאל, בלי dir (${p1.dir}, ${p1.attr})`);
  ok(p1.gapRight !== null && p1.gapRight <= 1, `...והשורה הראשונה מתחילה בקצה הימני (רווח ${p1.gapRight}px)`);
  const p2 = await blockInfo(answer.locator("p").nth(1));
  ok(p2.dir === "ltr" && p2.attr === "ltr", `פסקה שכולה באנגלית: משמאל לימין (${p2.dir})`);
  ok(p2.gapLeft !== null && p2.gapLeft <= 1, `...והשורה מתחילה בקצה השמאלי (רווח ${p2.gapLeft}px)`);
  const li2 = await blockInfo(answer.locator("ol > li").nth(1));
  ok(li2.dir === "rtl" && li2.attr === null, `פריט עברי שמתחיל ב-React: מימין לשמאל (${li2.dir})`);
  const liEn = await blockInfo(answer.locator("ul > li").nth(0));
  ok(liEn.dir === "ltr" && liEn.attr === "ltr", `פריט שכולו באנגלית ברשימה מעורבת: משמאל לימין (${liEn.dir})`);
  const h2 = await blockInfo(answer.locator("h2"));
  ok(h2.dir === "rtl" && h2.gapRight <= 1, "כותרת עברית מיושרת לימין");
  // התבליט של פריט LTR ברשימה RTL נשאר בתוך הבועה (לא נחתך ולא גולש לשוליים שלה)
  const marker = await answer.locator("ul > li").nth(0).evaluate((li) => {
    const bubble = li.closest("article").getBoundingClientRect();
    const box = li.getBoundingClientRect();
    return { liLeft: Math.round(box.left), bubbleLeft: Math.round(bubble.left) };
  });
  ok(marker.liLeft - marker.bubbleLeft >= 24, `פריט LTR: יש מקום לתבליט משמאל לטקסט, בתוך הבועה (${marker.liLeft - marker.bubbleLeft}px)`);

  // הודעת המשתמש: טקסט רגיל, rtl כשיש עברית ו-auto כשאין
  await send("React הוא ספרייה **לא מודגש**");
  await bubbles(page).nth(2).waitFor();
  const userHe = bubbles(page).nth(2).locator("p").nth(1);
  ok(await userHe.getAttribute("dir") === "rtl", "הודעת משתמש עם עברית: dir=rtl, גם כשהיא מתחילה באנגלית");
  ok((await userHe.textContent()).includes("**לא מודגש**") && await bubbles(page).nth(2).locator("strong").count() === 0, "הודעת המשתמש נשארת טקסט רגיל: כוכבית היא כוכבית");
  await send("hello world");
  await bubbles(page).nth(4).waitFor();
  ok(await bubbles(page).nth(4).locator("p").nth(1).getAttribute("dir") === "auto", "הודעת משתמש בלי עברית: dir=auto");

  // HTML זדוני: לא נוצר אלמנט, ושום קוד לא רץ
  await send("xss");
  const xss = bubbles(page).nth(7).locator(".md-content");
  await xss.waitFor();
  await page.waitForTimeout(300);
  ok(await xss.locator("img, script, svg[onload], [onerror], [onload]").count() === 0, "HTML זדוני לא נכנס לבועה (img, script, svg)");
  ok(await xss.locator('a[href^="javascript:"]').count() === 0, "קישור javascript: לא נוצר");
  ok(await page.evaluate(() => window.__xss) === undefined, "שום קוד מהתשובה לא רץ");
  ok((await xss.textContent()).includes("<img src=x"), "ה-HTML מוצג כטקסט");

  // תשובה ארוכה: בלי גלילה אופקית של העמוד, והבועה לא רחבה מהמכל שלה
  await send("long");
  const long = bubbles(page).nth(9);
  await long.locator("table").waitFor();
  const layout = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
  ok(layout.sw <= layout.vw, `דסקטופ: אין גלילה אופקית בעמוד (${layout.sw} מול ${layout.vw})`);
  const fits = await long.evaluate((a) => a.getBoundingClientRect().width <= a.parentElement.getBoundingClientRect().width + 0.5);
  ok(fits, "דסקטופ: הבועה לא רחבה מהמכל שלה");
  if (SHOT) { await page.waitForTimeout(800); await page.locator('[aria-label="השיחה"]').screenshot({ path: `${SHOT}/home-desktop.png` }); }
  ok(pageErrors.length === 0, `אין שגיאות בעמוד${pageErrors.length ? ": " + pageErrors.join(" | ") : ""}`);
  await page.close();

  // --- עמוד הבית, מובייל ---
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  mockApi(mobile);
  await mobile.goto(BASE + "/");
  await mobile.getByText("סביבת היצירה שלך").waitFor();
  for (const prompt of ["md", "long"]) {
    await mobile.getByLabel("תיאור הרעיון").fill(prompt);
    await mobile.getByRole("button", { name: /מתחילים ליצור|שליחה/ }).first().click();
    await mobile.locator('[aria-label="השיחה"] article .md-content table').nth(prompt === "md" ? 0 : 1).waitFor();
  }
  const m = await mobile.evaluate(() => {
    const article = [...document.querySelectorAll('[aria-label="השיחה"] article')].at(-1);
    const table = article.querySelector("table");
    const pre = article.querySelector("pre");
    return {
      sw: document.documentElement.scrollWidth, vw: window.innerWidth,
      bubbleRight: article.getBoundingClientRect().right, bubbleLeft: article.getBoundingClientRect().left,
      tableScrolls: table.scrollWidth > table.clientWidth, preScrolls: pre.scrollWidth > pre.clientWidth,
      tableWidth: table.getBoundingClientRect().width, contentWidth: article.querySelector(".md-content").getBoundingClientRect().width,
    };
  });
  ok(m.sw <= m.vw, `מובייל: אין גלילה אופקית בעמוד (${m.sw} מול ${m.vw})`);
  ok(m.bubbleLeft >= 0 && m.bubbleRight <= m.vw, "מובייל: הבועה בתוך המסך");
  ok(m.tableScrolls && m.tableWidth <= m.contentWidth + 0.5, "מובייל: טבלה רחבה נגללת בתוך עצמה, ולא מרחיבה את הבועה");
  ok(m.preScrolls, "מובייל: שורת קוד ארוכה נגללת בתוך הבלוק");
  const mp1 = await blockInfo(mobile.locator('[aria-label="השיחה"] article').nth(1).locator(".md-content p").nth(0));
  ok(mp1.dir === "rtl" && mp1.gapRight <= 1, "מובייל: פסקה עברית שמתחילה באנגלית מיושרת לימין");
  if (SHOT) {
    await mobile.waitForTimeout(800);
    await mobile.locator('[aria-label="השיחה"] article').nth(1).screenshot({ path: `${SHOT}/home-mobile-md.png` });
  }
  await mobile.close();

  // --- עמוד הפרויקט: אותה בועה, והכפתור מעתיק את ה-Markdown הגולמי ---
  const proj = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const pstate = mockApi(proj);
  pstate.messages.push({ id: "u0", role: "user", content: "md" }, { id: "a0", role: "assistant", content: ANSWERS.md });
  await proj.goto(BASE + `/projects/${PROJECT_ID}`);
  await proj.getByRole("button", { name: "שיחה", exact: true }).click();
  const pAnswer = proj.locator("article").nth(1).locator(".md-content");
  await pAnswer.locator("h2").waitFor();
  ok(await pAnswer.locator("strong").count() >= 1 && await pAnswer.locator("table").count() === 1, "עמוד הפרויקט: התשובה מרונדרת כ-Markdown");
  const pp2 = await blockInfo(pAnswer.locator("p").nth(1));
  ok(pp2.dir === "ltr", "עמוד הפרויקט: פסקה באנגלית משמאל לימין");
  await proj.getByRole("button", { name: "הוספה למשטח היצירה" }).click();
  ok(await proj.getByLabel("משטח היצירה").inputValue() === ANSWERS.md, "הוספה למשטח היצירה מעתיקה את ה-Markdown הגולמי");
  if (SHOT) { await proj.waitForTimeout(800); await proj.locator("article").nth(1).screenshot({ path: `${SHOT}/project-desktop.png` }); }
  await proj.close();
} finally {
  await browser.close();
}
