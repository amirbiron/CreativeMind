/**
 * דף הדירוג העיוור של שלב 2 (בריף 4.4, בגרסה שאמיר אישר: זרוע A בלבד).
 * - לכל שקופית שתוקנה: v0 והגרסה האחרונה, בסדר אקראי, תחת "א" ו"ב" — בלי לדעת מי מהן אחרי הביקורת. כך הציונים מודדים את
 *   ה-Critic (כלל 5: אם הוא מוסיף פחות מ-0.3, מוותרים על סבב התיקון). שקופית שלא תוקנה מוצגת פעם אחת.
 * - שמות קבצי התמונות אקראיים, והמפתח (key.json) נשאר מחוץ לדף.
 * - שאלה למצגות כולן: האם הן נראות כמו אותה תבנית?
 * - טבלה חיה של מה שנרשם, שמירה בדפדפן (localStorage, אם זמין), והעתקה כ-CSV.
 * הפלט: out/full/rating/{index.html, img/*.jpg} ו-out/full/rating-key.json.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "full");
const RATE = path.join(OUT, "rating");
const DECK_NAMES = { investor: "הצעה למשקיעים", cafe: "השקת בית קפה", training: "הדרכה פנימית" };
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const same = (a, b) => execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), "same", a, b], { encoding: "utf8" }).trim() === "same";

fs.rmSync(RATE, { recursive: true, force: true });
fs.mkdirSync(path.join(RATE, "img"), { recursive: true });
const key = {};
const data = { decks: [] };
const code = () => crypto.randomBytes(5).toString("hex");
const put = (src, meta) => {
  const c = code();
  fs.copyFileSync(src, path.join(RATE, "img", `${c}.jpg`));
  key[c] = meta;
  return c;
};

for (const deck of Object.keys(DECK_NAMES)) {
  const dir = path.join(OUT, deck, "A");
  if (!fs.existsSync(path.join(dir, "rounds.json"))) { console.log(`skip ${deck}: not finished`); continue; }
  const { final } = readJson(path.join(dir, "rounds.json"));
  const content = readJson(path.join(ROOT, "content", "full", `${deck}.json`));
  const slides = content.slides.map((s, i) => {
    const n = i + 1;
    const v0 = path.join(dir, "v0", `slide-${n}.jpg`), vf = path.join(dir, final, `slide-${n}.jpg`);
    const unchanged = final === "v0" || same(path.join(dir, "v0", `slide-${n}.png`), path.join(dir, final, `slide-${n}.png`));
    if (unchanged) return { n, title: s.title, options: [put(vf, { deck, slide: n, version: "both", note: "unchanged" })] };
    const pair = [put(v0, { deck, slide: n, version: "v0" }), put(vf, { deck, slide: n, version: final })];
    if (crypto.randomInt(2)) pair.reverse();
    return { n, title: s.title, options: pair };
  });
  const sheet = put(path.join(dir, final, "contact-sheet.jpg"), { deck, slide: "all", version: final, note: "contact sheet" });
  data.decks.push({ id: deck, name: DECK_NAMES[deck], sheet, slides });
}
fs.writeFileSync(path.join(OUT, "rating-key.json"), JSON.stringify(key, null, 2) + "\n");

const html = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>דירוג עיוור: שלוש מצגות</title>
<meta name="claude:search" content="דף דירוג עיוור לשקופיות של שלוש מצגות בעברית: הצעה למשקיעים, השקת בית קפה והדרכה פנימית. לכל שקופית נותנים ציון מ-1 עד 5, ובשקופיות שיש להן שתי גרסאות מדרגים את שתיהן בלי לדעת מי מהן אחרי הביקורת. טבלה חיה של הציונים והעתקה שלהם.">
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#16181b;color:#eee;font:16px/1.5 system-ui,"Segoe UI",Arial,sans-serif}
header{position:sticky;top:0;z-index:2;background:#0f1012;border-bottom:1px solid #333;padding:10px 16px}
h1{font-size:19px;margin:0 0 4px}
.meta{color:#aaa;font-size:14px}
nav{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid #444;background:#26282c;color:#eee;padding:8px 14px;min-height:44px}
button[aria-pressed=true]{background:#e9dcbc;color:#111;border-color:#e9dcbc}
main{padding:16px;display:grid;gap:22px;max-width:1500px;margin:0 auto}
section.slide{background:#202226;border:1px solid #333;border-radius:12px;padding:14px}
section.slide h2{font-size:16px;margin:0 0 10px}
.opts{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,560px),1fr));gap:14px}
figure{margin:0}
figure img{width:100%;aspect-ratio:16/9;display:block;border-radius:6px;background:#000}
.label{font-weight:700;font-size:15px;margin:6px 0}
.scores{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.scores button{min-width:52px}
table{border-collapse:collapse;width:100%;font-size:14px}
td,th{border-bottom:1px solid #333;padding:6px 8px;text-align:start}
.missing{color:#f3a2a2}
.sheets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:12px}
details{background:#202226;border:1px solid #333;border-radius:12px;padding:12px}
summary{cursor:pointer;font-weight:700}
</style></head><body>
<header>
  <h1>דירוג עיוור — מעצב מקצועי היה חותם על זה?</h1>
  <div class="meta">1 = בכלל לא, 5 = בהחלט. בשקופיות עם שתי גרסאות (א, ב), דרג את שתיהן: הסדר אקראי, ולא כתוב מי מהן אחרי הביקורת.</div>
  <nav id="decks"></nav>
  <nav><span class="meta" id="progress" aria-live="polite"></span><button id="copy" type="button">העתקת הציונים</button><span class="meta" id="copied" aria-live="polite"></span></nav>
</header>
<main id="main"></main>
<script id="data" type="application/json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script>
{
const D = JSON.parse(document.getElementById("data").textContent);
const STORE = "deck-rating-stage2-v1";
let state = { scores: {}, template: null };
try { const s = JSON.parse(localStorage.getItem(STORE) || "null"); if (s && typeof s === "object") state = { scores: s.scores || {}, template: s.template || null }; } catch {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch {} };
const el = (t, props = {}, ...kids) => { const e = document.createElement(t); for (const [k, v] of Object.entries(props)) (k === "text" ? (e.textContent = v) : e.setAttribute(k, v)); for (const k of kids) if (k != null) e.append(k); return e; };
const LETTERS = ["א", "ב"];
const total = D.decks.reduce((n, d) => n + d.slides.reduce((m, s) => m + s.options.length, 0), 0);
let current = D.decks[0] ? D.decks[0].id : null;

// לחיצה על ציון מעדכנת רק את השורה שלה ואת הסיכום, בלי לבנות את הדף מחדש (בנייה מחדש מקפיצה את הגלילה בטאבלט)
function scoreRow(code, label) {
  const row = el("div", { class: "scores", role: "group", "aria-label": label });
  for (let v = 1; v <= 5; v++) {
    const b = el("button", { type: "button", "aria-pressed": String(state.scores[code] === v), text: String(v) });
    b.onclick = () => {
      state.scores[code] = v; save();
      for (const x of row.children) x.setAttribute("aria-pressed", String(x === b));
      refreshSummary();
    };
    row.append(b);
  }
  return row;
}

function summary() {
  updateProgress();
  const t = el("table");
  t.append(el("tr", {}, el("th", { text: "מצגת" }), el("th", { text: "שקופית" }), el("th", { text: "א" }), el("th", { text: "ב" })));
  for (const d of D.decks) for (const s of d.slides) {
    const cells = s.options.map((c) => { const v = state.scores[c]; return el("td", { class: v ? "" : "missing", text: v ? String(v) : "—" }); });
    if (cells.length === 1) cells.push(el("td", { text: "(גרסה אחת)" }));
    t.append(el("tr", {}, el("td", { text: d.name }), el("td", { text: String(s.n) }), ...cells));
  }
  const box = el("details", { id: "summary" }, el("summary", { text: "מה נרשם עד עכשיו" }), t);
  return box;
}
function refreshSummary() {
  const old = document.getElementById("summary");
  const fresh = summary();
  if (old) { fresh.open = old.open; old.replaceWith(fresh); }
}
function updateProgress() {
  const done = Object.keys(state.scores).length;
  document.getElementById("progress").textContent = "נרשמו " + done + " ציונים מתוך " + total + (state.template ? " · תבנית: " + state.template : " · שאלת התבנית עוד לא נענתה");
}

function render() {
  const nav = document.getElementById("decks"); nav.textContent = "";
  for (const d of D.decks) { const b = el("button", { type: "button", "aria-pressed": String(d.id === current), text: d.name }); b.onclick = () => { current = d.id; render(); window.scrollTo(0, 0); }; nav.append(b); }
  const tb = el("button", { type: "button", "aria-pressed": String(current === "template"), text: "אותה תבנית?" }); tb.onclick = () => { current = "template"; render(); window.scrollTo(0, 0); }; nav.append(tb);
  const main = document.getElementById("main"); main.textContent = "";
  main.append(summary());
  if (current === "template") {
    main.append(el("section", { class: "slide" }, el("h2", { text: "שלוש המצגות, זו לצד זו: הן נראות כמו אותה תבנית?" }),
      el("div", { class: "sheets" }, ...D.decks.map((d) => el("figure", {}, el("img", { src: "img/" + d.sheet + ".jpg", alt: d.name }), el("div", { class: "label", text: d.name })))),
      (() => { const row = el("div", { class: "scores" }); for (const v of ["כן", "חלקית", "לא"]) { const b = el("button", { type: "button", "aria-pressed": String(state.template === v), text: v }); b.onclick = () => { state.template = v; save(); for (const x of row.children) x.setAttribute("aria-pressed", String(x === b)); updateProgress(); }; row.append(b); } return row; })()));
    return;
  }
  const d = D.decks.find((x) => x.id === current);
  for (const s of d.slides) {
    const box = el("section", { class: "slide" }, el("h2", { text: d.name + " · שקופית " + s.n + " — " + s.title }));
    const opts = el("div", { class: "opts" });
    s.options.forEach((c, i) => {
      const label = s.options.length === 1 ? "הציון לשקופית " + s.n : "גרסה " + LETTERS[i] + " של שקופית " + s.n;
      opts.append(el("figure", {}, el("img", { src: "img/" + c + ".jpg", alt: label, loading: "lazy" }), el("div", { class: "label", text: label }), scoreRow(c, label)));
    });
    box.append(opts);
    main.append(box);
  }
}

document.getElementById("copy").onclick = async () => {
  // שורה לכל ציון: מצגת, שקופית, גרסה (א/ב כמו בדף), ציון, וקוד התמונה לפענוח אצלנו. הקוד לא מגלה מי מהגרסאות אחרי הביקורת
  const rows = ["מצגת,שקופית,גרסה,ציון,קוד"];
  for (const d of D.decks) for (const s of d.slides) s.options.forEach((c, i) => {
    if (state.scores[c]) rows.push([d.name, s.n, s.options.length === 1 ? "אחת" : LETTERS[i], state.scores[c], c].join(","));
  });
  rows.push("אותה תבנית?,,," + (state.template || "") + ",");
  const out = document.getElementById("copied");
  try { await navigator.clipboard.writeText(rows.join("\\n")); out.textContent = "הועתק"; } catch { out.textContent = "ההעתקה נחסמה: אפשר לצלם את הטבלה 'מה נרשם עד עכשיו'"; }
};
render();
}
</script></body></html>`;
fs.writeFileSync(path.join(RATE, "index.html"), html);
console.log("rating page:", path.join(RATE, "index.html"), "images:", Object.keys(key).length);
