/**
 * התיקון האוטומטי בעורך (Presentation Studio V2, שלב 3ב, החלטה 2) — שני החלקים שאין בהם DOM: מה נשלח לתיקון, ואיזו שקופית מתקבלת.
 * קובץ טהור, כי הדפדפן מריץ אותו ובדיקות היחידה בודקות אותו ישירות.
 */
import type { DeckOutline } from "../deck-outline.ts";
import { defectsFromSlide, type MeasureReport } from "./measure-report.ts";
import { textsNotIn } from "./slide-texts.ts";
import { FIX_CHECKS, FIX_LIMITS, type FixIssue, type SlideFinding } from "./types.ts";

type Check = FixIssue["checks"][number];
const isFixCheck = (c: string): c is Check["check"] => (FIX_CHECKS as readonly string[]).includes(c);

/**
 * מה נשלח לתיקון: לכל שקופית — הממצאים של ההרכבה (השרת) ואחריהם הפגמים מהמדידה (הדפדפן). שקופית שנערכה אחרי העיצוב (stale) לא נשלחת
 * בכלל: העיצוב שלה מציג את הנוסח הקודם, ותיקון שלה הוא עיצוב מחדש של מה שנערך — הכפתור "עיצוב מחדש" (redesignIssues, שלב 5). הבקשה נבנית בתוך התקרות שהשרת אוכף
 * (FIX_LIMITS, ‏parseFixIssues): אלמנט או פירוט ארוכים מהתקרה לא נשלחים (הבדיקה עצמה כן — בלי ההצבעה), ועד 50 בדיקות לשקופית, הממצאים
 * של השרת קודם. שקופית עם יותר מזה שבורה מספיק כדי שהרשימה לא תוסיף, והמדידה החוזרת היא שמחליטה בכל מקרה
 */
export function fixIssues(deck: DeckOutline, findings: Record<string, SlideFinding[]>, report: MeasureReport): FixIssue[] {
  const out: FixIssue[] = [];
  for (const slide of deck.slides) {
    const own = findings[slide.id] ?? [];
    if (own.some((f) => f.check === "stale")) continue;
    const measured = report.slides.find((s) => s.id === slide.id);
    const all: { check: string; element?: string; detail?: string }[] = [
      ...own.map((f) => ({ check: f.check, detail: f.detail })),
      ...(measured ? defectsFromSlide(measured) : []).map((d) => ({ check: d.check, element: d.el, detail: d.detail })),
    ];
    const checks: Check[] = [];
    for (const c of all) {
      if (!isFixCheck(c.check)) continue;
      checks.push({
        check: c.check,
        ...(c.element && c.element.length <= FIX_LIMITS.elementChars ? { element: c.element } : {}),
        ...(c.detail && c.detail.length <= FIX_LIMITS.detailChars ? { detail: c.detail } : {}),
      });
      if (checks.length === FIX_LIMITS.checksPerSlide) break;
    }
    if (checks.length) out.push({ slide_id: slide.id, checks });
  }
  return out;
}

/**
 * מה נשלח לעיצוב מחדש (שלב 5, הכפתור "עיצוב מחדש"): כל שקופית שהתוכן שלה השתנה אחרי העיצוב (stale) או שעוד לא עוצבה (not-designed —
 * למשל שקופית שהמשתמש הוסיף), לפי הממצאים של ההרכבה האחרונה (השרת מחשב את טביעת האצבע; הדפדפן לא). בדיקה אחת לכל שקופית, ובסדר של
 * המצגת. שקופית שאין לה אחד משני הממצאים — לא נשלחת, גם אם יש בה פגם אחר: אותו היא מקבלת מהתיקון האוטומטי
 */
export function redesignIssues(deck: DeckOutline, findings: Record<string, SlideFinding[]>): FixIssue[] {
  return deck.slides.flatMap((slide): FixIssue[] => {
    const own = findings[slide.id] ?? [];
    const check = own.some((f) => f.check === "not-designed") ? "not-designed" : own.some((f) => f.check === "stale") ? "stale" : null;
    return check ? [{ slide_id: slide.id, checks: [{ check }] }] : [];
  });
}

/**
 * איזו שקופית מהמועמד מתקבלת (החלטה 2): היא חזרה מהתיקון (replaced); במועמד אין בה אף ממצא של ההרכבה — הטקסט כתוב ב-HTML, תמונות
 * ממשבצות שקיימות, גרפים תקינים; אין בה אף פגם במדידה; **וכל הטקסט שלה מוצג בדפדפן** (shown): תיקון שמעלים פגם בהסתרה של הטקסט ב-CSS
 * — display:none, ‏visibility:hidden, ‏opacity:0 — עובר את הממצאים ואת המדידה, כי המדידה בודקת רק טקסט שנראה. כלומר הפגמים שלה נעלמו, כל
 * הטקסט שלה שם, ולא נוסף פגם חדש. שקופית שלא נמדדה (לא בדוח) — לא מתקבלת: אי אפשר לדעת. deck — המצגת שהתיקון נבנה עליה. כל השאר
 * נשארות בגרסה הקודמת
 */
export function acceptFix(deck: DeckOutline, flagged: readonly string[], replaced: readonly string[], findings: Record<string, SlideFinding[]>, report: MeasureReport): { accepted: string[]; rejected: string[] } {
  const accepted: string[] = [];
  const rejected: string[] = [];
  for (const id of flagged) {
    const slide = deck.slides.find((s) => s.id === id);
    const measured = report.slides.find((s) => s.id === id);
    const clean = slide !== undefined && replaced.includes(id) && !(findings[id]?.length) && measured !== undefined
      && defectsFromSlide(measured).length === 0 && textsNotIn(slide, measured.shown).length === 0;
    (clean ? accepted : rejected).push(id);
  }
  return { accepted, rejected };
}
