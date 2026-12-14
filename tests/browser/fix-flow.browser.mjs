/*
 * התיקון האוטומטי בעורך המצגות (Presentation Studio V2, שלב 3ב, החלטה 2; app/presentations/page.tsx, ‏components/studio/measure-frame.ts),
 * בדפדפן אמיתי מול האפליקציה הבנויה. השרת מדומה (design-mocks.mjs), אבל המסמכים הם של ההרכבה האמיתית, והמדידה — של המסמך המוצג ושל
 * המועמד הנסתר — רצה ב-iframe אטום אמיתי.
 *
 * נבדק, כל תרחיש בעמוד משלו:
 * - פגם אמיתי (כותרת שגולשת בשקופית 2) ← בקשת תיקון אחת, רק עם שקופית 2; המועמד נמדד, השקופית המתוקנת נכנסת לעיצוב, והתיקון לא רץ
 *   שוב אחרי המדידה של העיצוב החדש; המסגרת הנסתרת מוסרת.
 * - תיקון שלא עבר (השקופית עדיין גולשת) ← העיצוב לא משתנה. ובאותו תרחיש: הודעה מזויפת — מהעמוד ומ-iframe אחר, עם ה-token של המועמד,
 *   שטוענת ששקופית 2 נקייה — נדחית, כי המדידה הנסתרת מקבלת רק מהמסגרת שלה.
 * - בלי פגם ← אין בקשת תיקון.
 * - שקופית שנערכה בזמן שהתיקון רץ ← התיקון לא נכנס אליה.
 * - מצגת שמורה (אותה מצגת, אותם מזהים) נפתחה בזמן שהתיקון רץ ← בלי מיזוג ובלי הודעה.
 * - אחרי תיקון — גם כשלא עבר — עריכה ומדידה חדשה של אותו עיצוב לא מפעילות תיקון שני.
 * - שמירה שמסתיימת באמצע התיקון לא משחררת את הנעילה (שמירה, "מצגת חדשה" ופרויקט) עד שהתיקון מסתיים.
 * - "תיקון" שמסתיר את הכותרת ב-CSS לא מתקבל, כי הטקסט לא מוצג בפועל.
 *     node tests/browser/fix-flow.browser.mjs        (מול שרת שרץ על 3100 — ראו tests/browser/README)
 */
import { designReply, fixReply, mockDesign, mockSlide } from "./design-mocks.mjs";
import { withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
// עם מזהים קבועים (העורך שומר מזהה תקין — withOutlineIds), כדי שהמצגת השמורה בתרחיש 5 תהיה אותה מצגת
const GEN = withOutlineIds({
  title: "השקה", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: [],
  slides: [
    { title: "פתיחה", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "שעה ביום חוזרת אליכם" }] },
    { title: "הכותרת שגולשת", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "הסבר קצר" }] },
    { title: "סיום", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "נסו היום" }] },
  ],
});
// הפגם: כותרת גדולה בתיבה נמוכה עם overflow:hidden (כמו ב-slide-stage.browser.mjs)
const broken = (id) => `section[data-slide="${id}"] h1{height:60px;overflow:hidden;font-size:140px;line-height:1.2;margin:0}`;
// מצגת שמורה, לתרחיש של פתיחה בזמן התיקון: אותה מצגת (אותם מזהים — המקרה שבו תוצאה של תיקון ישן הייתה יכולה להיראות שייכת),
// עם עיצוב נקי, כדי שאזור התצוגה וההודעה שלו יוצגו
const SAVED = {
  id: "aaaaaaaa-0000-4000-8000-0000000000aa", title: "מצגת שמורה", slides: GEN.slides, project_id: null, revision: 1,
  outline: { governing_thought: GEN.governing_thought, arc: GEN.arc, live: GEN.live, assumptions: GEN.assumptions }, design: mockDesign(GEN),
};

/**
 * עמוד עם API מדומה. defect — האם לשקופית 2 יש פגם; fix — מה התיקון מחזיר לשקופית (null — שום דבר לא משתפר); gate — הבטחה שהתשובה
 * לתיקון מחכה לה; renderGate ו-saveGate — כנ"ל להרכבה ולשמירה; init — סקריפט שרץ בעמוד לפני הקוד שלו. renders ו-fixes — מה שהעורך שלח
 */
async function open(ctx, { defect = true, fix = () => null, gate = null, renderGate = null, saveGate = null, init = null } = {}) {
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  const renders = [], fixes = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [structuredClone(SAVED)] });
    const body = JSON.parse(req.postData() || "{}");
    if (body.action === "generate") return json(200, { deck: GEN, warnings: [], manifest: null });
    if (body.action === "design") return json(200, { design: mockDesign(body.deck, defect ? { 1: broken(body.deck.slides[1].id) } : {}), warnings: [] });
    if (body.action === "render") { renders.push(body); if (renderGate) await renderGate; }
    if (body.action === "save") { if (saveGate) await saveGate; return json(200, { presentation: { id: SAVED.id, revision: 2 } }); }
    if (body.action === "fix") {
      fixes.push(body);
      if (gate) await gate;
      return json(200, fixReply(body, fix));
    }
    const reply = designReply(body);
    return reply ? json(200, reply) : json(404, { error: "לא נמצא" });
  });
  await page.goto(BASE + "/presentations");
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  return { page, renders, fixes, status: page.getByRole("status") };
}
// מחכים לתנאי בצד הבדיקה (המערכים של ה-API המדומה), עד 30 שניות
async function until(cond, what) {
  for (let i = 0; i < 300; i++) { if (cond()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`timeout: ${what}`);
}
const gated = () => { let release; const gate = new Promise((r) => { release = r; }); return { gate, release }; };
// אחרי שהעורך סיים: ממתינים לתצוגה שנמדדה, ועוד זמן שבו בקשה מיותרת (הרכבה או תיקון) הייתה יוצאת
async function settle(page) { await page.locator('[data-stage="measured"]').waitFor({ timeout: 30_000 }); await page.waitForTimeout(1500); }

/**
 * ההודעה המזויפת (תרחיש 2): ברגע שהמסגרת הנסתרת נוספת לעמוד — לפני שהמסמך שלה נטען — העמוד עצמו ו-iframe אחר שולחים דוח עם ה-token
 * של המועמד, שבו כל השקופיות נקיות וכל הטקסט מוצג: דוח שהיה מתקבל, אילו המדידה הנסתרת לא בדקה מאיזו מסגרת הוא הגיע. window.__forged
 * סופר את ההודעות שהתקבלו בפועל, לפי המקור, ואת אלה שהגיעו כשהמדידה כבר לא חיכתה (late) — כדי שהבדיקה לא תעבור בלי שהזיוף הגיע בזמן.
 * המאזין הזה נרשם לפני המאזין של המדידה (בטעינת העמוד), ולכן רואה כל הודעה לפניו, באותו אירוע
 */
function forge() {
  window.__forged = { page: 0, other: 0, late: 0 };
  let hidden = null, other = null;
  window.addEventListener("message", (e) => {
    if (!e.data || e.data.fake !== true) return;
    if (e.source === window) window.__forged.page++;
    else if (other && e.source === other.contentWindow) window.__forged.other++;
    if (!hidden || !hidden.isConnected) window.__forged.late++;
  });
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeName !== "IFRAME" || n.getAttribute("title") !== "מדידה") continue;
      hidden = n;
      const doc = n.getAttribute("srcdoc") || n.srcdoc || "";
      const token = doc.match(/token: "([0-9a-f]+)"/)?.[1];
      const sections = [...new DOMParser().parseFromString(doc, "text/html").querySelectorAll("body > .cm-cell > section.slide")];
      const slides = sections.map((s) => ({ id: s.getAttribute("data-slide"), texts: [], overlaps: [], bleed: [], shown: s.textContent }));
      const msg = { type: "cm-measure", token, fake: true, report: { slides, fonts: [] } };
      window.postMessage(msg, "*");
      other = document.createElement("iframe");
      other.setAttribute("sandbox", "allow-scripts");
      other.srcdoc = `<script>parent.postMessage(${JSON.stringify(msg)}, "*")<\/script>`;
      document.body.appendChild(other);
    }
  }).observe(document, { childList: true, subtree: true });
}

// כמה מסגרות של המדידה הנסתרת נוספו ונמחקו (תרחיש 5) — ספירה בעמוד, כדי לא לפספס מסגרת שנוספה ונמחקה בין שתי בדיקות
function watchFrames() {
  window.__measureFrames = { added: 0, removed: 0 };
  const hidden = (n) => n.nodeName === "IFRAME" && n.getAttribute("title") === "מדידה";
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) if (hidden(n)) window.__measureFrames.added++;
      for (const n of r.removedNodes) if (hidden(n)) window.__measureFrames.removed++;
    }
  }).observe(document, { childList: true, subtree: true });
}

const browser = await chromium.launch();
// כל תרחיש בהקשר דפדפן משלו; כשל (גם timeout) נרשם כ-FAIL והתרחיש הבא רץ — כך ריצת בקרה מראה את כל מה שנשבר, ולא רק את הראשון
async function scenario(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  try { await fn(ctx); } catch (e) { ok(false, `תרחיש ${name} נעצר: ${e instanceof Error ? e.message.split("\n")[0] : e}`); } finally { await ctx.close(); }
}
try {
  // 1. התיקון מתקבל — ורץ פעם אחת
  await scenario("1", async (ctx) => {
    const { page, renders, fixes, status } = await open(ctx, { fix: (s) => mockSlide(s) });
    await status.getByText("תוקנה שקופית 2.").waitFor({ timeout: 30_000 });
    const id2 = fixes[0].deck.slides[1].id;
    ok(fixes.length === 1, `בקשת תיקון אחת (${fixes.length})`);
    ok(fixes[0].issues.length === 1 && fixes[0].issues[0].slide_id === id2 && fixes[0].issues[0].checks.some((c) => c.check === "overflow"),
      `רק שקופית 2, עם הגלישה שהמדידה מצאה (${JSON.stringify(fixes[0].issues)})`);
    ok(fixes[0].design.slides[id2].css === broken(id2), "הבקשה נשלחת עם העיצוב שנמדד");
    // העיצוב המתוקן מגיע לתצוגה: הרכבה חדשה עם השקופית של המועמד, והמדידה שלה בלי הערות
    await until(() => renders.at(-1)?.design.slides[id2].css === "", "הרכבה של העיצוב המתוקן");
    ok(true, "השקופית המתוקנת נכנסה לעיצוב שבעורך (ההרכבה הבאה נשלחת איתה)");
    await settle(page);
    ok(fixes.length === 1, `אחרי המדידה של העיצוב המתוקן — אין תיקון נוסף (${fixes.length})`);
    ok(await page.getByLabel("הערות על השקופיות").count() === 0, "אין הערות על השקופיות אחרי התיקון");
    ok(await page.locator('iframe[title="מדידה"]').count() === 0, "המסגרת של המדידה הנסתרת מוסרת");
  });

  // 2. התיקון לא עובר — העיצוב לא משתנה; והדוח המזויף שטוען ששקופית 2 נקייה לא מתקבל
  await scenario("2", async (ctx) => {
    const { page, renders, fixes, status } = await open(ctx, { fix: () => null, init: forge });
    await status.getByText("בשקופית 2 התיקון לא עבר את הבדיקה, ונשארה הגרסה הקודמת.").waitFor({ timeout: 30_000 });
    const id2 = fixes[0].deck.slides[1].id;
    const forged = await page.evaluate(() => window.__forged);
    ok(forged.page === 1 && forged.other === 1 && forged.late === 0, `הדוח המזויף התקבל — מהעמוד ומ-iframe אחר — בזמן שהמדידה הנסתרת עוד חיכתה (${JSON.stringify(forged)})`);
    const before = renders.length;
    await settle(page);
    ok(renders.length === before && renders.at(-1).design.slides[id2].css === broken(id2), `העיצוב לא השתנה, ואין הרכבה חדשה (${renders.length - before})`);
    ok(fixes.length === 1, `תיקון אחד בלבד (${fixes.length})`);
    // עריכה של שקופית אחרת אחרי התיקון: הרכבה ומדידה חדשות של אותו עיצוב, ושקופית 2 עדיין גולשת — ובכל זאת אין תיקון שני
    const title = page.getByLabel("כותרת", { exact: true });
    await title.press("End");
    await title.pressSequentially(" חדשה", { delay: 20 });
    const edited = renders.length;
    await until(() => renders.length > edited, "הרכבה אחרי העריכה");
    await settle(page);
    ok(renders.at(-1).deck.slides[0].title === "פתיחה חדשה" && fixes.length === 1, `המדידה של העיצוב אחרי עריכה לא מפעילה תיקון שני (${fixes.length})`);
  });

  // 3. בלי פגם — אין תיקון
  await scenario("3", async (ctx) => {
    const { page, fixes, status } = await open(ctx, { defect: false });
    await settle(page);
    ok(fixes.length === 0, `בלי פגם — אין בקשת תיקון (${fixes.length})`);
    ok((await status.innerText()).trim() === "", "ואין הודעה");
  });

  // 4. שקופית שנערכה בזמן שהתיקון רץ — התיקון לא נכנס אליה
  await scenario("4", async (ctx) => {
    const { gate, release } = gated();
    const { page, renders, fixes, status } = await open(ctx, { fix: (s) => mockSlide(s), gate });
    await until(() => fixes.length === 1, "בקשת התיקון");
    await status.getByText("מתקנים את מה שהבדיקה מצאה בשקופית 2", { exact: true }).waitFor();
    ok(true, "בזמן שהתיקון רץ — הודעה עם מספר השקופית");
    await page.getByRole("group", { name: "מעבר בין שקופיות" }).getByRole("button", { name: "שקופית 2" }).click();
    const title = page.getByLabel("כותרת", { exact: true });
    await title.press("End");
    await title.pressSequentially(" חדשה", { delay: 20 });
    release();
    await status.getByText("שקופית 2 נערכה בזמן שהתיקון רץ, ולכן נשארה בלי התיקון.").waitFor({ timeout: 30_000 });
    const id2 = fixes[0].deck.slides[1].id;
    await settle(page);
    ok(renders.at(-1).deck.slides[1].title === "הכותרת שגולשת חדשה" && renders.at(-1).design.slides[id2].css === broken(id2),
      `העריכה נשמרה, והעיצוב של השקופית נשאר הקודם (${JSON.stringify([renders.at(-1).deck.slides[1].title, renders.at(-1).design.slides[id2]?.css.slice(0, 40)])})`);
    ok(fixes.length === 1, `המדידה אחרי העריכה (אותו עיצוב) לא מפעילה תיקון נוסף (${fixes.length})`);
  });

  // 6. שמירה שהתחילה לפני התיקון ומסתיימת באמצעו: הנעילה — שמירה, "מצגת חדשה" ופרויקט — נשארת עד שהתיקון מסתיים. ההרכבה מוחזקת עד
  // שהשמירה כבר בדרך, כדי שהסדר יהיה קבוע: שמירה, ואז מדידה ותיקון
  await scenario("6", async (ctx) => {
    const render = gated(), save = gated(), fixing = gated();
    const { page, fixes, status } = await open(ctx, { fix: (s) => mockSlide(s), gate: fixing.gate, renderGate: render.gate, saveGate: save.gate });
    await page.getByLabel("תצוגת העיצוב").waitFor();
    const saveBtn = page.getByRole("button", { name: "שמירה", exact: true });
    const locked = async () => [await saveBtn.isDisabled(), await page.getByRole("button", { name: "מצגת חדשה" }).isDisabled(), await page.getByLabel("פרויקט").isDisabled()];
    await saveBtn.click();
    render.release();
    await until(() => fixes.length === 1, "בקשת התיקון");
    save.release();
    await page.getByText("המצגת נשמרה", { exact: true }).waitFor();
    const during = await locked();
    ok(during.every(Boolean), `השמירה הסתיימה והתיקון עוד רץ — שמירה, "מצגת חדשה" ופרויקט עדיין נעולים (${JSON.stringify(during)})`);
    fixing.release();
    await status.getByText("תוקנה שקופית 2.").waitFor({ timeout: 30_000 });
    const after = await locked();
    ok(after.every((x) => !x), `אחרי התיקון — הכול פתוח (${JSON.stringify(after)})`);
  });

  // 7. "תיקון" שמעלים את הגלישה בהסתרה של הכותרת (display:none): הכותרת עדיין כתובה ב-HTML (אין ממצא), והמדידה לא מוצאת פגם (היא
  // בודקת רק טקסט שנראה) — רק הבדיקה של הטקסט שמוצג בפועל תופסת אותו, והשקופית נשארת בגרסה הקודמת
  await scenario("7", async (ctx) => {
    const { page, renders, fixes, status } = await open(ctx, { fix: (s) => mockSlide(s, `section[data-slide="${s.id}"] h1{display:none}`) });
    await status.getByText("בשקופית 2 התיקון לא עבר את הבדיקה, ונשארה הגרסה הקודמת.").waitFor({ timeout: 30_000 });
    const id2 = fixes[0].deck.slides[1].id;
    await settle(page);
    ok(renders.at(-1).design.slides[id2].css === broken(id2), "תיקון שמסתיר את הכותרת לא מתקבל — העיצוב נשאר הקודם");
  });

  // 5. מצגת אחרת נפתחה בזמן שהתיקון רץ — בלי מיזוג ובלי הודעה
  await scenario("5", async (ctx) => {
    const { gate, release } = gated();
    const { page, renders, fixes, status } = await open(ctx, { fix: (s) => mockSlide(s), gate, init: watchFrames });
    await until(() => fixes.length === 1, "בקשת התיקון");
    await page.getByLabel("מצגות שמורות").selectOption(SAVED.id);
    release();
    // התשובה מגיעה, המועמד נמדד (המסגרת הנסתרת נוספת ומוסרת), ורק אז העורך מחליט
    await page.waitForFunction(() => window.__measureFrames.removed === 1, null, { timeout: 30_000 });
    await settle(page);
    ok(await page.getByLabel("שם המצגת").inputValue() === "מצגת שמורה", "המצגת השמורה פתוחה");
    ok((await status.innerText()).trim() === "", `אין הודעה על תיקון של מצגת שכבר לא פתוחה (${await status.innerText()})`);
    ok(JSON.stringify(renders.at(-1).design.slides) === JSON.stringify(SAVED.design.slides),
      "העיצוב של המצגת השמורה לא קיבל שום שקופית מהתיקון");
  });
} finally {
  await browser.close();
}
