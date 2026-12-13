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
export type SlideFinding = {
  check: "not-designed" | "stale" | "content-missing" | "unknown-asset" | "chart" | "chart-missing" | "chart-series" | "chart-type" | "chart-highlight";
  detail?: string;
};
