import { charCount } from "../documents/limits.ts";
import { isUuid } from "../uuid.ts";
import { IDEA_LIMITS } from "./ideas.ts";

/**
 * "בוא נתחיל" במדף הרעיונות (app/ideas) פותח את עמוד הבית: הרעיון שנבחר — מזהה ושם — נשמר ב-sessionStorage תחת המפתח הזה, ועמוד
 * הבית מכניס לתיבה את ההודעה הקצרה (startIdeaPrompt), מצמיד את הרעיון לשליחה הבאה (תווית מעל התיבה, שאפשר להסיר), ומוחק את
 * המפתח. הרעיון עצמו נשלח לשרת כמזהה, והשרת טוען אותו מהמסד (lib/inspiration/service.ts, ‏loadChosenIdea). בלשונית אחת בלבד, ובלי
 * שהטקסט יעבור בכתובת (שנשמרת בהיסטוריה ובלוגים).
 *
 * מפתח חדש (החלטה של אמיר, 15.12.2026): עד אז נשמרה כאן ההודעה המלאה, כטקסט, תחת "creativemind:start-draft". ערך ישן שנשאר בלשונית
 * פתוחה פשוט לא נקרא — העמוד נפתח בלי טיוטה.
 */
export const START_IDEA_KEY = "creativemind:start-idea";

export type StartIdea = { id: string; title: string };

/** מה שנשמר במפתח — אחרי בדיקה: sessionStorage הוא קלט חיצוני לעמוד (U3). ערך שאינו בצורה הזו — null, והעמוד נפתח בלי טיוטה */
export function readStartIdea(raw: string | null): StartIdea | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    // ערך שאינו JSON (למשל טיוטה מהפורמט הקודם, או ערך ששונה ידנית) — אין טיוטה, וזה כל הטיפול שנדרש
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { id, title } = value as { id?: unknown; title?: unknown };
  if (!isUuid(id) || typeof title !== "string" || !title.trim() || charCount(title) > IDEA_LIMITS.title) return null;
  return { id, title };
}
