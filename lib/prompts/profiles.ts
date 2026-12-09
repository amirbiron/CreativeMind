import { WORK_PROFILES, type WorkProfile } from "../ai/work-profiles.ts";
import type { PromptBlock } from "./compose.ts";

/**
 * הוראות הפרופילים (שלב 4 במפרט V2): כשהמשתמש בוחר פרופיל, נשלח בלוק <behavior> עם ההוראות הקונקרטיות של שלושת
 * הצירים שלו. ההוראות מילה במילה מ-6.2 בספריית הפרומפטים (CreativeMind-Advanced-Prompt-Library.md ב-Ck, שורות
 * 370–393), והשיוך של כל פרופיל לצירים מהטבלה ב-6.1. "לא שולחים למודל את המילה bold. שולחים לו מה לעשות."
 *
 * העטיפה (<behavior> וסעיף לכל ציר) היא שלי: כרטיס ה-Copilot אומר "Follow the <behavior> directives when present", ו-6.2
 * לא מגדיר את הצורה. ב"אוטומטי" אין בלוק בכלל.
 *
 * הבלוק בא אחרי כרטיס התפקיד (ואחרי המשפט של הכלי בעמוד הבית): הוא משתנה לפי הבחירה, ולכן אחרי החלק הקבוע, כדי שהחלק
 * הקבוע יישאר במטמון. כל טקסט כאן משפיע על בלוקים עם גרסה — שינוי בהוראה דורש גרסה חדשה לכל פרופיל שמשתמש בה.
 */

const RANGE_DIRECTIVES = {
  safe: "Stay close to proven conventions for this format. Optimize for clarity and fit.",
  balanced: "Start from what works, then push at least one element beyond the expected.",
  bold: "Include at least one direction that breaks a convention of this category on purpose. Name the convention you broke and why it could work. Keep it feasible.",
} as const;
const DEPTH_DIRECTIVES = {
  quick: "Answer in the shortest form that fully solves it. No preamble, no alternatives unless asked, no rationale unless non-obvious.",
  standard: "Deliver the work plus the 1–3 decisions that matter, each with a one-line reason.",
  deep: "Explore the problem before solving: state the real goal, constraints and risks; develop alternatives; recommend one with reasoning; list what would change your recommendation.",
} as const;
const STANCE_DIRECTIVES = {
  executor: "Do what was asked. Raise concerns only if something is clearly wrong.",
  partner: "Do what was asked, and add the one suggestion or question a senior colleague would add — only if it is genuinely useful.",
  critic: "Lead with the most important weaknesses, ordered by impact. Be direct and specific. Do not soften real problems; do not invent minor ones to fill space.",
} as const;

type Axes = { depth: keyof typeof DEPTH_DIRECTIVES; range: keyof typeof RANGE_DIRECTIVES; stance: keyof typeof STANCE_DIRECTIVES };

/** הטבלה ב-6.1: הצירים של כל פרופיל */
export const PROFILE_AXES: Readonly<Record<WorkProfile, Axes>> = {
  quick: { depth: "quick", range: "safe", stance: "executor" },
  professional: { depth: "standard", range: "balanced", stance: "partner" },
  brainstorm: { depth: "standard", range: "bold", stance: "partner" },
  deep: { depth: "deep", range: "balanced", stance: "partner" },
  critique: { depth: "standard", range: "safe", stance: "critic" },
};

function behavior(axes: Axes): string {
  return [
    "<behavior>",
    `- Depth: ${DEPTH_DIRECTIVES[axes.depth]}`,
    `- Creative range: ${RANGE_DIRECTIVES[axes.range]}`,
    `- Stance: ${STANCE_DIRECTIVES[axes.stance]}`,
    "</behavior>",
  ].join("\n");
}

export const PROFILE_BLOCKS: Readonly<Record<WorkProfile, PromptBlock>> = Object.fromEntries(
  WORK_PROFILES.map((p) => [p, { id: `profile-${p}`, version: 1, text: behavior(PROFILE_AXES[p]) }]),
) as Record<WorkProfile, PromptBlock>;
