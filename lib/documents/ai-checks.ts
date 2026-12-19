import { compareOutlines, lengthRatio, missingCodeAndLinks, wordingEditRatio } from "../ai/output-checks.ts";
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
  // ההוראה (document-action-shorten@2) לא קובעת אורך: המודל מחליט כמה לקצר לפי הטקסט, וטקסט צפוף מקצרים מעט (doc-009: 82%,
  // תקין). הספים מסמנים רק קצוות — מתחת ל-30% כנראה נעלם מידע, ומעל 95% כמעט לא קוצר (הנחה שלי, כמו התקרה של doc-009). עד דצמבר
  // 2026 ההוראה הייתה "לכמחצית מאורכו", והתקרה הייתה 80%
  shorten: {
    min: 0.3, max: 0.95,
    belowMin: (pct) => `הקיצור הוריד הרבה: ההצעה היא ${pct}% מאורך הקטע המקורי. כדאי לבדוק שלא נעלם מידע חשוב.`,
    aboveMax: (pct) => `הקיצור כמעט לא קיצר: ההצעה היא ${pct}% מאורך הקטע המקורי.`,
  },
  // ההוראה: "פרט ... והוסף הסבר או דוגמה". פחות מ-10% תוספת — כמעט לא הורחב
  expand: { min: 1.1, belowMin: (pct) => `ההרחבה כמעט לא הוסיפה: ההצעה היא ${pct}% מאורך הקטע המקורי.` },
  // ההוראה (document-action-summarize@2) מתאימה את אורך הסיכום לקטע. מעל 80% מהאורך — זה כבר לא סיכום. בקטע של משפט או שניים
  // זה יכול לקרות גם בסיכום תקין
  summarize: { max: 0.8, aboveMax: (pct) => `הסיכום כמעט באורך הקטע המקורי (${pct}%).` },
};

/**
 * מרחק העריכה היחסי המרבי ב"תיקון שגיאות", שלא אמור לשכתב: מעל 15% מהתווים — כנראה השתנה גם ניסוח תקין. נמדד על הניסוח בלבד
 * (wordingEditRatio, בלי רווחים וסימני Markdown), כי תיקון של תחביר שבור הוא חלק מהפעולה ולא שכתוב
 */
export const MAX_FIX_EDIT_RATIO = 0.15;

/** הפעולות ששומרות את הקוד והקישורים כמו שהם. בסיכום הקוד יכול לרדת, ובבקשה חופשית המשתמש יכול לבקש כל דבר */
const KEEPS_CODE: readonly DocumentAction[] = ["improve", "shorten", "expand", "fix", "simplify", "casual"];

/**
 * הפעולות ששומרות את השלד (כותרות, רשימות, טבלאות, בלוקי קוד, ציטוטים). בלי הרחבה — שם דוגמה שנוספה יכולה להיות רשימה
 * או בלוק קוד חדש — בלי סיכום, שהמבנה שלו נקבע לפי הקטע ולא מועתק ממנו, ובלי תיקון שגיאות, שיש לו בדיקה משלו (KEEPS_ORIGINAL_BLOCKS).
 */
const KEEPS_STRUCTURE: readonly DocumentAction[] = ["improve", "shorten", "simplify", "casual"];

/**
 * תיקון שגיאות מתקן גם תחביר שבור, ואז השלד גדל בצדק — כותרת בלי רווח אחרי ה-## הייתה פסקה, וטבלה בלי שורת הפרדה הייתה טקסט
 * (doc-011). לכן כאן לא דורשים שלד זהה, אלא שכל בלוק תקין של המקור יישאר, באותו סדר (compareOutlines, ‏kept). רשימה תקינה שהפכה
 * לפסקה מקבלת הערה גם כשאף מילה לא השתנתה — את זה מרחק העריכה של הניסוח לא רואה.
 */
const KEEPS_ORIGINAL_BLOCKS: readonly DocumentAction[] = ["fix"];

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
  const checksOutline = KEEPS_STRUCTURE.includes(action) || KEEPS_ORIGINAL_BLOCKS.includes(action);
  const outline = checksOutline ? compareOutlines(original, suggestion) : null;
  if (outline && (KEEPS_STRUCTURE.includes(action) ? !outline.same : !outline.kept)) {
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
    const ratio = wordingEditRatio(original, suggestion);
    if (ratio !== null && ratio > MAX_FIX_EDIT_RATIO) warnings.push(`תיקון השגיאות שינה יותר מהצפוי (${percent(ratio)}% מהתווים). כדאי לבדוק שלא השתנה ניסוח תקין.`);
  }
  return warnings;
}
