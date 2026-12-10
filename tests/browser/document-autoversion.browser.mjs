/*
 * גרסה אוטומטית בעורך המסמכים (lib/documents/use-document.ts), בדפדפן אמיתי ועם שעון מבוקר (page.clock) — בלי לחכות 10
 * דקות באמת. מה שנבדק הוא מה שהעורך שולח: אחרי 10 דקות בלי עריכה נשלח צילום ('checkpoint'), אחרי השמירה של מה שממתין;
 * עריכה מאפסת את השעון; בלי עריכה לא נשלח כלום; יציאה מהעורך (מעבר לעמוד אחר באפליקציה, או pagehide) שולחת צילום; מעבר
 * בין לשוניות (הסתרה) — רק שמירה, בלי צילום; ובזמן התנגשות — אין צילום. הגרסה מוצגת ברשימה כ"שמירה אוטומטית".
 *
 * מה שלא נבדק כאן: שבסגירה אמיתית של הלשונית הבקשה מגיעה לשרת (הדפדפן יכול לעצור אותה; זה במאמץ סביר). ה-pagehide כאן
 * הוא אירוע שנשלח לחלון, כדי לבדוק שהעורך מאזין לו.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/document-autoversion.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };
const DOC_ID = "55555555-5555-4555-8555-555555555555";
const MIN = 60_000;
// השעון של הדף מבוקר (page.clock), אבל הרשת אמיתית: runFor מקדם את הטיימרים מיד, והתשובה לבקשה מגיעה בזמן אמת. לכן כל בדיקה
// מחכה בזמן אמת (השעון של Node לא מבוקר) לבקשה שהיא מצפה לה — ובבדיקה של "לא נשלח" מחכים קודם שהבקשה הקודמת תגיע, ואז עוד רגע
const until = async (cond, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await new Promise((r) => setTimeout(r, 50)); } return cond(); };
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1000 } });
  await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });

  // ---------- API מדומה: כל בקשה נרשמת לפי הסדר ----------
  const server = { title: "מסמך", content: "שורה ראשונה", revision: 1, conflict: false };
  const log = [];
  const versions = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === `/api/documents/${DOC_ID}` && req.method() === "GET") {
      return json(200, { document: { id: DOC_ID, title: server.title, content: server.content, project_id: null, revision: server.revision, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" } });
    }
    if (path === `/api/documents/${DOC_ID}` && req.method() === "PATCH") {
      const body = req.postDataJSON();
      log.push({ kind: "save", content: body.content });
      if (server.conflict || body.baseRevision !== server.revision) return json(409, { error: "המסמך עודכן במקום אחר.", code: "conflict", revision: server.revision });
      server.title = body.title; server.content = body.content; server.revision++;
      return json(200, { revision: server.revision, updated_at: "2026-12-10T10:00:00Z" });
    }
    if (path === `/api/documents/${DOC_ID}/versions` && req.method() === "GET") return json(200, { versions });
    if (path === `/api/documents/${DOC_ID}/versions` && req.method() === "POST") {
      const body = req.postDataJSON();
      log.push({ kind: body.action, content: server.content });
      if (body.action === "checkpoint") {
        versions.unshift({ id: `aaaaaaaa-0000-4000-8000-${String(versions.length + 1).padStart(12, "0")}`, title: server.title, reason: "auto", created_at: "2026-12-10T10:30:00Z" });
        return json(200, { created: true });
      }
      return json(400, { error: "לא צפוי בבדיקה" });
    }
    if (path === "/api/documents" && req.method() === "GET") return json(200, { documents: [] });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/account") return json(401, { error: "יש להתחבר" });
    return json(404, { error: "not mocked: " + path });
  });

  const box = page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]');
  const checkpoints = () => log.filter((e) => e.kind === "checkpoint");
  const type = async (text) => { await box.press("End"); await box.type(text); };
  const openEditor = async () => {
    await page.goto(`${BASE}/documents/${DOC_ID}`);
    await box.waitFor();
  };

  // ---------- 10 דקות בלי עריכה ----------
  const saved = (suffix) => log.some((e) => e.kind === "save" && e.content.endsWith(suffix));
  await openEditor();
  await page.clock.runFor(11 * MIN);
  await settle();
  ok(checkpoints().length === 0, "בלי עריכה — גם אחרי 11 דקות לא נשלחת גרסה אוטומטית");

  await type(" א");
  await page.clock.runFor(9 * MIN);
  await until(() => saved(" א"));
  await settle();
  ok(checkpoints().length === 0 && saved(" א"), "אחרי עריכה: השמירה הרגילה יצאה, וב-9 דקות עוד אין גרסה אוטומטית");
  await type("ב");
  await page.clock.runFor(9 * MIN);
  await until(() => saved(" אב"));
  await settle();
  ok(checkpoints().length === 0, "עריכה נוספת אחרי 9 דקות מאפסת את השעון — 9 דקות אחריה עוד אין גרסה");
  await page.clock.runFor(2 * MIN);
  await until(() => checkpoints().length >= 1);
  ok(checkpoints().length === 1, `10 דקות אחרי העריכה האחרונה נשלחת גרסה אוטומטית אחת (${checkpoints().length})`);
  const lastSave = log.map((e) => e.kind).lastIndexOf("save");
  const firstCp = log.findIndex((e) => e.kind === "checkpoint");
  ok(firstCp > lastSave && checkpoints()[0].content.endsWith(" אב"), "הגרסה נשלחת אחרי שהטקסט האחרון נשמר — והשרת מצלם את מה ששמור");
  await page.clock.runFor(15 * MIN);
  await settle();
  ok(checkpoints().length === 1, "בלי עריכה חדשה — לא נשלחת עוד גרסה אוטומטית");

  // הרשימה: הגרסה מוצגת כ"שמירה אוטומטית"
  await page.getByRole("button", { name: /גרסאות/ }).click();
  ok(await page.getByLabel("גרסאות").getByText("שמירה אוטומטית").count() >= 1, "ברשימת הגרסאות: \"שמירה אוטומטית\"");

  // ---------- מעבר בין לשוניות: שמירה בלי גרסה ----------
  await type("ג");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(2000);
  await until(() => saved("ג"));
  await settle();
  ok(saved("ג") && checkpoints().length === 1, "הסתרת הלשונית (מעבר בין לשוניות): הטקסט נשמר, בלי גרסה אוטומטית");
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); });

  // ---------- יציאה: מעבר לעמוד אחר באפליקציה ----------
  // הסמן על window שורד מעבר באפליקציה ונעלם בטעינה מלאה — כך הבדיקה מוודאת שזה אכן מעבר באפליקציה (ה-unmount של העורך)
  await page.evaluate(() => { window.__inApp = true; });
  await type("ד");
  await page.getByRole("link", { name: /סטודיו המסמכים/ }).first().click();
  await page.waitForURL(/\/documents$/);
  await page.clock.runFor(2000);
  await until(() => checkpoints().length >= 2);
  ok(await page.evaluate(() => window.__inApp === true), "בקרת שפיות: המעבר היה בתוך האפליקציה, בלי טעינה מלאה");
  ok(checkpoints().length === 2 && checkpoints().at(-1).content.endsWith("ד"), `מעבר לעמוד אחר באפליקציה אחרי עריכה — הטקסט נשמר ונשלחת גרסה אוטומטית (${checkpoints().length})`);

  // ---------- יציאה בלי עריכה: אין גרסה ----------
  await openEditor();
  const beforeQuiet = checkpoints().length;
  await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent("pagehide")); window.dispatchEvent(new PageTransitionEvent("pageshow")); });
  await page.getByRole("link", { name: /סטודיו המסמכים/ }).first().click();
  await page.waitForURL(/\/documents$/);
  await settle();
  ok(checkpoints().length === beforeQuiet, "יציאה מהעורך (pagehide ומעבר באפליקציה) בלי עריכה — לא נשלחת גרסה אוטומטית");

  // ---------- יציאה: pagehide (סגירת הלשונית) ----------
  // אחרי אירוע pagehide מלאכותי שולחים גם pageshow, כמו דפדפן שחוזר לדף: Next מבטל ב-pagehide את הבקשות שלו ומחדש אותן רק
  // ב-pageshow (node_modules/next/dist/client/components/router-reducer/fetch-server-response.js), ובלי זה מעבר הבא בדף היה טעינה מלאה
  await openEditor();
  const beforeHide = checkpoints().length;
  await type("ו");
  await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent("pagehide")); window.dispatchEvent(new PageTransitionEvent("pageshow")); });
  await until(() => checkpoints().length > beforeHide);
  ok(checkpoints().length === beforeHide + 1 && checkpoints().at(-1).content.endsWith("ו"), `pagehide (סגירת הלשונית) אחרי עריכה — הטקסט נשמר ונשלחת גרסה אוטומטית (${checkpoints().length - beforeHide})`);

  // ---------- התנגשות: אין גרסה אוטומטית ----------
  await openEditor();
  server.conflict = true;
  const before = checkpoints().length;
  await type("ה");
  await page.clock.runFor(2000);
  await until(() => saved("ה"));
  await settle();
  await page.clock.runFor(11 * MIN);
  await settle();
  ok(saved("ה") && checkpoints().length === before, "בזמן התנגשות (409) — לא נשלחת גרסה אוטומטית");
} finally {
  await browser.close();
}
