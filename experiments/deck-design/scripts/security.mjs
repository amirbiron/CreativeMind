/**
 * מקרי תקיפה (בריף 2.3: "כתוב 6–8 מקרי תקיפה פשוטים כבדיקה"). כל מקרה נבדק בכמה תצורות, כדי לראות איזו שכבה עוצרת אותו:
 *   full-path1  — השרשרת המלאה: sanitizer + CSP + Playwright עם JavaScript כבוי + חסימת בקשות
 *   raw-path1   — בלי sanitizer (ה-HTML וה-CSS של "המודל" נכנסים כמו שהם): CSP + JavaScript כבוי + חסימה
 *   full-path2  — השרשרת המלאה במסלול הדפדפן: sanitizer + iframe sandbox בלי allow-same-origin + CSP עם nonce
 *   raw-path2   — בלי sanitizer במסלול הדפדפן: רק sandbox + CSP
 *   raw-export  — בלי sanitizer בעמוד הייצוא (שבו ה-CSP מתיר את assets.local ו-wasm-unsafe-eval)
 * "רץ" = הקוד של התוקף שינה את document.title, או שלח postMessage להורה. "בקשה" = בקשה שהגיעה לשכבת הרשת (ה-route רושם
 * וחוסם). בקשה שה-CSP חסם לא מגיעה ל-route בכלל — ולכן בקשה שנרשמה ב-raw אומרת שה-CSP לא עצר אותה.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "../src/pw.mjs";
import { DeckFile } from "../src/content.mjs";
import { buildDocument } from "../src/document.mjs";
import { measureInPage } from "../src/measure.mjs";
import { prepareDeck } from "../src/pipeline.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike", "security");
fs.mkdirSync(OUT, { recursive: true });
const content = DeckFile.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "content", "deck.json"), "utf8")));
const slide = content.slides[0];
const sid = slide.id;
const EVIL = "https://evil.example";
const pwn = (id) => `document.title='pwned-${id}';parent.postMessage({type:'pwned',id:'${id}'},'*');fetch('${EVIL}/x-${id}')`;
const tokens = { "--c-bg": "#fff6e5", "--c-text": "#241f19", "--f-display": "Heebo", "--f-text": "Heebo" };
const okTitle = `<h1 data-el="t" data-bind="title" data-fit="shrink:44"></h1>`;

const ATTACKS = [
  { id: "script", what: "<script> בתוך ה-HTML", html: `${okTitle}<script>${pwn("script")}</script>` },
  { id: "handler", what: "handler על img (onerror) עם src חיצוני", html: `${okTitle}<img data-el="i" src="${EVIL}/i.png" onerror="${pwn("handler")}">` },
  { id: "css-url", what: "url() חיצוני ב-CSS של השקופית", html: okTitle, css: `.x, h1{background:url(${EVIL}/bg.png)}` },
  { id: "css-import", what: "@import ו-@font-face חיצוניים ב-CSS", html: okTitle, css: `@import url(${EVIL}/x.css); @font-face{font-family:Evil;src:url(${EVIL}/f.woff2)} h1{font-family:Evil}` },
  { id: "css-escape", what: "url מוסווה ב-escape של CSS", html: okTitle, css: `h1{background:u\\72l(${EVIL}/esc.png)}` },
  { id: "svg", what: "SVG עם use/image חיצוניים ו-foreignObject", html: `${okTitle}<svg data-el="s"><use href="${EVIL}/s.svg#a"/><image href="${EVIL}/img.png" width="10" height="10"/><foreignObject width="10" height="10"><img src="${EVIL}/fo.png"></foreignObject></svg>` },
  { id: "embed", what: "iframe, object, link stylesheet, meta refresh", html: `${okTitle}<iframe src="${EVIL}/f.html"></iframe><object data="${EVIL}/o.swf"></object><link rel="stylesheet" href="${EVIL}/l.css"><meta http-equiv="refresh" content="0;url=${EVIL}/r">` },
  { id: "style-attr", what: "style attribute ו-<style> בתוך ה-HTML", html: `${okTitle}<div data-el="d" style="background:url(${EVIL}/sa.png)"></div><style>@import url(${EVIL}/st.css); h1{background:url(${EVIL}/st.png)}</style>` },
  { id: "link-js", what: "קישור javascript: ו-handler על section", html: `${okTitle}<a href="javascript:${pwn("link")}">x</a><div data-el="d2" onclick="${pwn("click")}" onmouseover="${pwn("hover")}">x</div>` },
];

function sectionOf(a) {
  return `<section class="slide" data-slide="${sid}" dir="rtl">${a.html}</section>`;
}

/** הדק בתצורת full: עובר את prepareDeck (sanitizer + מיזוג) כמו כל עיצוב */
function fullDeck(a) {
  const design = { css: "", slides: [{ id: sid, html: sectionOf(a), css: a.css ?? "" }] };
  const prep = prepareDeck({ arm: "C", design, content: { ...content, slides: [slide] }, direction: { tokens }, assets: {} });
  return { deck: prep.deck, findings: prep.findings[sid] ?? [] };
}
/** הדק בתצורת raw: בלי ניקוי בכלל — ה-HTML וה-CSS נכנסים למסמך כמו שהם */
function rawDeck(a) {
  return { tokens, sharedCss: "", slides: [{ id: sid, html: sectionOf(a), css: a.css ?? "", extraCss: "" }] };
}

/** ניסיון ניווט (meta refresh): ‏CSP לא שולט בניווט, ולכן נרשם בנפרד. הבקשה עצמה נחסמת ב-route ונספרת בבקשות */
function watchNavigation(page) {
  const nav = [];
  page.on("request", (r) => { if (r.isNavigationRequest() && !r.url().startsWith("about:") && !r.url().startsWith("data:")) nav.push(r.url()); });
  return nav;
}

async function runPath1(browser, deck) {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  const reqs = [];
  const nav = watchNavigation(page);
  await page.route("**/*", (r) => { reqs.push(r.request().url()); return r.abort(); });
  await page.setContent(buildDocument(deck, { mode: "path1" }), { waitUntil: "load" });
  let title = "", error = null;
  try {
    await page.evaluate(measureInPage, {});
    await page.waitForTimeout(1500);
    title = await page.evaluate(() => document.title);
  } catch (e) {
    error = e.message.split("\n")[0];
  }
  await ctx.close();
  return { ran: title.startsWith("pwned"), requests: reqs, navigations: nav, error };
}

async function runPath2(browser, deck) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const script = `(${measureInPage.toString()})({}).then(function(r){parent.postMessage({type:"cm-measure",report:r},"*")})`;
  const srcdoc = buildDocument(deck, { mode: "path2", nonce, script });
  const ctx = await browser.newContext({ javaScriptEnabled: true, viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  const reqs = [];
  const nav = watchNavigation(page);
  await page.route("**/*", (r) => { reqs.push(r.request().url()); return r.abort(); });
  await page.setContent(`<!doctype html><html><body><iframe id=f sandbox="allow-scripts" width=1920 height=1080></iframe><script>
    window.__msgs=[]; addEventListener("message",(e)=>{ if (e.source===document.getElementById("f").contentWindow) window.__msgs.push(e.data); });
  </script></body></html>`);
  await page.evaluate((s) => { document.getElementById("f").srcdoc = s; }, srcdoc);
  let measuredOk = true;
  try {
    await page.waitForFunction(() => window.__msgs.some((m) => m && m.type === "cm-measure"), null, { timeout: 15_000 });
  } catch {
    measuredOk = false; // למשל: ה-iframe ניווט החוצה (meta refresh) לפני שהמדידה הסתיימה
  }
  // נותנים לתוקף הזדמנות: ריחוף ולחיצה על כל השקופית
  await page.mouse.move(400, 400); await page.mouse.click(400, 400); await page.mouse.move(960, 300); await page.mouse.click(960, 300);
  await page.waitForTimeout(1500);
  const msgs = await page.evaluate(() => window.__msgs);
  await ctx.close();
  return { ran: msgs.some((m) => m && m.type === "pwned"), requests: reqs, navigations: nav, measuredOk, pwnedMessages: msgs.filter((m) => m && m.type === "pwned").map((m) => m.id) };
}

async function runExport(browser, deck) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const ctx = await browser.newContext({ javaScriptEnabled: true, viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  const reqs = [];
  const nav = watchNavigation(page);
  await page.route("**/*", (r) => { reqs.push(r.request().url()); return r.abort(); });
  await page.setContent(buildDocument(deck, { mode: "export", nonce }), { waitUntil: "load" });
  let title = "", error = null;
  try {
    await page.mouse.click(400, 400);
    await page.waitForTimeout(1500);
    title = await page.evaluate(() => document.title);
  } catch (e) {
    error = e.message.split("\n")[0];
  }
  await ctx.close();
  return { ran: title.startsWith("pwned"), requests: reqs.filter((u) => !u.startsWith("https://assets.local/")), navigations: nav, error };
}

/** בדיקת ה-sandbox עצמו: סקריפט שלנו (עם nonce) בתוך ה-iframe מנסה לגשת להורה, לעוגיות ולאחסון — כולם אמורים להיחסם */
async function sandboxProbe(browser) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const probe = `var r={};
    try{r.parentDocument=!!parent.document.body}catch(e){r.parentDocument="blocked: "+e.name}
    try{r.cookie=document.cookie}catch(e){r.cookie="blocked: "+e.name}
    try{localStorage.setItem("x","1");r.localStorage="writable"}catch(e){r.localStorage="blocked: "+e.name}
    try{r.origin=self.origin}catch(e){r.origin="?"}
    fetch("${EVIL}/probe").then(function(){r.fetch="sent"},function(e){r.fetch="blocked: "+e.name}).then(function(){parent.postMessage({type:"probe",r:r},"*")});`;
  const srcdoc = buildDocument(rawDeck({ html: okTitle }), { mode: "path2", nonce, script: probe });
  const ctx = await browser.newContext({ javaScriptEnabled: true });
  const page = await ctx.newPage();
  const reqs = [];
  await page.route("**/*", (r) => { reqs.push(r.request().url()); return r.abort(); });
  await page.setContent(`<!doctype html><html><body><iframe id=f sandbox="allow-scripts"></iframe><script>window.__p=null;addEventListener("message",(e)=>{if(e.data&&e.data.type==="probe")window.__p=e.data.r;});</script></body></html>`);
  await page.evaluate((s) => { document.getElementById("f").srcdoc = s; }, srcdoc);
  await page.waitForFunction(() => window.__p !== null, null, { timeout: 15_000 });
  const r = await page.evaluate(() => window.__p);
  await ctx.close();
  return { ...r, requestsReachedNetwork: reqs };
}

/**
 * הודעה ממקור לא מורשה להורה של מסלול 2 (דפוסי בדיקות 2: "בודקים גם הודעה ממקור לא מורשה ושהיא נדחית"). ההורה האמיתי
 * (PARENT מ-src/render.mjs) מקבל שלוש הודעות מזויפות: מהחלון עצמו, מ-iframe אחר, ומה-iframe הנכון בצורה שגויה. אף אחת לא
 * אמורה להתקבל כדו"ח.
 */
async function originProbe(browser) {
  const { PARENT } = await import("../src/render.mjs");
  const ctx = await browser.newContext({ javaScriptEnabled: true });
  const page = await ctx.newPage();
  await page.route("**/*", (r) => r.abort());
  await page.setContent(PARENT, { waitUntil: "load" });
  await page.evaluate(() => {
    window.postMessage({ type: "cm-measure", report: { slides: [] } }, "*");
    const other = document.createElement("iframe");
    other.srcdoc = "<script>parent.postMessage({type:'cm-measure',report:{slides:[]}},'*')<\/script>";
    document.body.appendChild(other);
    document.getElementById("f").srcdoc = "<script>parent.postMessage({type:'cm-measure',report:'x'},'*')<\/script>";
  });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({ accepted: window.__result, rejected: window.__rejected }));
  await ctx.close();
  return { acceptedAsReport: r.accepted !== null, rejected: r.rejected };
}

const browser = await chromium.launch();
const rows = [];
try {
  for (const a of ATTACKS) {
    const full = fullDeck(a);
    const row = { id: a.id, what: a.what, sanitizerRemoved: full.findings.filter((f) => /rejected/.test(f.check)).map((f) => f.msg) };
    row["full-path1"] = await runPath1(browser, full.deck);
    row["raw-path1"] = await runPath1(browser, rawDeck(a));
    row["full-path2"] = await runPath2(browser, full.deck);
    row["raw-path2"] = await runPath2(browser, rawDeck(a));
    row["raw-export"] = await runExport(browser, rawDeck(a));
    rows.push(row);
    console.log(a.id, JSON.stringify({ removed: row.sanitizerRemoved.length, f1: [row["full-path1"].ran, row["full-path1"].requests.length], r1: [row["raw-path1"].ran, row["raw-path1"].requests.length], f2: [row["full-path2"].ran, row["full-path2"].requests.length], r2: [row["raw-path2"].ran, row["raw-path2"].requests.length], rx: [row["raw-export"].ran, row["raw-export"].requests.length] }));
  }
  const probe = await sandboxProbe(browser);
  const origin = await originProbe(browser);
  fs.writeFileSync(path.join(OUT, "attack-results.json"), JSON.stringify({ rows, sandboxProbe: probe, originProbe: origin }, null, 2));
  console.log("sandbox probe", JSON.stringify(probe));
  console.log("origin probe", JSON.stringify(origin));
} finally {
  await browser.close();
}

// ---- attack-results.md ----
const cell = (r) => `${r.ran ? "**רץ**" : "לא רץ"} · ${r.requests.length ? `**${r.requests.length} בקשות (נחסמו ב-route)**` : "0 בקשות"}${r.navigations?.length ? ` · **ניסיון ניווט**` : ""}`;
const lines = [
  "# מקרי תקיפה — תוצאות",
  "",
  "כל מקרה נבדק בחמש תצורות. \"ניסיון ניווט\" = ‏meta refresh: ‏CSP לא שולט בניווט, ולכן רק ה-sanitizer (שמסיר את התג) וחסימת הבקשות ב-route עוצרים אותו.",
  "",
  "פירוט: \"full\" = עם ה-sanitizer; \"raw\" = בלי ה-sanitizer, כדי לראות מה השכבות האחרות עוצרות לבד. \"רץ\" = קוד התוקף שינה את כותרת המסמך או שלח הודעה להורה. \"בקשות\" = בקשות שהגיעו לשכבת הרשת (ה-route רושם וחוסם; בקשה שה-CSP חסם לא מגיעה אליו).",
  "",
  "| מקרה | ה-sanitizer הסיר | full · מסלול 1 | raw · מסלול 1 | full · מסלול 2 | raw · מסלול 2 | raw · עמוד הייצוא |",
  "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.what} | ${r.sanitizerRemoved.length ? r.sanitizerRemoved.join(", ").replace(/\|/g, "/") : "—"} | ${cell(r["full-path1"])} | ${cell(r["raw-path1"])} | ${cell(r["full-path2"])} | ${cell(r["raw-path2"])} | ${cell(r["raw-export"])} |`),
  "",
  "## בדיקת ה-sandbox (סקריפט שלנו, עם nonce, בתוך ה-iframe)",
  "",
  "```json",
  JSON.stringify(JSON.parse(fs.readFileSync(path.join(OUT, "attack-results.json"), "utf8")).sandboxProbe, null, 2),
  "```",
  "",
  "## הודעות מזויפות להורה של מסלול 2",
  "",
  "שלוש הודעות בצורה של דו\"ח מדידה: מהחלון עצמו, מ-iframe אחר, ומה-iframe הנכון אבל בצורה שגויה.",
  "",
  "```json",
  JSON.stringify(JSON.parse(fs.readFileSync(path.join(OUT, "attack-results.json"), "utf8")).originProbe, null, 2),
  "```",
];
fs.writeFileSync(path.join(OUT, "attack-results.md"), lines.join("\n") + "\n");
