import type { ProjectContext } from "../projects/context.ts";
import { compose, type ComposedPrompt, type PromptBlock } from "../prompts/compose.ts";
import { FOUNDATION } from "../prompts/foundation.ts";

/**
 * הוראות המערכת של שני העוזרים — עמוד הבית ועמוד הפרויקט. מקום אחד לנתיבים (app/api/conversations/[id],
 * ‏app/api/workspace/[id]) ולמי שבודק אותם: ה-runner של ערכת הבדיקות (scripts/eval-run.ts) בונה את הבקשה מכאן,
 * והבדיקה tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים באמת שולחים את מה שנבנה כאן.
 *
 * מבנה (שלב 3 במפרט V2): הבסיס המשותף (Core ומדריך העברית, lib/prompts/foundation.ts), ואחריו כרטיס התפקיד של
 * העוזר. כרטיסי התפקיד כאן הם עדיין ההוראות הקצרות שהיו בנתיבים — גרסה 1 של כל בלוק היא הטקסט כמו שהיה, בלי שינוי —
 * כדי ששלב 3 ימדוד את ההשפעה של הבסיס בלבד. ‏Copilot v2 יחליף אותם בשלב 4.
 * בעוזר של הפרויקט, הפרויקט עדיין נכנס להוראות (אחרי כל הבלוקים, כך שהקידומת הקבועה נשמרת למטמון); המעבר להקשר
 * כנתונים, לפי המפרט, שייך לשלב 4.
 *
 * foundation: הבסיס שמתחילים בו. ברירת המחדל היא הבסיס של הפרודקשן; ה-runner מעביר בסיס אחר רק בניסוי
 * --variant hebrew-instructions (lib/evals/variants.ts).
 */

const HOME_BASE_PROMPT = "אתה CreativeMind AI. השב בעברית. ";

/** כרטיס התפקיד של עמוד הבית, לפי הכלי שנבחר. הכלי נשלח עם כל הודעה, ולא נשמר עם השיחה */
const HOME_ROLES = {
  writing: { id: "assistant-home-writing", version: 1, text: HOME_BASE_PROMPT + "התמקד בכתיבה" },
  ideas: { id: "assistant-home-ideas", version: 1, text: HOME_BASE_PROMPT + "התמקד בסיעור מוחות" },
  chat: { id: "assistant-home-chat", version: 1, text: HOME_BASE_PROMPT + "סייע ביצירה" },
} as const satisfies Record<string, PromptBlock>;

export type HomeTask = keyof typeof HOME_ROLES;

/** כרטיס התפקיד של העוזר בפרויקט. נגמר ב"הקשר הפרויקט: ", וה-JSON של הפרויקט בא מיד אחריו */
export const PROJECT_ROLE: PromptBlock = { id: "assistant-project", version: 1, text: "אתה עוזר יצירתי בעברית. הקשר הפרויקט: " };

/** כל בלוקי התפקיד של העוזרים — בשביל רשימת הגרסאות (lib/prompts/registry.ts) */
export const ASSISTANT_ROLE_BLOCKS: readonly PromptBlock[] = [...Object.values(HOME_ROLES), PROJECT_ROLE];

/**
 * הכלי מתוך הבקשה. ערך שאינו אחד הכלים — "chat". ‏Object.hasOwn ולא in: ‏"toString" in {} הוא true, ואז היה נכנס
 * להוראות טקסט של פונקציה.
 */
export function homeTask(value: unknown): HomeTask {
  return typeof value === "string" && Object.hasOwn(HOME_ROLES, value) ? (value as HomeTask) : "chat";
}

export function homeSystemPrompt(task: HomeTask, foundation: readonly PromptBlock[] = FOUNDATION): ComposedPrompt {
  return compose([...foundation, HOME_ROLES[task]]);
}

/**
 * העוזר של הפרויקט: הבסיס, כרטיס התפקיד, ואחריו הפרויקט כ-JSON — מזהה, כותרת ותיאור, בסדר שבו loadOwnedProject
 * מחזיר אותם (lib/projects/context.ts).
 */
export function projectSystemPrompt(project: ProjectContext, foundation: readonly PromptBlock[] = FOUNDATION): ComposedPrompt {
  return compose([...foundation, PROJECT_ROLE], JSON.stringify(project));
}
