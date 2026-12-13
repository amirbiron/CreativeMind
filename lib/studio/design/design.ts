import { slideContentHash } from "../deck-outline-hash.ts";
import type { DeckOutline } from "../deck-outline.ts";
import { directionHash, validateDirection, type Direction } from "./direction.ts";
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

export type SlideDesign = { html: string; css: string; content_hash: string; intent_he?: string };
export type DeckDesign = { v: 1; direction: Direction; direction_hash: string; css: string; slides: Record<string, SlideDesign> };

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
 * הפלט של ה-Slide Designer ← העיצוב שנשמר. רק שקופיות שהמזהה שלהן במצגת (ההופעה הראשונה); כל HTML ו-CSS עוברים ניקוי. warnings —
 * בעברית, להצגה ליד המצגת: שקופיות שלא עוצבו (או שהעיצוב שלהן חרג מהתקרות), ומה שהוסר בניקוי. פלט שאינו בצורה { css, slides } — זריקה
 */
export function buildDesign(raw: unknown, deck: DeckOutline, direction: Direction): { design: DeckDesign; warnings: string[] } {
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
  return { design: { v: 1, direction, direction_hash: directionHash(direction), css: sharedCss, slides }, warnings };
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
