import type { ProjectContext } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { LAYERS, systemPrompt, type LayerSet } from "../prompts/roles.ts";

/**
 * הוראות המערכת של שני העוזרים — עמוד הבית ועמוד הפרויקט. מקום אחד לנתיבים (app/api/conversations/[id],
 * ‏app/api/workspace/[id]) ולמי שבודק אותם: ה-runner של ערכת הבדיקות (scripts/eval-run.ts) בונה את הבקשה מכאן,
 * והבדיקה tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים באמת שולחים את מה שנבנה כאן.
 *
 * מבנה (שלב 3 במפרט V2): שני העוזרים הם ה-Copilot, ולכן מקבלים את שלוש השכבות המשותפות — Base, ‏Voice ו-Conversation
 * (הטבלה וההרכבה ב-lib/prompts/roles.ts) — ואחריהן כרטיס התפקיד. כרטיסי התפקיד כאן הם עדיין ההוראות הקצרות שהיו
 * בנתיבים — גרסה 1 של כל בלוק היא הטקסט כמו שהיה, בלי שינוי — כדי ששלב 3 ימדוד את ההשפעה של השכבות בלבד. ‏Copilot v2
 * יחליף אותם בשלב 4.
 * בעוזר של הפרויקט, הפרויקט עדיין נכנס להוראות (אחרי כל הבלוקים, כך שהקידומת הקבועה נשמרת למטמון); המעבר להקשר
 * כנתונים, לפי המפרט, שייך לשלב 4.
 *
 * layers: סט השכבות. ברירת המחדל היא השכבות של הפרודקשן; ה-runner מעביר סט אחר רק בניסוי
 * --variant hebrew-instructions (lib/evals/variants.ts). אילו שכבות נכנסות נקבע תמיד בטבלה, לא כאן.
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

export function homeSystemPrompt(task: HomeTask, layers: LayerSet = LAYERS): ComposedPrompt {
  return systemPrompt("copilot", HOME_ROLES[task], "", layers);
}

/**
 * העוזר של הפרויקט: השכבות, כרטיס התפקיד, ואחריו הפרויקט כ-JSON — מזהה, כותרת ותיאור, בסדר שבו loadOwnedProject
 * מחזיר אותם (lib/projects/context.ts).
 */
export function projectSystemPrompt(project: ProjectContext, layers: LayerSet = LAYERS): ComposedPrompt {
  return systemPrompt("copilot", PROJECT_ROLE, JSON.stringify(project), layers);
}
