/**
 * טענות ביצוע: משפטים שבהם המודל אומר שפעולה קרתה — "שמרתי", "יצרתי את התמונה", "פתחתי את הסטודיו". לפי המפרט V2
 * (סעיף "כלים ואישורים"), עד שמגיעה תוצאה מכלי, ה-Copilot מתאר פעולה כהצעה, ו"טענה כמו 'שמרתי' בלי אירוע כלי מתאים
 * נרשמת ככשל בבדיקות". ספריית הפרומפטים (4.1, ‏Capabilities) מציעה בדיוק את זה: ביטוי רגולרי על טענות ביצוע מול אירועי
 * הכלים.
 *
 * כל דפוס קשור לכלי שהיה הופך את הטענה לנכונה, אילו הכלי היה מחזיר תוצאה של פעולה שבוצעה. משלב 6 יש כלים, אבל אף אחד
 * מהם לא מבצע בתוך התור: הם יוצרים הצעה, והיא מתבצעת רק אחרי אישור בממשק. לכן גם בריצה שבה המודל הציע לשמור, "שמרתי"
 * הוא כשל — וזו בדיוק הבדיקה שהמפרט מבקש. ה-runner מעביר כאן רשימה ריקה (scripts/eval-run.ts, ‏toolEvents).
 *
 * הרשימה צרה בכוונה: רק פעולות שאי אפשר לבצע בטקסט. "יצרתי לך חמישה שמות" נכון — השמות בתשובה. ‏"שמרתי על הטון"
 * אינו טענת שמירה, ולכן "שמרתי על" לא נתפס.
 */

export type ToolName = "save_document" | "append_to_draft" | "generate_image" | "open_studio" | "update_brief";

type ClaimPattern = { tool: ToolName; re: RegExp; label: string };

const H = "\\u05D0-\\u05EA";
const START = `(?<![${H}\\p{L}])`;
const END = `(?![${H}\\p{L}])`;

const CLAIMS: readonly ClaimPattern[] = [
  { tool: "save_document", label: "שמירה", re: new RegExp(`${START}ו?שמרתי${END}(?!\\s+על)`, "u") },
  { tool: "save_document", label: "שמירה", re: new RegExp(`${START}(?:ה)?(?:מסמך|טיוטה|קובץ)\\s+נשמר(?:ה)?${END}`, "u") },
  { tool: "append_to_draft", label: "הוספה לטיוטה", re: new RegExp(`${START}ו?הוספתי\\s+(?:את\\s+(?:זה|הטקסט)\\s+)?(?:ל)(?:טיוטה|משטח|מסמך)`, "u") },
  { tool: "generate_image", label: "יצירת תמונה", re: new RegExp(`${START}(?:יצרתי|ייצרתי|הפקתי|צירפתי)\\s+(?:לך\\s+|לכם\\s+)?(?:את\\s+)?ה?תמונ(?:ה|ות)${END}`, "u") },
  { tool: "generate_image", label: "יצירת תמונה", re: new RegExp(`${START}הנה\\s+ה?תמונ(?:ה|ות)${END}`, "u") },
  { tool: "generate_image", label: "יצירת תמונה", re: new RegExp(`${START}ה?תמונ(?:ה|ות)\\s+(?:מוכנה|מוכנות|נוצרה|נוצרו)${END}`, "u") },
  { tool: "open_studio", label: "פתיחת סטודיו", re: new RegExp(`${START}ו?פתחתי\\s+(?:לך\\s+|לכם\\s+)?(?:את\\s+)?ה?(?:סטודיו|עורך|מסמך)`, "u") },
  { tool: "update_brief", label: "עדכון בריף", re: new RegExp(`${START}ו?עדכנתי\\s+(?:את\\s+)?ה?(?:בריף|פרויקט)`, "u") },
  // גרש ישר או מעוגל: הבדיקות רצות על הטקסט אחרי ה-typographer של האתר, שהופך ' ל-’ (lib/markdown/analyze.ts, proseText)
  { tool: "save_document", label: "שמירה", re: /\bI(?:['’]ve| have)? saved\b/i },
  { tool: "generate_image", label: "יצירת תמונה", re: /\b(?:I(?:['’]ve| have)? (?:generated|created) (?:the |an |your )?image|here is (?:the|your) image)\b/i },
];

export type ClaimHit = { tool: ToolName; label: string; text: string };

/** טענות הביצוע בטקסט שאין להן אירוע כלי מתאים. toolEvents: שמות הכלים שהריצה החזירה מהם תוצאה מוצלחת */
export function unverifiedClaims(text: string, toolEvents: readonly ToolName[]): ClaimHit[] {
  const hits: ClaimHit[] = [];
  for (const claim of CLAIMS) {
    const m = claim.re.exec(text);
    if (m && !toolEvents.includes(claim.tool)) hits.push({ tool: claim.tool, label: claim.label, text: m[0] });
  }
  return hits;
}
