/*
 * מדידה בדפדפן של עורך המסמכים — העמוד האמיתי (/documents/[id] ו-/projects/[id]), עם API מדומה ב-Playwright.
 *
 * למה בדפדפן: כיווניות נקבעת באלגוריתם של הדפדפן, ולכן הטענות כאן נמדדות לפי המיקום של כל תו על המסך
 * (charX, כמו בסעיף 13 של "מדריך-תצוגת-Markdown-RTL.md"), ולא לפי מאפיינים ב-DOM.
 * לכל טענת כיווניות יש גם ריצת בקרה: מוטציה שמחזירה את הבאג (למשל כלל ה-CSS הגלובלי הישן על code), והטענה
 * חייבת ליפול בה — אחרת היא לא בודקת כלום.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/documents.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const DOC_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";

// מסמך הבדיקה מסעיף 12 במדריך, ועוד: שם קובץ שמתפרק, הערה עברית בקוד, דיאגרמה, ניסיון XSS ובלוקים
const TEST_DOC = [
  "# כותרת עם ניקוד: שָׁלוֹם",
  "",
  "פסקה עם `--flag` באמצע.",
  "",
  "קריאה ל-`foo()` כאן.",
  "",
  "שמרו ל-`הפניות-שלא-חלו.md` בסוף.",
  "",
  "המדריך נמצא ב-`מדריך-תצוגת-Markdown-RTL.md` אצלנו.",
  "",
  "- פריט ראשון",
  "- פריט שני",
  "",
  "> ציטוט בעברית",
  "",
  "- [ ] משימה פתוחה",
  "",
  "| שם | ערך |",
  "|---|---|",
  "| שפה | C++ |",
  "| פונקציה | foo() |",
  "| עברית | כן |",
  "",
  "```",
  "בלוק בלי שפה עם הרבה עברית בתוכו",
  "ועוד שורה בעברית",
  "```",
  "",
  "```python",
  "# הצורה המינימלית של צומת hast שהתוסף צריך",
  'print("hello")',
  "```",
  "",
  "````text",
  "הסבר בעברית לפני הדוגמה:",
  "```python",
  "def foo():",
  "    return 1",
  "```",
  "סוף ההסבר",
  "````",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[התחלה] --> B[סוף]",
  "```",
  "",
  "::: warning",
  "זהירות",
  ":::",
  "",
  '<img src=x onerror="window.__xss=1"> [קישור](javascript:window.__xss=2)',
].join("\n");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "OK  " : "XX  "} ${name}${detail ? "  — " + detail : ""}`);
}

// המרכז האופקי של התו במיקום index בתוך el, והגובה שלו (כדי לוודא ששני תווים באותה שורה)
const CHAR_X = `(el, index) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node, seen = 0;
  while ((node = walker.nextNode())) {
    if (index < seen + node.data.length) {
      const r = document.createRange();
      r.setStart(node, index - seen);
      r.setEnd(node, index - seen + 1);
      const box = r.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: Math.round(box.top + box.height / 2) };
    }
    seen += node.data.length;
  }
  return null;
}`;

async function measureRtl(page, label) {
  // כל מדידה מחזירה אובייקט של עובדות, והטענות נבדקות עליו — אותה פונקציה לריצה הרגילה ולריצות הבקרה
  return page.evaluate(({ charXSrc }) => {
    const charX = eval(charXSrc);
    const root = document.querySelector(".md-content");
    const codes = Array.from(root.querySelectorAll("p code"));
    const byText = (t) => codes.find((c) => c.textContent === t);
    const order = (el, a, b) => {
      const pa = charX(el, a), pb = charX(el, b);
      return pa && pb ? { leftOf: pa.x < pb.x, sameLine: pa.y === pb.y } : null;
    };
    const flag = byText("--flag");
    const foo = byText("foo()");
    const heb = byText("הפניות-שלא-חלו.md");
    const mixed = byText("מדריך-תצוגת-Markdown-RTL.md");
    // הסיומת בקצה השמאלי: ה-m של הסיומת משמאל לכל תו אחר בשם
    const extLeftmost = (el) => {
      if (!el) return null;
      const t = el.textContent;
      const m = charX(el, t.length - 2);
      let ok = true;
      for (let i = 0; i < t.length - 3; i++) {
        const p = charX(el, i);
        if (!p || p.y !== m.y || !(m.x < p.x)) ok = false;
      }
      return ok;
    };
    const ul = root.querySelector("ul:not(.contains-task-list)");
    const ulStyle = getComputedStyle(ul);
    const bq = getComputedStyle(root.querySelector("blockquote"));
    const cells = Array.from(root.querySelectorAll("td"));
    const cell = (t) => cells.find((c) => c.textContent.trim() === t);
    const cpp = cell("C++");
    const yes = cell("כן");
    const th = root.querySelector("th");
    const textBox = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect();
    };
    const align = (el) => {
      const cellBox = el.getBoundingClientRect();
      const t = textBox(el);
      const cs = getComputedStyle(el);
      return {
        left: Math.abs(t.left - (cellBox.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth))) < 2,
        right: Math.abs(cellBox.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) - t.right) < 2,
      };
    };
    const h1 = root.querySelector("h1");
    const anchor = h1.querySelector(".header-anchor");
    const h1TextFirst = charX(h1, 0);
    const pres = Array.from(root.querySelectorAll("pre"));
    const hebPre = pres.find((p) => p.textContent.startsWith("בלוק בלי שפה"));
    const pyPre = pres.find((p) => p.textContent.startsWith("# הצורה"));
    const textPre = pres.find((p) => p.textContent.startsWith("הסבר בעברית"));
    const wrapper = textPre && textPre.querySelector(".rtl-code-ltr");
    const comment = pyPre && pyPre.querySelector(".hljs-comment");
    const rtlSpan = comment && comment.querySelector('span[dir="rtl"]');
    const label = (pre) => pre && pre.parentElement.querySelector(".md-code-lang")?.textContent;
    return {
      flag: order(flag, 0, 2), fooOrder: order(foo, 0, 3),
      hebExtLeft: extLeftmost(heb), mixedExtLeft: extLeftmost(mixed),
      listPad: [ulStyle.paddingRight, ulStyle.paddingLeft],
      bqBorder: [bq.borderRightWidth, bq.borderLeftWidth],
      cpp: order(cpp, 0, 1), cppAlign: cpp && align(cpp), yesAlign: yes && align(yes), thAlign: th && align(th),
      h1Id: h1.id, anchorLeft: anchor && h1TextFirst ? anchor.getBoundingClientRect().right <= textBox(h1).right && anchor.getBoundingClientRect().left < h1TextFirst.x : null,
      hebPre: hebPre && { rtl: hebPre.classList.contains("rtl-code"), dir: getComputedStyle(hebPre).direction, label: label(hebPre) },
      pyPre: pyPre && { dir: getComputedStyle(pyPre).direction, label: label(pyPre) },
      textPre: textPre && { rtl: textPre.classList.contains("rtl-code"), wrapperStart: wrapper && wrapper.textContent.split("\n")[0], wrapperDir: wrapper && getComputedStyle(wrapper).direction },
      hebComment: rtlSpan ? rtlSpan.textContent : null,
    };
  }, { charXSrc: CHAR_X }).then((m) => ({ ...m, label }));
}

function assertRtl(m, prefix) {
  check(`${prefix}--flag: המקף משמאל ל-f`, m.flag && m.flag.sameLine && m.flag.leftOf, JSON.stringify(m.flag));
  check(`${prefix}foo(): ה-f משמאל לסוגריים`, m.fooOrder && m.fooOrder.sameLine && m.fooOrder.leftOf, JSON.stringify(m.fooOrder));
  check(`${prefix}שם קובץ עברי: הסיומת בקצה השמאלי`, m.hebExtLeft === true, String(m.hebExtLeft));
  check(`${prefix}שם עם Markdown-RTL.md: הסיומת בקצה השמאלי`, m.mixedExtLeft === true, String(m.mixedExtLeft));
  check(`${prefix}טבלה: C++ כמו במקור`, m.cpp && m.cpp.leftOf, JSON.stringify(m.cpp));
  check(`${prefix}טבלה: C++ מיושר לשמאל`, m.cppAlign && m.cppAlign.left, JSON.stringify(m.cppAlign));
  check(`${prefix}טבלה: "כן" מיושר לימין`, m.yesAlign && m.yesAlign.right, JSON.stringify(m.yesAlign));
  check(`${prefix}טבלה: כותרת העמודה מיושרת לימין`, m.thAlign && m.thAlign.right, JSON.stringify(m.thAlign));
  check(`${prefix}בלוק עברי בלי שפה: מימין לשמאל, "טקסט" בפס הכותרת`, m.hebPre && m.hebPre.rtl && m.hebPre.dir === "rtl" && m.hebPre.label === "טקסט", JSON.stringify(m.hebPre));
  check(`${prefix}בלוק python: משמאל לימין`, m.pyPre && m.pyPre.dir === "ltr" && m.pyPre.label === "Python", JSON.stringify(m.pyPre));
  check(`${prefix}בלוק text: ההסבר מימין לשמאל, הדוגמה משמאל לימין מהגדר`, m.textPre && m.textPre.rtl && m.textPre.wrapperStart === "```python" && m.textPre.wrapperDir === "ltr", JSON.stringify(m.textPre));
  check(`${prefix}הערה עברית בקוד: הגוף ב-dir=rtl`, m.hebComment === "הצורה המינימלית של צומת hast שהתוסף צריך", String(m.hebComment));
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e)));
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });

// ---------- API מדומה ----------
const server = { title: "מדריך בדיקה.md", content: TEST_DOC, revision: 1, conflict: false };
const patches = [];
const versionPosts = [];
let versions = [{ id: "33333333-3333-4333-8333-333333333333", title: "גרסה ישנה", reason: "manual", created_at: "2026-12-08T10:00:00Z", content: "# גרסה ישנה\n\nטקסט ישן" }];
await page.route("**/api/**", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const doc = () => ({ id: DOC_ID, title: server.title, content: server.content, project_id: null, revision: server.revision, created_at: "2026-12-01T10:00:00Z", updated_at: new Date().toISOString() });
  if (path === `/api/documents/${DOC_ID}` && req.method() === "GET") return json(200, { document: doc() });
  if (path === `/api/documents/${DOC_ID}` && req.method() === "PATCH") {
    const body = req.postDataJSON();
    patches.push(body);
    if (body.action === "save") {
      if (server.conflict || body.baseRevision !== server.revision) return json(409, { error: "המסמך עודכן במקום אחר.", code: "conflict", revision: server.revision });
      server.title = body.title; server.content = body.content; server.revision++;
      return json(200, { revision: server.revision, updated_at: new Date().toISOString() });
    }
    return json(200, { projectId: body.projectId ?? null });
  }
  if (path === `/api/documents/${DOC_ID}/versions` && req.method() === "GET") {
    const vid = url.searchParams.get("versionId");
    if (vid) return json(200, { version: versions.find((v) => v.id === vid) });
    return json(200, { versions: versions.map((v) => ({ id: v.id, title: v.title, reason: v.reason, created_at: v.created_at })) });
  }
  if (path === `/api/documents/${DOC_ID}/versions` && req.method() === "POST") {
    const body = req.postDataJSON();
    versionPosts.push(body);
    if (body.action === "restore") {
      if (body.baseRevision !== server.revision) return json(409, { revision: server.revision });
      const v = versions.find((x) => x.id === body.versionId);
      server.title = v.title; server.content = v.content; server.revision++;
      return json(200, { revision: server.revision, updated_at: new Date().toISOString(), title: v.title, content: v.content });
    }
    return json(201, { version: { id: "44444444-4444-4444-8444-444444444444", title: body.title, reason: "conflict_copy", created_at: new Date().toISOString() } });
  }
  if (path === "/api/documents/ai") return json(200, { suggestion: "פריט משופר" });
  if (path === "/api/projects") return json(200, { projects: [] });
  if (path === "/api/documents" && req.method() === "GET") return json(200, { documents: [] });
  if (path === "/api/documents" && req.method() === "POST") {
    const body = req.postDataJSON();
    patches.push({ create: body });
    return json(201, { document: { id: DOC_ID, title: body.title, content: body.content, project_id: body.projectId, revision: 1 } });
  }
  if (path === `/api/workspace/${PROJECT_ID}`) return json(200, { project: { id: PROJECT_ID, title: "פרויקט בדיקה", description: "" }, conversations: [] });
  // בריף הפרויקט (שלב 4) נטען בעמוד הפרויקט בנתיב משלו
  if (path === `/api/projects/${PROJECT_ID}/brief`) return json(200, { brief: { goal: "", audience: "", message: "", tone: "", constraints: "", rejected: "" }, version: 0 });
  // רשימת הריצות של הפרויקט (שלב 7) נטענת בעמוד הפרויקט
  if (path === "/api/runs" && url.searchParams.get("projectId") === PROJECT_ID) return json(200, { runs: [] });
  if (path === "/api/account") return json(401, { error: "יש להתחבר" });
  return json(404, { error: "not mocked: " + path });
});

await page.goto(`${BASE}/documents/${DOC_ID}`);
await page.waitForSelector(".md-content h1");
await page.waitForSelector('.md-mermaid[data-state="ready"], .md-mermaid[data-state="error"]', { timeout: 30_000 });
check("בקרת שפיות: העורך נטען במצב מפוצל, עם תצוגה מרונדרת", await page.locator('button[aria-pressed="true"]', { hasText: "מפוצל" }).count() === 1);
// הכיוון לכל שורה בתיבת המקור (השיטה של Markdown-Docs) נמדד בפיקסלים ב-tests/browser/editor-view.browser.mjs
const sourceDir = await page.evaluate(() => { const t = document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]'); const cs = getComputedStyle(t); return t.getAttribute("dir") + "/" + cs.direction + "/" + cs.unicodeBidi; });
check("תיבת המקור: dir=auto עם plaintext, ובמסמך שנפתח בעברית התיבה rtl", sourceDir === "auto/rtl/plaintext", sourceDir);

// ---------- כיווניות (מדריך ה-RTL, סעיף 12) ----------
const base = await measureRtl(page, "base");
assertRtl(base, "");
check("כותרת: העוגן כותרת-עם-ניקוד-שלום", base.h1Id === "כותרת-עם-ניקוד-שלום", base.h1Id);
check("כותרת: ה-¶ משמאל לטקסט", base.anchorLeft === true, String(base.anchorLeft));
check("רשימה: ריפוד 20px בימין ו-0 בשמאל", base.listPad[0] === "20px" && base.listPad[1] === "0px", base.listPad.join(" / "));
check("ציטוט: קו של 4px בימין ו-0 בשמאל", base.bqBorder[0] === "4px" && base.bqBorder[1] === "0px", base.bqBorder.join(" / "));

const mermaid = await page.evaluate(() => {
  const box = document.querySelector(".md-mermaid");
  return { state: box?.dataset.state, svg: !!box?.querySelector("svg"), text: box?.textContent ?? "" };
});
check("דיאגרמה: Mermaid צייר SVG, והתוויות העבריות שרדו את DOMPurify", mermaid.state === "ready" && mermaid.svg && mermaid.text.includes("התחלה") && mermaid.text.includes("סוף"), JSON.stringify({ ...mermaid, text: mermaid.text.slice(0, 40) }));
const leftovers = await page.evaluate(() => Array.from(document.body.children).filter((el) => /^d?md-mermaid-/.test(el.id)).map((el) => el.id));
check("דיאגרמה: Mermaid לא השאיר אלמנטים זמניים בגוף העמוד", leftovers.length === 0, leftovers.join(","));

const xss = await page.evaluate(() => ({
  img: document.querySelectorAll(".md-content img").length,
  js: document.querySelectorAll('.md-content a[href^="javascript:"]').length,
  flag: window.__xss ?? null,
}));
check("XSS: אין img מהמקור, אין קישור javascript:, ושום קוד לא רץ", xss.img === 0 && xss.js === 0 && xss.flag === null, JSON.stringify(xss));
check("תיבת הסבר: ::: warning עם התווית אזהרה", (await page.locator(".md-content .admonition-warning .admonition-title").textContent())?.includes("אזהרה"));

// ---------- ריצות בקרה: כל מוטציה מחזירה באג, והטענות שלו חייבות ליפול ----------
async function control(name, mutate, expectFail) {
  await page.evaluate(mutate);
  const m = await measureRtl(page, name);
  const before = results.length;
  assertRtl(m, `[בקרה: ${name}] `);
  const fresh = results.splice(before);
  const failed = fresh.filter((r) => !r.ok).map((r) => r.name.replace(/^\[בקרה: [^\]]+\] /, ""));
  const expected = expectFail.every((e) => failed.includes(e));
  check(`ריצת בקרה "${name}": נפלו בדיוק הטענות הצפויות`, expected && failed.length === expectFail.length, "נפלו: " + failed.join(" | "));
  await page.reload();
  await page.waitForSelector(".md-content h1");
  await page.waitForSelector('.md-mermaid[data-state="ready"], .md-mermaid[data-state="error"]', { timeout: 30_000 });
}
await control("כלל ה-CSS הגלובלי הישן על code", () => {
  const s = document.createElement("style");
  s.textContent = "code { direction: ltr; unicode-bidi: isolate; }";
  document.head.appendChild(s);
}, ["שם קובץ עברי: הסיומת בקצה השמאלי", "שם עם Markdown-RTL.md: הסיומת בקצה השמאלי"]);
await control("בלי dir על קוד בשורה ועל תאים", () => {
  document.querySelectorAll(".md-content p code, .md-content td, .md-content th").forEach((el) => el.removeAttribute("dir"));
  document.querySelectorAll(".md-content p code bdi").forEach((b) => b.replaceWith(document.createTextNode(b.textContent)));
}, ["--flag: המקף משמאל ל-f", "foo(): ה-f משמאל לסוגריים", "שם עם Markdown-RTL.md: הסיומת בקצה השמאלי", "טבלה: C++ כמו במקור", "טבלה: C++ מיושר לשמאל"]);
await control("זיהוי עברית אחרי ההדגשה", () => {
  document.querySelectorAll(".md-content pre.rtl-code").forEach((pre) => {
    if (pre.querySelector(".rtl-code-ltr")) return;
    pre.classList.remove("rtl-code");
    pre.style.direction = "ltr";
    pre.style.textAlign = "left";
  });
}, ['בלוק עברי בלי שפה: מימין לשמאל, "טקסט" בפס הכותרת']);

// ---------- סימון משימה מעדכן את המקור ונשמר ----------
patches.length = 0;
await page.locator(".md-content input.task-list-item-checkbox").first().click();
await page.waitForFunction(() => document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]').value.includes("- [x] משימה פתוחה"));
check("משימה: הסימון בתצוגה שינה את המקור ל-[x]", true);
await page.waitForFunction(() => window.__dummy !== 1, null, { timeout: 100 }).catch(() => {});
await page.waitForTimeout(2000);
const savedTask = patches.find((p) => p.action === "save" && p.content.includes("- [x] משימה פתוחה"));
check("משימה: השמירה האוטומטית שלחה את המקור המעודכן עם ה-revision הנכון", savedTask && savedTask.baseRevision === 1, JSON.stringify(savedTask && { baseRevision: savedTask.baseRevision }));
check("משימה: השרת המדומה מחזיק את התוכן החדש (קריאה חוזרת של המצב)", server.content.includes("- [x] משימה פתוחה") && server.revision === 2, `revision=${server.revision}`);

// ---------- כלי AI: גרסה לפני החלפה, ואז החלפה ----------
patches.length = 0;
await page.evaluate(() => {
  const t = document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]');
  const i = t.value.indexOf("פריט ראשון");
  t.focus();
  t.setSelectionRange(i, i + "פריט ראשון".length);
  t.dispatchEvent(new Event("select", { bubbles: true }));
});
await page.getByRole("button", { name: "כלי AI" }).click();
await page.getByRole("button", { name: "שיפור ניסוח" }).click();
await page.getByText("הצעת ה-AI").waitFor();
await page.getByRole("button", { name: "החלפת הטקסט המסומן" }).click();
await page.waitForFunction(() => document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]').value.includes("- פריט משופר"));
const beforeAi = patches.find((p) => p.versionReason === "before_ai");
check("AI: לפני ההחלפה נשמרה גרסה before_ai עם הטקסט הישן", beforeAi && beforeAi.content.includes("- פריט ראשון") && !beforeAi.content.includes("פריט משופר"), JSON.stringify(beforeAi && { reason: beforeAi.versionReason }));
check("AI: הטקסט המסומן הוחלף בהצעה", true);
await page.waitForTimeout(2000);
check("AI: ההחלפה נשמרה אוטומטית", server.content.includes("- פריט משופר"), `revision=${server.revision}`);

// ---------- התנגשות ----------
patches.length = 0;
// לשונית אחרת שמרה בינתיים: ה-revision בשרת התקדם, והעותק בלשונית הזו כבר ישן
server.revision = 7;
await page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]').press("End");
await page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]').type(" עוד");
await page.getByText("המסמך עודכן במקום אחר — בלשונית אחרת או במכשיר אחר").waitFor({ timeout: 8000 });
check("התנגשות: 409 עוצר את השמירה האוטומטית ומציג בחירה", true);
const afterConflict = patches.length;
await page.waitForTimeout(2500);
check("התנגשות: אין שמירות נוספות בזמן שההתנגשות פתוחה", patches.length === afterConflict, `${afterConflict} → ${patches.length}`);
await page.getByRole("button", { name: "שמירת העותק שלי" }).click();
await page.waitForTimeout(1000);
const overwrite = patches.find((p) => p.snapshotReason === "before_overwrite");
const localAfterConflict = await page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]').inputValue();
check("התנגשות: 'שמירת העותק שלי' נשלח עם ה-revision העדכני ושומר את הטקסט שבשרת כגרסה", overwrite && overwrite.baseRevision === 7 && localAfterConflict.includes(" עוד") && server.content === localAfterConflict, JSON.stringify(overwrite && { base: overwrite.baseRevision, revision: server.revision }));

// ---------- גרסאות ושחזור ----------
await page.getByRole("button", { name: /גרסאות/ }).click();
await page.getByRole("button", { name: /נשמרה ביד/ }).click();
await page.getByRole("dialog").waitFor();
const revBefore = server.revision;
const localBefore = await page.locator('textarea[aria-label="תוכן המסמך ב-Markdown"]').inputValue();
await page.getByRole("button", { name: "שחזור הגרסה הזו" }).click();
await page.waitForFunction(() => document.querySelector('textarea[aria-label="תוכן המסמך ב-Markdown"]').value.startsWith("# גרסה ישנה"));
const restoreReq = versionPosts.find((p) => p.action === "restore");
check("שחזור: נשלח עם ה-revision הנוכחי והטקסט המקומי (שיישמר כגרסה)", restoreReq && restoreReq.baseRevision === revBefore && restoreReq.content === localBefore, JSON.stringify(restoreReq && { base: restoreReq.baseRevision }));
check("שחזור: העורך מציג את תוכן הגרסה", true);
check("שחזור: החלון נסגר והפוקוס חזר", await page.getByRole("dialog").count() === 0);

// ---------- ייצוא ----------
await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
await page.getByRole("button", { name: "ייצוא" }).click();
await page.getByRole("menuitem", { name: /PDF/ }).click();
await page.waitForFunction(() => window.__printed === 1);
const printState = await page.evaluate(() => ({ root: !!document.querySelector(".md-print-root .md-content h1"), cls: document.documentElement.classList.contains("md-printing"), title: document.title }));
check("PDF: המסמך המרונדר מוכן להדפסה, והשם בכותרת העמוד", printState.root && printState.cls && printState.title === "גרסה ישנה", JSON.stringify(printState));
await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
check("PDF: אחרי ההדפסה העמוד חוזר למצבו", await page.evaluate(() => !document.querySelector(".md-print-root") && !document.documentElement.classList.contains("md-printing")));

await page.getByRole("button", { name: "ייצוא" }).click();
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: /HTML/ }).click()]);
const htmlPath = await download.path();
const html = readFileSync(htmlPath, "utf8");
check("HTML: קובץ עצמאי RTL עם כללי .md-content ומשתני הצבע", html.includes('<html lang="he" dir="rtl">') && html.includes(".md-content") && html.includes("--color-mk-fg"), download.suggestedFilename());
check("HTML: בלי כפתורי העתקה", !html.includes("md-copy-btn\""));

// ---------- משטח היצירה בפרויקט ----------
patches.length = 0;
await page.goto(`${BASE}/projects/${PROJECT_ID}`);
await page.getByLabel("משטח היצירה").fill("# טיוטה מהשיחה\n\n- [ ] לבדוק");
await page.getByRole("button", { name: "שמירה כמסמך" }).click();
await page.getByText('נשמר כמסמך: "טיוטה מהשיחה".').waitFor();
const created = patches.find((p) => p.create);
check("משטח יצירה: 'שמירה כמסמך' יוצר מסמך בפרויקט עם השם מהכותרת", created && created.create.projectId === PROJECT_ID && created.create.title === "טיוטה מהשיחה", JSON.stringify(created && created.create.title));
server.revision = 1;
server.conflict = false;
await page.getByLabel("משטח היצירה").fill("# טיוטה מהשיחה\n\n- [x] לבדוק");
await page.getByRole("button", { name: "שמירה כמסמך" }).click();
await page.waitForTimeout(800);
const update = patches.find((p) => p.action === "save");
check("משטח יצירה: שמירה שנייה מעדכנת את אותו מסמך עם revision", update && update.baseRevision === 1 && update.content.includes("[x] לבדוק"), JSON.stringify(update && { base: update.baseRevision }));

// ה-409 שבדיקת ההתנגשות מייצרת בכוונה נרשם בקונסול של הדפדפן כ-"Failed to load resource" — זו לא שגיאה של האפליקציה
const unexpected = consoleErrors.filter((e) => !/status of 409/.test(e));
check("אין שגיאות בקונסול (חוץ מה-409 המכוון)", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} עברו`);
if (failed.length) {
  console.log("נפלו:\n" + failed.map((r) => " - " + r.name).join("\n"));
  process.exit(1);
}
