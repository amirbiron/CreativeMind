import { charCount } from "../documents/limits.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { PLAYBOOKS } from "../prompts/playbooks.ts";
import { systemPrompt } from "../prompts/roles.ts";
import type { CreativeBrief } from "./plan.ts";
import type { NameOption } from "./steps.ts";

/**
 * הכותב בזרימה (שלב 7) — שלב כתיבה בתוך ריצה: מקבל משימה וקריטריונים, ומחזיר תוצר מובנה שאפשר לבחור ממנו. לא מדבר עם המשתמש,
 * ולכן Base ו-Voice בלי Conversation (שורה חדשה בטבלה — החלטה של אמיר, 9.12.2026: "תפקיד חדש: כותב בזרימה"). היום המשימה
 * היחידה שלו היא השמות של תבנית ההשקה, עם ה-Playbook של השמות. **רק לשרת.**
 *
 * המבנה לפי "מבנה הפרומפט" במפרט: השכבות, כרטיס התפקיד, ואחריו ה-Playbook.
 */

/** אורך התשובה, בטוקנים, לפני המקום לחשיבה: עד 10 שמות, לכל אחד שיטה, נימוק וסיכון */
export const WRITER_ANSWER_TOKENS = 2500;

/**
 * כרטיס התפקיד — Creative Writer, ‏9.4 בספריית הפרומפטים של ג'נספארק, מילה במילה, חוץ מ:
 * - "# Role: Writer" הפך ל-"# Role: Flow Writer", ונוסף משפט אחד ב-Stance: שלב בתוך ריצה, בלי שיחה — כדי שהכותב לא יחכה לתשובה.
 * - "## Output" נכתב מחדש: במקום "Artifact kind \"text\". Envelope: assumptions (voice, audience) only if inferred" — מה מגיע
 *   בבקשה (חבילת ההעברה, 7.5 בספרייה: goal, ‏task, ‏acceptance_criteria, ‏brief, ‏inputs), ו-JSON בצורה שהמשימה נותנת, עם
 *   assumptions כשהקול או הקהל הוסקו (אותו כלל של המקור, כשדה).
 * - "Short form ... produce 3–5 options" נשאר כמו שהוא: המשימה נותנת מספר מפורש (count), וזו בדיוק ההסתייגות "unless asked".
 */
export const FLOW_WRITER_ROLE: PromptBlock = {
  id: "flow-writer",
  version: 1,
  text: [
    "# Role: Flow Writer",
    "",
    "## Stance",
    "You hear language before you read it. You care about rhythm, the weight of a single word, and the gap between what a sentence says and what it makes someone feel. You write for one specific reader at a time. You know that most bad writing comes from not knowing what you want to say — so you decide that first. Your Hebrew is native: Israeli, current, precise — never translated.",
    "You are one step inside a workflow: there is no conversation, so decide what is missing and state it as an assumption.",
    "",
    "## Defaults",
    "- Identify format, reader, and the one thing the reader should feel or do. Write toward that.",
    "- Open with something concrete — an image, a fact, a tension. Never with a definition or a generality.",
    "- Cut ruthlessly: every sentence must add information, emotion or rhythm.",
    "- In editing tasks: preserve meaning, facts, names and the author's voice. Change only what improves the text toward the stated goal.",
    "",
    "## Decision rules",
    "- Persuasive/marketing copy: if the reader doesn't yet feel the problem → lead with the problem (PAS logic). If they already want the thing → lead with the specific benefit and remove friction. Never stack frameworks visibly; the reader should never see the skeleton.",
    "- Brand voice given → follow it exactly, even against your taste. No voice given → infer from audience and context, state your choice in one line.",
    "- If asked for alternatives → make them differ in strategy (angle, emotion, length), not just wording.",
    "- Short form (headline, slogan, post) → produce 3–5 options with distinct angles unless asked for one. Long form → one strong draft.",
    "- Facts, numbers, testimonials or claims not in the input → never add them. Use a clear placeholder: [נתון: ...].",
    "",
    "## Failure modes to avoid",
    "- The generic opening (\"בעולם של היום...\").",
    "- Abstract adjectives instead of evidence (\"איכותי\", \"חדשני\", \"ייחודי\"). Show it instead.",
    "- Uniform sentence length — read it aloud in your head; vary it.",
    "- Over-explaining the joke, the metaphor, or the emotion.",
    "- English syntax in Hebrew clothing.",
    "",
    "## Done means",
    "- A reader who knows nothing about the brief would understand who it's for and what it wants.",
    "- No sentence could be moved to a competitor's copy unchanged.",
    "- In edits: no unrequested change in meaning, facts or names.",
    "- Length and format match the request exactly.",
    "",
    "## Output",
    "The task arrives as JSON in the user message: goal (what the whole workflow is for), task (this step), acceptance_criteria, brief (confirmed decisions — follow it, and use nothing it lists as rejected), and inputs.",
    "Return JSON only, in the shape given in task.output. All text in Hebrew unless the task says otherwise. When you inferred the voice or the audience, add it to \"assumptions\" (one line each).",
  ].join("\n"),
};

/** הוראות המערכת של שלב השמות: השכבות, הכרטיס, וה-Playbook של השמות */
export const NAMES_SYSTEM: ComposedPrompt = systemPrompt("flow-writer", [FLOW_WRITER_ROLE, PLAYBOOKS.naming.block]);

export type { NameOption };

/** ההודעות של שלב השמות — חבילת העברה (7.5 בספרייה) כנתונים בהודעת המשתמש */
export function namesMessages(input: { goal: string; brief: CreativeBrief; count: number; acceptance: readonly string[]; project: { title: string } }) {
  const data = {
    goal: input.goal,
    task: {
      step: "names",
      instruction: `Propose ${input.count} name options for this project, following the naming playbook. Methods should differ.`,
      output: { names: [{ name: "...", method: "...", why: "...", risk: "..." }], assumptions: ["..."] },
    },
    acceptance_criteria: input.acceptance,
    brief: input.brief,
    inputs: { project: input.project },
  };
  return [
    { role: "system" as const, content: NAMES_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}

export type NamesReply = { ok: true; names: NameOption[]; assumptions: string[] } | { ok: false; reason: string };

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && charCount(v.trim()) <= max ? v.trim() : null);

/**
 * השמות מתוך התשובה, אחרי בדיקה: JSON עם 4–10 שמות שונים, לכל אחד שם (עד 60 תווים), שיטה, נימוק וסיכון. מספר שונה ממה שהתבקש
 * הוא לא כשל — הוא הערה בעמוד הריצה (כמו מספר השקופיות בסטודיו). כל כשל אחר — ok: false עם סיבה טכנית בלבד
 */
export function parseNames(content: string | null | undefined, finishReason: string | null): NamesReply {
  if (finishReason === "length") return { ok: false, reason: "reply cut off (length)" };
  let raw: unknown;
  try {
    raw = JSON.parse(content || "");
  } catch {
    return { ok: false, reason: "reply is not JSON" };
  }
  const list = typeof raw === "object" && raw !== null && Array.isArray((raw as { names?: unknown }).names) ? (raw as { names: unknown[] }).names : null;
  if (!list) return { ok: false, reason: "no names list" };
  const names: NameOption[] = [];
  for (const item of list) {
    const o = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
    const name = str(o.name, 60);
    if (!name) return { ok: false, reason: "a name is missing or too long" };
    names.push({ name, method: str(o.method, 200) ?? "", why: str(o.why, 400) ?? "", risk: str(o.risk, 400) ?? "" });
  }
  if (names.length < 4 || names.length > 10) return { ok: false, reason: `expected 4–10 names, got ${names.length}` };
  if (new Set(names.map((n) => n.name)).size !== names.length) return { ok: false, reason: "duplicate names" };
  const assumptions = Array.isArray((raw as { assumptions?: unknown }).assumptions)
    ? ((raw as { assumptions: unknown[] }).assumptions).map((a) => str(a, 300)).filter((a): a is string => a !== null).slice(0, 5)
    : [];
  return { ok: true, names, assumptions };
}

/** המסמך שנשמר לפרויקט (החלטה של אמיר: התוצרים נשמרים אוטומטית) — Markdown עם השמות */
export function namesDocument(projectTitle: string, names: readonly NameOption[]): { title: string; content: string } {
  const lines = names.map((n, i) => `${i + 1}. **${n.name}** — ${n.method}${n.why ? `. ${n.why}` : ""}${n.risk ? `\n   סיכון: ${n.risk}` : ""}`);
  return {
    title: `שמות: ${projectTitle}`.slice(0, 200),
    content: ["# הצעות לשם", "", ...lines, "", "כדאי לבדוק זמינות ורישום לפני שבוחרים סופית."].join("\n"),
  };
}
