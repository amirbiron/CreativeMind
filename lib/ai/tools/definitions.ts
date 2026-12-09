import { blockKey, type PromptBlock } from "../../prompts/compose.ts";
import { PLAYBOOKS, PLAYBOOK_NAMES } from "../../prompts/playbooks.ts";
import { IMAGE_SIZES, IMAGE_STYLES } from "../../studio/image.ts";
import { STORY_GENRES } from "../../studio/storyboard.ts";
import { STUDIOS, type ModelProposalTool } from "./catalog.ts";

/**
 * הכלים כפי שהמודל רואה אותם — רישום מרכזי אחד (Project-Vision: "יכולות וכלים הרשומים באופן מרכזי"; Prompt-Engineering-
 * Master-Specification סעיף 7: "רשימת כלים מאושרת בשרת"). רק לשרת: התיאורים הם חלק מהפרומפט.
 *
 * התיאורים באנגלית, כמו שאר ההוראות למודל, וכל אחד הוא בלוק עם גרסה (lib/prompts/compose.ts): שינוי בניסוח דורש גרסה
 * חדשה, וכל ריצה של ערכת הבדיקות שומרת אילו גרסאות נשלחו. הסכמות הן חלק מהקוד: הן קובעות צורה, והשרת בודק את הפרמטרים
 * בעצמו (catalog.ts, ‏PARSE) — לא נשען על ציות של המודל.
 *
 * strict: true — המודל מחויב לסכמה (Structured Outputs). לכן כל השדות ב-required, ושדה שלא תמיד רלוונטי הוא nullable
 * (type עם "null"). הפורמט: FunctionTool ב-node_modules/openai/resources/responses/responses.d.ts (openai 4.104.0).
 */

export type ToolScope = "home" | "project";
/** הכלים שהמודל רואה. run_workflow לא כאן: השרת יוצר אותו אחרי ש-propose_plan אושר (lib/ai/tools/catalog.ts) */
export type CopilotToolName = "use_playbook" | ModelProposalTool;

const nullableString = { type: ["string", "null"] } as const;
const nullableEnum = (values: readonly string[]) => ({ type: ["string", "null"], enum: [...values, null] });

type ToolDef = { block: PromptBlock; parameters: Record<string, unknown>; scopes: readonly ToolScope[] };

export const TOOL_DEFS: Readonly<Record<CopilotToolName, ToolDef>> = {
  use_playbook: {
    block: {
      id: "tool-use-playbook", version: 1,
      text: "Load a playbook — a short method guide — before answering, when the task matches it. The playbook comes back as the tool result; then continue and answer in this same turn. Available playbooks:\n"
        + PLAYBOOK_NAMES.map((name) => `- ${name}: ${PLAYBOOKS[name].summary}`).join("\n"),
    },
    parameters: { type: "object", properties: { name: { type: "string", enum: [...PLAYBOOK_NAMES] } }, required: ["name"], additionalProperties: false },
    scopes: ["home", "project"],
  },
  open_studio: {
    block: {
      id: "tool-open-studio", version: 1,
      text: "Propose opening a studio with its form filled in from this conversation. The user sees a card and approves with one click; the studio then opens with the fields filled, and the user starts the generation there. Use it when the studio's interface is better for the next step (arranging slides, editing scenes, comparing images). Put the main input in `text`: the presentation topic, the story idea, or the image description. Use null for fields that don't apply to the chosen studio.",
    },
    parameters: {
      type: "object",
      properties: {
        studio: { type: "string", enum: [...STUDIOS] },
        text: { type: "string" },
        count: { type: ["integer", "null"], description: "Number of slides or scenes, 3–12." },
        audience: { ...nullableString, description: "Presentations only." },
        genre: { ...nullableEnum(STORY_GENRES), description: "Storyboards only." },
        style: { ...nullableEnum(Object.keys(IMAGE_STYLES)), description: "Images only." },
        ratio: { ...nullableEnum(Object.keys(IMAGE_SIZES)), description: "Images only." },
      },
      required: ["studio", "text", "count", "audience", "genre", "style", "ratio"],
      additionalProperties: false,
    },
    scopes: ["home", "project"],
  },
  save_document: {
    block: {
      id: "tool-save-document", version: 1,
      text: "Propose saving content as a new document in the user's documents — in the current project when the conversation belongs to one. The user sees a card with the title and the beginning of the content, and approves with one click. Put the complete document in `content`, in Markdown, exactly as it should be saved: not a summary of it, and without chat phrases addressed to the user.",
    },
    parameters: {
      type: "object",
      properties: { title: { type: "string" }, content: { type: "string" } },
      required: ["title", "content"],
      additionalProperties: false,
    },
    scopes: ["home", "project"],
  },
  update_brief: {
    block: {
      id: "tool-update-brief", version: 1,
      text: "Propose updating the project brief. The user sees a card with the new values and approves with one click. Set a field only when the user decided on a new value in this conversation, and leave the others null. A value replaces the field's current value entirely.",
    },
    parameters: {
      type: "object",
      properties: {
        goal: nullableString, audience: nullableString, key_message: nullableString,
        tone: nullableString, constraints: nullableString, rejected: nullableString,
      },
      required: ["goal", "audience", "key_message", "tone", "constraints", "rejected"],
      additionalProperties: false,
    },
    scopes: ["project"],
  },
  generate_image: {
    block: {
      id: "tool-generate-image", version: 1,
      text: "Propose generating one image in the image studio. It uses one of the user's daily images, so the user approves it explicitly after seeing the description, style and ratio. Write the description as a clear visual description in the user's language; the studio builds the final prompt for the image model.",
    },
    parameters: {
      type: "object",
      properties: {
        description: { type: "string" },
        style: { type: "string", enum: Object.keys(IMAGE_STYLES) },
        ratio: { type: "string", enum: Object.keys(IMAGE_SIZES) },
      },
      required: ["description", "style", "ratio"],
      additionalProperties: false,
    },
    scopes: ["home", "project"],
  },
  // שלב 7: תוכנית רב-שלבית מה-Creative Director. רק בשיחה של פרויקט (החלטה של אמיר, 9.12.2026): הבריף בא מהפרויקט, התוצרים
  // נשמרים אליו, והתבנית "מצגת ממסמך" בוחרת ממסמכי הפרויקט
  propose_plan: {
    block: {
      id: "tool-propose-plan", version: 1,
      text: "Propose a multi-step plan for a goal that needs two or more deliverables with dependencies — for example a launch (name options, a presentation and images), or a presentation built from one of the project's documents. The user approves with one click; then the Creative Director builds the plan from the project brief, and the user sees it with its estimated cost before anything runs. Put the goal in `goal`, in the user's words, with every detail they gave. For a single deliverable use open_studio or generate_image instead.",
    },
    parameters: {
      type: "object",
      properties: { goal: { type: "string" } },
      required: ["goal"],
      additionalProperties: false,
    },
    scopes: ["project"],
  },
};

export const TOOL_NAMES = Object.keys(TOOL_DEFS) as CopilotToolName[];

/** הבלוקים של התיאורים — בשביל רשימת הגרסאות (lib/prompts/registry.ts) */
export const TOOL_BLOCKS: readonly PromptBlock[] = TOOL_NAMES.map((name) => TOOL_DEFS[name].block);

/** הכלים שזמינים בהקשר: בעמוד הבית — בלי update_brief (אין פרויקט); בעוזר של הפרויקט — כולם */
export function toolsFor(scope: ToolScope): CopilotToolName[] {
  return TOOL_NAMES.filter((name) => TOOL_DEFS[name].scopes.includes(scope));
}

/** הכלים בצורה של Responses API */
export function copilotTools(scope: ToolScope) {
  return toolsFor(scope).map((name) => ({
    type: "function" as const,
    name,
    description: TOOL_DEFS[name].block.text,
    parameters: TOOL_DEFS[name].parameters,
    strict: true,
  }));
}

/** הגרסאות של התיאורים שנשלחו בהקשר — לתמונת המצב של הריצה */
export function toolVersions(scope: ToolScope): string[] {
  return toolsFor(scope).map((name) => blockKey(TOOL_DEFS[name].block));
}
