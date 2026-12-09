import type { ProjectForModel } from "../projects/context.ts";
import { compose, type ComposedPrompt, type PromptBlock } from "../prompts/compose.ts";
import { FOUNDATION } from "../prompts/foundation.ts";

/**
 * הוראות המערכת וההודעות של יצירת לוח סיפור — **רק לשרת**: הנתיב (app/api/storyboards), ה-runner של ערכת הבדיקות
 * והסקריפט scripts/check-json-object.ts. קובץ נפרד מ-storyboard.ts מאותה סיבה כמו במצגות: מה שהדפדפן מייבא לא צריך
 * לגרור איתו את ה-Core (tests/prompts/client-boundary.test.ts).
 *
 * מבנה (שלב 3 במפרט V2): הבסיס המשותף ואחריו כרטיס התפקיד של לוחות הסיפור. גרסה 1 של הכרטיס היא ההוראה שהייתה כאן,
 * בלי שינוי; ‏Story Architect (9.8) יחליף אותה בשלב 5.
 */

/**
 * אורך התשובה שלוח סיפור צריך, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const STORYBOARD_ANSWER_TOKENS = 5000;

export const STORYBOARD_ROLE: PromptBlock = {
  id: "storyboard",
  version: 1,
  text: 'כתוב בעברית לוח סיפור עקבי. החזר JSON בלבד: {"title":"שם","characters":"תיאור דמויות עקבי","scenes":[{"title":"שם סצנה","description":"פעולה ומיקום","dialogue":"דיאלוג","visual":"הנחיה עצמאית ליצירת תמונה הכוללת מראה דמויות, תאורה וקומפוזיציה"}]}. שמור על רצף ועל מספר הסצנות המבוקש.',
};

export const STORYBOARD_SYSTEM: ComposedPrompt = compose([...FOUNDATION, STORYBOARD_ROLE]);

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
