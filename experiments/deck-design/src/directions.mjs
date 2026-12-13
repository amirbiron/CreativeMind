/**
 * קריאה ומדידה של כיוון אמנותי (הפלט של ה-Art Director), בלי קריאות למודל. משותף לניסויים בכרטיס ה-Art Director
 * (scripts/ad-test-report.mjs, ‏scripts/ad-test-2-report.mjs), כדי ששניהם ימדדו באותה דרך בדיוק.
 *
 * - רקע "נייר חמים": L* ≥ 88 ו-b* בין 3 ל-25 (בהיר ונוטה לצהוב), ו-a* > ‎−5. הספים כוילו על ארבעת הרקעים שחזרו
 *   (‎#FFF6E5, ‏#F4F0E6, ‏#F5F0E6, ‏#F6F2E8) מול לבן ניטרלי ואפור (ההדפסה ב-ad-test-report מראה את הכיול).
 * - הדגשה "חלודה/אדמה": גוון h בין 15° ל-55°, רוויה C* ≥ 25, ו-L* בין 25 ל-65.
 * - מרחק בין צבעים: ΔE76 (מרחק אוקלידי ב-CIELAB, ‏D65).
 * - "עולם של נייר": סימן גס לפי מילות מפתח בשם, בקונספט ובהפניות.
 */
import { fontListForModel } from "./fonts.mjs";

export const ALLOWED_FONTS = new Set(fontListForModel().map((f) => f.family));

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** hex ← [r,g,b] בין 0 ל-1, או null כשהערך אינו hex תקין */
export function rgb(hex) {
  if (typeof hex !== "string" || !HEX.test(hex.trim())) return null;
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function lab(hex) {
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
export const dE = (x, y) => (x && y ? Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b) : null);
function luminance(hex) {
  const c = rgb(hex);
  return c ? 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) : null;
}
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return x == null || y == null ? null : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export const warmPaper = (l) => !!l && l.L >= 88 && l.b >= 3 && l.b <= 25 && l.a > -5;
export const rust = (l) => !!l && l.C >= 25 && l.h >= 15 && l.h <= 55 && l.L >= 25 && l.L <= 65;

export const PAPER = /נייר|קבל(ה|ות)|יומן|חותמ|מחבר[ות]|דפוס|מודפס|עיתון|טופס|טפסים|פנקס|גיליון|ארכיון|מכתב|תווית|מעטפ|\bpaper\b|receipt|ledger|log ?book|\bstamp|notebook|letterpress|\bprint|newspaper|editorial|archiv|\bdocument|\bforms?\b|stationery|\blabels?\b/i;

const str = (v) => (typeof v === "string" ? v : "");
/** כיוון אמנותי (JSON מהמודל) ← הצבעים, הגופנים והסימנים שנמדדים. קלט חיצוני: כל שדה נבדק לפני שימוש */
export function describeDirection(j) {
  const p = j && typeof j.palette === "object" && j.palette ? j.palette : {};
  const t = j && typeof j.tokens === "object" && j.tokens ? j.tokens : {};
  const pal = { bg: str(p.background) || str(t["--c-bg"]), surface: str(p.surface), text: str(p.text) || str(t["--c-text"]), muted: str(p.text_muted) || str(t["--c-muted"]), accent: str(p.accent) || str(t["--c-accent"]), secondary: str(p.secondary) };
  const ty = j && typeof j.type === "object" && j.type ? j.type : {};
  const fonts = { display: str(ty.display_font) || str(t["--f-display"]), text: str(ty.text_font) || str(t["--f-text"]) };
  const words = [str(j.name_he), str(j.concept_he), ...(Array.isArray(j.references) ? j.references.map(str) : [])].join(" | ");
  const L = { bg: lab(pal.bg), accent: lab(pal.accent), text: lab(pal.text) };
  return {
    pal, fonts, L,
    name: str(j.name_he), concept: str(j.concept_he),
    alternatives: Array.isArray(j.alternatives) ? j.alternatives.map((a) => str(a?.name_he)).filter(Boolean) : [],
    references: Array.isArray(j.references) ? j.references.map(str) : [],
    mood: Array.isArray(j.mood) ? j.mood.map(str) : [],
    warmPaper: warmPaper(L.bg), rust: rust(L.accent), dark: !!L.bg && L.bg.L < 30,
    paper: PAPER.test(words), contrast: contrast(pal.text, pal.bg),
    fontsAllowed: ALLOWED_FONTS.has(fonts.display) && ALLOWED_FONTS.has(fonts.text),
    invalidColor: !L.bg || !L.accent || !L.text,
  };
}

// ---------- מדדים לחלופה (משותף לניסוי השני והשלישי) ----------
export const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const hueBucket = (l) => (!l ? "invalid" : l.C < 15 ? "neutral" : `h${Math.floor(l.h / 30) * 30}`);
/** צבעי המותג של בית הקפה, מתוך מסמך המותג (ירוק יער, שמנת, טרקוטה ואלון) */
export const CAFE_BRAND = { bg: "#F5F0E6", text: "#1F3D2B", accents: ["#C67D5B", "#B88B58", "#1F3D2B"] };

/**
 * המדדים של חלופה אחת על הכיוונים בלי מותג. xs — כיוונים (describeDirection + rep, ‏judge אם סווג), seeds — מה לרשום כ-seeds.
 * המרחק בין המצגות נמדד בין כיוונים באותה חזרה (rep) בלבד: אלה "מצגות שונות של אותו רגע"
 */
export function variantMetrics(xs, seeds = undefined) {
  const pBg = [], pAcc = [];
  for (const r of [...new Set(xs.map((x) => x.rep))].sort()) {
    const rep = xs.filter((x) => x.rep === r);
    for (let i = 0; i < rep.length; i++) for (let k = i + 1; k < rep.length; k++) { pBg.push(dE(rep[i].L.bg, rep[k].L.bg)); pAcc.push(dE(rep[i].L.accent, rep[k].L.accent)); }
  }
  const judged = xs.filter((x) => x.judge);
  return {
    n: xs.length,
    warmPaper: xs.filter((x) => x.warmPaper).length, rust: xs.filter((x) => x.rust).length, dark: xs.filter((x) => x.dark).length,
    bgDistance: mean(pBg), accentDistance: mean(pAcc), accentHues: new Set(xs.map((x) => hueBucket(x.L.accent))).size,
    displayFonts: new Set(xs.map((x) => x.fonts.display)).size, fontPairs: new Set(xs.map((x) => `${x.fonts.display} / ${x.fonts.text}`)).size,
    judged: judged.length,
    worlds: new Set(judged.map((x) => x.judge.world)).size, paperWorld: judged.filter((x) => x.judge.world === "printed-paper").length,
    motifs: new Set(judged.map((x) => x.judge.motif)).size,
    fit: mean(judged.map((x) => x.judge.fit)), quality: mean(judged.map((x) => x.judge.quality)),
    worldList: judged.map((x) => x.judge.world), seeds,
    lowContrast: xs.filter((x) => x.contrast != null && x.contrast < 4.5).length, fontsNotAllowed: xs.filter((x) => !x.fontsAllowed).length, invalidColors: xs.filter((x) => x.invalidColor).length,
  };
}

/** כיוון של בית הקפה ← המרחק מצבעי המותג (ΔE): רקע מול השמנת, טקסט מול הירוק, והדגשה מול הקרוב מבין צבעי המותג */
export function cafeSummary(cafe) {
  return {
    bg: cafe.pal.bg, text: cafe.pal.text, accent: cafe.pal.accent, seed: cafe.seed,
    bgFromBrand: dE(cafe.L.bg, lab(CAFE_BRAND.bg)), textFromBrand: dE(cafe.L.text, lab(CAFE_BRAND.text)),
    accentFromBrand: Math.min(...CAFE_BRAND.accents.map((h) => dE(cafe.L.accent, lab(h)) ?? Infinity)),
    judge: cafe.judge ? { world: cafe.judge.world, fit: cafe.judge.fit, quality: cafe.judge.quality } : null,
  };
}
