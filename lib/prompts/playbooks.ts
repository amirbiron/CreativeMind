import type { PromptBlock } from "./compose.ts";

/**
 * ה-Playbooks של ה-Copilot (המפרט V2, "Playbooks"): מומחיות שנטענת לתוך הקריאה של ה-Copilot, ולא לסוכן נפרד. ה-Copilot
 * מקבל קטלוג קצר — שם ושורה לכל Playbook, בתיאור של הכלי use_playbook (lib/ai/tools/definitions.ts) — וכשהוא קורא לכלי,
 * השרת מחזיר את הטקסט כתוצאת הכלי, והמודל ממשיך באותו תור.
 *
 * **החלטה של אמיר (9.12.2026):** בשלב 6 רק naming — ה-Playbook היחיד שכתוב במלואו בספריית הפרומפטים (9.4, ‏"דוגמה
 * ל-Playbook מלא — naming", CreativeMind-Advanced-Prompt-Library.md ב-Ck). הטקסט מילה במילה. שאר ה-Playbooks שהמפרט מונה
 * הם עבודת תוכן שעוד לא נכתבה, וכפתורי עמוד הבית נשארים עם המשפט הקצר שלהם עד שייכתבו.
 */

export type Playbook = { block: PromptBlock; summary: string };

export const PLAYBOOKS = {
  naming: {
    block: {
      id: "playbook-naming",
      version: 1,
      text: [
        "## Playbook: Naming",
        "Methods — pick 2–3 that fit, don't use all:",
        "- Descriptive (says what it is) — safe, clear, hard to own.",
        "- Evocative (suggests a feeling or image) — memorable, needs a story.",
        "- Invented / compound — ownable, needs marketing to gain meaning.",
        "- Place / heritage — local warmth, limits expansion.",
        "- Metaphor from another domain — distinctive; check it doesn't confuse.",
        "For each name give: the name, the method, one line on why it fits, and one risk (pronunciation, meaning in Arabic/English, existing brand, too generic).",
        "Check: Can it be said on the phone and spelled correctly? Does it work in Hebrew and Latin letters? Is it under 3 syllables or does it have a reason not to be?",
        "Never claim a name is available or unregistered. Say: \"כדאי לבדוק זמינות ורישום\".",
      ].join("\n"),
    },
    // השורה בקטלוג — באנגלית, כמו שאר ההוראות למודל
    summary: "methods and checks for naming a business, product, brand or project",
  },
} as const satisfies Record<string, Playbook>;

export type PlaybookName = keyof typeof PLAYBOOKS;
export const PLAYBOOK_NAMES = Object.keys(PLAYBOOKS) as PlaybookName[];

export const PLAYBOOK_BLOCKS: readonly PromptBlock[] = Object.values(PLAYBOOKS).map((p) => p.block);
