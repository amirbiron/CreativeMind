/*
 * העריכה והעיצוב מחדש בעורך המצגות (Presentation Studio V2, שלב 5; app/presentations/page.tsx, ‏components/studio/OutlineBlockFields.tsx),
 * בדפדפן אמיתי מול האפליקציה הבנויה. השרת מדומה (design-mocks.mjs), אבל המסמכים הם של ההרכבה האמיתית — גם הממצאים "הטקסט השתנה" ו"לא
 * עוצבה", שמהם הכפתור "עיצוב מחדש" נבנה — והמדידה רצה ב-iframe אטום אמיתי.
 *
 * נבדק, כל תרחיש בעמוד משלו:
 * - A: בלי עריכה — אין כפתור, וגם לא מיד אחרי שינוי (לפני שהמדידה שלו מגיעה). עריכה של שקופית והוספה של שקופית ← "עיצוב מחדש (2)"; בקשה אחת במצב התיקון, עם שתיהן ובסדר של המצגת
 *   (stale ו-not-designed); הגרסה החדשה נכנסת כמו שהיא; ובמדידה שלה — תיקון אוטומטי אחד, רק על השקופית שעוצבה מחדש ויש בה פגם, ולא על
 *   שקופית אחרת שיש בה פגם מקודם. אחרי זה — אין כפתור ואין עוד בקשות.
 * - B: שקופית שנערכה בזמן העיצוב מחדש ← לא מקבלת את הגרסה החדשה, ונשארת בכפתור.
 * - C: שקופית שלא חזרה מהמעצב ← "לא עוצבה מחדש. נסו שוב."; ושגיאה מהשרת ← הודעה, והעיצוב לא משתנה.
 * - D: הספירה "X מתוך Y עוצבו" אחרי הסרה של שקופית. ההוספה וההסרה בגבולות: נקודות (2–5), בלוקים (1–3), שקופיות (עד 30); הסרה של פריט
 *   שומרת את הטקסט של האחרים (מפתח לפי מזהה);
 *   ופריט שנוסף נכנס לרשימה הנכונה (עמודה 2 בהשוואה, סדרה 1 בגרף, שלב בתהליך). כל מצגת שנשלחת להרכבה עוברת את הבדיקה של השרת.
 *     node tests/browser/redesign-flow.browser.mjs        (מול שרת שרץ על 3100 — ראו tests/browser/README)
 */
import { designReply, fixReply, mockDesign, mockSlide } from "./design-mocks.mjs";
import { isDeckOutline, withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

const VB = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const GEN = withOutlineIds({
  title: "השקה", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: [],
  slides: [
    { title: "פתיחה", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "שעה ביום חוזרת אליכם" }] },
    { title: "הבעיה", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "הסבר קצר" }] },
    { title: "סיום", notes: "", visual_brief: VB, blocks: [{ type: "statement", text: "נסו היום" }] },
  ],
});
const [ID1, ID2, ID3] = GEN.slides.map((s) => s.id);
// הפגם: כותרת גדולה בתיבה נמוכה עם overflow:hidden (כמו ב-fix-flow.browser.mjs)
const broken = (id) => `section[data-slide="${id}"] h1{height:60px;overflow:hidden;font-size:140px;line-height:1.2;margin:0}`;
const REDESIGN = new Set(["stale", "not-designed"]);
const isRedesign = (body) => body.issues.every((i) => i.checks.length === 1 && REDESIGN.has(i.checks[0].check));

/**
 * עמוד עם API מדומה. defect — מספרי השקופיות (מ-0) שיש בהן פגם בעיצוב הראשון; fix(body) — התשובה לבקשה במצב התיקון: אובייקט התשובה,
 * או { status, body } לשגיאה (ברירת המחדל: כל שקופית שסומנה חוזרת כמו שהייתה — fixReply; לעיצוב מחדש צריך להחזיר אותה בנוסח העדכני, עם
 * טביעת האצבע החדשה, כמו שהשרת עושה — mockSlide); gate — הבטחה שהתשובה לבקשה במצב התיקון מחכה לה. renders ו-fixes — מה שהעורך שלח
 */
async function open(ctx, { defect = [], fix = (body) => fixReply(body), gate = null } = {}) {
  const page = await ctx.newPage();
  const renders = [], fixes = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/projects") return json(200, { projects: [] });
    if (path === "/api/presentations" && req.method() === "GET") return json(200, { presentations: [] });
    const body = JSON.parse(req.postData() || "{}");
    if (body.action === "generate") return json(200, { deck: GEN, warnings: [], manifest: null });
    if (body.action === "design") return json(200, { design: mockDesign(body.deck, Object.fromEntries(defect.map((i) => [i, broken(body.deck.slides[i].id)]))), warnings: [] });
    if (body.action === "render") renders.push(body);
    if (body.action === "fix") {
      fixes.push(body);
      if (gate) await gate;
      const r = fix(body);
      return r.status ? json(r.status, r.body) : json(200, r);
    }
    const reply = designReply(body);
    return reply ? json(200, reply) : json(404, { error: "לא נמצא" });
  });
  await page.goto(BASE + "/presentations");
  await page.getByLabel("נושא המצגת").fill("השקה");
  await page.getByRole("button", { name: "יצירה באמצעות AI" }).click();
  return { page, renders, fixes, status: page.getByRole("status") };
}
async function until(cond, what) {
  for (let i = 0; i < 300; i++) { if (cond()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`timeout: ${what}`);
}
const gated = () => { let release; const gate = new Promise((r) => { release = r; }); return { gate, release }; };
async function settle(page) { await page.locator('[data-stage="measured"]').waitFor({ timeout: 30_000 }); await page.waitForTimeout(1500); }
const redesignButton = (page) => page.getByRole("button", { name: /^עיצוב מחדש/ });
// עריכה של הכותרת של שקופית n (מ-1): בחירה ברשימת השקופיות, והוספת מילה בסוף
async function editTitle(page, n, add = " חדשה") {
  await page.getByRole("group", { name: "מעבר בין שקופיות" }).getByRole("button", { name: `שקופית ${n}`, exact: true }).click();
  const title = page.getByLabel("כותרת", { exact: true });
  await title.press("End");
  await title.pressSequentially(add, { delay: 20 });
}

const browser = await chromium.launch();
async function scenario(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 } });
  try { await fn(ctx); } catch (e) { ok(false, `תרחיש ${name} נעצר: ${e instanceof Error ? e.message.split("\n")[0] : e}`); } finally { await ctx.close(); }
}
try {
  // A. עריכה והוספה ← עיצוב מחדש אחד; והתיקון האוטומטי אחריו — רק על מה שעוצב מחדש
  await scenario("A", async (ctx) => {
    // בעיצוב הראשון יש פגם בשקופית 3, והתיקון האוטומטי שלו לא מצליח (השקופית נשארת עם הפגם). בעיצוב מחדש השקופית החדשה חוזרת עם פגם,
    // והתיקון האוטומטי שלה מצליח
    const isNew = (s) => !GEN.slides.some((g) => g.id === s.id);
    const fix = (body) => isRedesign(body)
      ? fixReply(body, (s) => mockSlide(s, isNew(s) ? broken(s.id) : ""))
      : fixReply(body, (s) => (s.id === ID3 ? null : mockSlide(s)));
    const { page, renders, fixes, status } = await open(ctx, { defect: [2], fix });
    await status.getByText("בשקופית 3 התיקון לא עבר את הבדיקה, ונשארה הגרסה הקודמת.").waitFor({ timeout: 30_000 });
    await settle(page);
    ok(await redesignButton(page).count() === 0, "בלי עריכה — אין כפתור \"עיצוב מחדש\"");
    await editTitle(page, 1);
    await redesignButton(page).getByText("עיצוב מחדש (1)").waitFor({ timeout: 30_000 });
    ok(true, "אחרי עריכה של שקופית 1 — \"עיצוב מחדש (1)\"");
    await page.getByRole("button", { name: "שקופית חדשה" }).click();
    // מיד אחרי ההוספה המדידה היא עוד של המצגת הקודמת — הכפתור לא מוצג, כי הרשימה שלו לא כוללת את מה שהשתנה (ההרכבה מחכה 700ms)
    ok(await redesignButton(page).count() === 0, "מיד אחרי ההוספה, לפני המדידה של המצגת החדשה — אין כפתור");
    ok(await page.getByLabel("כותרת", { exact: true }).inputValue() === "כותרת חדשה" && await page.getByText("2 / 4", { exact: true }).isVisible(),
      "השקופית החדשה נוספה אחרי הנוכחית, ונבחרה");
    await page.getByLabel("סוג הבלוק").selectOption("points");
    await page.getByRole("button", { name: "הוספת בלוק" }).click();
    await page.getByRole("button", { name: "הוספת נקודה (2)" }).click();
    await redesignButton(page).getByText("עיצוב מחדש (2)").waitFor({ timeout: 30_000 });
    ok(true, "ואחרי הוספה של שקופית — \"עיצוב מחדש (2)\"");
    const before = fixes.length;
    await redesignButton(page).click();
    await status.getByText("עוצבו מחדש שקופיות 1 ו-2.").waitFor({ timeout: 30_000 });
    const sent = fixes[before];
    const newId = sent.deck.slides[1].id;
    ok(JSON.stringify(sent.issues) === JSON.stringify([{ slide_id: ID1, checks: [{ check: "stale" }] }, { slide_id: newId, checks: [{ check: "not-designed" }] }]),
      `בקשה אחת, עם שתי השקופיות בסדר של המצגת (${JSON.stringify(sent.issues)})`);
    const newSlide = sent.deck.slides[1];
    ok(newSlide.blocks.length === 2 && newSlide.blocks[1].type === "points" && newSlide.blocks[1].items.length === 3 && isDeckOutline(sent.deck),
      "המצגת שנשלחה: השקופית החדשה עם המשפט ועם בלוק הנקודות (3 נקודות), ועוברת את הבדיקה של השרת");
    // התיקון האוטומטי: רק השקופית החדשה (שעוצבה מחדש עם פגם), ולא שקופית 4 (שקופית 3 המקורית), שהפגם שלה נשאר
    await status.getByText("תוקנה שקופית 2.").waitFor({ timeout: 30_000 });
    const auto = fixes[before + 1];
    ok(auto && JSON.stringify(auto.issues.map((i) => i.slide_id)) === JSON.stringify([newId]) && auto.issues[0].checks.some((c) => c.check === "overflow"),
      `התיקון האוטומטי אחרי העיצוב מחדש — רק על השקופית שעוצבה מחדש (${JSON.stringify(auto?.issues)})`);
    await settle(page);
    ok(fixes.length === before + 2, `אחרי זה — אין עוד בקשות (${fixes.length - before})`);
    ok(await redesignButton(page).count() === 0, "וכל השקופיות עדכניות — אין כפתור");
    const last = renders.at(-1);
    ok(last.design.slides[ID1].content_hash === slideContentHash(last.deck.slides[0]) && last.design.slides[newId].css === "" && last.design.slides[ID3].css === broken(ID3),
      "בעיצוב שבעורך: שקופית 1 בנוסח החדש, השקופית החדשה מתוקנת, ושקופית 3 המקורית כמו שהייתה");
    ok(await page.getByText("4 מתוך 4 שקופיות עוצבו", { exact: true }).isVisible(), "ליד שם הכיוון — 4 מתוך 4 עוצבו");
  });

  // B. שקופית שנערכה בזמן העיצוב מחדש — לא מקבלת אותו
  await scenario("B", async (ctx) => {
    const { gate, release } = gated();
    const { page, renders, fixes, status } = await open(ctx, { gate, fix: (body) => fixReply(body, (s) => mockSlide(s)) });
    await settle(page);
    await editTitle(page, 1);
    await editTitle(page, 2);
    await redesignButton(page).getByText("עיצוב מחדש (2)").waitFor({ timeout: 30_000 });
    await redesignButton(page).click();
    await until(() => fixes.length === 1, "בקשת העיצוב מחדש");
    await status.getByText("מעצבים מחדש את שקופיות 1 ו-2", { exact: true }).waitFor();
    ok(true, "בזמן הבקשה — הודעה עם מספרי השקופיות");
    // השורה של "ה-AI עובד" (ThinkingText): שלוש נקודות שקורא מסך לא מקריא, הטקסט הנגיש בלי "...", והברק נחתך לצורת הטקסט —
    // בלי background-clip: text הטקסט (color: transparent) היה נעלם לגמרי
    const dots = status.locator(".mk-thinking-dot");
    const clip = await status.locator(".mk-thinking").evaluate((el) => getComputedStyle(el).backgroundClip || getComputedStyle(el).webkitBackgroundClip);
    ok(await dots.count() === 3 && await status.locator('.mk-thinking-dot:not([aria-hidden="true"])').count() === 0
      && (await status.innerText()).trim() === "מעצבים מחדש את שקופיות 1 ו-2" && clip === "text",
      `בזמן הבקשה — נקודות קופצות מוסתרות מקורא מסך, הטקסט הנגיש בלי נקודות, והברק על הטקסט (${clip})`);
    await editTitle(page, 2, " שוב");
    release();
    await status.getByText("עוצבה מחדש שקופית 1. שקופית 2 נערכה בזמן העיצוב מחדש, ולכן נשארה בלי העיצוב החדש.").waitFor({ timeout: 30_000 });
    await settle(page);
    const last = renders.at(-1);
    ok(last.deck.slides[1].title === "הבעיה חדשה שוב" && last.design.slides[ID2].content_hash === slideContentHash(GEN.slides[1]),
      "העריכה נשמרה, ובשקופית 2 נשאר העיצוב הקודם");
    ok(last.design.slides[ID1].content_hash === slideContentHash(last.deck.slides[0]), "שקופית 1 קיבלה את העיצוב החדש");
    await redesignButton(page).getByText("עיצוב מחדש (1)").waitFor({ timeout: 30_000 });
    ok(fixes.length === 1, `ושקופית 2 נשארת בכפתור — "עיצוב מחדש (1)", בלי בקשה נוספת (${fixes.length})`);
  });

  // C. שקופית שלא חזרה מהמעצב, ואחר כך שגיאה מהשרת
  await scenario("C", async (ctx) => {
    let fail = false;
    // השקופית השנייה לא חוזרת: לא ב-replaced, והעיצוב שלה כמו שהיה — כמו מעצב שהשמיט אותה
    const fix = (body) => {
      if (fail) return { status: 429, body: { error: "הגעתם לתקרת השימוש היומית." } };
      const r = fixReply(body, (s) => mockSlide(s));
      const skip = body.issues[1].slide_id;
      return { ...r, replaced: r.replaced.filter((id) => id !== skip), design: { ...r.design, slides: { ...r.design.slides, [skip]: body.design.slides[skip] } } };
    };
    const { page, renders, fixes, status } = await open(ctx, { fix });
    await settle(page);
    await editTitle(page, 1);
    await editTitle(page, 3);
    await redesignButton(page).getByText("עיצוב מחדש (2)").waitFor({ timeout: 30_000 });
    await redesignButton(page).click();
    await status.getByText("עוצבה מחדש שקופית 1. שקופית 3 לא עוצבה מחדש. נסו שוב.").waitFor({ timeout: 30_000 });
    ok(true, "שקופית שלא חזרה מהמעצב — הודעה שלא עוצבה מחדש");
    await redesignButton(page).getByText("עיצוב מחדש (1)").waitFor({ timeout: 30_000 });
    await settle(page);
    fail = true;
    const rendered = renders.length;
    await redesignButton(page).click();
    await status.getByText("העיצוב מחדש לא הצליח. נסו שוב. הגעתם לתקרת השימוש היומית.").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    ok(renders.length === rendered && fixes.length === 2, `שגיאה מהשרת — הודעה, והעיצוב לא משתנה (הרכבות חדשות: ${renders.length - rendered})`);
    ok(await redesignButton(page).getByText("עיצוב מחדש (1)").isVisible(), "והכפתור נשאר, לניסיון נוסף");
  });

  // D. ההוספה וההסרה בגבולות, ובמקום הנכון
  await scenario("D", async (ctx) => {
    const { page, renders } = await open(ctx);
    await settle(page);
    // הסרה של שקופית: הספירה ליד שם הכיוון היא של השקופיות שבמצגת, ולא של כל מה שבעיצוב
    await page.getByRole("button", { name: "הסרת שקופית" }).click();
    ok(await page.getByText("2 מתוך 2 שקופיות עוצבו", { exact: true }).isVisible(), "אחרי הסרה של שקופית — 2 מתוך 2 עוצבו");
    const blockType = page.getByLabel("סוג הבלוק");
    const addBlock = page.getByRole("button", { name: "הוספת בלוק" });
    // נקודות: 2 ← 5, וכפתור ההוספה נעלם; הסרה ← 2, וכפתורי ההסרה נעלמים
    await blockType.selectOption("points");
    await addBlock.click();
    await page.getByLabel("נקודה 1 (2)", { exact: true }).fill("א");
    await page.getByLabel("נקודה 2 (2)", { exact: true }).fill("ב");
    const addPoint = page.getByRole("button", { name: "הוספת נקודה (2)" });
    for (let i = 0; i < 3; i++) await addPoint.click();
    const removePoint = page.getByRole("button", { name: /^הסרת נקודה \d \(2\)$/ });
    ok(await addPoint.count() === 0 && await removePoint.count() === 5, "5 נקודות — אין כפתור הוספה, ויש 5 כפתורי הסרה");
    await page.getByRole("button", { name: "הסרת נקודה 1 (2)" }).click();
    ok(await page.getByLabel("נקודה 1 (2)", { exact: true }).inputValue() === "ב", "אחרי הסרה של נקודה 1 — הנקודה הראשונה היא \"ב\" (הטקסט עובר עם הפריט)");
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "הסרת נקודה 1 (2)" }).click();
    ok(await removePoint.count() === 0 && await addPoint.count() === 1, "2 נקודות — אין כפתור הסרה");
    // בלוקים: 3 ← הכפתור והבחירה נעולים; הסרה ← 1, וכפתורי ההסרה נעלמים
    await blockType.selectOption("comparison");
    await addBlock.click();
    ok(await addBlock.isDisabled() && await blockType.isDisabled() && await page.getByRole("button", { name: /^הסרת הבלוק \d$/ }).count() === 3, "3 בלוקים — ההוספה נעולה, ולכל בלוק כפתור הסרה");
    // ההשוואה (בלוק 3): פריט לעמודה 2 ועמודה שלישית
    await page.getByRole("button", { name: "הוספת פריט לעמודה 2 (3)" }).click();
    await page.getByRole("button", { name: "הוספת עמודה (3)" }).click();
    await until(() => { const b = renders.at(-1).deck.slides[0].blocks[2]; return b?.type === "comparison" && b.columns.length === 3; }, "הרכבה עם שלוש עמודות");
    const cmp = renders.at(-1).deck.slides[0].blocks[2];
    ok(cmp.columns.map((c) => c.items.length).join() === "1,2,1", `הפריט נוסף לעמודה 2 (${cmp.columns.map((c) => c.items.length).join()})`);
    await page.getByRole("button", { name: "הסרת הבלוק 1" }).click();
    await page.getByRole("button", { name: "הסרת הבלוק 1" }).click();
    ok(await page.getByRole("button", { name: /^הסרת הבלוק/ }).count() === 0 && !(await addBlock.isDisabled()), "בלוק אחד — אין כפתור הסרה, וההוספה פתוחה");
    // גרף ותהליך: נקודה לסדרה 1, סדרה שנייה, שלב שלישי
    await blockType.selectOption("data");
    await addBlock.click();
    await page.getByRole("button", { name: "הוספת נקודה לסדרה 1 (2)" }).click();
    await page.getByRole("button", { name: "הוספת סדרה (2)" }).click();
    await blockType.selectOption("process");
    await addBlock.click();
    await page.getByRole("button", { name: "הוספת שלב (3)" }).click();
    await until(() => renders.at(-1).deck.slides[0].blocks.length === 3 && renders.at(-1).deck.slides[0].blocks[2].steps?.length === 3, "הרכבה עם התהליך");
    const [, data, process] = renders.at(-1).deck.slides[0].blocks;
    ok(data.series.map((s) => s.points.length).join() === "2,1" && process.steps.length === 3, `הנקודה נוספה לסדרה 1, ונוספו סדרה ושלב (${data.series.map((s) => s.points.length).join()})`);
    // שקופיות: עד 30, ואז הכפתור נעול. כל שקופית חדשה נוספת אחרי הנוכחית ונבחרת — מ-1 (שתי שקופיות אחרי ההסרה) עד 29
    const addSlide = page.getByRole("button", { name: "שקופית חדשה" });
    for (let i = GEN.slides.length - 1; i < 30; i++) await addSlide.click();
    ok(await addSlide.isDisabled() && await page.getByText("29 / 30", { exact: true }).isVisible(), "30 שקופיות — ההוספה נעולה");
    await until(() => renders.at(-1).deck.slides.length === 30, "הרכבה עם 30 שקופיות");
    ok(renders.every((r) => isDeckOutline(r.deck)), `כל מצגת שנשלחה להרכבה עוברת את הבדיקה של השרת (${renders.length})`);
  });
} finally {
  await browser.close();
}
