/*
 * עורך המצגות מקצה לקצה בדפדפן (Presentation Studio V2, שלב 3א): יצירה ← כיוון ← עיצוב ← תצוגה, מול האפליקציה הבנויה והנתיב האמיתי
 * (השרת המדומה עומד רק במקום Supabase ו-OpenAI). זו הבדיקה היחידה שבה סקריפט המדידה הוא הטקסט שהקומפיילר של Next מפיק בייצור
 * (Function.prototype.toString על measureInPage, ‏lib/studio/design/measure-page.ts) — בבדיקת הדפדפן (tests/browser/slide-stage.browser.mjs)
 * המסמך נבנה ב-node. אם הקומפיילר היה מכניס לפונקציה עזר חיצוני, הסקריפט היה נכשל בתוך ה-iframe, והדוח לא היה מגיע.
 *
 * תמונה: נכס של המשתמש בפרויקט, בקישור חתום מהשרת המדומה — נטען בתוך ה-iframe האטום, דרך ה-CSP של המסמך.
 *
 * התיקון (שלב 3ב): המעצב המדומה כותב רק כותרות, ולכן בכל שקופית חסר טקסט — והעורך שולח תיקון דרך הנתיב האמיתי. המעצב במצב תיקון
 * מחזיר את השקופיות עם כל הטקסט; המועמד נמדד במסגרת הנסתרת (גם שם — הסקריפט כפי ש-Next מקמפל אותו), ושלוש השקופיות מתקבלות. התיקון
 * מוחזק עד שהבדיקות על העיצוב הראשון מסתיימות, כדי שהתצוגה לא תתחלף באמצען.
 *     node tests/e2e/presentations-ui.e2e.mjs            # או BASE=http://127.0.0.1:PORT (השרת עם OPENAI_BASE_URL של השרת המדומה)
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import JSZip from "jszip";
import { PROJECT_ID, USER_ID, startFakeBackend } from "./fake-backend.mjs";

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

const ASSET = "33333333-3333-4333-8333-333333333399";
const fake = await startFakeBackend(FAKE_PORT);
fake.assets.push({ id: ASSET, user_id: USER_ID, project_id: PROJECT_ID, asset_type: "image", storage_path: `${USER_ID}/${PROJECT_ID}/ui.png` });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  await context.addCookies([{ name: "sb-127-auth-token", value: cookieValue, domain: new URL(BASE).hostname, path: "/" }]);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`${m.text()} @ ${m.location().url}`); });
  // המעצב המדומה (fake-backend) כותב כותרת וסקריפט; כאן נוספת לשקופית הראשונה תמונה של הנכס, כדי לבדוק את הקישור החתום בתוך ה-iframe.
  // בקשת התיקון מוחזקת עד release (ראו למעלה)
  let release;
  const fixGate = new Promise((r) => { release = r; });
  const fixes = [];
  await page.route("**/api/presentations", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.action === "fix") { fixes.push(body); await fixGate; return route.continue(); }
    if (body.action !== "design") return route.continue();
    const res = await route.fetch();
    const data = await res.json();
    const first = body.deck.slides[0].id;
    if (data.design?.slides?.[first]) data.design.slides[first].html = data.design.slides[first].html.replace("</section>", `<img data-asset="${ASSET}" data-el="pic"></section>`);
    return route.fulfill({ response: res, json: data });
  });

  await page.goto(BASE + "/presentations");
  await page.getByLabel("פרויקט").selectOption(PROJECT_ID);
  await page.getByLabel("נושא המצגת").fill("השקת בית קפה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  await page.locator('[data-stage="measured"]').waitFor({ timeout: 60_000 });
  ok(true, "הדוח של המדידה הגיע מה-iframe — הסקריפט כפי ש-Next מקמפל אותו רץ בתוך המסמך");

  const frame = page.frameLocator('iframe[title="תצוגת השקופית"]');
  // המדידה מחכה לגופנים, לא לתמונה — ולכן ממתינים לטעינה שלה (או לכישלון, עם תקרה של 10 שניות) לפני הבדיקה
  const img = await frame.locator(`img[data-asset="${ASSET}"]`).evaluate((el) => new Promise((resolve) => {
    const done = () => resolve({ src: el.getAttribute("src"), loaded: el.complete && el.naturalWidth > 0 });
    if (el.complete) return done();
    el.addEventListener("load", done, { once: true });
    el.addEventListener("error", done, { once: true });
    setTimeout(done, 10_000);
  }));
  ok(img.loaded && img.src?.startsWith(`http://127.0.0.1:${FAKE_PORT}/storage/v1/object/sign/creative-assets/`), `התמונה של הנכס נטענת בתוך ה-iframe מהקישור החתום (${JSON.stringify(img)})`);
  const families = await frame.locator("body").evaluate(async () => { await document.fonts.ready; return [...new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/['"]/g, "")))]; });
  ok(families.includes("Heebo") || families.includes("Frank Ruhl Libre"), `הגופנים של הכיוון נטענים בתוך ה-iframe (${families.join(", ")})`);
  const notes = await page.getByLabel("הערות על השקופיות").getByRole("listitem").allInnerTexts();
  ok(notes.length > 0 && notes.every((n) => /חסר בה טקסט מהתוכן/.test(n)), `המעצב המדומה כותב רק כותרות — כל שקופית מסומנת (${notes.length})`);

  // התיקון: בקשה אחת עם שלוש השקופיות, כל אחת עם הטקסט שחסר; ואחרי המדידה של המועמד — שלושתן מתקבלות והתצוגה בלי הערות
  const status = page.getByRole("status");
  await status.getByText("מתקנים את מה שהבדיקה מצאה בשקופיות 1, 2 ו-3...").waitFor({ timeout: 30_000 });
  ok(fixes.length === 1 && fixes[0].issues.length === 3 && fixes[0].issues.every((i) => i.checks.some((c) => c.check === "content-missing")),
    `בקשת תיקון אחת, עם הטקסט שחסר בכל שקופית (${JSON.stringify(fixes[0]?.issues?.map((i) => i.checks.map((c) => c.check)))})`);
  release();
  await status.getByText("תוקנו שקופיות 1, 2 ו-3.").waitFor({ timeout: 60_000 });
  ok(true, "המועמד נמדד במסגרת הנסתרת, ושלוש השקופיות מתקבלות");
  await page.getByLabel("הערות על השקופיות").waitFor({ state: "detached", timeout: 60_000 });
  await page.locator('[data-stage="measured"]').waitFor({ timeout: 60_000 });
  const label = fixes[0].deck.slides[0].blocks.find((b) => b.type === "stat")?.label ?? "";
  ok(label && (await frame.locator("body").innerText()).includes(label), `התצוגה מציגה את העיצוב המתוקן — עם הטקסט שהיה חסר ("${label}")`);
  const sent = fake.log.filter((l) => l.path === "/v1/chat/completions" && String(l.body?.messages?.[0]?.content ?? "").includes("# Role: Slide Designer"));
  const fixData = JSON.parse(sent.at(-1)?.body?.messages?.[1]?.content ?? "{}");
  ok(sent.length === 2 && fixData.mode === "fix" && fixData.previous?.slides?.length === 3, `למעצב: קריאה אחת לעיצוב ואחת לתיקון, במצב תיקון עם הגרסה הקודמת (${sent.length})`);
  await page.waitForTimeout(1500);
  ok(fixes.length === 1, `אחרי המדידה של העיצוב המתוקן — אין תיקון נוסף (${fixes.length})`);

  // הייצוא (שלב 4א) מול הנתיב האמיתי: סקריפט הייצוא כפי ש-Next מקמפל אותו, הספרייה מ-public והגופנים מהנתיב של האפליקציה — הכול מתוך
  // ה-iframe האטום. הקובץ: הטקסט שהיה חסר ותוקן, rtl="1" וגופנים מוטמעים
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.locator("button[data-state]").click()]);
  const zip = await JSZip.loadAsync(readFileSync(await download.path()));
  const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  const xml = (await Promise.all(slides.map((f) => zip.file(f).async("string")))).join("");
  ok(slides.length === 3 && xml.includes(label) && /rtl="1"/.test(xml), `ייצוא: שלוש שקופיות, עם הטקסט ועם rtl="1" (${slides.length})`);
  ok(Object.keys(zip.files).some((f) => /^ppt\/fonts\/.+\.fntdata$/.test(f)), "ייצוא: הגופנים מוטמעים מהנתיב של האפליקציה");
  ok(consoleErrors.length === 0, `בלי שגיאות בקונסול (${consoleErrors.join(" | ")})`);
} finally {
  await browser.close();
  fake.close();
}
