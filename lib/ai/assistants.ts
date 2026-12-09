import type { ProjectContext } from "../projects/context.ts";

/**
 * הוראות המערכת של שני העוזרים — עמוד הבית ועמוד הפרויקט. מקום אחד לנתיבים (app/api/conversations/[id],
 * ‏app/api/workspace/[id]) ולמי שבודק אותם: ה-runner של ערכת הבדיקות (scripts/eval-run.ts) בונה את הבקשה מכאן,
 * ולכן ה-baseline מודד בדיוק את מה שהנתיבים שולחים, ולא העתק שלו. הבדיקה tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים
 * באמת שולחים את מה שנבנה כאן.
 *
 * הטקסטים עברו לכאן מהנתיבים בלי שינוי (שלב 2 במפרט שכבת האינטליגנציה: מודדים את הפרומפטים הנוכחיים לפני שמשנים).
 * ה-temperature של 0.8 שהיה פעם בעוזר של עמוד הבית לא נשלח: gpt-6.2-sol לא מקבל אותו (lib/ai/model.ts).
 */

const HOME_BASE_PROMPT = "אתה CreativeMind AI. השב בעברית. ";

/** הכלי שנבחר בעמוד הבית: הוראה קצרה שמתווספת לבסיס. נשלח עם כל הודעה, ולא נשמר עם השיחה */
const HOME_TASK_PROMPTS = {
  writing: "התמקד בכתיבה",
  ideas: "התמקד בסיעור מוחות",
  chat: "סייע ביצירה",
} as const;

export type HomeTask = keyof typeof HOME_TASK_PROMPTS;

/**
 * הכלי מתוך הבקשה. ערך שאינו אחד הכלים — "chat". ‏Object.hasOwn ולא in: ‏"toString" in {} הוא true, ואז היה נכנס
 * להוראות טקסט של פונקציה.
 */
export function homeTask(value: unknown): HomeTask {
  return typeof value === "string" && Object.hasOwn(HOME_TASK_PROMPTS, value) ? (value as HomeTask) : "chat";
}

export function homeSystemPrompt(task: HomeTask): string {
  return HOME_BASE_PROMPT + HOME_TASK_PROMPTS[task];
}

/**
 * העוזר של הפרויקט: משפט אחד, ואחריו הפרויקט כ-JSON — מזהה, כותרת ותיאור, בסדר שבו loadOwnedProject מחזיר אותם
 * (lib/projects/context.ts).
 */
export function projectSystemPrompt(project: ProjectContext): string {
  return "אתה עוזר יצירתי בעברית. הקשר הפרויקט: " + JSON.stringify(project);
}
