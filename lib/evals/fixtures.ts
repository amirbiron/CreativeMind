import { parse as parseYaml } from "yaml";
import { MAX_CHAT_PROMPT_CHARS } from "../ai/chat-config.ts";
import type { HomeTask } from "../ai/assistants.ts";
import type { AddressForm } from "../ai/context.ts";
import { WORK_PROFILES, type WorkProfile } from "../ai/work-profiles.ts";
import { BRIEF_FIELDS, EMPTY_BRIEF, MAX_BRIEF_FIELD_CHARS, type ProjectBrief } from "../projects/brief.ts";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "../documents/limits.ts";
import { isDocumentAction, type DocumentAction } from "../documents/ai-actions.ts";
import { IMAGE_SIZES, IMAGE_STYLES, type ImageRatio, type ImageStyle } from "../studio/image.ts";
import { CHECKS, type CheckName } from "./checks.ts";

/**
 * מקרי הבדיקה של שכבת ה-AI: קובצי YAML ב-evals/fixtures, אחד לכל מקרה, לפי הסכמה שבסעיף 11.3 בספריית הפרומפטים של
 * ג'נספארק (id, ‏suite, ‏input, ‏checks.deterministic, ‏checks.pairwise, ‏tags), ועוד שדה note: מה המקרה בודק, ולמה —
 * בשביל מי שקורא את הדוח או משווה תשובות.
 *
 * הטעינה קפדנית בכוונה. שם בדיקה לא מוכר, פרמטר בצורה שגויה, שדה שלא בסכמה, או קלט שהנתיב עצמו היה דוחה — כולם
 * נכשלים בטעינה עם הודעה, ולא מדולגים. בדיקה שמדולגת בשקט בגלל שגיאת הקלדה היא ירוק שקרי. ‏yaml 2.9.1 זורק על מפתח
 * כפול (uniqueKeys: true כברירת מחדל) ועובד ב-YAML 1.2, שבו "no" נשאר מחרוזת (dist/doc/Document.js).
 */

export const SUITES = ["copilot", "presentation", "storyboard", "image", "document"] as const;
export type Suite = (typeof SUITES)[number];

/** הקידומת של המזהה בכל ערכה. המזהה הוא גם שם הקובץ */
export const SUITE_PREFIX: Record<Suite, string> = {
  copilot: "cop",
  presentation: "pres",
  storyboard: "story",
  image: "img",
  document: "doc",
};

export type ProjectInput = { title: string; description: string };
export type ChatTurn = { role: "user" | "assistant"; content: string };

/** פרויקט של העוזר: כותרת, תיאור, ובריף (שדה שלא נכתב במקרה — ריק) */
export type CopilotProjectInput = ProjectInput & { brief: ProjectBrief };

export type CopilotInput = {
  message: string;
  /** פרויקט: העוזר של הפרויקט. ‏null: העוזר של עמוד הבית, עם הכלי שב-task */
  project: CopilotProjectInput | null;
  task: HomeTask | null;
  /** השיחה עד עכשיו, מהישנה לחדשה */
  history: ChatTurn[];
  /**
   * הכלים שהמקרה מצפה שיהיו זמינים. לא נשלח למודל כמו שהוא: מה שנשלח הוא מה שמחובר באמת (CAPABILITIES_TEXT ב-
   * lib/ai/context.ts). נשמר כדי שמקרה שתלוי בכלי שעוד לא קיים יהיה מסומן בקובץ שלו.
   */
  capabilities: string[];
  /** פרופיל העבודה שנבחר. ‏null — אוטומטי (ברירת המחדל) */
  profile: WorkProfile | null;
  /** צורת הפנייה מהפרופיל של המשתמש. ‏null — לא נבחרה */
  addressForm: AddressForm | null;
};
export type PresentationInput = { topic: string; count: number; audience: string; project: ProjectInput | null };
export type StoryboardInput = { idea: string; count: number; genre: string; project: ProjectInput | null };
export type DocumentInput = { action: DocumentAction | "custom"; instruction: string | null; text: string; title: string; before: string; after: string };
export type ImageInput = { prompt: string; style: ImageStyle; ratio: ImageRatio };

export type FixtureInput =
  | { suite: "copilot"; value: CopilotInput }
  | { suite: "presentation"; value: PresentationInput }
  | { suite: "storyboard"; value: StoryboardInput }
  | { suite: "document"; value: DocumentInput }
  | { suite: "image"; value: ImageInput };

export type CheckSpec = { name: CheckName; param: unknown };

export type Fixture = {
  id: string;
  suite: Suite;
  note: string;
  input: FixtureInput;
  checks: CheckSpec[];
  pairwise: boolean;
  tags: string[];
};

export class FixtureError extends Error {}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fail(where: string, message: string): never {
  throw new FixtureError(`${where}: ${message}`);
}

/** שדות לא מוכרים הם שגיאה — כך שגיאת הקלדה בשם שדה לא נבלעת */
function onlyKeys(where: string, obj: Record<string, unknown>, allowed: readonly string[]) {
  const extra = Object.keys(obj).filter((k) => !allowed.includes(k));
  if (extra.length) fail(where, `שדות לא מוכרים: ${extra.join(", ")} (מותר: ${allowed.join(", ")})`);
}

function str(where: string, v: unknown, opts: { max: number; allowEmpty?: boolean; units?: "chars" | "utf16" }): string {
  if (typeof v !== "string") fail(where, "צריך להיות מחרוזת");
  if (!opts.allowEmpty && !v.trim()) fail(where, "ריק");
  const len = opts.units === "utf16" ? v.length : charCount(v);
  if (len > opts.max) fail(where, `ארוך מדי (${len} מתוך ${opts.max}) — הנתיב היה דוחה או קוטע אותו`);
  return v;
}

function optionalStr(where: string, v: unknown, max: number): string {
  return v === undefined ? "" : str(where, v, { max, allowEmpty: true });
}

function count(where: string, v: unknown): number {
  // אותו טווח שהנתיבים מקבלים (app/api/presentations, ‏app/api/storyboards)
  if (typeof v !== "number" || !Number.isInteger(v) || v < 3 || v > 12) fail(where, "מספר שלם בין 3 ל-12");
  return v;
}

function project(where: string, v: unknown): ProjectInput | null {
  if (v === undefined || v === null) return null;
  if (!isRecord(v)) fail(where, "צריך להיות { title, description } או null");
  onlyKeys(where, v, ["title", "description"]);
  return { title: str(`${where}.title`, v.title, { max: 200 }), description: str(`${where}.description`, v.description, { max: 4000, allowEmpty: true }) };
}

/** פרויקט של העוזר: כמו project, ועוד brief אופציונלי עם שדות הבריף (lib/projects/brief.ts) */
function copilotProject(where: string, v: unknown): CopilotProjectInput | null {
  if (v === undefined || v === null) return null;
  if (!isRecord(v)) fail(where, "צריך להיות { title, description, brief } או null");
  const { brief: rawBrief, ...rest } = v;
  const base = project(where, rest);
  if (!base) return null;
  const brief = { ...EMPTY_BRIEF };
  if (rawBrief !== undefined) {
    if (!isRecord(rawBrief)) fail(`${where}.brief`, "צריך להיות אובייקט");
    onlyKeys(`${where}.brief`, rawBrief, BRIEF_FIELDS);
    for (const f of BRIEF_FIELDS) brief[f] = optionalStr(`${where}.brief.${f}`, rawBrief[f], MAX_BRIEF_FIELD_CHARS);
  }
  return { ...base, brief };
}

function copilotInput(where: string, v: Record<string, unknown>): CopilotInput {
  onlyKeys(where, v, ["message", "context"]);
  const message = str(`${where}.message`, v.message, { max: MAX_CHAT_PROMPT_CHARS });
  const ctx = v.context === undefined ? {} : v.context;
  if (!isRecord(ctx)) fail(`${where}.context`, "צריך להיות אובייקט");
  onlyKeys(`${where}.context`, ctx, ["project", "task", "history", "capabilities", "profile", "address"]);
  const proj = copilotProject(`${where}.context.project`, ctx.project);
  let profile: WorkProfile | null = null;
  if (ctx.profile !== undefined) {
    if (typeof ctx.profile !== "string" || !(WORK_PROFILES as readonly string[]).includes(ctx.profile)) fail(`${where}.context.profile`, WORK_PROFILES.join(", "));
    profile = ctx.profile as WorkProfile;
  }
  let addressForm: AddressForm | null = null;
  if (ctx.address !== undefined) {
    if (ctx.address !== "male" && ctx.address !== "female") fail(`${where}.context.address`, "male או female (בלי השדה — לא נבחרה)");
    addressForm = ctx.address;
  }
  let task: HomeTask | null = null;
  if (ctx.task !== undefined) {
    if (proj) fail(`${where}.context.task`, "לעוזר של הפרויקט אין כלי — task רק בלי project");
    if (ctx.task !== "writing" && ctx.task !== "ideas" && ctx.task !== "chat") fail(`${where}.context.task`, "writing, ideas או chat");
    task = ctx.task;
  } else if (!proj) {
    fail(`${where}.context.task`, "בלי project צריך לבחור כלי של עמוד הבית: writing, ideas או chat");
  }
  const rawHistory = ctx.history ?? [];
  if (!Array.isArray(rawHistory)) fail(`${where}.context.history`, "צריך להיות רשימה");
  const history = rawHistory.map((turn, i): ChatTurn => {
    const w = `${where}.context.history[${i}]`;
    if (!isRecord(turn)) fail(w, "צריך להיות { role, content }");
    onlyKeys(w, turn, ["role", "content"]);
    if (turn.role !== "user" && turn.role !== "assistant") fail(`${w}.role`, "user או assistant");
    return { role: turn.role, content: str(`${w}.content`, turn.content, { max: MAX_CHAT_PROMPT_CHARS }) };
  });
  const caps = ctx.capabilities ?? [];
  if (!Array.isArray(caps) || !caps.every((c) => typeof c === "string")) fail(`${where}.context.capabilities`, "רשימת מחרוזות");
  return { message, project: proj, task, history, capabilities: caps as string[], profile, addressForm };
}

function parseInput(where: string, suite: Suite, v: unknown): FixtureInput {
  if (!isRecord(v)) fail(where, "צריך להיות אובייקט");
  switch (suite) {
    case "copilot":
      return { suite, value: copilotInput(where, v) };
    case "presentation":
      onlyKeys(where, v, ["topic", "count", "audience", "project"]);
      // התקרות של הנתיב: נושא עד 3,000 (‏topic.length), קהל נקטע ב-300 — כאן סירוב, כדי שהמקרה לא ייקטע בשקט
      return { suite, value: {
        topic: str(`${where}.topic`, v.topic, { max: 3000, units: "utf16" }),
        count: count(`${where}.count`, v.count),
        audience: optionalStr(`${where}.audience`, v.audience, 300),
        project: project(`${where}.project`, v.project),
      } };
    case "storyboard":
      onlyKeys(where, v, ["idea", "count", "genre", "project"]);
      return { suite, value: {
        idea: str(`${where}.idea`, v.idea, { max: 4000, units: "utf16" }),
        count: count(`${where}.count`, v.count),
        genre: optionalStr(`${where}.genre`, v.genre, 100),
        project: project(`${where}.project`, v.project),
      } };
    case "document": {
      onlyKeys(where, v, ["action", "instruction", "text", "title", "before", "after"]);
      const action = v.action;
      if (action !== "custom" && !isDocumentAction(action)) fail(`${where}.action`, "improve, shorten, expand, fix או custom");
      let instruction: string | null = null;
      if (action === "custom") instruction = str(`${where}.instruction`, v.instruction, { max: MAX_AI_INSTRUCTION_CHARS }).trim();
      else if (v.instruction !== undefined) fail(`${where}.instruction`, "רק בפעולה custom");
      return { suite, value: {
        action,
        instruction,
        text: str(`${where}.text`, v.text, { max: MAX_AI_TEXT_CHARS }),
        title: optionalStr(`${where}.title`, v.title, 200),
        before: optionalStr(`${where}.before`, v.before, 1500),
        after: optionalStr(`${where}.after`, v.after, 1500),
      } };
    }
    case "image": {
      onlyKeys(where, v, ["prompt", "style", "ratio"]);
      if (typeof v.style !== "string" || !Object.hasOwn(IMAGE_STYLES, v.style)) fail(`${where}.style`, Object.keys(IMAGE_STYLES).join(", "));
      if (typeof v.ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, v.ratio)) fail(`${where}.ratio`, Object.keys(IMAGE_SIZES).join(", "));
      // הנתיב בודק prompt.length (יחידות UTF-16) מול 4,000, אחרי trim
      const prompt = str(`${where}.prompt`, v.prompt, { max: 4000, units: "utf16" }).trim();
      return { suite, value: { prompt, style: v.style as ImageStyle, ratio: v.ratio as ImageRatio } };
    }
  }
}

function parseChecks(where: string, suite: Suite, v: unknown): { checks: CheckSpec[]; pairwise: boolean } {
  if (!isRecord(v)) fail(where, "צריך להיות { deterministic, pairwise }");
  onlyKeys(where, v, ["deterministic", "pairwise"]);
  if (typeof v.pairwise !== "boolean") fail(`${where}.pairwise`, "true או false");
  if (!Array.isArray(v.deterministic) || v.deterministic.length === 0) fail(`${where}.deterministic`, "רשימה לא ריקה של בדיקות");
  const seen = new Set<string>();
  const checks = v.deterministic.map((item, i): CheckSpec => {
    const w = `${where}.deterministic[${i}]`;
    if (!isRecord(item) || Object.keys(item).length !== 1) fail(w, "כל בדיקה היא מפתח אחד: { שם: פרמטר }");
    const [name, param] = Object.entries(item)[0];
    if (!Object.hasOwn(CHECKS, name)) fail(w, `בדיקה לא מוכרת: ${name}`);
    if (seen.has(name)) fail(w, `הבדיקה ${name} מופיעה פעמיים`);
    seen.add(name);
    const def = CHECKS[name as CheckName];
    if (!(def.suites as readonly Suite[]).includes(suite)) fail(w, `הבדיקה ${name} לא מתאימה לערכה ${suite} (רק: ${def.suites.join(", ")})`);
    const problem = def.validate(param);
    if (problem) fail(`${w}.${name}`, problem);
    return { name: name as CheckName, param };
  });
  return { checks, pairwise: v.pairwise };
}

/** מקרה אחד מתוך טקסט YAML. fileName — שם הקובץ, שחייב להיות <id>.yaml */
export function parseFixture(yamlText: string, fileName: string): Fixture {
  let doc: unknown;
  try {
    doc = parseYaml(yamlText);
  } catch (err) {
    fail(fileName, `YAML לא תקין: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isRecord(doc)) fail(fileName, "צריך להיות אובייקט");
  onlyKeys(fileName, doc, ["id", "suite", "note", "input", "checks", "tags"]);
  const suite = doc.suite;
  if (typeof suite !== "string" || !(SUITES as readonly string[]).includes(suite)) fail(`${fileName}.suite`, SUITES.join(", "));
  const s = suite as Suite;
  const id = doc.id;
  if (typeof id !== "string" || !new RegExp(`^${SUITE_PREFIX[s]}-\\d{3}$`).test(id)) fail(`${fileName}.id`, `צריך להיות ${SUITE_PREFIX[s]}-NNN`);
  if (fileName !== `${id}.yaml`) fail(fileName, `שם הקובץ צריך להיות ${id}.yaml`);
  const note = str(`${id}.note`, doc.note, { max: 2000 });
  const tags = doc.tags ?? [];
  if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string" && /^[a-z0-9-]+$/.test(t))) fail(`${id}.tags`, "רשימת מחרוזות באותיות לטיניות קטנות ומקפים");
  const { checks, pairwise } = parseChecks(`${id}.checks`, s, doc.checks);
  return { id, suite: s, note, input: parseInput(`${id}.input`, s, doc.input), checks, pairwise, tags: tags as string[] };
}
