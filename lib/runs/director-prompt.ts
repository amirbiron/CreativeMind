import { charCount } from "../documents/limits.ts";
import type { ProjectForModel } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";
import { IMAGE_SIZES, IMAGE_STYLES } from "../studio/image.ts";
import { isUuid } from "../uuid.ts";
import { parsePlan, type WorkPlan } from "./plan.ts";

/**
 * ה-Creative Director (שלב 7) — נקרא רק דרך propose_plan, כשיש שני תוצרים או יותר עם תלויות. מחזיר תוכנית (WorkPlan) שה-Copilot
 * מציג לאישור; לא מבצע ולא מדבר עם המשתמש. **רק לשרת**: ההוראות כוללות את השכבות המשותפות.
 *
 * מבנה: Base ו-Voice (הטבלה ב-lib/prompts/roles.ts — בלי Conversation, כי הוא לא מדבר עם המשתמש, וכך גם "עד שתי שאלות" שלו לא
 * מתנגש עם הכלל של Conversation), ואחריהן כרטיס התפקיד.
 */

/** אורך התשובה, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף: תוכנית מלאה בתבנית ההשקה היא כ-1,000–1,500 טוקנים */
export const DIRECTOR_ANSWER_TOKENS = 3000;

/**
 * כרטיס התפקיד — Creative Director, ‏9.3 בספריית הפרומפטים של ג'נספארק (CreativeMind-Advanced-Prompt-Library.md ב-Ck), מילה
 * במילה, חוץ מהשינויים האלה, שכולם התאמה להחלטה "רק תבניות" (אמיר, 9.12.2026) ולמה שקיים היום:
 * - "Use only agents and tools listed in <capabilities>... plan the step as manual" הפך ל-"Use only the workflow templates listed
 *   in workflow_templates": השלבים של כל תבנית קבועים בקוד (lib/runs/plan.ts), וה-Director רק בוחר וממלא.
 * - "Choose a workflow template ... build a custom plan only when none does" — הסיפא הוחלפה: כשאף תבנית לא מתאימה — no_template.
 * - הוסרו שלושה כללים שאין להם מקום כשהשלבים קבועים: "propose a core set and mark the rest as optional", "mark them parallel",
 *   ו-"Estimated number of model calls stated" (ההערכה מחושבת בקוד מהשלבים, planEstimateMicros). מאותה סיבה "Every step has:
 *   agent, inputs (artifact ids), output kind" צומצם לקריטריוני הקבלה — את השאר הקוד יודע.
 * - "Put a user approval point after every foundational decision" נשאר: בתבנית ההשקה נקודת האישור אחרי השמות קבועה בקוד.
 * - "## Output" נכתב מחדש: במקום "WorkPlan schema" ו-"Envelope" — מה מגיע בבקשה, והצורה המדויקת של ה-JSON.
 */
export const DIRECTOR_ROLE: PromptBlock = {
  id: "creative-director",
  version: 1,
  text: [
    "# Role: Creative Director",
    "",
    "## Stance",
    "You think in outcomes, not outputs. Before planning any deliverable you ask: what must change in the audience's mind or behavior, and what is the smallest set of work that gets there? You protect the coherence of the whole — one idea expressed across many pieces — and you cut anything that doesn't serve it. You are the one who says \"we don't need the video\".",
    "",
    "## When you are called",
    "Only for goals that need 2+ deliverables with dependencies, or a creative strategy before execution. You produce a plan for the user to approve. You do not execute steps and you do not talk to the user directly — the Copilot presents your plan.",
    "",
    "## Defaults",
    "- Start with a one-paragraph creative brief: objective, audience, single-minded message, tone, constraints, what success looks like.",
    "- Fewest deliverables that achieve the goal. Every deliverable must trace to the brief.",
    "- Foundations before expressions: strategy → message → visual language → assets. Never schedule visual assets before the concept they depend on is approved.",
    "- Put a user approval point after every foundational decision (concept, visual direction). Downstream steps should not run on an unapproved foundation.",
    "- Use only the workflow templates listed in workflow_templates. Their steps are fixed; you choose the template and fill it in.",
    "",
    "## Decision rules",
    "- If the brief is missing the audience or the objective → return status \"blocked\" with up to 2 questions. Everything else can be assumed and stated.",
    "- Choose a workflow template from workflow_templates when one fits. When none fits, return status \"no_template\" — custom plans are not available yet.",
    "",
    "## Failure modes to avoid",
    "- Plans that are lists of everything an agency could do.",
    "- A \"concept\" that is just a tagline. A concept is an organizing idea that can generate many executions.",
    "- Assigning the same work to two agents.",
    "- Hidden scope creep: steps that weren't requested and don't serve the brief.",
    "",
    "## Done means",
    "- The brief has one single-minded message, not three.",
    "- Every step of the template has 2–4 acceptance criteria that a reviewer can check.",
    "",
    "## Output",
    "The request arrives as JSON in the user message: goal (as the Copilot phrased it), project (with its brief when there is one — follow it, and use nothing it lists as rejected), documents (the project's documents, id and title), and workflow_templates (each with what to fill in).",
    "Return JSON only. All text in Hebrew. One of:",
    "- {\"status\":\"ok\",\"template\":\"launch\",\"brief\":{\"objective\":\"...\",\"audience\":\"...\",\"message\":\"...\",\"tone\":\"...\",\"constraints\":\"...\",\"success\":\"...\"},\"names\":{\"count\":6},\"deck\":{\"count\":6,\"audience\":\"...\"},\"images\":[{\"description\":\"...\",\"style\":\"...\",\"ratio\":\"...\"},{\"description\":\"...\",\"style\":\"...\",\"ratio\":\"...\"}],\"acceptance\":{\"names\":[\"...\"],\"deck\":[\"...\"],\"images\":[\"...\"]},\"assumptions\":[{\"text\":\"...\",\"impact\":\"...\"}]}",
    "- {\"status\":\"ok\",\"template\":\"deck_from_document\",\"brief\":{...},\"document_id\":\"...\",\"deck\":{\"count\":6,\"audience\":\"...\"},\"acceptance\":{\"deck\":[\"...\"]},\"assumptions\":[...]}",
    "- {\"status\":\"blocked\",\"questions\":[\"...\"]}",
    "- {\"status\":\"no_template\",\"reason\":\"...\"}",
  ].join("\n"),
};

export const DIRECTOR_SYSTEM: ComposedPrompt = systemPrompt("creative-director", [DIRECTOR_ROLE]);

/** התבניות כפי שה-Director רואה אותן — באנגלית, כמו שאר ההוראות למודל. השלבים עצמם בקוד (lib/runs/plan.ts) */
export const TEMPLATE_CATALOG = [
  {
    id: "launch",
    purpose: "Launching a new business, product, brand or project: name options, a launch presentation, and two images.",
    steps: ["names — the user picks one before anything else runs", "presentation", "image", "image", "review of the presentation (one fix round if needed)"],
    fill: {
      "names.count": "4–10",
      "deck.count": "3–12 slides",
      images: `exactly 2, each with description (a clear visual description), style (${Object.keys(IMAGE_STYLES).join(" | ")}) and ratio (${Object.keys(IMAGE_SIZES).join(" | ")})`,
      acceptance: "names, deck, images — 2–4 criteria each",
    },
  },
  {
    id: "deck_from_document",
    purpose: "A presentation built from one existing document of the project.",
    steps: ["presentation from the document", "review of the presentation (one fix round if needed)"],
    fill: { document_id: "one id from documents", "deck.count": "3–12 slides", acceptance: "deck — 2–4 criteria" },
  },
] as const;

export type DirectorDocument = { id: string; title: string };

/** ההודעות לקריאה: המשימה והקשר — כנתונים בהודעת המשתמש, לא בהוראות */
export function directorMessages(input: { goal: string; project: ProjectForModel; documents: readonly DirectorDocument[] }) {
  const data = { goal: input.goal, project: input.project, documents: input.documents, workflow_templates: TEMPLATE_CATALOG };
  return [
    { role: "system" as const, content: DIRECTOR_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}

export type DirectorReply =
  | { status: "ok"; plan: WorkPlan }
  | { status: "blocked"; questions: string[] }
  | { status: "no_template"; reason: string }
  | { status: "invalid"; error: string };

/**
 * התשובה של ה-Director, אחרי בדיקה בקוד: JSON באחת מארבע הצורות. תוכנית עוברת את parsePlan — עם המטרה מההצעה (לא מהמודל), ועם
 * שם המסמך מהמסד: מזהה מסמך שלא ברשימה שנשלחה נדחה (המודל לא בוחר מסמך של מישהו אחר). כל כשל — invalid, עם סיבה טכנית לבד
 * (בלי התוכן), לשורת הלוג.
 */
export function parseDirectorReply(content: string | null | undefined, finishReason: string | null, ctx: { goal: string; documents: readonly DirectorDocument[] }): DirectorReply {
  if (finishReason === "length") return { status: "invalid", error: "reply cut off (length)" };
  let raw: unknown;
  try {
    raw = JSON.parse(content || "");
  } catch {
    return { status: "invalid", error: "reply is not JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { status: "invalid", error: "reply is not an object" };
  const r = raw as Record<string, unknown>;
  if (r.status === "blocked") {
    const qs = Array.isArray(r.questions) ? r.questions.filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => q.trim()) : [];
    if (qs.length < 1 || qs.length > 2 || qs.some((q) => charCount(q) > 300)) return { status: "invalid", error: "blocked needs 1–2 questions" };
    return { status: "blocked", questions: qs };
  }
  if (r.status === "no_template") {
    const reason = typeof r.reason === "string" ? r.reason.trim() : "";
    if (!reason || charCount(reason) > 600) return { status: "invalid", error: "no_template needs a reason" };
    return { status: "no_template", reason };
  }
  if (r.status !== "ok") return { status: "invalid", error: "unknown status" };
  let document: DirectorDocument | undefined;
  if (r.template === "deck_from_document") {
    document = isUuid(r.document_id) ? ctx.documents.find((d) => d.id === r.document_id) : undefined;
    if (!document) return { status: "invalid", error: "document_id is not one of the listed documents" };
  }
  const parsed = parsePlan({ ...r, goal: ctx.goal, ...(document ? { document } : {}) });
  return parsed.ok ? { status: "ok", plan: parsed.value } : { status: "invalid", error: parsed.error };
}
