/*
 * מדידה בדפדפן לשלב 5: מה שהמשתמש רואה מהבדיקות בזמן ריצה ומוח התמונות — דרך העמודים האמיתיים, עם API מדומה ב-Playwright.
 * מה השרת מחזיר ושולח נבדק ב-tests/e2e/ai-routes.e2e.mjs; כאן — שהעמוד מציג את זה נכון:
 * - העורך: שבעת הכפתורים, הפעולה והמזהה של המסמך נשלחים, וההערות מוצגות מעל ההצעה (ורק כשיש).
 * - מצגות ולוחות סיפור: ההערות מוצגות אחרי יצירה, ונעלמות כשמספר השקופיות או הסדר של הסצנות משתנה.
 * - תמונות: ההנחיה של המוח בקטע מתקפל, סגור כברירת מחדל ומשמאל לימין; בתמונה בלי הנחיה — אין קטע. הערה אחרי יצירה.
 * בכל עמוד: בלי שגיאות בקונסול (רשימה בתוך <p> הייתה מפילה hydration), ובלי גלילה אופקית ברוחב של טאבלט.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/studio-notes.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { readFileSync } from "node:fs";
import { designReply } from "./design-mocks.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

// מצגת במבנה DeckOutline v2, מהדוגמה המשותפת (tests/fixtures/deck-outline.json)
const SAMPLE = JSON.parse(readFileSync(new URL("../fixtures/deck-outline.json", import.meta.url), "utf8"));
const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const DOC_ID = "11111111-2222-4333-8444-555555555555";
const ENGINEERED = "A fox cub in a red scarf on a tiled roof, full moon";

/** עמוד חדש עם API מדומה. handler מחזיר תשובה לנתיב, או undefined — ואז 404 */
async function openPage(browser, width, handler) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const requests = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const body = req.method() === "GET" ? null : JSON.parse(req.postData() || "{}");
    requests.push({ path, method: req.method(), body });
    const reply = (path === "/api/presentations" ? designReply(body) : null) ?? handler(path, req.method(), body) ?? (path === "/api/projects" ? { projects: [] } : undefined);
    if (reply === undefined) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not mocked: " + path }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(reply) });
  });
  return { page, errors, requests };
}

const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

const browser = await chromium.launch();
try {
  // ---------- העורך ----------
  {
    let warnings = ["קטע קוד או קישור אחד מהטקסט המקורי לא מופיע בהצעה כמו שהיה. כדאי לבדוק לפני שמחליפים."];
    const doc = { id: DOC_ID, title: "מסמך", content: "# כותרת\n\nפסקה ראשונה עם `npm test` בתוכה.", project_id: null, revision: 1, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" };
    const { page, errors, requests } = await openPage(browser, 1024, (path, method) => {
      if (path === `/api/documents/${DOC_ID}` && method === "GET") return { document: doc };
      if (path === `/api/documents/${DOC_ID}/versions`) return { versions: [] };
      if (path === "/api/documents/ai") return { suggestion: "פסקה מקוצרת.", warnings };
    });
    await page.goto(`${BASE}/documents/${DOC_ID}`);
    await page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]').waitFor();
    await page.evaluate(() => {
      const t = document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]');
      const i = t.value.indexOf("פסקה ראשונה");
      t.focus();
      t.setSelectionRange(i, t.value.length);
      t.dispatchEvent(new Event("select", { bubbles: true }));
    });
    await page.getByRole("button", { name: "כלי AI" }).click();
    const labels = ["שיפור ניסוח", "קיצור", "הרחבה", "סיכום", "פישוט", "קליל יותר", "תיקון שגיאות"];
    const visible = await Promise.all(labels.map((name) => page.getByRole("button", { name, exact: true }).isVisible()));
    ok(visible.every(Boolean), `העורך: שבעת הכפתורים מוצגים (${labels.filter((_, i) => !visible[i]).join(", ") || "כולם"})`);

    await page.getByRole("button", { name: "סיכום", exact: true }).click();
    await page.getByText("הצעת ה-AI").waitFor();
    const sent = requests.find((r) => r.path === "/api/documents/ai")?.body;
    ok(sent?.action === "summarize" && sent.documentId === DOC_ID, `העורך: "סיכום" שולח את הפעולה ואת המזהה של המסמך (${sent?.action}, ${sent?.documentId})`);
    const box = page.getByRole("status").filter({ hasText: "שווה לבדוק לפני שמחליפים:" });
    ok(await box.isVisible() && (await box.locator("li").allTextContents()).join("|") === warnings.join("|"), "העורך: ההערה מוצגת מעל ההצעה, כפריט ברשימה");
    ok(await box.evaluate((el) => el.tagName === "DIV"), "העורך: רכיב ההערות הוא div (רשימה בתוך p אינה HTML תקין)");
    ok(await page.getByRole("button", { name: "החלפת הטקסט המסומן" }).isEnabled(), "העורך: ההערה לא חוסמת — אפשר להחליף");
    ok(await noHorizontalScroll(page), "העורך: בלי גלילה אופקית ברוחב 1024");

    await page.getByRole("button", { name: "ביטול" }).click();
    warnings = [];
    await page.getByRole("button", { name: "פישוט", exact: true }).click();
    await page.getByText("הצעת ה-AI").waitFor();
    ok(await page.getByText("שווה לבדוק לפני שמחליפים:").count() === 0, "העורך: בלי הערות — אין רכיב הערות");
    ok(errors.length === 0, `העורך: בלי שגיאות בקונסול${errors.length ? " — " + errors.join(" | ") : ""}`);
    await page.close();
  }

  // ---------- מצגות ולוחות סיפור ----------
  const STUDIOS = [
    {
      label: "מצגות", path: "/presentations", api: "/api/presentations", list: { presentations: [] },
      fill: (page) => page.getByLabel("נושא המצגת").fill("ים"), button: /יצירה באמצעות AI/,
      reply: { deck: { ...SAMPLE, title: "מצגת", slides: [{ ...SAMPLE.slides[0], title: "א" }, { ...SAMPLE.slides[1], title: "ב" }] }, warnings: ["התבקשו 6 שקופיות, והמצגת כוללת 2."] },
      // שינוי במספר השקופיות: מחיקה, והוספה (Presentation Studio V2, שלב 5) — בתרחיש הבא
      change: (page) => page.getByRole("button", { name: "הסרת שקופית" }).click(), changed: "הסרת שקופית",
    },
    {
      label: "מצגות", path: "/presentations", api: "/api/presentations", list: { presentations: [] },
      fill: (page) => page.getByLabel("נושא המצגת").fill("ים"), button: /יצירה באמצעות AI/,
      reply: { deck: { ...SAMPLE, title: "מצגת", slides: [{ ...SAMPLE.slides[0], title: "א" }, { ...SAMPLE.slides[1], title: "ב" }] }, warnings: ["התבקשו 6 שקופיות, והמצגת כוללת 2."] },
      change: (page) => page.getByRole("button", { name: "שקופית חדשה" }).click(), changed: "הוספת שקופית",
    },
    {
      label: "לוחות סיפור", path: "/storyboards", api: "/api/storyboards", list: { stories: [] },
      fill: (page) => page.getByLabel("רעיון").fill("ים"), button: /יצירת לוח סיפור/,
      reply: { story: { title: "סיפור", characters: "", scenes: [{ title: "א", description: "", dialogue: "", visual: "" }, { title: "ב", description: "", dialogue: "", visual: "ים" }] }, warnings: ["בסצנה 1 אין הנחיה חזותית, ולכן אי אפשר ליצור לה תמונה עד שתכתבו אותה."] },
      change: (page) => page.getByRole("button", { name: "הקדמה" }).nth(1).click(), changed: "הזזת סצנה",
    },
  ];
  for (const studio of STUDIOS) {
    const { page, errors } = await openPage(browser, 1024, (path, method) => {
      if (path === "/api/images") return { images: [] };
      if (path === studio.api && method === "GET") return studio.list;
      if (path === studio.api) return studio.reply;
    });
    await page.goto(BASE + studio.path);
    await studio.fill(page);
    await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === studio.api && r.request().method() === "POST"),
      page.getByRole("button", { name: studio.button }).click(),
    ]);
    const note = page.getByRole("status").filter({ hasText: studio.reply.warnings[0] });
    await note.waitFor();
    ok(await note.isVisible(), `${studio.label}: ההערה מוצגת אחרי היצירה, והתוצר מוצג לידה`);
    ok(await noHorizontalScroll(page), `${studio.label}: בלי גלילה אופקית ברוחב 1024`);
    await studio.change(page);
    ok(await page.getByText(studio.reply.warnings[0]).count() === 0, `${studio.label}: ${studio.changed} — ההערה נעלמת (המספרים בה כבר לא נכונים)`);
    ok(errors.length === 0, `${studio.label}: בלי שגיאות בקונסול${errors.length ? " — " + errors.join(" | ") : ""}`);
    await page.close();
  }

  // ---------- תמונות ----------
  {
    const images = [
      { id: "a1", url: null, file_name: "a.png", project_id: null, metadata: { prompt: "גור שועלים", style: "illustration", ratio: "landscape", engineered_prompt: ENGINEERED } },
      { id: "a2", url: null, file_name: "b.png", project_id: null, metadata: { prompt: "תמונה ישנה", style: "natural", ratio: "square" } },
    ];
    const { page, errors } = await openPage(browser, 1024, (path, method) => {
      if (path === "/api/images" && method === "GET") return { images };
      if (path === "/api/images") return { ok: true, warnings: ["הפעם לא נבנתה הנחיה משופרת למחולל, ולכן התמונה נוצרה ישירות מהתיאור שכתבתם."] };
    });
    await page.goto(BASE + "/images");
    await page.getByText("גור שועלים").waitFor();
    const details = page.locator("details");
    ok(await details.count() === 1, `תמונות: קטע מתקפל רק לתמונה שיש לה הנחיה (${await details.count()})`);
    ok(!(await page.getByText(ENGINEERED).isVisible()), "תמונות: הקטע סגור כברירת מחדל — ההנחיה לא נראית");
    await page.getByText("ההנחיה שנשלחה למחולל").click();
    const prompt = page.getByText(ENGINEERED);
    ok(await prompt.isVisible(), "תמונות: לחיצה פותחת את הקטע, וההנחיה נראית");
    const dir = await prompt.evaluate((el) => ({ dir: el.getAttribute("dir"), direction: getComputedStyle(el).direction, align: getComputedStyle(el).textAlign }));
    ok(dir.dir === "ltr" && dir.direction === "ltr" && dir.align === "left", `תמונות: ההנחיה באנגלית משמאל לימין (${JSON.stringify(dir)})`);
    const fits = await prompt.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    ok(fits, "תמונות: ההנחיה נשברת לשורות ולא גולשת מהכרטיס");

    await page.getByLabel("תיאור התמונה").fill("חתול");
    await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === "/api/images" && r.request().method() === "POST"),
      page.getByRole("button", { name: /יצירת תמונה/ }).click(),
    ]);
    ok(await page.getByRole("status").filter({ hasText: "הפעם לא נבנתה הנחיה משופרת" }).isVisible(), "תמונות: המוח נכשל — ההערה מוצגת אחרי היצירה");
    ok(await noHorizontalScroll(page), "תמונות: בלי גלילה אופקית ברוחב 1024");
    ok(errors.length === 0, `תמונות: בלי שגיאות בקונסול${errors.length ? " — " + errors.join(" | ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
}
