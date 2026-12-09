import { compareOutlines, editRatio, lengthRatio, missingCodeAndLinks } from "../ai/output-checks.ts";
import type { DocumentAction } from "./ai-action-ids.ts";

/**
 * הבדיקות בזמן ריצה של פעולות העורך (המפרט V2, הטבלה "מוחות הסטודיו": "קוד, קישורים ומבנה Markdown זהים; יחס אורך לפי
 * הפעולה"). **החלטה של אמיר (9.12.2026):** בדיקה שנכשלת לא מפילה את הבקשה ולא שולחת אותה שוב — ההצעה מוצגת, ולצידה הערה,
 * והמשתמש מחליט אם להחליף. המדידות עצמן משותפות לערכת הבדיקות (lib/ai/output-checks.ts). קוד שרת.
 *
 * **הספים כאן הם הנחה שלי, ולא מדידה** — אין עדיין נתונים אמיתיים מהעורך. הם רחבים בכוונה: הערה צריכה להופיע כשהתוצאה
 * הפוכה לכיוון של הפעולה, ולא על כל סטייה קטנה. כשיהיו נתונים, לכייל כאן.
 */

/**
 * יחס האורך הצפוי (בתווים: ההצעה חלקי הקטע) לכל פעולה שיש לה כיוון, וההערה כשהיחס מחוץ לטווח. בשאר הפעולות האורך חופשי.
 * pct — היחס באחוזים, מעוגל.
 */
type LengthRule =
  | { min: number; max?: number; belowMin: (pct: number) => string; aboveMax?: (pct: number) => string }
  | { min?: undefined; max: number; aboveMax: (pct: number) => string };

export const LENGTH_EXPECTATIONS: Readonly<Partial<Record<DocumentAction, LengthRule>>> = {
  // ההוראה: "לכמחצית מאורכו". מתחת ל-30% — כנראה נעלם מידע; מעל 80% — כמעט לא קוצר
  shorten: {
    min: 0.3, max: 0.8,
    belowMin: (pct) => `הקיצור הוריד הרבה: ההצעה היא ${pct}% מאורך הקטע המקורי. כדאי לבדוק שלא נעלם מידע חשוב.`,
    aboveMax: (pct) => `הקיצור כמעט לא קיצר: ההצעה היא ${pct}% מאורך הקטע המקורי.`,
  },
  // ההוראה: "פרט ... והוסף הסבר או דוגמה". פחות מ-10% תוספת — כמעט לא הורחב
  expand: { min: 1.1, belowMin: (pct) => `ההרחבה כמעט לא הוסיפה: ההצעה היא ${pct}% מאורך הקטע המקורי.` },
  // ההוראה: "באחד עד שלושה משפטים". מעל 80% מהאורך — זה לא סיכום. בקטע של משפט או שניים זה יכול לקרות גם בסיכום תקין
  summarize: { max: 0.8, aboveMax: (pct) => `הסיכום כמעט באורך הקטע המקורי (${pct}%).` },
};

/** מרחק העריכה היחסי המרבי ב"תיקון שגיאות", שלא אמור לשכתב: מעל 15% מהתווים — כנראה השתנה גם ניסוח תקין */
export const MAX_FIX_EDIT_RATIO = 0.15;

/** הפעולות ששומרות את הקוד והקישורים כמו שהם. בסיכום הקוד יכול לרדת, ובבקשה חופשית המשתמש יכול לבקש כל דבר */
const KEEPS_CODE: readonly DocumentAction[] = ["improve", "shorten", "expand", "fix", "simplify", "casual"];

/**
 * הפעולות ששומרות את השלד (כותרות, רשימות, טבלאות, בלוקי קוד, ציטוטים). בלי הרחבה — שם דוגמה שנוספה יכולה להיות רשימה
 * או בלוק קוד חדש — ובלי סיכום, שהוא פסקה אחת.
 */
const KEEPS_STRUCTURE: readonly DocumentAction[] = ["improve", "shorten", "fix", "simplify", "casual"];

const percent = (ratio: number) => Math.round(ratio * 100);

/** ההערות על הצעה של פעולה קבועה. מערך ריק — הכול תקין. לבקשה חופשית אין בדיקות */
export function documentWarnings(action: DocumentAction, original: string, suggestion: string): string[] {
  const warnings: string[] = [];
  if (KEEPS_CODE.includes(action)) {
    const missing = missingCodeAndLinks(original, suggestion);
    if (missing.length) {
      warnings.push(missing.length === 1
        ? "קטע קוד או קישור אחד מהטקסט המקורי לא מופיע בהצעה כמו שהיה. כדאי לבדוק לפני שמחליפים."
        : `${missing.length} קטעי קוד או קישורים מהטקסט המקורי לא מופיעים בהצעה כמו שהיו. כדאי לבדוק לפני שמחליפים.`);
    }
  }
  if (KEEPS_STRUCTURE.includes(action) && !compareOutlines(original, suggestion).same) {
    warnings.push("המבנה של הקטע השתנה (כותרות, רשימות, טבלאות או בלוקי קוד). כדאי לבדוק לפני שמחליפים.");
  }
  const rule = LENGTH_EXPECTATIONS[action];
  if (rule) {
    const ratio = lengthRatio(original, suggestion);
    if (rule.min !== undefined && ratio < rule.min) warnings.push(rule.belowMin(percent(ratio)));
    if (rule.max !== undefined && rule.aboveMax && ratio > rule.max) warnings.push(rule.aboveMax(percent(ratio)));
  }
  if (action === "fix") {
    // null: הקטעים ארוכים מדי לחישוב מרחק העריכה (MAX_EDIT_DISTANCE_STEPS) — מדלגים על ההערה הזו, ולא מנחשים
    const ratio = editRatio(original, suggestion);
    if (ratio !== null && ratio > MAX_FIX_EDIT_RATIO) warnings.push(`תיקון השגיאות שינה יותר מהצפוי (${percent(ratio)}% מהתווים). כדאי לבדוק שלא השתנה ניסוח תקין.`);
  }
  return warnings;
}
