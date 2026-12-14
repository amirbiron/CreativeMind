/**
 * הטיפוסים של העיצוב (Presentation Studio V2, שלב 2ב) — קובץ טהור בלי תלויות, כדי שגם הדפדפן יוכל לייבא אותו: העורך מחזיק את העיצוב
 * ושולח אותו בשמירה, אבל הבדיקה והניקוי (direction.ts, ‏design.ts) נשענים על jsdom, ולכן הם בשרת בלבד.
 */

/** הכיוון האמנותי אחרי הבדיקה (validateDirection): השדות שהקוד נשען עליהם, ושאר השדות של הכרטיס כמו שהם */
export type Direction = Record<string, unknown> & {
  name_he: string;
  concept_he: string;
  palette: Record<string, string>;
  type: Record<string, unknown> & { display_font: string; text_font: string };
  tokens: Record<string, string>;
};

/** העיצוב של שקופית: ה-HTML וה-CSS שלה אחרי ניקוי, וטביעת האצבע של התוכן שהם נבנו עליו */
export type SlideDesign = { html: string; css: string; content_hash: string; intent_he?: string };

/** מה שנשמר בעמודה design */
export type DeckDesign = { v: 1; direction: Direction; direction_hash: string; css: string; slides: Record<string, SlideDesign> };

/**
 * ממצא של ההרכבה על שקופית (assemble.ts, שלב 3א) — מה שהשרת רואה בלי לרנדר: לא עוצבה, התוכן השתנה אחרי העיצוב, טקסט חסר, תמונה בלי
 * נכס, גרף בלי בלוק נתונים, בלוק נתונים בלי גרף, וגרף שצויר אחרת מה-spec (רק הסדרה הראשונה, סוג אחר, הדגשה שלא קיימת). כאן ולא ב-assemble.ts, כי העורך מציג אותם וההרכבה נשענת על jsdom
 */
export const SLIDE_FINDING_CHECKS = ["not-designed", "stale", "content-missing", "unknown-asset", "chart", "chart-missing", "chart-series", "chart-type", "chart-highlight"] as const;
export type SlideFinding = { check: (typeof SLIDE_FINDING_CHECKS)[number]; detail?: string };

/**
 * הבדיקות שאפשר לשלוח לתיקון (שלב 3ב): הפגמים מהמדידה בדפדפן (measure-report.ts) והממצאים של ההרכבה בשרת. ‏stale (שלב 5) — עריכה
 * של המשתמש ולא פגם בעיצוב: התיקון האוטומטי לא שולח אותו (fixIssues), ורק הכפתור "עיצוב מחדש" שולח אותו (redesignIssues). מצב התיקון
 * בכרטיס של ה-Slide Designer מסביר כל אחת
 */
export const FIX_CHECKS = [
  "overflow", "clipped", "out-of-bounds", "overlap", "contrast", "font-not-loaded",
  "content-missing", "unknown-asset", "chart", "chart-missing", "chart-series", "chart-type", "chart-highlight", "not-designed", "stale",
] as const;
export type FixCheckName = (typeof FIX_CHECKS)[number];
/** שקופית לתיקון: המזהה, והבדיקות שנכשלו בה — השם, והאלמנט והפירוט כשיש */
export type FixIssue = { slide_id: string; checks: { check: FixCheckName; element?: string; detail?: string }[] };
/**
 * התקרות של בקשת תיקון — בשרת סירוב ולא חיתוך (U3), והעורך בונה את הבקשה בתוכן (fix-issues.ts). הפירוט הארוך ביותר הוא של
 * content-missing: עד 60 תווים לכל טקסט שחסר, ו-" · " ביניהם (assemble.ts). הכי הרבה טקסטים בשקופית לפי OUTLINE_LIMITS — כותרת ו-3
 * בלוקים של השוואה, כל אחד 3 עמודות של תווית ו-8 פריטים ומסקנה: 85 טקסטים, 5,352 תווים כשכולם חסרים — ולכן 6,000 (הבדיקה ב-
 * tests/studio/fix-issues.test.ts בונה את השקופית הזו ומוודאת). מזהה אלמנט — data-el שהמעצב כתב, או שניים בחפיפה. בדיקות לשקופית —
 * העורך שולח עד 50 (fix-issues.ts)
 */
export const FIX_LIMITS = { checksPerSlide: 50, elementChars: 200, detailChars: 6000 } as const;
