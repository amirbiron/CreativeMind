/**
 * גלריית השוואה מקומית (דרישה של אמיר): בחירת שקופית, לפני ואחרי ביקורת לכל זרוע, מבחני לחץ, ייצוא PowerPoint (צד ליד צד
 * מול ה-HTML) וקישורים לקבצים. כלי לבחינת תוצאות, לא ממשק מוצר. קובץ אחד: out/spike/index.html, והתמונות לידו.
 * כל הנתונים נכנסים כ-JSON בתוך הדף, ומוצגים דרך textContent בלבד.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(OUT, p), "utf8"));
const exists = (p) => fs.existsSync(path.join(OUT, p));
const content = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "deck.json"), "utf8"));
const dir = readJson("direction.json");
const stress = exists("stress.json") ? readJson("stress.json") : {};

/** עותק JPEG לגלריה (קל יותר לטעינה מטאבלט), אם אין */
function jpg(rel) {
  const out = rel.replace(/\.png$/, ".jpg");
  if (!exists(out)) execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), "jpg", path.join(OUT, rel), path.join(OUT, out)]);
  return out;
}

const arms = ["A", "B", "C"].filter((a) => exists(`${a}/v1/report.json`));
// קישור לקובץ בענף ב-GitHub: בתוך artifact של claude.ai הורדה ישירה (<a download>) נחסמת, וקישור רגיל נפתח מחוץ לדף
const GH = "https://github.com/amirbiron/CreativeMind/raw/claude/trusting-bohr-6icotm/experiments/deck-design/out/spike/";
const ARM_NAME = { A: "A · HTML חופשי", B: "B · Scene Graph", C: "C · HTML מעוגן" };
const data = { title: content.deck_title, direction: { name: dir.name_he, concept: dir.concept_he, signature: dir.signature_move_he, fonts: `${dir.type?.display_font} / ${dir.type?.text_font}` }, arms: {} };
for (const a of arms) {
  const c0 = readJson(`${a}/critic.v0.json`);
  // ביקורת האימות של v1 לא רצה כשנגמר הקרדיט ב-API (critic.v1.missing.json)
  const c1 = exists(`${a}/critic.v1.json`) ? readJson(`${a}/critic.v1.json`) : null;
  const r0 = readJson(`${a}/v0/report.json`), r1 = readJson(`${a}/v1/report.json`);
  const d0 = readJson(`${a}/design.v0.json`), d1 = readJson(`${a}/design.v1.json`);
  const fixLog = readJson(`${a}/fix-log.json`);
  const px = exists(`${a}/pptx-analysis.json`) ? readJson(`${a}/pptx-analysis.json`) : null;
  const iss = (c, id) => {
    if (!c) return { score: "לא נבדק (נגמר הקרדיט ב-API)", issues: [] };
    const s = (c.slides ?? []).find((x) => x.slide_id === id);
    return s ? { score: s.score, issues: (s.issues ?? []).map((i) => `${i.severity} · ${i.type}: ${i.observation_he}`) } : { score: null, issues: [] };
  };
  const defects = (r, i) => [...r.slides[i].measured.map((d) => `${d.check}: ${d.el ?? ""} ${d.detail ?? ""}`), ...r.slides[i].pipeline.map((d) => `${d.check}: ${d.msg ?? ""}`)];
  data.arms[a] = {
    name: ARM_NAME[a],
    deckScore: [c0.deck?.score ?? null, c1 ? c1.deck?.score ?? null : "לא נבדק"],
    pptx: { fixed: `${a}/deck.pptx`, raw: `${a}/deck.raw.pptx`, ghFixed: `${GH}${a}/deck.pptx`, ghRaw: `${GH}${a}/deck.raw.pptx` },
    slides: content.slides.map((s, i) => {
      const n = i + 1;
      const st = {};
      for (const [variant, rows] of Object.entries(stress[a] ?? {})) {
        if (!Array.isArray(rows)) continue;
        const row = rows.find((r) => r.slide === n);
        if (row) st[variant] = { img: jpg(row.png), fitSaved: row.fitSaved, shrunk: row.shrunk.length, newDefects: row.newDefects.map((d) => `${d.check}: ${d.el ?? ""}`) };
      }
      const ps = px?.["deck.pptx"]?.analysis?.slides?.[i];
      const psr = px?.["deck.raw.pptx"]?.analysis?.slides?.[i];
      return {
        v0: jpg(`${a}/v0/slide-${n}.png`), v1: jpg(`${a}/v1/slide-${n}.png`),
        intent0: d0.slides.find((x) => x.id === s.id)?.intent_he ?? "", intent1: d1.slides.find((x) => x.id === s.id)?.intent_he ?? "",
        fixed: (fixLog.replaced ?? []).includes(s.id),
        critic0: iss(c0, s.id), critic1: iss(c1, s.id), defects0: defects(r0, i), defects1: defects(r1, i),
        stress: st,
        side: exists(`${a}/side-by-side/slide-${n}.png`) ? jpg(`${a}/side-by-side/slide-${n}.png`) : null,
        pptx: ps ? `טקסט ניתן לעריכה: ${ps.editableTexts}/${ps.expectedTexts} · תיבות טקסט: ${ps.textBoxes} · תמונות: ${ps.pictures} · פסקאות עבריות עם rtl: ${ps.hebrewRtl}/${ps.hebrewParagraphs} (בקובץ הגולמי: ${psr?.hebrewRtl ?? "?"}/${psr?.hebrewParagraphs ?? "?"})` : "",
      };
    }),
  };
}

const html = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spike: עיצוב מצגות — גלריית השוואה</title>
<meta name="claude:search" content="גלריית השוואה לניסוי עיצוב מצגות בעברית: שלוש גישות לעיצוב אותן ארבע שקופיות, זו לצד זו. בוחרים שקופית ורואים לכל גישה את העיצוב לפני ואחרי ביקורת, את הערות המבקר, מבחני לחץ על טקסט והשוואה מול קובץ PowerPoint. רקע כהה, צילומי שקופיות גדולים, ושדה ציון לכל שקופית.">
<style>
body{font-family:system-ui,"Segoe UI",Arial,sans-serif;margin:0;background:#1c1c1c;color:#eee;line-height:1.45}
header{position:sticky;top:0;background:#111;padding:12px 16px;z-index:2;border-bottom:1px solid #333}
h1{font-size:18px;margin:0 0 6px} .meta{font-size:13px;color:#aaa}
nav{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center}
button,select{font:inherit;background:#2a2a2a;color:#eee;border:1px solid #444;border-radius:6px;padding:6px 12px;cursor:pointer}
button[aria-pressed=true]{background:#e8d9b8;color:#111;border-color:#e8d9b8}
main{padding:16px;display:grid;gap:20px}
.arm{background:#242424;border:1px solid #333;border-radius:10px;padding:12px}
.arm h2{font-size:16px;margin:0 0 8px;display:flex;gap:12px;flex-wrap:wrap;align-items:baseline}
.arm h2 small{color:#aaa;font-weight:400}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:12px}
figure{margin:0} figure img{width:100%;display:block;border-radius:4px;background:#000}
figcaption{font-size:13px;color:#ccc;margin-top:6px}
ul{margin:4px 0 0;padding-inline-start:18px;font-size:13px;color:#ccc} li{margin:2px 0}
.tag{display:inline-block;font-size:12px;padding:1px 8px;border-radius:10px;background:#3a3a3a;color:#ddd}
.ok{background:#284a2e} .bad{background:#5a2a24}
details{margin-top:10px} summary{cursor:pointer;color:#e8d9b8}
a{color:#e8d9b8}
.rate{margin-top:8px;font-size:13px}
</style></head><body>
<header>
  <h1 id="title"></h1>
  <div class="meta" id="dir"></div>
  <nav id="slides" aria-label="בחירת שקופית"></nav>
  <nav><span class="meta">PowerPoint:</span><span id="dl"></span></nav>
  <nav><button id="copy" type="button">העתקת הציונים (CSV)</button><button id="csv" type="button">הורדת הציונים</button><span class="meta" id="copied" aria-live="polite"></span></nav>
</header>
<main id="main"></main>
<script id="data" type="application/json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script>
const D = JSON.parse(document.getElementById("data").textContent);
const el = (t, props = {}, ...kids) => { const e = document.createElement(t); for (const [k, v] of Object.entries(props)) (k === "text" ? (e.textContent = v) : e.setAttribute(k, v)); for (const k of kids) if (k) e.append(k); return e; };
const ratings = {};
document.getElementById("title").textContent = D.title;
document.getElementById("dir").textContent = "כיוון אמנותי: " + D.direction.name + " — " + D.direction.concept + " · גופנים: " + D.direction.fonts;
const dl = document.getElementById("dl");
// קובץ מקומי (כשהגלריה נפתחת מהדיסק) וקישור ל-GitHub (בתוך artifact, שבו הורדה ישירה נחסמת)
for (const [a, v] of Object.entries(D.arms)) { dl.append(el("span", { text: a + ": " }), el("a", { href: v.pptx.ghFixed, text: "deck.pptx" }), " / ", el("a", { href: v.pptx.ghRaw, text: "גולמי" }), " (", el("a", { href: v.pptx.fixed, download: "", text: "מקומי" }), ")   "); }
let current = 0;
const nav = document.getElementById("slides");
const first = Object.values(D.arms)[0];
first.slides.forEach((_, i) => { const b = el("button", { type: "button", text: "שקופית " + (i + 1) }); b.onclick = () => { current = i; render(); }; nav.append(b); });
function list(items, empty) { const u = el("ul"); (items.length ? items : [empty]).forEach((t) => u.append(el("li", { text: t }))); return u; }
function render() {
  [...nav.children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === current)));
  const main = document.getElementById("main"); main.textContent = "";
  for (const [a, arm] of Object.entries(D.arms)) {
    const s = arm.slides[current];
    const box = el("section", { class: "arm" });
    box.append(el("h2", {}, el("span", { text: arm.name }), el("small", { text: "ציון ה-Critic למצגת — לפני: " + arm.deckScore[0] + " · אחרי: " + arm.deckScore[1] }), el("span", { class: "tag " + (s.fixed ? "bad" : "ok"), text: s.fixed ? "השקופית תוקנה בסבב" : "לא תוקנה (זהה בפיקסלים ל-v0)" })));
    const pair = el("div", { class: "pair" });
    pair.append(el("figure", {}, el("img", { src: s.v0, alt: "v0", loading: "lazy" }), el("figcaption", { text: "לפני ביקורת (v0) · Critic: " + s.critic0.score + "/5 · " + s.intent0 }), list(s.critic0.issues, "אין הערות"), list(s.defects0.map((d) => "בדיקה: " + d), "בדיקות אוטומטיות: אין פגמים")));
    pair.append(el("figure", {}, el("img", { src: s.v1, alt: "v1", loading: "lazy" }), el("figcaption", { text: "אחרי תיקון (v1) · Critic: " + s.critic1.score + (typeof s.critic1.score === "number" ? "/5" : "") + " · " + s.intent1 }), list(s.critic1.issues, "אין הערות"), list(s.defects1.map((d) => "בדיקה: " + d), "בדיקות אוטומטיות: אין פגמים")));
    box.append(pair);
    const sel = el("select", { "aria-label": "ציון" }); ["", "1", "2", "3", "4", "5"].forEach((v) => sel.append(el("option", { value: v, text: v || "—" })));
    const key = a + "," + (current + 1); sel.value = ratings[key] ?? ""; sel.onchange = () => { ratings[key] = sel.value; };
    box.append(el("div", { class: "rate" }, "הציון שלך ל-v1 (מעצב מקצועי היה חותם על זה?): ", sel));
    if (s.side) { const d = el("details"); d.append(el("summary", { text: "PowerPoint: מימין ה-HTML, משמאל הקובץ אחרי רינדור ב-LibreOffice" }), el("figure", {}, el("img", { src: s.side, alt: "pptx", loading: "lazy" }), el("figcaption", { text: s.pptx }))); box.append(d); }
    const st = Object.entries(s.stress);
    if (st.length) { const d = el("details"); d.append(el("summary", { text: "מבחני לחץ על השקופית הזו (" + st.length + ")" })); const p = el("div", { class: "pair" }); for (const [name, v] of st) p.append(el("figure", {}, el("img", { src: v.img, alt: name, loading: "lazy" }), el("figcaption", { text: name + " · " + (v.shrunk ? "data-fit הקטין " + v.shrunk + " אלמנטים" + (v.fitSaved ? " והציל" : " ולא הספיק") : "בלי הקטנה") }), list(v.newDefects, "אין פגמים חדשים"))); d.append(p); box.append(d); }
    main.append(box);
  }
}
const csvText = () => ["arm,slide,score", ...Object.entries(ratings).filter(([, v]) => v).map(([k, v]) => k + "," + v)].join("\\n");
document.getElementById("copy").onclick = async () => {
  const out = document.getElementById("copied");
  try { await navigator.clipboard.writeText(csvText()); out.textContent = "הועתק"; } catch { out.textContent = "ההעתקה נחסמה; אפשר לבחור את השקופיות ולרשום את הציונים ידנית"; }
};
document.getElementById("csv").onclick = () => {
  const a = el("a", { href: URL.createObjectURL(new Blob([csvText()], { type: "text/csv" })), download: "ratings.csv" }); a.click();
};
render();
</script></body></html>`;
fs.writeFileSync(path.join(OUT, "index.html"), html);
console.log("gallery:", path.join(OUT, "index.html"));
