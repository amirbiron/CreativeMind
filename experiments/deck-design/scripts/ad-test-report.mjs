/**
 * הניתוח של הניסוי בכרטיס ה-Art Director (scripts/ad-test.mjs). בלי קריאות למודל: רק קריאת הכיוונים מהדיסק.
 *
 * מה נמדד, לכל גרסת כרטיס, על שלושת התכנים בלי מותג (9 כיוונים לגרסה):
 *   - רקע "נייר חמים": L* ≥ 88 ו-b* בין 3 ל-25 (בהיר ונוטה לצהוב), ו-a* > ‎−5. הספים כוילו על ארבעת הרקעים שחזרו עד עכשיו
 *     (‎#FFF6E5, ‏#F4F0E6, ‏#F5F0E6, ‏#F6F2E8) מול לבן ניטרלי ואפור — ההדפסה בסוף מראה את הכיול.
 *   - הדגשה "חלודה/אדמה": גוון h בין 15° ל-55°, רוויה C* ≥ 25, ו-L* בין 25 ל-65.
 *   - המרחק בין המצגות באותה חזרה: ΔE76 (מרחק אוקלידי ב-CIELAB) בין הרקעים ובין ההדגשות של כל זוג תכנים. מרחק גדול = שונה.
 *   - גופנים: כמה גופני תצוגה שונים, וכמה גופנים מחוץ לרשימה המותרת.
 *   - ניגודיות טקסט על רקע (WCAG): כמה כיוונים מתחת ל-4.5.
 *   - "עולם של נייר": סימן לפי מילות מפתח בשם, בקונספט ובהפניות. זה סימן גס, לא סיווג: אמיר רואה את הטקסט עצמו בדף.
 * בית הקפה (מסמך מותג): המרחק מצבעי המותג, כדי לוודא שההנחיה לא שוברת נאמנות למותג.
 * הפלט: out/ad-test/summary.json ו-out/ad-test/index.html (דף לצפייה, כל טקסט מהמודל עובר escape).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fontListForModel } from "../src/fonts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "out", "ad-test");
const VARIANTS = ["base", "worlds", "noExample", "both"];
const VARIANT_HE = { base: "הכרטיס הנוכחי", worlds: "עם הנחיית העולמות", noExample: "בלי הדוגמה", both: "הנחיית העולמות ובלי הדוגמה" };
const NON_BRAND = ["investor", "training", "spike"];
const DECK_HE = { investor: "הצעה למשקיעים", training: "הדרכה פנימית", spike: "אוטומציה בקלות (Spike)", cafe: "בית קפה (מותג)" };
const BRAND = { bg: "#F5F0E6", text: "#1F3D2B", accents: ["#C67D5B", "#B88B58", "#1F3D2B"] };
const ALLOWED = new Set(fontListForModel().map((f) => f.family));

// ---------- צבע ----------
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function rgb(hex) {
  if (typeof hex !== "string" || !HEX.test(hex.trim())) return null;
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function lab(hex) {
  const c = rgb(hex);
  if (!c) return null;
  const [r, g, b] = c.map(lin);
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const L = 116 * f(Y) - 16, A = 500 * (f(X) - f(Y)), B = 200 * (f(Y) - f(Z));
  return { L, a: A, b: B, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}
const dE = (x, y) => (x && y ? Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b) : null);
function luminance(hex) {
  const c = rgb(hex);
  return c ? 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) : null;
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return x == null || y == null ? null : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const warmPaper = (l) => !!l && l.L >= 88 && l.b >= 3 && l.b <= 25 && l.a > -5;
const rust = (l) => !!l && l.C >= 25 && l.h >= 15 && l.h <= 55 && l.L >= 25 && l.L <= 65;

// ---------- עולם של נייר (סימן גס) ----------
const PAPER = /נייר|קבל(ה|ות)|יומן|חותמ|מחבר[ות]|דפוס|מודפס|עיתון|טופס|טפסים|פנקס|גיליון|ארכיון|מכתב|תווית|מעטפ|\bpaper\b|receipt|ledger|log ?book|\bstamp|notebook|letterpress|\bprint|newspaper|editorial|archiv|\bdocument|\bforms?\b|stationery|\blabels?\b/i;

// ---------- קריאת הכיוונים ----------
const str = (v) => (typeof v === "string" ? v : "");
function load(variant, deck, rep) {
  const file = path.join(OUT, variant, `${deck}-r${rep}.json`);
  if (!fs.existsSync(file)) return null;
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const p = j && typeof j.palette === "object" && j.palette ? j.palette : {};
  const t = j && typeof j.tokens === "object" && j.tokens ? j.tokens : {};
  const pal = { bg: str(p.background) || str(t["--c-bg"]), surface: str(p.surface), text: str(p.text) || str(t["--c-text"]), muted: str(p.text_muted) || str(t["--c-muted"]), accent: str(p.accent) || str(t["--c-accent"]), secondary: str(p.secondary) };
  const ty = j && typeof j.type === "object" && j.type ? j.type : {};
  const fonts = { display: str(ty.display_font) || str(t["--f-display"]), text: str(ty.text_font) || str(t["--f-text"]) };
  const words = [str(j.name_he), str(j.concept_he), ...(Array.isArray(j.references) ? j.references.map(str) : [])].join(" | ");
  const L = { bg: lab(pal.bg), accent: lab(pal.accent), text: lab(pal.text) };
  return {
    variant, deck, rep, pal, fonts, L,
    name: str(j.name_he), concept: str(j.concept_he),
    alternatives: Array.isArray(j.alternatives) ? j.alternatives.map((a) => str(a?.name_he)).filter(Boolean) : [],
    references: Array.isArray(j.references) ? j.references.map(str) : [],
    mood: Array.isArray(j.mood) ? j.mood.map(str) : [],
    warmPaper: warmPaper(L.bg), rust: rust(L.accent), dark: !!L.bg && L.bg.L < 30,
    paper: PAPER.test(words), contrast: contrast(pal.text, pal.bg),
    fontsAllowed: ALLOWED.has(fonts.display) && ALLOWED.has(fonts.text),
    invalidColor: !L.bg || !L.accent || !L.text,
  };
}

const all = [];
for (const v of VARIANTS) for (const d of [...NON_BRAND, "cafe"]) for (let r = 1; r <= (d === "cafe" ? 1 : 3); r++) {
  const x = load(v, d, r);
  if (x) all.push(x);
}
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const share = (xs, f) => `${xs.filter(f).length}/${xs.length}`;

const summary = {};
for (const v of VARIANTS) {
  const xs = all.filter((x) => x.variant === v && NON_BRAND.includes(x.deck));
  const pairsBg = [], pairsAcc = [];
  for (let r = 1; r <= 3; r++) {
    const rep = xs.filter((x) => x.rep === r);
    for (let i = 0; i < rep.length; i++) for (let k = i + 1; k < rep.length; k++) {
      pairsBg.push(dE(rep[i].L.bg, rep[k].L.bg));
      pairsAcc.push(dE(rep[i].L.accent, rep[k].L.accent));
    }
  }
  const cafe = all.find((x) => x.variant === v && x.deck === "cafe");
  summary[v] = {
    n: xs.length,
    warmPaperBg: share(xs, (x) => x.warmPaper), rustAccent: share(xs, (x) => x.rust), both: share(xs, (x) => x.warmPaper && x.rust), darkBg: share(xs, (x) => x.dark),
    meanBgDistance: mean(pairsBg.filter((x) => x != null)), meanAccentDistance: mean(pairsAcc.filter((x) => x != null)), pairs: pairsBg.length,
    displayFonts: [...new Set(xs.map((x) => x.fonts.display))].length, textFonts: [...new Set(xs.map((x) => x.fonts.text))].length,
    fontsNotAllowed: xs.filter((x) => !x.fontsAllowed).length, lowContrast: xs.filter((x) => x.contrast != null && x.contrast < 4.5).length,
    invalidColors: xs.filter((x) => x.invalidColor).length, paperWorld: share(xs, (x) => x.paper),
    tactileMood: share(xs, (x) => x.mood.some((m) => /tactile/i.test(m))),
    cafe: cafe ? {
      bg: cafe.pal.bg, accent: cafe.pal.accent, text: cafe.pal.text,
      bgFromBrand: dE(cafe.L.bg, lab(BRAND.bg)), textFromBrand: dE(cafe.L.text, lab(BRAND.text)),
      accentFromBrand: Math.min(...BRAND.accents.map((h) => dE(cafe.L.accent, lab(h)) ?? Infinity)),
    } : null,
  };
}
fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({ summary, directions: all.map(({ L, ...x }) => x) }, null, 2) + "\n");

// ---------- כיול הספים, להדפסה ----------
const calib = ["#FFF6E5", "#F4F0E6", "#F5F0E6", "#F6F2E8", "#FFFFFF", "#F2F2F2", "#F7F7F5"].map((h) => `${h} warmPaper=${warmPaper(lab(h))} L=${lab(h).L.toFixed(1)} b=${lab(h).b.toFixed(1)}`);
const calibAcc = ["#9A351F", "#9C3827", "#8C3025", "#C67D5B", "#1F6FEB", "#2E7D32", "#E0B000"].map((h) => `${h} rust=${rust(lab(h))} h=${lab(h).h.toFixed(0)} C=${lab(h).C.toFixed(0)} L=${lab(h).L.toFixed(0)}`);
console.log("calibration:\n  " + calib.join("\n  ") + "\n  " + calibAcc.join("\n  "));

const f1 = (x) => (x == null ? "—" : x.toFixed(1));
console.log("\n| גרסה | רקע נייר חמים | הדגשה חלודה | שניהם | רקע כהה | מרחק רקעים | מרחק הדגשות | גופני תצוגה | עולם נייר | בית קפה: מרחק רקע/טקסט/הדגשה מהמותג |");
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const v of VARIANTS) {
  const s = summary[v];
  console.log(`| ${VARIANT_HE[v]} | ${s.warmPaperBg} | ${s.rustAccent} | ${s.both} | ${s.darkBg} | ${f1(s.meanBgDistance)} | ${f1(s.meanAccentDistance)} | ${s.displayFonts} | ${s.paperWorld} | ${s.cafe ? `${f1(s.cafe.bgFromBrand)} / ${f1(s.cafe.textFromBrand)} / ${f1(s.cafe.accentFromBrand)}` : "—"} |`);
}
console.log("\nvalidity:", VARIANTS.map((v) => `${v}: n=${summary[v].n} fontsNotAllowed=${summary[v].fontsNotAllowed} lowContrast=${summary[v].lowContrast} invalidColors=${summary[v].invalidColors}`).join(" · "));

// ---------- דף לצפייה ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// צבע נכנס ל-style רק אחרי בדיקה שהוא hex תקין; אחרת אפור עם סימן שאלה
const sw = (hex, label) => (rgb(hex) ? `<span class="sw" style="background:${hex.trim()}" title="${esc(label)} ${esc(hex)}"></span>` : `<span class="sw bad" title="${esc(label)}">?</span>`);
const rows = (v) => all.filter((x) => x.variant === v).map((x) => `<tr>
<td>${esc(DECK_HE[x.deck])}${x.deck === "cafe" ? "" : ` · ${x.rep}`}</td>
<td class="pal">${sw(x.pal.bg, "רקע")}${x.pal.surface ? sw(x.pal.surface, "משטח") : ""}${sw(x.pal.text, "טקסט")}${sw(x.pal.muted, "טקסט משני")}${sw(x.pal.accent, "הדגשה")}${x.pal.secondary ? sw(x.pal.secondary, "משני") : ""}<div class="tags">${x.warmPaper ? "<b>נייר חמים</b>" : ""}${x.rust ? "<b>חלודה</b>" : ""}${x.dark ? "<b>כהה</b>" : ""}</div></td>
<td>${esc(x.fonts.display)}<br><span class="muted">${esc(x.fonts.text)}</span></td>
<td><b>${esc(x.name)}</b><br>${esc(x.concept)}<div class="muted">חלופות: ${esc(x.alternatives.join(" · "))}</div></td>
<td>${x.paper ? "כן" : ""}</td></tr>`).join("\n");
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ניסוי בכרטיס ה-Art Director</title>
<meta name="claude:search" content="ניסוי בכרטיס של ה-Art Director במחולל מצגות: ארבע גרסאות של הכרטיס, ולכל אחת הכיוונים האמנותיים שנוצרו לכמה תכנים, עם דוגמיות צבע, גופנים וקונספט. טבלת סיכום של רקע נייר חמים, הדגשה חלודה ומרחקי צבע בין מצגות.">
<style>
:root{color-scheme:light}*{box-sizing:border-box;min-width:0}
body{margin:0;background:#fafaf7;color:#1b1b1b;font:16px/1.5 system-ui,"Segoe UI",Arial,sans-serif}
main{max-width:1240px;margin:0 auto;padding:16px}
h1{font-size:26px;margin:8px 0}h2{font-size:20px;margin:28px 0 8px}
p{max-width:70ch}.muted{color:#666;font-size:14px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:15px}
td,th{border-bottom:1px solid #ddd;padding:8px;text-align:start;vertical-align:top}
.sw{display:inline-block;width:30px;height:30px;border:1px solid #0003;border-radius:4px;margin-inline-end:4px;vertical-align:middle}
.sw.bad{background:#ccc;text-align:center;line-height:28px}
.pal{white-space:nowrap}.tags b{display:inline-block;font-size:12px;background:#eee;border-radius:4px;padding:0 6px;margin:4px 4px 0 0;font-weight:600}
</style></head><body><main>
<h1>ניסוי בכרטיס ה-Art Director</h1>
<p>ארבע גרסאות של הכרטיס, אותו קלט בדיוק. בכל שורה: דוגמיות הצבע (רקע, משטח, טקסט, טקסט משני, הדגשה), הגופנים, הקונספט והחלופות שהוא שקל. "עולם נייר" הוא סימן גס לפי מילות מפתח.</p>
<div class="scroll"><table><tr><th>גרסה</th><th>רקע נייר חמים</th><th>הדגשה חלודה</th><th>רקע כהה</th><th>מרחק רקעים (ΔE)</th><th>מרחק הדגשות (ΔE)</th><th>גופני תצוגה שונים</th><th>עולם נייר</th></tr>
${VARIANTS.map((v) => { const s = summary[v]; return `<tr><td>${esc(VARIANT_HE[v])}</td><td>${s.warmPaperBg}</td><td>${s.rustAccent}</td><td>${s.darkBg}</td><td>${f1(s.meanBgDistance)}</td><td>${f1(s.meanAccentDistance)}</td><td>${s.displayFonts}</td><td>${s.paperWorld}</td></tr>`; }).join("\n")}
</table></div>
${VARIANTS.map((v) => `<h2>${esc(VARIANT_HE[v])}</h2><div class="scroll"><table><tr><th>תוכן · חזרה</th><th>צבעים</th><th>גופנים</th><th>קונספט</th><th>עולם נייר</th></tr>${rows(v)}</table></div>`).join("\n")}
</main></body></html>`;
fs.writeFileSync(path.join(OUT, "index.html"), html);
console.log("\nwrote", path.join(OUT, "index.html"));
