import { ASSISTANT_ROLE_BLOCKS } from "../ai/assistants.ts";
import { DOCUMENT_BLOCKS } from "../documents/ai-actions.ts";
import { PRESENTATION_ROLE } from "../studio/presentation-prompt.ts";
import { STORYBOARD_ROLE } from "../studio/storyboard-prompt.ts";
import type { PromptBlock } from "./compose.ts";
import { HEBREW_FOUNDATION } from "./experiments/hebrew-instructions.ts";
import { FOUNDATION } from "./foundation.ts";

/**
 * כל בלוקי הפרומפט שבקוד, בשביל נעילת הגרסאות (lib/prompts/versions.lock.json, ‏tests/prompts/blocks.test.ts): הבסיס,
 * כרטיסי התפקיד של כל נתיב, הוראות העורך, ובלוקי הניסוי. בלוק חדש — מוסיפים אותו כאן, ואת ה-hash שלו לקובץ הנעילה
 * (npm run prompts:lock). רק הבדיקות וה-runner מייבאים את הקובץ הזה.
 */
export const PROMPT_BLOCKS: readonly PromptBlock[] = [
  ...FOUNDATION,
  ...ASSISTANT_ROLE_BLOCKS,
  PRESENTATION_ROLE,
  STORYBOARD_ROLE,
  ...DOCUMENT_BLOCKS,
  ...HEBREW_FOUNDATION,
];
