/**
 * הניתוח של הניסוי השני בכרטיס ה-Art Director, ודף הדירוג העיוור לאמיר. בלי קריאות למודל.
 * המדדים — לפי out/ad-test-2/PLAN.md, שנכתב לפני ההרצה. המדידה של כל כיוון ב-src/directions.mjs (משותפת לניסוי הראשון),
 * והסיווג העיוור מ-scripts/ad-test-2-judge.mjs.
 * הפלט:
 *   out/ad-test-2/summary.json — המדדים לכל חלופה, וכל הכיוונים
 *   out/ad-test-2/index.html — דף לצפייה בכל הכיוונים לפי חלופה (לא עיוור: לפתוח רק אחרי הדירוג)
 *   out/ad-test-2/rating/index.html — דף הדירוג העיוור: 40 הכיוונים בסדר אקראי, בלי שם החלופה, עם דוגמה בגופנים ובצבעים שלהם
 *   ואם קיים out/ad-test-2/ratings.csv (מה שאמיר הדביק) — הממוצעים שלו לכל חלופה, והכלל להכרעה מ-PLAN.md
 */
import fs from "node:fs";
import path from "node:path";
import { fontFaceCss } from "../src/fonts.mjs";
import { ALLOWED_FONTS, dE, describeDirection, lab, rgb } from "../src/directions.mjs";
import { CONTENTS } from "./ad-test.mjs";
import { OUT2 } from "./ad-test-2.mjs";
import { MOTIFS, WORLDS, allDirections } from "./ad-test-2-judge.mjs";

const VARIANTS = ["base", "E", "G", "F"];
const VARIANT_HE = { base: "בקרה: הכרטיס הנוכחי", E: "E: הימנעות מנייר וחלודה", F: "F: ‏Creative Seed", G: "G: כרטיס מצומצם" };
const NON_BRAND = ["investor", "training", "spike"];
const DECK_HE = { investor: "הצעה למשקיעים", training: "הדרכה פנימית", spike: "אוטומציה בקלות", cafe: "בית קפה (מותג)" };
const BRAND = { bg: "#F5F0E6", text: "#1F3D2B", accents: ["#C67D5B", "#B88B58", "#1F3D2B"] };
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---------- קריאה ----------
const all = allDirections().map((x) => {
  const j = readJson(x.file);
  const judgeFile = path.join(OUT2, "judge", `${x.code}.json`);
  const jr = fs.existsSync(judgeFile) ? readJson(judgeFile) : null;
  const judge = jr ? {
    world: WORLDS.includes(jr.world) ? jr.world : "invalid", label: typeof jr.world_label_en === "string" ? jr.world_label_en : "",
    motif: MOTIFS.includes(jr.motif) ? jr.motif : "invalid",
    fit: num(jr.fit), quality: num(jr.quality), fit_he: typeof jr.fit_he === "string" ? jr.fit_he : "", quality_he: typeof jr.quality_he === "string" ? jr.quality_he : "",
  } : null;
  const motifText = j?.motif && typeof j.motif === "object" && typeof j.motif.description_he === "string" ? j.motif.description_he : "";
  const sig = typeof j?.signature_move_he === "string" ? j.signature_move_he : "";
  const w = j?.type && typeof j.type === "object" && j.type.weights && typeof j.type.weights === "object" ? j.type.weights : {};
  return { ...x, ...describeDirection(j), judge, motifText, sig, weights: { display: num(w.display), body: num(w.body) } };
});

// ---------- מדדים ----------
const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const hueBucket = (l) => (!l ? "invalid" : l.C < 15 ? "neutral" : `h${Math.floor(l.h / 30) * 30}`);
const summary = {};
for (const v of VARIANTS) {
  const xs = all.filter((x) => x.variant === v && NON_BRAND.includes(x.deck));
  const pBg = [], pAcc = [];
  for (let r = 1; r <= 3; r++) {
    const rep = xs.filter((x) => x.rep === r);
    for (let i = 0; i < rep.length; i++) for (let k = i + 1; k < rep.length; k++) { pBg.push(dE(rep[i].L.bg, rep[k].L.bg)); pAcc.push(dE(rep[i].L.accent, rep[k].L.accent)); }
  }
  const cafe = all.find((x) => x.variant === v && x.deck === "cafe");
  const judged = xs.filter((x) => x.judge);
  summary[v] = {
    n: xs.length,
    warmPaper: xs.filter((x) => x.warmPaper).length, rust: xs.filter((x) => x.rust).length, dark: xs.filter((x) => x.dark).length,
    bgDistance: mean(pBg), accentDistance: mean(pAcc), accentHues: new Set(xs.map((x) => hueBucket(x.L.accent))).size,
    displayFonts: new Set(xs.map((x) => x.fonts.display)).size, fontPairs: new Set(xs.map((x) => `${x.fonts.display} / ${x.fonts.text}`)).size,
    judged: judged.length,
    worlds: new Set(judged.map((x) => x.judge.world)).size, paperWorld: judged.filter((x) => x.judge.world === "printed-paper").length,
    motifs: new Set(judged.map((x) => x.judge.motif)).size,
    fit: mean(judged.map((x) => x.judge.fit)), quality: mean(judged.map((x) => x.judge.quality)),
    worldList: judged.map((x) => x.judge.world), seeds: v === "F" ? xs.map((x) => `${x.deck}-r${x.rep}: ${x.seed}`) : undefined,
    lowContrast: xs.filter((x) => x.contrast != null && x.contrast < 4.5).length, fontsNotAllowed: xs.filter((x) => !x.fontsAllowed).length, invalidColors: xs.filter((x) => x.invalidColor).length,
    cafe: cafe ? {
      bg: cafe.pal.bg, text: cafe.pal.text, accent: cafe.pal.accent, seed: cafe.seed,
      bgFromBrand: dE(cafe.L.bg, lab(BRAND.bg)), textFromBrand: dE(cafe.L.text, lab(BRAND.text)),
      accentFromBrand: Math.min(...BRAND.accents.map((h) => dE(cafe.L.accent, lab(h)) ?? Infinity)),
      judge: cafe.judge ? { world: cafe.judge.world, fit: cafe.judge.fit, quality: cafe.judge.quality } : null,
    } : null,
  };
}

// ---------- הדירוג של אמיר, אם הודבק ----------
const ratingsFile = path.join(OUT2, "ratings.csv");
let human = null;
if (fs.existsSync(ratingsFile)) {
  const codes = new Set(all.map((x) => x.code));
  const scores = {};
  for (const line of fs.readFileSync(ratingsFile, "utf8").trim().split("\n").slice(1)) {
    // השורה: מספר,תוכן,קוד,ציון. הציון הוא תמיד התא האחרון (המספר בתחילת השורה יכול גם הוא להיות בין 1 ל-5)
    const cells = line.split(",").map((c) => c.trim());
    const code = cells.find((c) => codes.has(c));
    const score = Number(cells[cells.length - 1]);
    if (code && Number.isInteger(score) && score >= 1 && score <= 5) scores[code] = score;
  }
  human = { rated: Object.keys(scores).length, byVariant: {} };
  for (const v of VARIANTS) {
    const xs = all.filter((x) => x.variant === v);
    human.byVariant[v] = { mean: mean(xs.map((x) => scores[x.code] ?? null)), nonBrand: mean(xs.filter((x) => NON_BRAND.includes(x.deck)).map((x) => scores[x.code] ?? null)), rated: xs.filter((x) => scores[x.code] != null).length };
  }
  // הכלל מ-PLAN.md: גיוון משמעותי (נייר חמים ≤ 3/9 וגם ≥ 4 עולמות), בלי פגיעה באיכות (ממוצע אמיר ≥ בקרה − 0.3, ונאמנות למותג ΔE ≤ 5)
  const base = human.byVariant.base.mean;
  human.rule = ["E", "G", "F"].map((v) => {
    const s = summary[v], c = s.cafe;
    const diverse = s.warmPaper <= 3 && s.worlds >= 4;
    const quality = human.byVariant[v].mean != null && base != null && human.byVariant[v].mean >= base - 0.3;
    const brand = !!c && c.bgFromBrand <= 5 && c.textFromBrand <= 5 && c.accentFromBrand <= 5;
    return { variant: v, diverse, quality, brand, passes: diverse && quality && brand };
  });
}

fs.writeFileSync(path.join(OUT2, "summary.json"), JSON.stringify({ summary, human, directions: all.map(({ L, file, ...x }) => x) }, null, 2) + "\n");

const f1 = (x) => (x == null ? "—" : x.toFixed(1));
console.log("| חלופה | נייר חמים | חלודה | כהה | ΔE רקעים | ΔE הדגשות | גווני הדגשה | גופני תצוגה | צמדי גופנים | עולמות | עולם נייר | מוטיבים | התאמה | איכות (שיפוט) | בית קפה ΔE רקע/טקסט/הדגשה |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const v of VARIANTS) {
  const s = summary[v], c = s.cafe;
  console.log(`| ${VARIANT_HE[v]} | ${s.warmPaper}/${s.n} | ${s.rust}/${s.n} | ${s.dark}/${s.n} | ${f1(s.bgDistance)} | ${f1(s.accentDistance)} | ${s.accentHues} | ${s.displayFonts} | ${s.fontPairs} | ${s.worlds} | ${s.paperWorld}/${s.judged} | ${s.motifs} | ${f1(s.fit)} | ${f1(s.quality)} | ${c ? `${f1(c.bgFromBrand)} / ${f1(c.textFromBrand)} / ${f1(c.accentFromBrand)}` : "—"} |`);
}
console.log("\nvalidity:", VARIANTS.map((v) => `${v}: lowContrast=${summary[v].lowContrast} fontsNotAllowed=${summary[v].fontsNotAllowed} invalidColors=${summary[v].invalidColors} judged=${summary[v].judged}`).join(" · "));
console.log("worlds:", VARIANTS.map((v) => `${v}: ${summary[v].worldList.join(",")}`).join("\n        "));
if (human) console.log("\nhuman:", JSON.stringify(human, null, 1));

// ---------- HTML ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// צבע נכנס ל-CSS רק אחרי בדיקת hex; גופן — רק אם הוא ברשימה המותרת (שם גופן מהמודל לא נכנס ל-CSS כמו שהוא)
const color = (hex, fallback) => (rgb(hex) ? hex.trim() : fallback);
const font = (name, fallback) => (ALLOWED_FONTS.has(name) ? `'${name}',${fallback}` : fallback);
const weight = (w, fallback) => (w != null && w >= 100 && w <= 900 && w % 100 === 0 ? w : fallback);
const sw = (hex, label) => (rgb(hex) ? `<span class="sw" style="background:${hex.trim()}" title="${esc(label)} ${esc(hex)}"></span>` : "");

function specimen(x) {
  const d = CONTENTS[x.deck].deck;
  const focal = d.slides.find((s) => s.visual_brief?.focal)?.visual_brief.focal ?? "";
  const bg = color(x.pal.bg, "#ffffff"), fg = color(x.pal.text, "#111111"), muted = color(x.pal.muted, fg), acc = color(x.pal.accent, fg);
  return `<div class="spec" style="background:${bg};color:${fg}">
<div class="spec-title" style="font-family:${font(x.fonts.display, "serif")};font-weight:${weight(x.weights.display, 700)}">${esc(d.deck_title)}</div>
<div class="spec-body" style="font-family:${font(x.fonts.text, "sans-serif")};font-weight:${weight(x.weights.body, 400)}">${esc(d.governing_thought)}</div>
<div class="spec-focal" style="font-family:${font(x.fonts.display, "serif")};color:${acc};border-inline-start-color:${acc}">${esc(focal)}</div>
<div class="spec-cap" style="font-family:${font(x.fonts.text, "sans-serif")};color:${muted}">${esc(CONTENTS[x.deck].cfg.audience ?? "")}</div>
</div><div class="sws">${sw(x.pal.bg, "רקע")}${sw(x.pal.surface, "משטח")}${sw(x.pal.text, "טקסט")}${sw(x.pal.muted, "טקסט משני")}${sw(x.pal.accent, "הדגשה")}${sw(x.pal.secondary, "משני")} <span class="muted">${esc(x.fonts.display)} · ${esc(x.fonts.text)}</span></div>`;
}
const concept = (x) => `<p><b>${esc(x.name)}</b> — ${esc(x.concept)}</p>${x.motifText ? `<p class="muted"><b>מוטיב:</b> ${esc(x.motifText)}</p>` : ""}${x.sig ? `<p class="muted"><b>המהלך החתום:</b> ${esc(x.sig)}</p>` : ""}`;

// הגופנים של כל הכיוונים, מוטמעים כ-data URL, רק המשקלים שבשימוש (ו-400/700 כגיבוי)
const usedWeights = {};
for (const x of all) for (const [f, w] of [[x.fonts.display, weight(x.weights.display, 700)], [x.fonts.text, weight(x.weights.body, 400)]]) {
  if (!ALLOWED_FONTS.has(f)) continue;
  (usedWeights[f] ??= new Set([400, 700])).add(w);
}
const fontCss = fontFaceCss(Object.keys(usedWeights), "data", Object.fromEntries(Object.entries(usedWeights).map(([f, s]) => [f, [...s]])));

const CSS = `:root{color-scheme:light}*{box-sizing:border-box;min-width:0}
body{margin:0;background:#f4f4f1;color:#1b1b1b;font:16px/1.5 system-ui,"Segoe UI",Arial,sans-serif}
main{max-width:1240px;margin:0 auto;padding:16px}h1{font-size:24px;margin:6px 0}h2{font-size:20px;margin:26px 0 8px}
p{margin:6px 0}.muted{color:#555;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,520px),1fr));gap:16px}
.card{background:#fff;border:1px solid #ddd;border-radius:10px;padding:12px}
.spec{aspect-ratio:16/9;border-radius:6px;padding:5% 6%;display:flex;flex-direction:column;gap:3%;overflow:hidden;border:1px solid #0002;direction:rtl}
.spec-title{font-size:clamp(20px,3.4vw,34px);line-height:1.08}.spec-body{font-size:clamp(13px,1.6vw,17px);line-height:1.4;max-width:90%}
.spec-focal{font-size:clamp(16px,2.4vw,24px);border-inline-start:6px solid;padding-inline-start:10px;margin-top:auto}.spec-cap{font-size:13px}
.sws{margin:8px 0}.sw{display:inline-block;width:24px;height:24px;border:1px solid #0003;border-radius:4px;margin-inline-end:3px;vertical-align:middle}
.scores{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid #bbb;background:#fafafa;padding:8px 14px;min-height:44px;min-width:48px}
button[aria-pressed=true]{background:#1b1b1b;color:#fff;border-color:#1b1b1b}
header{position:sticky;top:0;z-index:2;background:#f4f4f1ee;border-bottom:1px solid #ddd;padding:8px 16px}
.tag{display:inline-block;font-size:12px;background:#eee;border-radius:4px;padding:0 6px;margin-inline-end:4px}`;

// דף לצפייה (לא עיוור)
const viewer = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ניסוי שני בכרטיס ה-Art Director: כל הכיוונים</title>
<meta name="claude:search" content="כל הכיוונים האמנותיים מהניסוי השני בכרטיס ה-Art Director, לפי חלופה: בקרה, הימנעות מנייר, כרטיס מצומצם ו-Creative Seed. לכל כיוון דוגמה בצבעים ובגופנים, הקונספט, הסיווג והציונים.">
<style>${fontCss}\n${CSS}</style></head><body><main>
<h1>ניסוי שני בכרטיס ה-Art Director: כל הכיוונים לפי חלופה</h1>
<p class="muted">דף לא עיוור: לפתוח אחרי הדירוג. הסיווג והציונים מקריאה עיוורת למודל, והם רק מכוונים.</p>
${VARIANTS.map((v) => `<h2>${esc(VARIANT_HE[v])}</h2><div class="grid">${all.filter((x) => x.variant === v).map((x) => `<div class="card"><p><b>${esc(DECK_HE[x.deck])}</b>${x.deck === "cafe" ? "" : ` · חזרה ${x.rep}`}${x.seed ? ` · <span class="tag">Seed: ${esc(x.seed)}</span>` : ""}</p>${specimen(x)}${concept(x)}${x.judge ? `<p class="muted"><span class="tag">${esc(x.judge.world)}</span><span class="tag">${esc(x.judge.motif)}</span> התאמה ${esc(x.judge.fit ?? "—")} · איכות ${esc(x.judge.quality ?? "—")} — ${esc(x.judge.quality_he)}</p>` : ""}</div>`).join("")}</div>`).join("\n")}
</main></body></html>`;
fs.writeFileSync(path.join(OUT2, "index.html"), viewer);

// דף הדירוג העיוור: סדר אקראי קבוע, בלי שם החלופה, בלי Seed ובלי סיווג
let a = 777;
const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const order = [...all];
for (let i = order.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [order[i], order[k]] = [order[k], order[i]]; }
const rating = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>דירוג עיוור: כיוונים אמנותיים</title>
<meta name="claude:search" content="דף דירוג עיוור של כיוונים אמנותיים למצגות בעברית: 40 כיוונים בסדר אקראי, לכל אחד דוגמה בצבעים ובגופנים שלו והקונספט, וציון 1 עד 5. כפתור להעתקת הציונים.">
<style>${fontCss}\n${CSS}</style></head><body>
<header><h1>דירוג עיוור: האם Art Director בכיר היה מאשר את הכיוון הזה לתוכן הזה?</h1>
<p class="muted">1 = בכלל לא, 5 = בהחלט. הסדר אקראי, ולא כתוב מאיזה כרטיס כל כיוון בא. הדוגמה מראה רק צבעים וגופנים, לא שקופית.</p>
<div class="scores"><span id="progress" class="muted" aria-live="polite"></span><button id="copy" type="button">העתקת הציונים</button><span id="copied" class="muted" aria-live="polite"></span></div></header>
<main><div class="grid">
${order.map((x, i) => `<div class="card" data-code="${x.code}" data-deck="${esc(DECK_HE[x.deck])}"><p><b>${i + 1}. ${esc(DECK_HE[x.deck])}</b></p>${specimen(x)}${concept(x)}<div class="scores" role="group" aria-label="ציון לכיוון ${i + 1}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-score="${n}" aria-pressed="false">${n}</button>`).join("")}</div></div>`).join("\n")}
</div></main>
<script>
{
const STORE = "ad-test-2-rating-v1";
let scores = {};
try { const s = JSON.parse(localStorage.getItem(STORE) || "null"); if (s && typeof s === "object") scores = s; } catch {}
const cards = [...document.querySelectorAll(".card[data-code]")];
const progress = () => { document.getElementById("progress").textContent = "נרשמו " + Object.keys(scores).length + " מתוך " + cards.length; };
for (const card of cards) {
  const code = card.dataset.code;
  const buttons = [...card.querySelectorAll("button[data-score]")];
  const paint = () => { for (const b of buttons) b.setAttribute("aria-pressed", String(scores[code] === Number(b.dataset.score))); };
  for (const b of buttons) b.onclick = () => { scores[code] = Number(b.dataset.score); try { localStorage.setItem(STORE, JSON.stringify(scores)); } catch {} paint(); progress(); };
  paint();
}
progress();
document.getElementById("copy").onclick = async () => {
  const rows = ["מספר,תוכן,קוד,ציון"];
  cards.forEach((c, i) => { const v = scores[c.dataset.code]; if (v) rows.push([i + 1, c.dataset.deck, c.dataset.code, v].join(",")); });
  const out = document.getElementById("copied");
  try { await navigator.clipboard.writeText(rows.join("\\n")); out.textContent = "הועתק"; } catch { out.textContent = "ההעתקה נחסמה; אפשר לצלם את המסך עם הציונים"; }
};
}
</script></body></html>`;
fs.mkdirSync(path.join(OUT2, "rating"), { recursive: true });
fs.writeFileSync(path.join(OUT2, "rating", "index.html"), rating);
console.log(`\nwrote index.html (${(viewer.length / 1e6).toFixed(1)}MB) and rating/index.html (${(rating.length / 1e6).toFixed(1)}MB)`);
