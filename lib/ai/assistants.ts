import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { COPILOT } from "../prompts/copilot.ts";
import { PROFILE_BLOCKS } from "../prompts/profiles.ts";
import { LAYERS, systemPrompt, type LayerSet } from "../prompts/roles.ts";
import type { WorkProfile } from "./work-profiles.ts";

/**
 * הוראות המערכת של שני העוזרים — עמוד הבית ועמוד הפרויקט. משלב 4 שניהם ה-Copilot v2 (המפרט V2, "Copilot"): אותו כרטיס
 * תפקיד (lib/prompts/copilot.ts), אחרי שלוש השכבות המשותפות (lib/prompts/roles.ts). מקום אחד לנתיבים
 * (app/api/conversations/[id], ‏app/api/workspace/[id]) ולמי שבודק אותם: ה-runner של ערכת הבדיקות (scripts/eval-run.ts)
 * בונה את הבקשה מכאן, והבדיקה tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים באמת שולחים את מה שנבנה כאן.
 *
 * הסדר: השכבות, כרטיס ה-Copilot, ואז מה שמשתנה — המשפט של הכלי בעמוד הבית, ואחריו הוראת הפרופיל אם נבחר. הקבוע
 * ראשון, כדי שיישאר במטמון.
 *
 * מה כבר לא כאן: הפרויקט. עד שלב 4 הוא נכנס להוראות כ-JSON בסוף; עכשיו הוא — יחד עם הבריף, צורת הפנייה והיכולות —
 * בהודעת נתונים נפרדת (lib/ai/context.ts). לכן הוראות המערכת של שני העוזרים זהות, חוץ מהמשפט של הכלי.
 *
 * layers: סט השכבות. ברירת המחדל היא השכבות של הפרודקשן; ה-runner מעביר סט אחר רק בניסוי
 * --variant hebrew-instructions (lib/evals/variants.ts).
 */

/**
 * המשפט של הכלי בעמוד הבית ("כתיבה חכמה"). לפי המפרט הכפתורים האלה יטענו Playbook, וה-Playbooks ייכתבו בהמשך; עד אז —
 * החלטה של אמיר מ-9.12.2026 — נשאר המשפט הקצר שהיה בהם, מילה במילה. בלי כלי ("chat") אין משפט: הכרטיס עצמו מכסה את זה.
 * מה שהיה לפני המשפטים ("אתה CreativeMind AI. השב בעברית.") ירד, כי הכרטיס והשכבות אומרים את זה.
 * "מעבדת רעיונות" (המשפט "התמקד בסיעור מוחות") הוחלפה בכפתור ההשראה (lib/inspiration/, החלטה של אמיר מ-10.12.2026). דפדפן
 * ישן שעוד שולח "ideas" מקבל את העוזר הרגיל: homeTask הופך ערך לא מוכר ל-"chat".
 */
const HOME_FOCUS = {
  writing: { id: "home-focus-writing", version: 1, text: "התמקד בכתיבה" },
} as const satisfies Record<string, PromptBlock>;

const HOME_TASKS = ["writing", "chat"] as const;
export type HomeTask = (typeof HOME_TASKS)[number];

/** כל בלוקי העוזרים — בשביל רשימת הגרסאות (lib/prompts/registry.ts) */
export const ASSISTANT_ROLE_BLOCKS: readonly PromptBlock[] = [COPILOT, ...Object.values(HOME_FOCUS), ...Object.values(PROFILE_BLOCKS)];

/** הכלי מתוך הבקשה. ערך שאינו אחד הכלים — "chat". טיפוס לפני חברות, כדי ש-"toString" לא ייחשב כלי */
export function homeTask(value: unknown): HomeTask {
  return typeof value === "string" && (HOME_TASKS as readonly string[]).includes(value) ? (value as HomeTask) : "chat";
}

function copilotPrompt(blocks: PromptBlock[], profile: WorkProfile | null, layers: LayerSet): ComposedPrompt {
  return systemPrompt("copilot", [COPILOT, ...blocks, ...(profile ? [PROFILE_BLOCKS[profile]] : [])], layers);
}

/** העוזר של עמוד הבית: הכרטיס, המשפט של הכלי (אם יש), והפרופיל (אם נבחר) */
export function homeSystemPrompt(task: HomeTask, profile: WorkProfile | null = null, layers: LayerSet = LAYERS): ComposedPrompt {
  return copilotPrompt(task === "chat" ? [] : [HOME_FOCUS[task]], profile, layers);
}

/** העוזר של הפרויקט: הכרטיס והפרופיל (אם נבחר). הפרויקט עצמו בהודעת ההקשר */
export function projectSystemPrompt(profile: WorkProfile | null = null, layers: LayerSet = LAYERS): ComposedPrompt {
  return copilotPrompt([], profile, layers);
}
