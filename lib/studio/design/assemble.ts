import { randomBytes } from "node:crypto";
import { slideContentHash } from "../deck-outline-hash.ts";
import type { DeckOutline, OutlineSlide } from "../deck-outline.ts";
import { textFragment } from "./bidi.ts";
import { CHART_CSS, renderChart, type ChartFinding, type ChartSpec, type DataBlock } from "./chart.ts";
import { missingTexts } from "./design.ts";
import { fontFaceCss } from "./font-faces.ts";
import { FONT_FAMILIES } from "./fonts.ts";
import { measureScript } from "./measure-page.ts";
import { domWindow, sanitizeHtml } from "./sanitize.ts";
import type { DeckDesign, SlideFinding } from "./types.ts";

/**
 * ההרכבה (Presentation Studio V2, שלב 3א) — **בשרת**: התוכן העדכני והעיצוב השמור ← מסמך HTML אחד שהעורך מציג ב-iframe אטום
 * (srcdoc, ‏sandbox="allow-scripts" בלי allow-same-origin) ומודד בו. מועבר מהניסוי — החלק של זרוע A ב-src/merge.mjs, ‏prepareDeck
 * ב-src/pipeline.mjs, ו-buildDocument ב-src/document.mjs ("מסלול 2").
 *
 * לכל שקופית: ה-section מקבל את המזהה, המחלקה slide ו-dir="rtl"; תמונה מקבלת את הקישור החתום של הנכס שלה, ותמונה עם משבצת שלא קיימת
 * מוסתרת; figure עם data-chart מתמלא בגרף שהקוד מצייר מבלוק הנתונים; כל צומת טקסט שהמעצב כתב עובר בידוד כיווני; ואחרי כל אלה —
 * ניקוי סופי (stage "final"). הקישור לתמונה מוצב **אחרי** הניקוי, כי הניקוי מתיר src רק כ-data: URL: הערך הוא קישור שהשרת עצמו קיבל
 * מ-Supabase, והמקור שלו נכנס ל-CSP.
 *
 * הממצאים לכל שקופית — מה שהשרת רואה בלי לרנדר: שקופית שלא עוצבה, שקופית שהתוכן שלה השתנה אחרי העיצוב (stale), טקסט שחסר בשקופית
 * אחרי ההרכבה, תמונה בלי נכס, גרף בלי בלוק נתונים, בלוק נתונים בלי גרף, וגרף שצויר אחרת ממה שהמעצב ביקש. הפגמים של הפריסה (גלישה,
 * ניגודיות וכו') נמדדים בדפדפן (measure-page.ts).
 *
 * כל שקופית יושבת בתא משלה (div.cm-cell) בגודל קבוע של 1920 על 1080, עם !important: ה-CSS המשותף של העיצוב לא מוצמד לשקופית, ושקופית
 * שהמעצב נתן לה גובה אחר לא תזיז את השקופיות שאחריה — העורך מזיז את המסגרת בכפולות של 1080 (SlideStage.tsx), והמדידה מודדת כל
 * שקופית מול התא שלה.
 */

export type { SlideFinding } from "./types.ts";
export type AssembledDeck = { document: string; token: string; findings: Record<string, SlideFinding[]> };

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0!important;padding:0!important;display:block!important}
body{background:#808080}
.cm-cell{display:block!important;position:relative!important;width:1920px!important;height:1080px!important;overflow:hidden!important;
  margin:0!important;padding:0!important;border:0!important;transform:none!important;float:none!important}
section.slide{position:relative;display:block;width:1920px;height:1080px;overflow:hidden;margin:0;
  background:var(--c-bg);color:var(--c-text);font-family:var(--f-text)}
[hidden]{display:none!important}
span[data-cm="t"]{all:unset!important}
bdi{unicode-bidi:isolate}
img{display:block;max-width:none}
${CHART_CSS}`;

// data-el נכנס לסלקטור ב-CSS שהקוד מייצר (מיקוד תמונה, תוויות בגרף): רק תווים בטוחים
const SAFE_ID = /^[A-Za-z0-9_~-]+$/;
// מקור של קישור לתמונה, כפי שהוא נכנס ל-CSP: תחביר מלא (U3) — סכמה, מארח ופורט, בלי נתיב, רווח או נקודה-פסיק
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/;
// בלי [::1]: הדקדוק של CSP לא מתיר כתובת IPv6 במקור, ו-Chromium מתעלם ממנה ("contains an invalid source: 'http://[::1]:54399'. It will be
// ignored" — נבדק). קישור כזה לא היה נטען בכל מקרה
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
// המפתח של משבצת: מזהה נכס (UUID) כפי שהמסד מחזיר אותו — באותיות קטנות. המעצב יכול לכתוב אותו בגדולות; ההשוואה לפי המפתח
export const slotKey = (slot: string) => slot.trim().toLowerCase();
// מה שהגרף צייר אחרת ← ממצא לעורך. מיון שלא נעשה בגרף קו אינו ממצא: זו ההתנהגות הנכונה, ואין מה לתקן
const CHART_FINDINGS: Partial<Record<ChartFinding, SlideFinding["check"]>> = {
  "extra-series": "chart-series", "unknown-type": "chart-type", "donut-as-bar": "chart-type", "unknown-highlight": "chart-highlight",
};

/**
 * המקור של קישור חתום, אחרי פירוק (K16 — לא השוואת מחרוזת): https, או http רק לכתובת מקומית (השרת המדומה של הבדיקות). אחרת null,
 * והתמונה לא מקבלת את הקישור
 */
function imageOrigin(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && LOOPBACK.has(u.hostname))) return null;
  return ORIGIN.test(u.origin) ? u.origin : null;
}

/** טוקנים ← ‏:root. ערך של גופן מהרשימה עטוף במרכאות, עם גיבוי גנרי. הטוקנים כבר עברו sanitizeTokens (direction.ts) */
function tokensCss(tokens: Record<string, string>): string {
  const lines = Object.entries(tokens).map(([k, v]) => {
    const bare = v.replace(/^['"]|['"]$/g, "");
    return `${k}:${/^--f-/.test(k) && FONT_FAMILIES.has(bare) ? `'${bare}', sans-serif` : v};`;
  });
  return `:root{${lines.join("")}}`;
}

/** המשפחות שהמצגת משתמשת בהן: מה שמופיע בטוקנים וב-CSS, מתוך הרשימה הסגורה */
function usedFamilies(tokens: Record<string, string>, cssTexts: readonly string[]): string[] {
  const hay = [...Object.values(tokens), ...cssTexts].join("\n");
  return [...FONT_FAMILIES].filter((f) => hay.includes(f));
}

function emptySection(doc: Document, slideId: string): HTMLElement {
  const s = doc.createElement("section");
  s.setAttribute("class", "slide");
  s.setAttribute("data-slide", slideId);
  s.setAttribute("dir", "rtl");
  return s;
}

/** שקופית אחת: ה-HTML אחרי ההרכבה והניקוי הסופי, ה-CSS שהקוד ייצר, והממצאים */
function assembleSlide(slide: OutlineSlide, html: string, images: ReadonlyMap<string, string>): { html: string; extraCss: string; findings: SlideFinding[] } {
  const findings: SlideFinding[] = [];
  const extraCss: string[] = [];
  const scope = `section[data-slide="${slide.id}"]`;
  // מסמך נפרד לכל שקופית (DOMParser — מסמך אינרטי, בלי סקריפטים), ולא innerHTML על ה-window המשותף
  const doc = new domWindow.DOMParser().parseFromString(html, "text/html");
  const section = doc.body.querySelector("section") ?? doc.body.appendChild(emptySection(doc, slide.id));
  section.setAttribute("data-slide", slide.id);
  section.classList.add("slide");
  if (!section.getAttribute("dir")) section.setAttribute("dir", "rtl");

  for (const img of section.querySelectorAll("img")) {
    const slot = img.getAttribute("data-asset") ?? "";
    if (!images.has(slotKey(slot))) {
      img.setAttribute("hidden", "");
      findings.push({ check: "unknown-asset", detail: slot.slice(0, 60) });
      continue;
    }
    img.setAttribute("alt", "");
    const focus = (img.getAttribute("data-focus") ?? "0.5,0.5").split(",").map(Number);
    const [fx, fy] = focus.length === 2 && focus.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ? focus : [0.5, 0.5];
    const elId = img.getAttribute("data-el");
    if (elId && SAFE_ID.test(elId)) extraCss.push(`${scope} img[data-el="${elId}"]{object-fit:cover;object-position:${(fx * 100).toFixed(1)}% ${(fy * 100).toFixed(1)}%}`);
  }

  const charted = new Set<string>();
  for (const fig of section.querySelectorAll("[data-chart]")) {
    const id = fig.getAttribute("data-chart");
    const block = slide.blocks.find((b): b is DataBlock => b.type === "data" && b.id === id);
    if (!block) {
      fig.setAttribute("hidden", "");
      findings.push({ check: "chart", detail: (id ?? "").slice(0, 60) });
      continue;
    }
    let spec: ChartSpec = {};
    try {
      const parsed: unknown = JSON.parse(fig.getAttribute("data-spec") ?? "{}");
      spec = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as ChartSpec) : {};
    } catch {
      // data-spec שאינו JSON: הגרף מצויר בברירת המחדל (עמודות, בלי הדגשה) — כמו בניסוי. אין כאן משהו שהמשתמש יכול לתקן
      spec = {};
    }
    if (!SAFE_ID.test(fig.getAttribute("data-el") ?? "")) fig.setAttribute("data-el", `chart-${block.id}`);
    const chart = renderChart(doc, fig, block, spec, scope);
    if (chart.css) extraCss.push(chart.css);
    charted.add(block.id);
    for (const f of new Set(chart.findings.map((x) => CHART_FINDINGS[x]))) if (f) findings.push({ check: f });
  }
  // בלוק נתונים בלי גרף: את הנקודות רק הקוד מצייר (בדיקת הטקסט לא דורשת אותן), ולכן בלי figure הן לא מוצגות בכלל
  for (const b of slide.blocks) if (b.type === "data" && !charted.has(b.id)) findings.push({ check: "chart-missing" });

  // הטקסט כבר ב-HTML (זרוע A): כל צומת טקסט שהמעצב כתב, מחוץ ל-SVG ולגרף, מוחלף בעטיפה אחת עם בידוד של קטעים לטיניים ומספריים
  const walker = doc.createTreeWalker(section, domWindow.NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if ((n.nodeValue ?? "").trim() && !n.parentElement?.closest("svg,bdi,[data-cm]")) nodes.push(n as Text);
  }
  for (const n of nodes) n.replaceWith(textFragment(doc, n.nodeValue ?? ""));

  // ניקוי סופי: רשת ביטחון על מה שההרכבה בנתה. מה שהוא מסיר כאן הוסר כבר בניקוי של השמירה, או שהוא תוצר שלנו — ובדיקות היחידה
  // (tests/studio/assemble.test.ts) מוודאות שבהרכבה רגילה הוא לא מסיר כלום
  const clean = sanitizeHtml(section.outerHTML, "final").html;
  const out = new domWindow.DOMParser().parseFromString(clean, "text/html");
  for (const img of out.body.querySelectorAll("img[data-asset]:not([hidden])")) {
    const url = images.get(slotKey(img.getAttribute("data-asset") ?? ""));
    if (url) img.setAttribute("src", url);
  }
  return { html: out.body.innerHTML, extraCss: extraCss.join("\n"), findings };
}

/**
 * המצגת והעיצוב ← המסמך של ה-iframe. images — משבצת (מזהה הנכס) ← קישור חתום, רק לנכסים של המשתמש בפרויקט (הנתיב בודק). קישור
 * שהמקור שלו לא עובר את imageOrigin לא משמש. המסמך נושא nonce חדש ו-token חדש בכל הרכבה: ה-token חוזר בהודעה של המדידה, והעורך
 * מקבל רק את ההודעה של המסמך האחרון
 */
export function assembleDeck({ deck, design, images }: { deck: DeckOutline; design: DeckDesign; images: ReadonlyMap<string, string> }): AssembledDeck {
  const usable = new Map<string, string>();
  const origins = new Set<string>();
  for (const [slot, url] of images) {
    const origin = imageOrigin(url);
    if (!origin) continue;
    usable.set(slotKey(slot), url);
    origins.add(origin);
  }

  const findings: Record<string, SlideFinding[]> = {};
  const sections: string[] = [];
  const slideCss: string[] = [];
  for (const slide of deck.slides) {
    const d = design.slides[slide.id];
    if (!d) {
      findings[slide.id] = [{ check: "not-designed" }];
      sections.push(`<div class="cm-cell">${emptySection(domWindow.document, slide.id).outerHTML}</div>`);
      continue;
    }
    const own: SlideFinding[] = [];
    const built = assembleSlide(slide, d.html, usable);
    // תוכן שהשתנה אחרי העיצוב: ה-HTML מציג את הנוסח הקודם. במקרה כזה החוסר בטקסט צפוי, והממצא הוא stale ולא content-missing. אחרת —
    // הטקסט שנשאר בשקופית **אחרי** ההרכבה והניקוי: טקסט שהמעצב כתב בתוך figure של גרף נמחק כשהגרף מצויר, והוא חסר בשקופית
    if (d.content_hash !== slideContentHash(slide)) own.push({ check: "stale" });
    else {
      const missing = missingTexts(slide, built.html);
      if (missing.length) own.push({ check: "content-missing", detail: missing.map((t) => t.slice(0, 60)).join(" · ") });
    }
    own.push(...built.findings);
    if (own.length) findings[slide.id] = own;
    sections.push(`<div class="cm-cell">${built.html}</div>`);
    slideCss.push(`${d.css}\n${built.extraCss}`);
  }

  const tokens = design.direction.tokens;
  const fonts = fontFaceCss(usedFamilies(tokens, [design.css, ...slideCss]));
  const nonce = randomBytes(16).toString("base64");
  const token = randomBytes(16).toString("hex");
  const csp = [
    "default-src 'none'", "style-src 'unsafe-inline'", "font-src data:", `img-src data:${[...origins].map((o) => ` ${o}`).join("")}`,
    `script-src 'nonce-${nonce}'`, "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
  ].join("; ");
  const document = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${fonts}</style>
<style>${BASE_CSS}
${tokensCss(tokens)}</style>
<style>${design.css}</style>
${slideCss.map((c) => `<style>${c}</style>`).join("\n")}
</head><body>
${sections.join("\n")}
<script nonce="${nonce}">${measureScript(token)}</script>
</body></html>`;
  return { document, token, findings };
}
