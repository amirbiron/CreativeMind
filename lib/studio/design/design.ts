import { slideContentHash } from "../deck-outline-hash.ts";
import type { DeckOutline, OutlineSlide } from "../deck-outline.ts";
import { directionHash, validateDirection } from "./direction.ts";
import { FIX_CHECKS, FIX_LIMITS, type DeckDesign, type Direction, type FixIssue, type SlideDesign } from "./types.ts";
import { domWindow, sanitizeCss, sanitizeHtml } from "./sanitize.ts";

/**
 * העיצוב של מצגת (Presentation Studio V2, שלב 2ב) — מה שנשמר בעמודה design: הכיוון האמנותי וטביעת האצבע שלו, הגיליון המשותף, ולכל
 * שקופית ה-HTML וה-CSS שלה וטביעת האצבע של התוכן שהעיצוב נבנה עליו (slideContentHash). **בשרת בלבד** (jsdom).
 *
 * נשמר הפלט של ה-Slide Designer אחרי הניקוי (sanitize.ts, השלב "model"), ולא שקופית מורכבת: ההרכבה — הבידוד הכיווני, הגרפים מבלוק
 * הנתונים והתמונות — תלויה בתוכן העדכני ובקישורים לתמונות שפגים אחרי שעה, ולכן היא קורית בהצגה (שלב 3).
 *
 * התקרות מסרבות ולא חותכות (U3). הן נגזרו מהפלט הארוך ביותר של המעצב בניסוי (שלוש המצגות של שלב 2, 8 שקופיות כל אחת): גיליון משותף
 * עד 1,298 תווים, HTML של שקופית עד 805, ו-CSS של שקופית עד 839 — ועם שוליים רחבים, כי מצגת אחרת יכולה להיות עשירה יותר.
 */

export const DESIGN_LIMITS = { sharedCssChars: 20_000, slideHtmlChars: 10_000, slideCssChars: 10_000, intentChars: 300 } as const;

export type { DeckDesign, SlideDesign } from "./types.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const HASH = /^[0-9a-f]{64}$/;

// המחלקות שעל ה-section של השקופית: ה-CSS של השקופית מוצמד אליה, ו-".s-stat .num" צריך לדעת שה-s-stat הוא ה-section עצמו
function sectionClasses(html: string): string[] {
  const doc = new domWindow.DOMParser().parseFromString(html, "text/html");
  return [...(doc.querySelector("section")?.classList ?? [])];
}

// HTML ו-CSS של שקופית אחת, אחרי ניקוי; violations — כמה דברים הוסרו
function cleanSlide(id: string, html: string, css: string): { html: string; css: string; violations: number } {
  const h = sanitizeHtml(html, "model");
  const c = sanitizeCss(css, { scope: id, sectionClasses: sectionClasses(h.html) });
  return { html: h.html, css: c.css, violations: h.violations.length + c.violations.length };
}

/**
 * הטקסט שהקהל אמור לראות על שקופית: הכותרת, וכל שדה ופריט של הבלוקים — מה שהכרטיס של המעצב אומר לכתוב ב-HTML "exactly as it appears in
 * the content". בבלוק נתונים — המסקנה והמקור בלבד: את התוויות של הנקודות הקוד מצייר בגרף, בהרכבה (שלב 3). מועבר מהניסוי
 * (src/pipeline.mjs, ‏expectedStrings), בלי התוויות של הגרף — שם הגרף כבר היה מצויר כשהבדיקה רצה
 */
export function slideTexts(slide: OutlineSlide): string[] {
  const out = [slide.title];
  for (const b of slide.blocks) {
    switch (b.type) {
      case "statement": out.push(b.text); break;
      case "points": out.push(...b.items.map((i) => i.text)); break;
      case "quote": out.push(b.text, b.attribution); break;
      case "stat": out.push(b.value, b.label, ...(b.context ? [b.context] : []), b.source); break;
      case "comparison": for (const c of b.columns) out.push(c.label, ...c.items.map((i) => i.text)); if (b.verdict) out.push(b.verdict); break;
      case "process": for (const s of b.steps) out.push(s.label, ...(s.detail ? [s.detail] : [])); break;
      case "data": out.push(b.takeaway, b.source); break;
    }
  }
  return out.filter((t) => t.trim());
}

const normSpace = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * מה מהטקסט של השקופית (slideTexts) לא מופיע בטקסט הגלוי של ה-HTML שלה — חסר, או שהמעצב שינה את הניסוח. משווים אחרי איחוד רווחים,
 * ובלי אלמנטים מוסתרים (hidden), כמו בניסוי. שלב 3 יקבל תיקון רק אם התוכן נשמר (החלטה 2), וזו הבדיקה
 */
export function missingTexts(slide: OutlineSlide, html: string): string[] {
  const doc = new domWindow.DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("[hidden]").forEach((n) => n.remove());
  const visible = normSpace(doc.body.textContent ?? "");
  return slideTexts(slide).filter((t) => !visible.includes(normSpace(t)));
}

/**
 * המשבצות של התמונות בשקופית: הערך של data-asset בכל img, לפי הסדר ("" ל-img בלי data-asset). הכרטיס: "<img data-asset="{slot}">.
 * Never a URL" — והמשבצת צריכה להיות מרשימת הנכסים שנשלחה; תמונה עם משבצת שלא קיימת לא תוצג בהרכבה (שלב 3)
 */
export function imageSlots(html: string): string[] {
  const doc = new domWindow.DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("img")].map((img) => img.getAttribute("data-asset") ?? "");
}

/**
 * הפלט של ה-Slide Designer ← העיצוב שנשמר. רק שקופיות שהמזהה שלהן במצגת (ההופעה הראשונה); כל HTML ו-CSS עוברים ניקוי. warnings —
 * בעברית, להצגה ליד המצגת: שקופיות שלא עוצבו (או שהעיצוב שלהן חרג מהתקרות), ומה שהוסר בניקוי. missing ו-removed — אותו דבר כנתונים
 * (מספרי השקופיות שלא עוצבו, מ-1, וכמה דברים הוסרו), בשביל ערכת הבדיקות. פלט שאינו בצורה { css, slides } — זריקה
 */
export function buildDesign(raw: unknown, deck: DeckOutline, direction: Direction): { design: DeckDesign; warnings: string[]; missing: number[]; removed: number } {
  if (!isRecord(raw) || typeof raw.css !== "string" || !Array.isArray(raw.slides)) throw new Error("invalid design: expected { css, slides }");
  const warnings: string[] = [];
  let removed = 0;
  let sharedCss = "";
  if (raw.css.length > DESIGN_LIMITS.sharedCssChars) warnings.push("הגיליון המשותף של העיצוב ארוך מדי, והוא לא נשמר.");
  else {
    const shared = sanitizeCss(raw.css);
    sharedCss = shared.css;
    removed += shared.violations.length;
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const s of raw.slides) if (isRecord(s) && typeof s.id === "string" && !byId.has(s.id)) byId.set(s.id, s);
  const slides: Record<string, SlideDesign> = {};
  const missing: number[] = [];
  deck.slides.forEach((slide, i) => {
    const s = byId.get(slide.id);
    const html = typeof s?.html === "string" ? s.html : "";
    const css = typeof s?.css === "string" ? s.css : "";
    if (!html.trim() || html.length > DESIGN_LIMITS.slideHtmlChars || css.length > DESIGN_LIMITS.slideCssChars) { missing.push(i + 1); return; }
    const clean = cleanSlide(slide.id, html, css);
    removed += clean.violations;
    const intent = typeof s?.intent_he === "string" && s.intent_he.trim() && s.intent_he.length <= DESIGN_LIMITS.intentChars ? s.intent_he : undefined;
    slides[slide.id] = { html: clean.html, css: clean.css, content_hash: slideContentHash(slide), ...(intent ? { intent_he: intent } : {}) };
  });
  if (missing.length) warnings.push(missing.length === 1 ? `שקופית ${missing[0]} לא עוצבה.` : `שקופיות ${missing.join(", ")} לא עוצבו.`);
  if (removed) warnings.push(`בעיצוב היו ${removed} דברים שלא עברו את הבדיקה (למשל קישור חיצוני או סקריפט), והם הוסרו.`);
  return { design: { v: 1, direction, direction_hash: directionHash(direction), css: sharedCss, slides }, warnings, missing, removed };
}

/**
 * העיצוב כפי שהדפדפן שולח אותו בשמירה ← העיצוב שנשמר. הדפדפן אינו מקור מהימן: הכיוון נבדק שוב, טביעת האצבע שלו מחושבת כאן (לא
 * נלקחת מהקלט), כל HTML ו-CSS עוברים ניקוי שוב, ושקופית שאינה במצגת לא נשמרת. ניקוי חוזר של פלט נקי לא משנה אותו. null — העיצוב לא
 * בצורה הנכונה, והשמירה נדחית (400)
 */
export function validateStoredDesign(raw: unknown, slideIds: readonly string[]): DeckDesign | null {
  if (!isRecord(raw) || raw.v !== 1 || typeof raw.css !== "string" || raw.css.length > DESIGN_LIMITS.sharedCssChars || !isRecord(raw.slides)) return null;
  const direction = validateDirection(raw.direction);
  if (!direction.ok) return null;
  const ids = new Set(slideIds);
  const slides: Record<string, SlideDesign> = {};
  for (const [id, s] of Object.entries(raw.slides)) {
    if (!ids.has(id)) continue;
    if (!isRecord(s) || typeof s.html !== "string" || typeof s.css !== "string" || typeof s.content_hash !== "string" || !HASH.test(s.content_hash)) return null;
    if (s.html.length > DESIGN_LIMITS.slideHtmlChars || s.css.length > DESIGN_LIMITS.slideCssChars) return null;
    if (s.intent_he !== undefined && (typeof s.intent_he !== "string" || s.intent_he.length > DESIGN_LIMITS.intentChars)) return null;
    const clean = cleanSlide(id, s.html, s.css);
    slides[id] = { html: clean.html, css: clean.css, content_hash: s.content_hash, ...(typeof s.intent_he === "string" && s.intent_he ? { intent_he: s.intent_he } : {}) };
  }
  return { v: 1, direction: direction.direction, direction_hash: directionHash(direction.direction), css: sanitizeCss(raw.css).css, slides };
}

/**
 * הבעיות שהדפדפן שולח לתיקון (שלב 3ב) ← רשימה בדוקה, או null (400). הדפדפן אינו מקור מהימן (U3): כל שקופית במצגת ופעם אחת, כל
 * בדיקה מהרשימה הסגורה (FIX_CHECKS — טיפוס לפני חברות), והתקרות של FIX_LIMITS — סירוב ולא חיתוך
 */
export function parseFixIssues(raw: unknown, slideIds: readonly string[]): FixIssue[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > slideIds.length) return null;
  const ids = new Set(slideIds);
  const seen = new Set<string>();
  const out: FixIssue[] = [];
  for (const issue of raw) {
    if (!isRecord(issue) || typeof issue.slide_id !== "string" || !ids.has(issue.slide_id) || seen.has(issue.slide_id)) return null;
    seen.add(issue.slide_id);
    if (!Array.isArray(issue.checks) || issue.checks.length === 0 || issue.checks.length > FIX_LIMITS.checksPerSlide) return null;
    const checks: FixIssue["checks"] = [];
    for (const c of issue.checks) {
      if (!isRecord(c) || typeof c.check !== "string" || !(FIX_CHECKS as readonly string[]).includes(c.check)) return null;
      if (c.element !== undefined && (typeof c.element !== "string" || c.element.length > FIX_LIMITS.elementChars)) return null;
      if (c.detail !== undefined && (typeof c.detail !== "string" || c.detail.length > FIX_LIMITS.detailChars)) return null;
      checks.push({ check: c.check as FixIssue["checks"][number]["check"], ...(c.element ? { element: c.element } : {}), ...(c.detail ? { detail: c.detail } : {}) });
    }
    out.push({ slide_id: issue.slide_id, checks });
  }
  return out;
}

/**
 * הגרסה הקודמת של השקופיות שסומנו, כפי שהיא נשלחת למעצב במצב תיקון (slideDesignerFixMessages): לפי סדר הבעיות, עם הכוונה כשיש.
 * שקופית שלא עוצבה — בלי גרסה קודמת, והמעצב מעצב אותה מאפס. אחת לנתיב (fixDesign) ולערכת הבדיקות (lib/evals/requests.ts), כדי
 * שההערכה תשלח בדיוק את מה שהנתיב שולח
 */
export function fixPreviousSlides(design: DeckDesign, issues: readonly FixIssue[]): { id: string; html: string; css: string; intent_he?: string }[] {
  return issues.flatMap((i) => {
    const s = design.slides[i.slide_id];
    return s ? [{ id: i.slide_id, html: s.html, css: s.css, ...(s.intent_he ? { intent_he: s.intent_he } : {}) }] : [];
  });
}

/**
 * הפלט של ה-Slide Designer במצב תיקון ← המועמד (שלב 3ב): העיצוב הנוכחי, כשרק השקופיות שסומנו (flagged) מוחלפות בגרסה שחזרה — אחרי
 * אותו ניקוי ואותן תקרות כמו בעיצוב (buildDesign), עם טביעת אצבע של התוכן העדכני. שקופית שלא סומנה ולא חזרה נשארת; שקופית שחזרה ולא
 * סומנה, ו-CSS משותף ששונה — לא נכנסים (הגיליון המשותף נעול במצב תיקון, כמו בניסוי). replaced — מה הוחלף; removed — כמה דברים הסיר
 * הניקוי. הקבלה עצמה — שקופית אחרי שקופית, אחרי מדידה בדפדפן (החלטה 2). פלט שאינו בצורה { slides } — זריקה
 */
export function buildFixCandidate(raw: unknown, deck: DeckOutline, design: DeckDesign, flagged: readonly string[]): { design: DeckDesign; replaced: string[]; removed: number } {
  if (!isRecord(raw) || !Array.isArray(raw.slides)) throw new Error("invalid fix: expected { slides }");
  const wanted = new Set(flagged);
  const byId = new Map<string, Record<string, unknown>>();
  for (const s of raw.slides) if (isRecord(s) && typeof s.id === "string" && wanted.has(s.id) && !byId.has(s.id)) byId.set(s.id, s);
  const slides: Record<string, SlideDesign> = { ...design.slides };
  const replaced: string[] = [];
  let removed = 0;
  for (const slide of deck.slides) {
    const s = byId.get(slide.id);
    if (!s) continue;
    const html = typeof s.html === "string" ? s.html : "";
    const css = typeof s.css === "string" ? s.css : "";
    if (!html.trim() || html.length > DESIGN_LIMITS.slideHtmlChars || css.length > DESIGN_LIMITS.slideCssChars) continue;
    const clean = cleanSlide(slide.id, html, css);
    removed += clean.violations;
    const intent = typeof s.intent_he === "string" && s.intent_he.trim() && s.intent_he.length <= DESIGN_LIMITS.intentChars ? s.intent_he : undefined;
    slides[slide.id] = { html: clean.html, css: clean.css, content_hash: slideContentHash(slide), ...(intent ? { intent_he: intent } : {}) };
    replaced.push(slide.id);
  }
  return { design: { ...design, slides }, replaced, removed };
}
