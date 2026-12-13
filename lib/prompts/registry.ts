import { ASSISTANT_ROLE_BLOCKS } from "../ai/assistants.ts";
import { DOCUMENT_BLOCKS } from "../documents/ai-actions.ts";
import { IMAGE_ENGINEER_ROLE } from "../studio/image-prompt.ts";
import { PRESENTATION_ROLE } from "../studio/presentation-prompt.ts";
import { STORYBOARD_ROLE } from "../studio/storyboard-prompt.ts";
import { ART_DIRECTOR_ROLE } from "../studio/design/art-director-prompt.ts";
import { SLIDE_DESIGNER_ROLE } from "../studio/design/slide-designer-prompt.ts";
import type { PromptBlock } from "./compose.ts";
import { HEBREW_LAYERS } from "./experiments/hebrew-instructions.ts";
import { PLAYBOOK_BLOCKS } from "./playbooks.ts";
import { TOOL_BLOCKS } from "../ai/tools/definitions.ts";
import { DIRECTOR_ROLE } from "../runs/director-prompt.ts";
import { QUALITY_REVIEWER_ROLE } from "../runs/reviewer-prompt.ts";
import { FLOW_WRITER_ROLE } from "../runs/writer-prompt.ts";
import { INSPIRATION_BLOCKS } from "../inspiration/prompt.ts";
import { LAYER_ORDER, LAYERS } from "./roles.ts";

/**
 * כל בלוקי הפרומפט שבקוד, בשביל נעילת הגרסאות (lib/prompts/versions.lock.json, ‏tests/prompts/blocks.test.ts): שלוש
 * השכבות המשותפות, כרטיסי התפקיד של כל נתיב, הוראות העורך, ובלוקי הניסוי. בלוק חדש — מוסיפים אותו כאן, ואת ה-hash שלו
 * לקובץ הנעילה (npm run prompts:lock). רק הבדיקות וה-runner מייבאים את הקובץ הזה.
 */
export const PROMPT_BLOCKS: readonly PromptBlock[] = [
  ...LAYER_ORDER.map((name) => LAYERS[name]),
  ...ASSISTANT_ROLE_BLOCKS,
  PRESENTATION_ROLE,
  ART_DIRECTOR_ROLE,
  SLIDE_DESIGNER_ROLE,
  STORYBOARD_ROLE,
  IMAGE_ENGINEER_ROLE,
  ...DOCUMENT_BLOCKS,
  ...PLAYBOOK_BLOCKS,
  ...TOOL_BLOCKS,
  DIRECTOR_ROLE,
  FLOW_WRITER_ROLE,
  QUALITY_REVIEWER_ROLE,
  ...INSPIRATION_BLOCKS,
  ...LAYER_ORDER.map((name) => HEBREW_LAYERS[name]),
];
