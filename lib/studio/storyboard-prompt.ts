import type { ProjectForModel } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";

/**
 * הוראות המערכת וההודעות של יצירת לוח סיפור — **רק לשרת**: הנתיב (app/api/storyboards), ה-runner של ערכת הבדיקות
 * והסקריפט scripts/check-json-object.ts. קובץ נפרד מ-storyboard.ts מאותה סיבה כמו במצגות: מה שהדפדפן מייבא לא צריך
 * לגרור איתו את השכבות המשותפות (tests/prompts/client-boundary.test.ts).
 *
 * מבנה (שלב 3 במפרט V2): השכבות Base ו-Voice — בלי Conversation (הטבלה ב-lib/prompts/roles.ts) — ואחריהן כרטיס התפקיד
 * של לוחות הסיפור. ‏Story Architect (9.8) יחליף את הכרטיס בשלב 5.
 */

/**
 * אורך התשובה שלוח סיפור צריך, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const STORYBOARD_ANSWER_TOKENS = 5000;

/**
 * כרטיס התפקיד. גרסה 1 הייתה ההוראה שהייתה בנתיב, בלי שינוי. גרסה 2 מוסיפה משפט אחד בסוף, לפי הטבלה (Voice על התיאורים
 * בלבד): הדיאלוג הוא הקול של הדמויות, ולכן כללי הסגנון ורשימת הקלישאות של Voice לא חלים עליו. בלי המשפט, Voice היה
 * מיישר גם את הדיבור של הדמויות לעברית מקצועית ונקייה.
 */
export const STORYBOARD_ROLE: PromptBlock = {
  id: "storyboard",
  version: 2,
  text: 'כתוב בעברית לוח סיפור עקבי. החזר JSON בלבד: {"title":"שם","characters":"תיאור דמויות עקבי","scenes":[{"title":"שם סצנה","description":"פעולה ומיקום","dialogue":"דיאלוג","visual":"הנחיה עצמאית ליצירת תמונה הכוללת מראה דמויות, תאורה וקומפוזיציה"}]}. שמור על רצף ועל מספר הסצנות המבוקש. ' +
    "כללי הסגנון ורשימת הקלישאות שבשכבה Voice חלים על התיאורים בלבד, לא על הדיאלוג: הדיאלוג הוא הקול של הדמויות, וכותבים אותו כמו שהן מדברות.",
};

export const STORYBOARD_SYSTEM: ComposedPrompt = systemPrompt("storyboard", [STORYBOARD_ROLE]);

/**
 * ההודעות של בקשת יצירה: הרעיון, מספר הסצנות, הז'אנר, והקשר הפרויקט אם נבחר — כנתונים בהודעת המשתמש, ב-JSON, ולא
 * כחלק מהוראות המערכת. בלי פרויקט אין שדה `project` בכלל.
 */
export function storyboardMessages(input: { idea: string; count: number; genre: string; project: ProjectForModel | null }) {
  const { idea, count, genre, project } = input;
  const data = project ? { idea, count, genre, project } : { idea, count, genre };
  return [
    { role: "system" as const, content: STORYBOARD_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}
