import type { PromptBlock } from "../prompts/compose.ts";
import { HEBREW_FOUNDATION } from "../prompts/experiments/hebrew-instructions.ts";
import type { Suite } from "./fixtures.ts";

/**
 * וריאנטים של ניסוי: ריצה של ערכת הבדיקות עם הוראות שונות מאלה של הפרודקשן, כדי להשוות. וריאנט מחליף רק את מה שהוא
 * מגדיר, ורק בערכות שלו — ה-runner מריץ איתו רק את הערכות האלה (npm run eval -- --variant <שם>).
 *
 * hebrew-instructions: הבדיקה שהמפרט V2 מציב — הוראות באנגלית מול הוראות בעברית. הבסיס (Core ומדריך העברית) מוחלף
 * בתרגום לעברית (lib/prompts/experiments/hebrew-instructions.ts), וכל השאר זהה. לפי החלטת אמיר מ-9.12.2026: רק על
 * העוזרים.
 */
export type Variant = { describe: string; suites: readonly Suite[]; foundation: readonly PromptBlock[] };

export const VARIANTS = {
  "hebrew-instructions": {
    describe: "הבסיס (Core ומדריך העברית) בתרגום לעברית במקום באנגלית; כל השאר זהה",
    suites: ["copilot"],
    foundation: HEBREW_FOUNDATION,
  },
} as const satisfies Record<string, Variant>;

export type VariantName = keyof typeof VARIANTS;

export function isVariantName(value: unknown): value is VariantName {
  return typeof value === "string" && Object.hasOwn(VARIANTS, value);
}
