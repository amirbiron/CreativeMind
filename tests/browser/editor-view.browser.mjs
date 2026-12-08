/*
 * מדידה בדפדפן של ארבעת הפערים מול Ck בעורך המסמכים (פתק "CreativeMind — עורך המסמכים: ארבעה פערים מול Ck"):
 *
 * 1. עורך המקור — כיוון לכל שורה (dir="auto" + unicode-bidi: plaintext, השיטה של Markdown-Docs). בתיבת טקסט אין
 *    צמתי טקסט שאפשר למדוד ב-Range, ולכן נמדדים הפיקסלים עצמם: צילום של התיבה, ולכל שורה — איפה הדיו שלה
 *    מתחיל ונגמר. שורה שהדיו שלה צמוד לקצה השמאלי מיושרת לשמאל.
 * 2. גלילה מקבילה לפי אחוזים במצב מפוצל — גלילה אמיתית בגלגלת מעל כל צד, בשני הכיוונים, ובלי הד.
 * 3. תג השפה בבלוק קוד — משמאל, בבועה, וכפתור ההעתקה מימין.
 * 4. טבלה רחבה — מילה קצרה בעמודה הראשונה לא נשברת, ויש גלילה לרוחב. ובמקביל: פסקה, פריט רשימה, ציטוט, כותרת
 *    של תיבת הסבר וכותרת של קיפול עדיין שוברים מחרוזת ארוכה בלי רווחים, ולא גולשים.
 *
 * לכל טענה יש ריצת בקרה: מוטציה בעמוד שמחזירה את הבאג, והטענה חייבת ליפול בה. בנוסף, הסקריפט הורץ על הקוד
 * שלפני השינוי (ראו תיאור ה-PR).
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/editor-view.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const DOC_ID = "11111111-1111-4111-8111-111111111111";
const EDITOR = 'textarea[aria-label="תוכן המסמך ב-Markdown"]';
const PANE = '[data-preview-pane]';

// מסמך קצר לעורך המקור: כל שורה קצרה מספיק כדי לא להישבר, והתיבה לא נגללת
const EDITOR_DOC = [
  "# כותרת המסמך",
  "",
  "פסקה בעברית עם `code` באמצע.",
  "",
  "```python",
  "def foo():",
  "    return 1",
  "```",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[התחלה] --> B[סוף]",
  "```",
  "",
  "שורה עברית אחרי הקוד",
  "",
  "- [x] משימה שסומנה",
  "::: info",
  "שורה אחרונה בעברית",
];
// הצד הצפוי לכל שורה (null — שורה ריקה, לא נמדדת). 16 ו-17 הן המחיר הידוע של השיטה: הן נמדדות ומדווחות, לא נאכפות
const EDITOR_EXPECT = ["right", null, "right", null, "left", "left", "left", "left", null, "left", "left", "left", "left", null, "right", null, "info", "info", "right"];

// מסמך ארוך לגלילה, לטבלה ולבלוקי הקוד: תרשימים, טבלה רחבה, קוד ארוך ומשימות לאורך כל המסמך
function longDoc() {
  const out = ["# מסמך ארוך לבדיקת הגלילה", ""];
  for (let s = 1; s <= 6; s++) {
    out.push(`## סעיף ${s}`, "");
    for (let p = 0; p < 4; p++) out.push(`פסקה ${p + 1} בסעיף ${s}: טקסט עברי רגיל שממלא שורה או שתיים בתצוגה, כדי שיהיה מה לגלול בשני הצדדים.`, "");
    out.push(`- [ ] משימה בסעיף ${s}`, "");
    if (s % 2 === 1) {
      out.push("```mermaid", "flowchart TD", `  A${s}[התחלה ${s}] --> B${s}[שלב]`, `  B${s} --> C${s}[עוד שלב]`, `  C${s} --> D${s}[סוף]`, "```", "");
    }
    if (s === 2) {
      out.push(
        "| שם | Identifier | Description | Owner | Status | Priority | Created | Updated |",
        "|---|---|---|---|---|---|---|---|",
        "| שלום | someVeryLongIdentifierName | AnotherLongDescriptionWord | maintainer@example | inProgress | importantPriority | 2026-12-08 | 2026-12-09 |",
        "| בית | otherIdentifierValue | YetAnotherLongWordHere | reviewer@example | completed | lowPriorityValue | 2026-11-01 | 2026-11-02 |",
        "",
      );
    }
    if (s === 3) {
      out.push("```python");
      for (let i = 0; i < 40; i++) out.push(`value_${i} = compute(${i})  # שורה ${i}`);
      out.push("```", "");
    }
    if (s === 4) {
      out.push("````text", "הסבר בעברית לפני הדוגמה:", "```python", "def foo():", "    return 1", "```", "סוף ההסבר", "````", "");
    }
  }
  const long = "a".repeat(220);
  out.push("## מחרוזות ארוכות", "", `פסקה: ${long}`, "", `- פריט: ${long}`, "", `> ציטוט: ${long}`, "", "::: info", "תוכן", ":::", "", `::: details כותרת${long}`, "תוכן", ":::", "");
  return out.join("\n");
}
const LONG_DOC = longDoc();

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "OK  " : "XX  "} ${name}${detail ? "  — " + detail : ""}`);
}
function info(name, detail) {
  console.log(`--  ${name}  — ${detail}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e)));
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });

// ---------- API מדומה ----------
const server = { title: "בדיקה.md", content: EDITOR_DOC.join("\n"), revision: 1 };
await page.route("**/api/**", async (route) => {
  const req = route.request();
  const path = new URL(req.url()).pathname;
  const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (path === `/api/documents/${DOC_ID}` && req.method() === "GET") {
    return json(200, { document: { id: DOC_ID, title: server.title, content: server.content, project_id: null, revision: server.revision, created_at: "2026-12-01T10:00:00Z", updated_at: new Date().toISOString() } });
  }
  if (path === `/api/documents/${DOC_ID}` && req.method() === "PATCH") {
    const body = req.postDataJSON();
    if (body.action === "save") { server.content = body.content; server.revision++; return json(200, { revision: server.revision, updated_at: new Date().toISOString() }); }
    return json(200, {});
  }
  if (path === `/api/documents/${DOC_ID}/versions`) return json(200, { versions: [] });
  if (path === "/api/projects") return json(200, { projects: [] });
  if (path === "/api/account") return json(401, { error: "יש להתחבר" });
  return json(404, { error: "not mocked: " + path });
});

async function openDoc(content, { preview = true } = {}) {
  server.content = content;
  server.revision = 1;
  await page.goto(`${BASE}/documents/${DOC_ID}`);
  await page.waitForSelector(EDITOR);
  if (!preview) return;
  if (/^# /m.test(content)) await page.waitForSelector(".md-content h1");
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
  // הרצה על הקוד שלפני השינוי (ריצת הבקרה): שם אין data-preview-pane, והמכל של התצוגה הוא ההורה של .md-content
  await page.evaluate(() => {
    if (!document.querySelector("[data-preview-pane]")) document.querySelector(".md-content")?.parentElement?.setAttribute("data-preview-pane", "");
  });
}

/*
 * הדיו של כל שורה בתיבת הטקסט: צילום של התיבה (בלי פוקוס, כדי שהסמן ומסגרת הפוקוס לא ייכנסו), ולכל רצועה בגובה
 * שורה — הפיקסל הכהה הראשון והאחרון. כהה = כל שלושת הערוצים מתחת ל-110: הטקסט בצבע #000141, וקו אדום של בדיקת
 * איות (R=255) לא נספר. ה-placeholder בצבע #7c7259, ולכן נמדד בסף בהיר יותר. המרווח מכל צד נמדד מקצה אזור התוכן (בלי מסגרת וריפוד).
 */
async function lineInk(lineCount, dark = 110) {
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur());
  const box = page.locator(EDITOR);
  const meta = await box.evaluate((t) => {
    const cs = getComputedStyle(t);
    return { padTop: parseFloat(cs.paddingTop), padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight), bt: parseFloat(cs.borderTopWidth), bl: parseFloat(cs.borderLeftWidth), br: parseFloat(cs.borderRightWidth), lh: parseFloat(cs.lineHeight), scrollTop: t.scrollTop, sb: t.offsetWidth - t.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) };
  });
  const png = await box.screenshot({ animations: "disabled", caret: "hide" });
  return page.evaluate(async ({ b64, meta, lineCount, dark }) => {
    const blob = await (await fetch("data:image/png;base64," + b64)).blob();
    const bmp = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    const { data, width } = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const out = [];
    for (let i = 0; i < lineCount; i++) {
      const y0 = Math.round(meta.bt + meta.padTop + i * meta.lh - meta.scrollTop) + 2;
      const y1 = Math.round(y0 + meta.lh) - 4;
      let min = Infinity, max = -Infinity;
      for (let y = y0; y < y1; y++) {
        for (let x = 0; x < width; x++) {
          const k = (y * width + x) * 4;
          if (Math.max(data[k], data[k + 1], data[k + 2]) < dark) { if (x < min) min = x; if (x > max) max = x; }
        }
      }
      out.push(min === Infinity ? null : { left: min - meta.bl - meta.padL, right: width - 1 - max - meta.br - meta.padR });
    }
    return { lines: out, scrollbar: meta.sb };
  }, { b64: png.toString("base64"), meta, lineCount, dark });
}
// צד של שורה: הקצה הקרוב צמוד (פחות מ-40px — מספיק להזחה של ארבעה רווחים), והרחוק רחוק ממנו בהרבה
const sideOf = (ink) => !ink ? null : ink.left < 40 && ink.right > ink.left + 40 ? "left" : ink.right < 40 && ink.left > ink.right + 40 ? "right" : "unclear";

// ================= 1. עורך המקור =================
await openDoc(EDITOR_DOC.join("\n"));
const style = await page.locator(EDITOR).evaluate((t) => { const cs = getComputedStyle(t); return { dir: t.getAttribute("dir"), direction: cs.direction, bidi: cs.unicodeBidi }; });
check("עורך: dir=auto ו-unicode-bidi: plaintext על תיבת המקור", style.dir === "auto" && style.bidi === "plaintext", JSON.stringify(style));
check("עורך: מסמך שנפתח בעברית — כיוון התיבה rtl", style.direction === "rtl", style.direction);

async function measureEditorLines(prefix) {
  const { lines } = await lineInk(EDITOR_DOC.length);
  const sides = lines.map(sideOf);
  const bad = [];
  EDITOR_EXPECT.forEach((want, i) => {
    if (want === "left" || want === "right") { if (sides[i] !== want) bad.push(`${i}:${JSON.stringify(EDITOR_DOC[i])}=${sides[i]}`); }
  });
  const code = [4, 5, 6, 7, 9, 10, 11, 12];
  const text = [0, 2, 14, 18];
  check(`${prefix}עורך: שורות בלוק הקוד, כולל הגדרות ו-\`\`\`mermaid, מיושרות לשמאל`, code.every((i) => sides[i] === "left"), code.map((i) => `${i}=${sides[i]}`).join(" "));
  check(`${prefix}עורך: שורות הטקסט העבריות שסביבן מיושרות לימין`, text.every((i) => sides[i] === "right"), text.map((i) => `${i}=${sides[i]}`).join(" "));
  return { sides, bad, lines };
}
const editorBase = await measureEditorLines("");
info("עורך: המחיר הידוע של השיטה", `"- [x] משימה שסומנה"=${editorBase.sides[16]}, "::: info"=${editorBase.sides[17]}`);
{
  // הסמן בשורה ריקה (שורה 15, אחרי "שורה עברית אחרי הקוד"): צילום עם הסמן, והדיו היחיד בשורה הוא הסמן
  await page.locator(EDITOR).evaluate((t) => { const v = t.value.split("\n"); let i = 0; for (let k = 0; k < 15; k++) i += v[k].length + 1; t.focus(); t.setSelectionRange(i, i); });
  const meta = await page.locator(EDITOR).evaluate((t) => { const cs = getComputedStyle(t); return { top: parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop) + 15 * parseFloat(cs.lineHeight), lh: parseFloat(cs.lineHeight), w: t.clientWidth }; });
  const png = await page.locator(EDITOR).screenshot({ caret: "initial", animations: "allow" });
  const x = await page.evaluate(async ({ b64, meta }) => {
    const bmp = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height); const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0);
    const { data, width } = ctx.getImageData(0, 0, bmp.width, bmp.height);
    for (let y = Math.round(meta.top) + 2; y < meta.top + meta.lh - 2; y++) for (let xx = 0; xx < width; xx++) { const k = (y * width + xx) * 4; if (Math.max(data[k], data[k + 1], data[k + 2]) < 110) return xx; }
    return null;
  }, { b64: png.toString("base64"), meta });
  info("עורך: הסמן בשורה ריקה אחרי שורה עברית", x === null ? "לא נמצא" : x < meta.w / 2 ? `משמאל (x=${x})` : `מימין (x=${x})`);
}

// בקרה: בלי plaintext (המצב הישן) שורות הקוד חייבות לקפוץ ימינה
{
  await page.locator(EDITOR).evaluate((t) => { t.style.unicodeBidi = "normal"; t.setAttribute("dir", "rtl"); });
  const before = results.length;
  await measureEditorLines("[בקרה: dir=rtl בלי plaintext] ");
  const fresh = results.splice(before);
  check('ריצת בקרה "dir=rtl בלי plaintext": שורות הקוד נופלות, שורות הטקסט עוברות', !fresh[0].ok && fresh[1].ok, fresh.map((r) => `${r.ok ? "OK" : "XX"} ${r.detail}`).join(" | "));
}

// מידע (לא נאכף): מסמך ריק, ומסמך שהתו החזק הראשון בו לטיני
await openDoc("");
const emptyState = await page.locator(EDITOR).evaluate((t) => ({ direction: getComputedStyle(t).direction, placeholder: getComputedStyle(t, "::placeholder").direction }));
const emptyInk = await lineInk(3, 150);
info("עורך ריק", `כיוון התיבה=${emptyState.direction}; ה-placeholder: שורה 0=${sideOf(emptyInk.lines[0])}, שורה 2=${sideOf(emptyInk.lines[2])}`);
await page.locator(EDITOR).click();
await page.keyboard.type("א");
const typed = await page.locator(EDITOR).evaluate((t) => getComputedStyle(t).direction);
info("עורך ריק אחרי אות עברית אחת", `כיוון התיבה=${typed}`);
await openDoc("Intro in English\n\nפסקה בעברית\n\n```\n}\n```");
const latinFirst = await lineInk(7);
info("מסמך שנפתח באנגלית", `כיוון התיבה=${await page.locator(EDITOR).evaluate((t) => getComputedStyle(t).direction)}; צדדים=${latinFirst.lines.map(sideOf).join(",")}`);

// ================= 2–4. מסמך ארוך במצב מפוצל =================
await openDoc(LONG_DOC);
check("בקרת שפיות: מצב מפוצל", await page.locator('button[aria-pressed="true"]', { hasText: "מפוצל" }).count() === 1);

const STATE = `() => {
  const e = document.querySelector('${EDITOR}');
  const p = document.querySelector('${PANE}') || document.querySelector('.md-content').parentElement;
  const r = (el) => { const room = el.scrollHeight - el.clientHeight; return room > 0 ? el.scrollTop / room : null; };
  return { eTop: e.scrollTop, pTop: p.scrollTop, rE: r(e), rP: r(p), eH: e.clientHeight, pH: p.clientHeight, eSH: e.scrollHeight, pSH: p.scrollHeight,
    eRect: e.getBoundingClientRect().toJSON(), pRect: p.getBoundingClientRect().toJSON(), vh: innerHeight };
}`;
const state = () => page.evaluate(`(${STATE})()`);
const settle = () => page.waitForTimeout(450);
const close = (a, b) => a !== null && b !== null && Math.abs(a - b) < 0.02;

// ---------- 2. גלילה מקבילה ----------
async function measureScroll(prefix) {
  const s0 = await state();
  check(`${prefix}גלילה: לשני הצדדים גובה קבוע וגלילה משלהם`, s0.eSH > s0.eH + 50 && s0.pSH > s0.pH + 50 && Math.abs(s0.eRect.height - s0.pRect.height) < 40, JSON.stringify({ eH: s0.eH, eSH: s0.eSH, pH: s0.pH, pSH: s0.pSH }));
  check(`${prefix}גלילה: החלונות נכנסים במסך מתחת לכותרת הדביקה`, s0.pRect.height <= s0.vh - 64 && s0.eRect.height <= s0.vh - 64, `גובה ${Math.round(s0.pRect.height)} מתוך ${s0.vh}`);

  // גלגלת מעל העורך
  const eBox = await page.locator(EDITOR).boundingBox();
  await page.evaluate(() => window.scrollTo(0, document.querySelector('[data-preview-pane]')?.getBoundingClientRect().top + scrollY - 80 || 0));
  await page.mouse.move(eBox.x + eBox.width / 2, Math.min(eBox.y + 200, 700));
  await page.mouse.wheel(0, 700);
  await settle();
  const s1 = await state();
  check(`${prefix}גלילה: גלגלת מעל העורך מזיזה את התצוגה לאותו אחוז`, s1.eTop > 0 && close(s1.rE, s1.rP), `עורך ${s1.rE?.toFixed(3)} · תצוגה ${s1.rP?.toFixed(3)}`);
  await settle();
  const s1b = await state();
  check(`${prefix}גלילה: אחרי שהגלילה נעצרה אין תזוזה נוספת (אין הד)`, s1b.eTop === s1.eTop && s1b.pTop === s1.pTop, `${s1.eTop}→${s1b.eTop} · ${s1.pTop}→${s1b.pTop}`);

  // גלגלת מעל התצוגה
  const pBox = await page.locator(PANE).boundingBox().catch(() => null);
  if (pBox) {
    await page.mouse.move(pBox.x + pBox.width / 2, Math.min(pBox.y + 200, 700));
    await page.mouse.wheel(0, 900);
    await settle();
  }
  const s2 = await state();
  check(`${prefix}גלילה: גלגלת מעל התצוגה מזיזה את העורך לאותו אחוז`, s2.pTop > s1.pTop && s2.eTop > s1.eTop && close(s2.rE, s2.rP), `עורך ${s2.rE?.toFixed(3)} · תצוגה ${s2.rP?.toFixed(3)}`);

  // קצוות
  await page.mouse.move(eBox.x + eBox.width / 2, Math.min(eBox.y + 200, 700));
  await page.mouse.wheel(0, 100000);
  await settle();
  const s3 = await state();
  check(`${prefix}גלילה: העורך בסוף — גם התצוגה בסוף`, s3.rE !== null && s3.rE > 0.999 && s3.rP > 0.995, `עורך ${s3.rE?.toFixed(3)} · תצוגה ${s3.rP?.toFixed(3)}`);
  if (pBox) {
    await page.mouse.move(pBox.x + pBox.width / 2, Math.min(pBox.y + 200, 700));
    await page.mouse.wheel(0, -100000);
    await settle();
  }
  const s4 = await state();
  check(`${prefix}גלילה: התצוגה בהתחלה — גם העורך בהתחלה`, s4.pTop === 0 && s4.eTop === 0, `${s4.eTop} · ${s4.pTop}`);

  // הצד שלא מוביל לא מחזיר הד: העורך מוביל, והתצוגה זזה בלי מגע משתמש — העורך נשאר במקומו
  await page.mouse.move(eBox.x + eBox.width / 2, Math.min(eBox.y + 200, 700));
  await page.mouse.wheel(0, 400);
  await settle();
  const s5 = await state();
  await page.evaluate(() => { const p = document.querySelector('[data-preview-pane]'); if (p) p.scrollTop += 300; });
  await settle();
  const s6 = await state();
  check(`${prefix}גלילה: כשהעורך מוביל, תזוזה של התצוגה לא חוזרת אליו כהד`, s5.eTop > 0 && s6.eTop === s5.eTop && s6.pTop !== s5.pTop, `עורך ${s5.eTop}→${s6.eTop} · תצוגה ${s5.pTop}→${s6.pTop}`);
}
await measureScroll("");

// רינדור מחדש: סימון משימה בתצוגה ואות בעורך — אחרי הרינדור (כולל התרשימים) הצדדים שוב מסונכרנים, בלי קפיצה
{
  // גלגלת מעל התצוגה עד שתיבת משימה מאמצע המסמך באמצע החלון (התצוגה מובילה)
  const pBox = await page.locator(PANE).boundingBox();
  const delta = await page.evaluate(() => {
    const pane = document.querySelector("[data-preview-pane]");
    const r = pane.getBoundingClientRect();
    const box = pane.querySelectorAll("input.task-list-item-checkbox")[2];
    return Math.round(box.getBoundingClientRect().top - r.top - r.height / 2);
  });
  await page.mouse.move(pBox.x + pBox.width / 2, Math.min(pBox.y + 200, 700));
  await page.mouse.wheel(0, delta);
  await settle();
  const before = await state();
  const boxHandle = await page.evaluateHandle(() => {
    const pane = document.querySelector('[data-preview-pane]');
    const r = pane.getBoundingClientRect();
    return Array.from(pane.querySelectorAll("input.task-list-item-checkbox")).find((b) => { const br = b.getBoundingClientRect(); return br.top > r.top + 10 && br.bottom < r.bottom - 10; }) || null;
  });
  const visible = await boxHandle.evaluate((b) => !!b);
  if (visible) {
    await boxHandle.asElement().click();
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]').value.includes("- [x] משימה"));
    await page.waitForTimeout(400);
    await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
    await settle();
  }
  const after = await state();
  check("גלילה: סימון משימה בתצוגה — אחרי הרינדור הצדדים מסונכרנים והתצוגה לא קפצה", visible && close(after.rE, after.rP) && Math.abs(after.pTop - before.pTop) < 40, `נראית=${visible} · עורך ${after.rE?.toFixed(3)} · תצוגה ${after.rP?.toFixed(3)} · ${before.pTop}→${after.pTop}`);

  const eBox = await page.locator(EDITOR).boundingBox();
  await page.mouse.click(eBox.x + eBox.width / 2, Math.min(eBox.y + 150, 600));
  const beforeType = await state();
  await page.keyboard.type("x");
  await page.waitForTimeout(400);
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
  await settle();
  const afterType = await state();
  check("גלילה: הקלדה בעורך — אחרי הרינדור הצדדים מסונכרנים והעורך לא זז", close(afterType.rE, afterType.rP) && afterType.eTop === beforeType.eTop, `עורך ${afterType.rE?.toFixed(3)} · תצוגה ${afterType.rP?.toFixed(3)} · ${beforeType.eTop}→${afterType.eTop}`);
  await page.keyboard.press("Backspace");
}

// רינדור מחדש קרוב לסוף: בזמן הרינדור כל תרשים מתחלף בתיבת "טוען" נמוכה, המסמך מתקצר, והדפדפן חותך את מיקום
// הגלילה של התצוגה. החיתוך הזה הוא אירוע גלילה בלי משתמש — אסור לו להזיז את העורך (ההשהיה ב-scroll-sync.ts)
{
  const pBox = await page.locator(PANE).boundingBox();
  await page.mouse.move(pBox.x + pBox.width / 2, Math.min(pBox.y + 200, 700));
  await page.mouse.wheel(0, 100000);
  await settle();
  // קצת מעל הסוף, כדי שהחיתוך יזיז את המיקום (בסוף עצמו האחוז נשאר 100% גם אחרי חיתוך)
  await page.mouse.wheel(0, -250);
  await settle();
  const before = await state();
  const boxHandle = await page.evaluateHandle(() => {
    const pane = document.querySelector("[data-preview-pane]");
    const r = pane.getBoundingClientRect();
    return Array.from(pane.querySelectorAll("input.task-list-item-checkbox")).reverse().find((b) => { const br = b.getBoundingClientRect(); return br.top > r.top + 10 && br.bottom < r.bottom - 10; }) || null;
  });
  const visible = await boxHandle.evaluate((b) => !!b);
  let shrunk = null;
  if (visible) {
    // כמה המסמך התקצר באמצע הרינדור — כדי לדעת שהתרחיש באמת קרה
    await page.evaluate(() => {
      const pane = document.querySelector("[data-preview-pane]");
      window.__minSH = pane.scrollHeight;
      window.__clampObs = new MutationObserver(() => { window.__minSH = Math.min(window.__minSH, pane.scrollHeight); });
      window.__clampObs.observe(pane, { subtree: true, childList: true, attributes: true });
    });
    await boxHandle.asElement().click();
    await page.waitForTimeout(400);
    await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
    await settle();
    shrunk = await page.evaluate(() => { window.__clampObs.disconnect(); return document.querySelector("[data-preview-pane]").scrollHeight - window.__minSH; });
  }
  const after = await state();
  info("גלילה: כמה התצוגה התקצרה באמצע הרינדור", `${shrunk}px (המרחק מהסוף לפני הסימון: ${before.pSH - before.pH - before.pTop}px)`);
  check("גלילה: סימון משימה קרוב לסוף — העורך לא זז, והתצוגה חוזרת למקומה אחרי הרינדור", visible && after.eTop === before.eTop && Math.abs(after.pTop - before.pTop) < 40, `נראית=${visible} · עורך ${before.eTop}→${after.eTop} · תצוגה ${before.pTop}→${after.pTop}`);
}

// מידע: כמה רחוק כותרת באמצע המסמך מנקודת הקריאה של הצד השני (סנכרון לפי אחוזים אינו מדויק לבלוק גבוה)
{
  const off = await page.evaluate(() => {
    const e = document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]');
    const pane = document.querySelector('[data-preview-pane]');
    if (!pane) return null;
    // מיקום שורת המקור בתיבה, דרך עותק נסתר באותו רוחב ובאותו סגנון (קירוב: פריסת תיבת טקסט היא אותה פריסה)
    const cs = getComputedStyle(e);
    const mirror = document.createElement("div");
    for (const k of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "boxSizing", "direction", "unicodeBidi", "tabSize"]) mirror.style[k] = cs[k];
    Object.assign(mirror.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: e.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + "px", borderStyle: "solid" });
    const out = [];
    for (const title of ["## סעיף 3", "## סעיף 5", "## מחרוזות ארוכות"]) {
      const at = e.value.indexOf(title);
      mirror.textContent = e.value.slice(0, at);
      const mark = document.createElement("span");
      mark.textContent = "|";
      mirror.append(mark);
      document.body.append(mirror);
      const lineY = mark.offsetTop - parseFloat(cs.paddingTop) - parseFloat(cs.borderTopWidth);
      mirror.remove();
      e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      e.scrollTop = lineY;
      e.dispatchEvent(new Event("scroll"));
      const h = Array.from(pane.querySelectorAll("h2")).find((x) => x.textContent.includes(title.slice(3)));
      out.push(`${title.slice(3)}: ${Math.round(h.getBoundingClientRect().top - pane.getBoundingClientRect().top)}px`);
    }
    return out.join(" · ");
  });
  info("גלילה: הכותרת בתצוגה כשהשורה שלה בראש העורך (0 = מדויק)", String(off));
}

// גלילה בתצוגה באמצע רינדור: העורך מוביל (הקלדה), הרינדור מתחיל, והמשתמש גולל בתצוגה כשהתרשימים עוד בטעינה. בסוף
// הרינדור התצוגה נשארת איפה שהמשתמש השאיר אותה (לא נמשכת לפי העורך), והעורך מיושר לפיה. מסמך עם שמונה תרשימים: עם
// שלושה, הרינדור נגמר לפני שהגלגלת מסיימת לגלול, והתרחיש לא קורה באמצע רינדור (נמדד: אותה תוצאה עם הקוד שלפני התיקון)
{
  const parts = ["# מסמך עם הרבה תרשימים"];
  for (let s = 1; s <= 8; s++) {
    parts.push(`## סעיף ${s}`);
    for (let p = 0; p < 4; p++) parts.push(`פסקה ${p + 1} בסעיף ${s}: טקסט עברי שממלא שורה או שתיים.`);
    parts.push("```mermaid\nflowchart TD\n  A" + s + "[א] --> B" + s + "[ב]\n  B" + s + " --> C" + s + "[ג]\n  C" + s + " --> D" + s + "[ד]\n```");
  }
  await openDoc(parts.join("\n\n"));
  await page.evaluate(() => window.scrollTo(0, document.querySelector("[data-editor-grid]").getBoundingClientRect().top + scrollY - 70));
  const eBox = await page.locator(EDITOR).boundingBox();
  const pBox = await page.locator(PANE).boundingBox();
  await page.mouse.move(eBox.x + eBox.width / 2, Math.min(eBox.y + 300, 700));
  await page.mouse.wheel(0, 900);
  await settle();
  await page.mouse.click(eBox.x + eBox.width / 2, Math.min(eBox.y + 300, 700));
  await page.keyboard.type("y");
  await page.waitForFunction(() => document.querySelector('.md-mermaid[data-state="loading"]'), null, { timeout: 5000 });
  const atWheel = await page.evaluate(() => ({ pTop: document.querySelector("[data-preview-pane]").scrollTop, loading: document.querySelectorAll('.md-mermaid[data-state="loading"]').length }));
  await page.mouse.move(pBox.x + pBox.width / 2, Math.min(pBox.y + 300, 700));
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
  await settle();
  const after = await state();
  // 20px: מרווח לרעש (נמדד עד 5px); תצוגה שנמשכת לפי העורך זזה במסמך הזה כ-700px (נמדד: 892→1889)
  check("גלילה: גלילה בתצוגה באמצע רינדור — התצוגה לא נמשכת בסופו, והעורך מיושר לפיה", atWheel.loading > 0 && Math.abs(after.pTop - (atWheel.pTop + 300)) <= 20 && close(after.rE, after.rP), `תרשימים בטעינה בזמן הגלגלת=${atWheel.loading} · תצוגה ${atWheel.pTop}→${after.pTop} (צפוי ${atWheel.pTop + 300}) · עורך ${after.rE?.toFixed(3)} · תצוגה ${after.rP?.toFixed(3)}`);
}

// בקרה: התצוגה לא ניתנת להזזה מבחוץ — הטענה "גלגלת מעל העורך" חייבת ליפול
{
  await openDoc(LONG_DOC);
  await page.evaluate(() => {
    const p = document.querySelector('[data-preview-pane]');
    if (p) Object.defineProperty(p, "scrollTop", { configurable: true, get: () => 0, set: () => {} });
  });
  const before = results.length;
  await measureScroll("[בקרה: התצוגה לא זזה] ");
  const fresh = results.splice(before);
  const follow = fresh.find((r) => r.name.includes("גלגלת מעל העורך"));
  check('ריצת בקרה "התצוגה לא זזה": הטענה על גלגלת מעל העורך נופלת', follow && !follow.ok, follow && follow.detail);
}
// בקרה: בלי גובה קבוע (החלונות גדלים עם התוכן, כמו לפני השינוי) — הטענה על גובה קבוע חייבת ליפול
{
  await openDoc(LONG_DOC);
  await page.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = "[data-editor-grid] { height: auto !important; } [data-preview-pane], textarea { height: auto !important; max-height: none !important; overflow: visible !important; }";
    document.head.append(s);
  });
  const s = await state();
  const fixed = s.eSH > s.eH + 50 && s.pSH > s.pH + 50;
  check('ריצת בקרה "בלי גובה קבוע": הטענה על גלילה משלהם נופלת', !fixed, JSON.stringify({ eH: s.eH, eSH: s.eSH, pH: s.pH, pSH: s.pSH }));
}

// ---------- 3. תג השפה ----------
await openDoc(LONG_DOC);
async function measureLang(prefix) {
  const m = await page.evaluate(() => {
    const pane = document.querySelector('[data-preview-pane]') || document.querySelector(".md-content");
    const one = (pred) => {
      const block = Array.from(pane.querySelectorAll(".code-block")).find((b) => pred(b.querySelector("pre")));
      if (!block) return null;
      const h = block.querySelector(".md-code-header").getBoundingClientRect();
      const langEl = block.querySelector(".md-code-lang");
      const l = langEl.getBoundingClientRect();
      const c = block.querySelector(".md-copy-btn").getBoundingClientRect();
      const cs = getComputedStyle(langEl);
      const bg = cs.backgroundColor;
      return {
        label: langEl.textContent,
        langFromLeft: Math.round(l.left - h.left), copyFromRight: Math.round(h.right - c.right), langBeforeCopy: l.right < c.left,
        radius: parseFloat(cs.borderTopLeftRadius), height: l.height, padInline: parseFloat(cs.paddingLeft),
        bgVisible: bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent", bg,
        preDir: getComputedStyle(block.querySelector("pre")).direction,
        innerDir: block.querySelector(".rtl-code-ltr") ? getComputedStyle(block.querySelector(".rtl-code-ltr")).direction : null,
      };
    };
    return { py: one((pre) => pre.textContent.startsWith("value_0")), heb: one((pre) => pre.textContent.startsWith("הסבר בעברית")) };
  });
  for (const [k, name] of [["py", "בלוק python"], ["heb", "בלוק עברי עם גדר פנימית"]]) {
    const b = m[k];
    check(`${prefix}תג השפה (${name}): משמאל, וכפתור ההעתקה מימין`, b && b.langFromLeft < 24 && b.copyFromRight < 24 && b.langBeforeCopy, JSON.stringify(b && { label: b.label, langFromLeft: b.langFromLeft, copyFromRight: b.copyFromRight }));
    check(`${prefix}תג השפה (${name}): בועה — פינות עגולות לגמרי, רקע וריפוד`, b && b.radius >= b.height / 2 - 0.5 && b.bgVisible && b.padInline >= 8, JSON.stringify(b && { radius: b.radius, height: b.height, bg: b.bg, pad: b.padInline }));
  }
  check(`${prefix}בלוק עברי: עדיין מימין לשמאל, והדוגמה הפנימית משמאל לימין`, m.heb && m.heb.preDir === "rtl" && m.heb.innerDir === "ltr", JSON.stringify(m.heb && { pre: m.heb.preDir, inner: m.heb.innerDir }));
  check(`${prefix}בלוק python: משמאל לימין`, m.py && m.py.preDir === "ltr", m.py && m.py.preDir);
}
await measureLang("");
{
  // בקרה: פס הכותרת בכיוון העמוד ובלי בועה (המצב הישן)
  await page.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = ".md-content .md-code-header { direction: rtl !important; } .md-content .md-code-lang { background: none !important; border-radius: 0 !important; padding: 0 !important; }";
    s.id = "control-lang";
    document.head.append(s);
  });
  const before = results.length;
  await measureLang("[בקרה: תג השפה הישן] ");
  const fresh = results.splice(before);
  const failed = fresh.filter((r) => !r.ok).length;
  check('ריצת בקרה "תג השפה הישן": ארבע טענות התג נופלות, והכיוון של הבלוקים לא', failed === 4 && fresh.slice(4).every((r) => r.ok), fresh.map((r) => (r.ok ? "OK" : "XX")).join(" "));
  await page.evaluate(() => document.getElementById("control-lang")?.remove());
}

// ---------- 4. טבלה ושבירת מילים ----------
async function measureWrap(prefix) {
  const m = await page.evaluate(() => {
    const root = document.querySelector('[data-preview-pane] .md-content') || document.querySelector(".md-content");
    const lines = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return new Set(Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
    };
    const table = root.querySelector("table");
    const cell = Array.from(table.querySelectorAll("td")).find((td) => td.textContent.trim() === "שלום");
    const head = table.querySelector("th");
    const fits = (el) => el ? el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= root.getBoundingClientRect().right + 1 : null;
    const pLong = Array.from(root.querySelectorAll("p")).find((p) => p.textContent.startsWith("פסקה: aaa"));
    const liLong = Array.from(root.querySelectorAll("li")).find((li) => li.textContent.startsWith("פריט: aaa"));
    const bqLong = Array.from(root.querySelectorAll("blockquote")).find((b) => b.textContent.includes("ציטוט: aaa"));
    const summary = root.querySelector("details summary");
    return {
      cellLines: lines(cell), headLines: lines(head), scroll: table.scrollWidth > table.clientWidth + 1, tableW: [table.clientWidth, table.scrollWidth],
      p: fits(pLong), li: fits(liLong), bq: fits(bqLong), summary: fits(summary),
    };
  });
  check(`${prefix}טבלה: "שלום" בעמודה הראשונה בשורה אחת`, m.cellLines === 1 && m.headLines === 1, `שורות: ${m.cellLines}, כותרת: ${m.headLines}`);
  check(`${prefix}טבלה: נגללת לרוחב`, m.scroll, m.tableW.join(" / "));
  check(`${prefix}מחרוזת ארוכה בלי רווחים נשברת ולא גולשת: פסקה, פריט, ציטוט, כותרת קיפול`, m.p && m.li && m.bq && m.summary, JSON.stringify({ p: m.p, li: m.li, bq: m.bq, summary: m.summary }));
}
await measureWrap("");
{
  // בקרה: התאים יורשים שוב overflow-wrap: anywhere
  await page.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = ".md-content td, .md-content th { overflow-wrap: anywhere; }";
    s.id = "control-wrap";
    document.head.append(s);
  });
  const before = results.length;
  await measureWrap("[בקרה: anywhere בתאים] ");
  const fresh = results.splice(before);
  check('ריצת בקרה "anywhere בתאים": הטענות על הטבלה נופלות', !fresh[0].ok && !fresh[1].ok && fresh[2].ok, fresh.map((r) => `${r.ok ? "OK" : "XX"} ${r.detail}`).join(" | "));
  await page.evaluate(() => document.getElementById("control-wrap")?.remove());
}

// הדפסה: על נייר אין גלילה, ולכן שם הטבלה מתכווצת לרוחב העמוד (ושוברת מילים) כמו לפני השינוי, ולא נחתכת
async function measurePrint() {
  await page.emulateMedia({ media: "print" });
  const t = await page.evaluate(() => {
    const table = document.querySelector("[data-preview-pane] .md-content table");
    return [table.clientWidth, table.scrollWidth];
  });
  await page.emulateMedia({ media: "screen" });
  return t;
}
{
  const t = await measurePrint();
  check("הדפסה: הטבלה נכנסת ברוחב ולא נחתכת", t[1] <= t[0] + 1, t.join(" / "));
  await page.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = "@media print { .md-content table { overflow-wrap: normal !important; } }";
    s.id = "control-print";
    document.head.append(s);
  });
  const c = await measurePrint();
  check('ריצת בקרה "בלי הכלל להדפסה": הטבלה גולשת', c[1] > c[0] + 1, c.join(" / "));
  await page.evaluate(() => document.getElementById("control-print")?.remove());
}

// ---------- מסך צר: פאנל אחד בכל פעם, בלי גובה קבוע ובלי סנכרון ----------
await page.setViewportSize({ width: 700, height: 900 });
await openDoc(LONG_DOC, { preview: false });
check("מסך צר: העורך נפתח במצב עריכה", await page.locator('button[aria-pressed="true"]', { hasText: "עריכה" }).count() === 1);
await page.getByRole("button", { name: "תצוגה", exact: true }).click();
await page.waitForSelector(".md-content h1");
await page.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
await measureWrap("מסך צר: ");
await page.getByRole("button", { name: "מפוצל" }).click();
const narrow = await page.evaluate(() => {
  const e = document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]').getBoundingClientRect();
  const p = (document.querySelector('[data-preview-pane]') || document.querySelector(".md-content").parentElement);
  return { stacked: p.getBoundingClientRect().top >= e.bottom, ownScroll: p.scrollHeight > p.clientHeight + 1 };
});
check("מסך צר, מצב מפוצל: החלונות זה מתחת לזה, והתצוגה בלי גלילה משלה (אין מה לסנכרן)", narrow.stacked && !narrow.ownScroll, JSON.stringify(narrow));

// ---------- מגע בגודל טאבלט (1280x800): החלקה באצבע על כל צד ----------
// אירועי מגע ישירים (Input.dispatchTouchEvent). מחווה סינתטית עם gestureSourceType: touch לא גוללת כלום בכרומיום הזה,
// גם לא את הצד שמחליקים עליו, ולכן היא לא שימושית כאן
{
  const touchContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, deviceScaleFactor: 1 });
  const tPage = await touchContext.newPage();
  await tPage.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === `/api/documents/${DOC_ID}` ? { document: { id: DOC_ID, title: "t", content: LONG_DOC, revision: 1, project_id: null } } : path.endsWith("/versions") ? { versions: [] } : { projects: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await tPage.goto(`${BASE}/documents/${DOC_ID}`);
  await tPage.waitForSelector(".md-content h1");
  // כמו ב-openDoc: תרשים שמסיים להיצייר באמצע ההחלקה משנה את גובה התצוגה, ואת האחוזים שנמדדים
  await tPage.waitForFunction(() => Array.from(document.querySelectorAll(".md-mermaid")).every((m) => m.dataset.state === "ready" || m.dataset.state === "error"), null, { timeout: 30_000 });
  await tPage.evaluate(() => window.scrollTo(0, document.querySelector("[data-editor-grid]").getBoundingClientRect().top + scrollY - 70));
  const cdp = await touchContext.newCDPSession(tPage);
  const swipe = async (selector, dy) => {
    const box = await tPage.locator(selector).boundingBox();
    const x = Math.round(box.x + box.width / 2), y0 = Math.round(box.y + box.height * 0.7);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
    for (let i = 1; i <= 20; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y0 - (dy * i) / 20 }] });
      await tPage.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tPage.waitForTimeout(800);
  };
  const tState = () => tPage.evaluate(`(${STATE})()`);
  await swipe(PANE, 300);
  const t1 = await tState();
  check("מגע: החלקה על התצוגה מזיזה את העורך לאותו אחוז", t1.pTop > 0 && close(t1.rE, t1.rP), `עורך ${t1.rE?.toFixed(3)} · תצוגה ${t1.rP?.toFixed(3)}`);
  await swipe(EDITOR, 200);
  const t2 = await tState();
  check("מגע: החלקה על העורך מזיזה את התצוגה לאותו אחוז", t2.eTop > t1.eTop && close(t2.rE, t2.rP), `עורך ${t2.rE?.toFixed(3)} · תצוגה ${t2.rP?.toFixed(3)}`);
  await touchContext.close();
}

const unexpected = consoleErrors.filter((e) => !/status of 409/.test(e));
check("אין שגיאות בקונסול", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} עברו`);
if (failed.length) {
  console.log("נפלו:\n" + failed.map((r) => " - " + r.name).join("\n"));
  process.exit(1);
}
