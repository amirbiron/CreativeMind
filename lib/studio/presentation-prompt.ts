import type { ProjectForModel } from "../projects/context.ts";
import { compose, type ComposedPrompt, type PromptBlock } from "../prompts/compose.ts";
import { FOUNDATION } from "../prompts/foundation.ts";
import { MAX_BULLETS_PER_SLIDE } from "./presentation.ts";

/**
 * הוראות המערכת וההודעות של יצירת מצגת — **רק לשרת**: הנתיב (app/api/presentations), ה-runner של ערכת הבדיקות
 * והסקריפט scripts/check-json-object.ts. הדף בדפדפן מייבא את presentation.ts ולא את הקובץ הזה, כדי שה-Core לא
 * יגיע ל-JavaScript של הדף (tests/prompts/client-boundary.test.ts שומרת על זה).
 *
 * מבנה (שלב 3 במפרט V2): הבסיס המשותף (lib/prompts/foundation.ts) ואחריו כרטיס התפקיד של המצגות. גרסה 1 של הכרטיס
 * היא ההוראה שהייתה כאן, בלי שינוי, כדי ששלב 3 ימדוד את הבסיס בלבד; ‏Presentation Architect (9.9) יחליף אותה בשלב 5.
 */

/**
 * אורך התשובה שהמצגת צריכה, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const PRESENTATION_ANSWER_TOKENS = 4000;

/**
 * כרטיס התפקיד של המצגות. מספר הנקודות נגזר מ-MAX_BULLETS_PER_SLIDE — ולכן שינוי בתקרה משנה את הטקסט, והבדיקה של
 * נעילת הגרסאות תדרוש גרסה חדשה של הבלוק.
 */
export const PRESENTATION_ROLE: PromptBlock = {
  id: "presentation",
  version: 1,
  text:
    'צור מצגת בעברית. החזר JSON בלבד במבנה {"title":"כותרת","slides":[{"title":"כותרת שקופית","bullets":["נקודה קצרה"],"notes":"הערות מרצה"}]}. ' +
    `עד ${MAX_BULLETS_PER_SLIDE} נקודות קצרות בכל שקופית.`,
};

export const PRESENTATION_SYSTEM: ComposedPrompt = compose([...FOUNDATION, PRESENTATION_ROLE]);

/**
 * ההודעות של בקשת יצירה. כל מה שהמשתמש מסר — הנושא, מספר השקופיות, הקהל, והקשר הפרויקט אם נבחר — נכנס כנתונים
 * בהודעת המשתמש, ב-JSON, ולא כחלק מהוראות המערכת. בלי פרויקט אין שדה `project` בכלל.
 */
export function presentationMessages(input: { topic: string; count: number; audience: string; project: ProjectForModel | null }) {
  const { topic, count, audience, project } = input;
  const data = project ? { topic, count, audience, project } : { topic, count, audience };
  return [
    { role: "system" as const, content: PRESENTATION_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}
