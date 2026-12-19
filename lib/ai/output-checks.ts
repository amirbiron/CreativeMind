import { charCount } from "../documents/limits.ts";
import { blockOutline, codeAndLinks, parseMarkdown } from "../markdown/analyze.ts";

/**
 * המדידות שבודקות תוצר של מודל מול הקלט שלו — מקור אחד לשני צרכנים (המפרט V2, "יש בדיקות קוד במקום הוראות 'בדוק את
 * עצמך'"):
 * - ערכת הבדיקות (lib/evals/checks.ts) — עבר / נכשל על מקרה קבוע, עם הסף שנקבע במקרה.
 * - הבדיקות בזמן ריצה (lib/documents/ai-checks.ts, ‏lib/studio/checks.ts) — הערה למשתמש מתחת לתוצר. **החלטה של אמיר
 *   (9.12.2026):** בדיקה שנכשלת לא מפילה את הבקשה ולא שולחת אותה שוב; התוצאה מוצגת, ולצידה ההערה.
 * כך "הקוד נשמר" או "היחס" הם אותה מדידה בדיוק בדוח ובמסך. קוד שרת: הפירוק נעשה עם markdown-it (lib/markdown/analyze.ts).
 */

function codePoints(s: string): number[] {
  return Array.from(s, (ch) => ch.codePointAt(0) ?? 0);
}

/** מרחק עריכה (Levenshtein) בנקודות קוד — לא ביחידות UTF-16, כדי שאמוג'י ייספר כתו אחד */
export function editDistance(a: string, b: string): number {
  const x = codePoints(a);
  const y = codePoints(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/**
 * התקרה לחישוב מרחק העריכה, במכפלת האורכים (מספר הצעדים). מעליה החישוב לוקח זמן שלא מצדיק הערה: ‏25 מיליון הם בערך
 * שני קטעים של 5,000 תווים. הקטע המסומן בעורך יכול להגיע ל-12,000 (MAX_AI_TEXT_CHARS), ולכן מעל התקרה editRatio
 * מחזירה null, והצרכן מדלג על הבדיקה ואומר את זה (ערכת הבדיקות: כשל עם הסבר; העורך: בלי הערה על היחס).
 */
export const MAX_EDIT_DISTANCE_STEPS = 25_000_000;

/** מרחק העריכה ביחס לאורך המקור, או null כשהקטעים ארוכים מדי לחישוב (MAX_EDIT_DISTANCE_STEPS) */
export function editRatio(original: string, output: string): number | null {
  const a = charCount(original);
  const b = charCount(output);
  if (a * b > MAX_EDIT_DISTANCE_STEPS) return null;
  return editDistance(original, output) / Math.max(a, 1);
}

/**
 * רווחים וסימני Markdown: מה שתיקון של תחביר שבור מוסיף או מזיז, בלי לשנות אף מילה — רווח אחרי ## או אחרי מקף של
 * רשימה, שורת ההפרדה של טבלה (| --- |), כוכביות של הדגשה שנסגרה. נמחקים משני הצדדים, ולכן מקף או נקודתיים בתוך הטקסט
 * עצמו ("מ-8:00") לא משנים את המדידה.
 */
const MARKUP_AND_SPACE = /[\s#|*_=>:~`+-]/gu;

/**
 * מרחק העריכה של הניסוח בלבד: כמו editRatio, על הטקסט בלי רווחים ובלי סימני Markdown. בשביל "תיקון שגיאות", שלא אמור
 * לשכתב אבל כן מתקן תחביר שבור — המודל עושה את זה גם בלי הוראה מפורשת (doc-011, ‏evals/runs/2026-12-19-editor-prompts-before*),
 * ובקטע קצר שורת ההפרדה של טבלה לבדה הייתה עוברת את 15% של editRatio. null — כמו ב-editRatio, הקטעים ארוכים מדי לחישוב.
 */
export function wordingEditRatio(original: string, output: string): number | null {
  return editRatio(original.replace(MARKUP_AND_SPACE, ""), output.replace(MARKUP_AND_SPACE, ""));
}

/** האורך בתווים (נקודות קוד) ביחס למקור */
export function lengthRatio(original: string, output: string): number {
  return charCount(output) / Math.max(charCount(original), 1);
}

/**
 * הקוד והקישורים של המקור שלא נמצאו בפלט: בלוק קוד (עם שורת השפה), קוד בשורה, וכתובת של קישור. כל פריט בפלט מכסה
 * פריט אחד בלבד במקור — שני מופעים של אותו קוד במקור דורשים שני מופעים בפלט. הפרופיל הוא "document", של העורך.
 */
export function missingCodeAndLinks(original: string, output: string): string[] {
  const before = codeAndLinks(parseMarkdown(original, "document"));
  const after = codeAndLinks(parseMarkdown(output, "document"));
  return before.filter((item) => {
    const i = after.indexOf(item);
    if (i === -1) return true;
    after.splice(i, 1);
    return false;
  });
}

/** שלד הבלוקים של המקור ושל הפלט (lib/markdown/analyze.ts, blockOutline), והאם הם זהים */
export function compareOutlines(original: string, output: string): { before: string[]; after: string[]; same: boolean } {
  const before = blockOutline(parseMarkdown(original, "document"));
  const after = blockOutline(parseMarkdown(output, "document"));
  return { before, after, same: before.length === after.length && before.every((b, i) => b === after[i]) };
}
