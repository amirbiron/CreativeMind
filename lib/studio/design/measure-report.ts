/**
 * הדוח של המדידה (Presentation Studio V2, שלב 3א) והפגמים שנגזרים ממנו — קובץ טהור, בלי DOM ובלי תלויות, כי הדפדפן הוא שמקבל את
 * הדוח מה-iframe ומחשב ממנו את הפגמים. המדידה עצמה ב-measure-page.ts. מועבר מהניסוי (src/measure.mjs, ‏defectsFromReport), בלי
 * הבדיקות של data-fit: זרוע A לא משתמשת בהתאמת גודל אוטומטית (ראו measure-page.ts).
 */
import { SLIDE_FINDING_CHECKS, type SlideFinding } from "./types.ts";

export type Box = { x: number; y: number; w: number; h: number };
export type Contrast = { status: "pass" | "fail"; ratio: number; need: number } | { status: "unchecked"; reason: string };
export type TextMeasure = {
  id: string;
  tag: string;
  text: string;
  box: Box | null;
  textBox: Box | null;
  inkBox: Box | null;
  fontSize: number;
  fontWeight: string;
  overflow: boolean;
  clipped: boolean;
  outOfBounds: boolean;
  contrast: Contrast;
  font: { family: string; loaded: boolean; faces: number };
};
/** shown — הטקסט שהשקופית מציגה בפועל, בלי מה שהוסתר ב-CSS (measure-page.ts, ‏shownText) */
export type SlideMeasure = { id: string; texts: TextMeasure[]; overlaps: { a: string; b: string; area: number }[]; bleed: { id: string; box: Box | null }[]; shown: string };
export type MeasureReport = { slides: SlideMeasure[]; fonts: { family: string; weight: string; status: string }[] };

export type DefectCheck = "overflow" | "clipped" | "out-of-bounds" | "contrast" | "font-not-loaded" | "overlap";
export type Defect = { check: DefectCheck; el: string; detail?: string };

/** הפגמים האוטומטיים של שקופית אחת, מתוך הדוח */
export function defectsFromSlide(slide: SlideMeasure): Defect[] {
  const d: Defect[] = [];
  for (const t of slide.texts) {
    if (t.overflow) d.push({ check: "overflow", el: t.id });
    if (t.clipped) d.push({ check: "clipped", el: t.id });
    if (t.outOfBounds) d.push({ check: "out-of-bounds", el: t.id });
    if (t.contrast.status === "fail") d.push({ check: "contrast", el: t.id, detail: `${t.contrast.ratio} < ${t.contrast.need}` });
    if (!t.font.loaded) d.push({ check: "font-not-loaded", el: t.id, detail: t.font.family });
  }
  for (const o of slide.overlaps) d.push({ check: "overlap", el: `${o.a} × ${o.b}`, detail: `${o.area}px²` });
  return d;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isStr = (v: unknown): v is string => typeof v === "string";

/**
 * הודעה מה-iframe ← הדוח, או null כשהצורה לא נכונה. ההודעה מגיעה ממסמך שאנחנו בנינו, אבל היא עדיין קלט חיצוני לדף (U3): נבדקים
 * רק השדות שהפגמים נשענים עליהם — מזהה שקופית, הטקסט שמוצג, ולכל טקסט: מזהה, הדגלים, הניגודיות והגופן. מזהה שקופית שמופיע
 * פעמיים — דוח פגום, ונדחה כולו: מי שקורא את הדוח מוצא שקופית לפי מזהה, ורשומה שנייה הייתה נבלעת. token — מזהה ההרכבה הנוכחית:
 * הודעה של מסמך קודם (שעוד הספיק לשלוח אחרי שהתחלף) נדחית
 */
export function reportFromMessage(data: unknown, token: string): MeasureReport | null {
  if (!isRecord(data) || data.type !== "cm-measure" || data.token !== token || !isRecord(data.report) || !Array.isArray(data.report.slides)) return null;
  const slides: SlideMeasure[] = [];
  const seen = new Set<string>();
  for (const s of data.report.slides) {
    if (!isRecord(s) || !isStr(s.id) || seen.has(s.id) || !isStr(s.shown) || !Array.isArray(s.texts) || !Array.isArray(s.overlaps)) return null;
    seen.add(s.id);
    for (const t of s.texts) {
      if (!isRecord(t) || !isStr(t.id) || !isBool(t.overflow) || !isBool(t.clipped) || !isBool(t.outOfBounds)) return null;
      if (!isRecord(t.contrast) || !isStr(t.contrast.status) || !isRecord(t.font) || !isBool(t.font.loaded)) return null;
    }
    for (const o of s.overlaps) if (!isRecord(o) || !isStr(o.a) || !isStr(o.b) || typeof o.area !== "number") return null;
    slides.push(s as unknown as SlideMeasure);
  }
  return { slides, fonts: Array.isArray(data.report.fonts) ? (data.report.fonts as MeasureReport["fonts"]) : [] };
}

/**
 * הממצאים של ההרכבה כפי שהם מגיעים מהשרת (פעולות render ו-fix) ← מפה בדוקה: מזהה שקופית ← רשימה. ממצא שאינו מהרשימה הסגורה לא נכנס
 * (U3 — טיפוס לפני חברות); הפירוט רק כמחרוזת
 */
export function parseFindings(v: unknown): Record<string, SlideFinding[]> {
  if (!isRecord(v)) return {};
  return Object.fromEntries(Object.entries(v).map(([id, list]) => [id, Array.isArray(list)
    ? list.flatMap((f): SlideFinding[] => (isRecord(f) && isStr(f.check) && (SLIDE_FINDING_CHECKS as readonly string[]).includes(f.check)
      ? [{ check: f.check as SlideFinding["check"], ...(isStr(f.detail) ? { detail: f.detail } : {}) }] : []))
    : []]));
}
