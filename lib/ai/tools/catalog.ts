import { BRIEF_FIELDS, BRIEF_LABELS, MAX_BRIEF_FIELD_CHARS, type BriefField } from "../../projects/brief.ts";
import { MAX_CONTENT_CHARS, MAX_TITLE_CHARS, charCount } from "../../documents/limits.ts";
import { IMAGE_FAILURE_MESSAGES, IMAGE_RATIO_LABELS, IMAGE_SIZES, IMAGE_STYLES, type ImageRatio, type ImageStyle } from "../../studio/image.ts";
import { DEFAULT_STORY_GENRE, STORY_GENRES } from "../../studio/storyboard.ts";
import { TEMPLATE_LABELS, parsePlan, planDetails, type WorkPlan } from "../../runs/plan.ts";
import { MAX_SOURCE_DOCUMENT_CHARS } from "../../runs/steps.ts";

/**
 * הכלים של ה-Copilot שדורשים אישור — החלק שמשותף לשרת ולדפדפן: השמות, רמת האישור, בדיקת הפרמטרים שהמודל שלח, והתצוגה
 * בכרטיס. קוד טהור בלי תלויות שרת, כי כרטיס ההצעה (components/chat/ProposalCard.tsx) מציג את אותם פרטים שהשרת בדק.
 * ההגדרות שהמודל רואה (תיאורים וסכמות באנגלית) — רק בשרת: lib/ai/tools/definitions.ts. הביצוע — lib/ai/tools/execute.ts.
 *
 * רמות האישור לפי הטבלה במפרט V2 ("כלים ואישורים"): לחיצה אחת — open_studio, ‏save_document, ‏update_brief, ‏propose_plan; אישור
 * מפורש — generate_image (עולה מכסה) ו-run_workflow (ריצה עם הערכת עלות). use_playbook הוא אוטומטי ולא נוצרת לו הצעה, ולכן הוא
 * לא כאן. run_workflow לא נשלח למודל: השרת יוצר אותו אחרי ש-propose_plan אושר וה-Director החזיר תוכנית (lib/ai/tools/execute.ts).
 */

/** הכלים שיוצרים הצעה. הרשימה זהה ל-check של העמודה tool בטבלה action_proposals (supabase/schema.sql) */
export const PROPOSAL_TOOLS = ["open_studio", "save_document", "update_brief", "generate_image", "propose_plan", "run_workflow"] as const;
export type ProposalTool = (typeof PROPOSAL_TOOLS)[number];
/** הכלים שהמודל יכול לקרוא להם ישירות — כולם חוץ מ-run_workflow, שהשרת יוצר */
export type ModelProposalTool = Exclude<ProposalTool, "run_workflow">;

export type ApprovalLevel = "click" | "explicit";
export const TOOL_LEVEL: Readonly<Record<ProposalTool, ApprovalLevel>> = {
  open_studio: "click",
  save_document: "click",
  update_brief: "click",
  generate_image: "explicit",
  propose_plan: "click",
  run_workflow: "explicit",
};

export function isProposalTool(value: unknown): value is ProposalTool {
  return typeof value === "string" && (PROPOSAL_TOOLS as readonly string[]).includes(value);
}

/** הסטודיו ש-open_studio יכול לפתוח עם טופס ממולא. מסמכים — דרך save_document */
export const STUDIOS = ["presentations", "storyboards", "images"] as const;
export type Studio = (typeof STUDIOS)[number];
export const STUDIO_LABELS: Readonly<Record<Studio, string>> = {
  presentations: "סטודיו המצגות",
  storyboards: "סטודיו הסיפורים",
  images: "סטודיו התמונות",
};
export const STUDIO_PATHS: Readonly<Record<Studio, string>> = {
  presentations: "/presentations",
  storyboards: "/storyboards",
  images: "/images",
};

/** הטופס הממולא של כל סטודיו — אותם שדות ואותם טווחים שהנתיב של הסטודיו מקבל */
export type StudioPrefill =
  | { studio: "presentations"; topic: string; count: number; audience: string }
  | { studio: "storyboards"; idea: string; count: number; genre: string }
  | { studio: "images"; description: string; style: ImageStyle; ratio: ImageRatio };

/**
 * בדיקה בדפדפן של טופס ממולא שהגיע מהשרת (app/api/proposals/[id], GET) — לפני שהוא נכנס לשדות של הסטודיו (U3). אותם טווחים
 * של PARSE: מספר בין 3 ל-12, ז'אנר מהרשימה, סגנון ויחס מהרשימות. אורך הטקסט כבר נבדק בשרת לפני השמירה; כאן רק שהוא מחרוזת
 */
export function isStudioPrefill(v: unknown): v is StudioPrefill {
  if (!isRecord(v)) return false;
  const n = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 3 && x <= 12;
  if (v.studio === "presentations") return typeof v.topic === "string" && n(v.count) && typeof v.audience === "string";
  if (v.studio === "storyboards") return typeof v.idea === "string" && n(v.count) && typeof v.genre === "string" && (STORY_GENRES as readonly string[]).includes(v.genre);
  if (v.studio === "images") return typeof v.description === "string" && typeof v.style === "string" && Object.hasOwn(IMAGE_STYLES, v.style) && typeof v.ratio === "string" && Object.hasOwn(IMAGE_SIZES, v.ratio);
  return false;
}

export type ToolArgs = {
  open_studio: StudioPrefill;
  save_document: { title: string; content: string };
  update_brief: { fields: Partial<Record<BriefField, string>> };
  generate_image: { description: string; style: ImageStyle; ratio: ImageRatio };
  propose_plan: { goal: string };
  run_workflow: WorkPlan;
};

export type ParseResult<T> = { ok: true; args: T } | { ok: false; error: string };

// ---- עזרים לבדיקה. השגיאות באנגלית: הן חוזרות למודל כתוצאת הכלי, כדי שיתקן את הקריאה

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** מחרוזת שאחרי trim אינה ריקה, ועד max נקודות קוד — אחרת שגיאה (סירוב, לא חיתוך) */
function text(v: unknown, field: string, max: number, units: "chars" | "utf16" = "chars"): string | { error: string } {
  if (typeof v !== "string" || !v.trim()) return { error: `${field} is required` };
  const value = v.trim();
  const length = units === "utf16" ? value.length : charCount(value);
  if (length > max) return { error: `${field} is too long (${length} > ${max})` };
  return value;
}

/** מחרוזת או null (שדה שלא מולא). null, מחרוזת ריקה או רווחים — "". units — כמו ב-text: באותן יחידות של הנתיב שהשדה מגיע אליו */
function optionalText(v: unknown, field: string, max: number, units: "chars" | "utf16" = "chars"): string | { error: string } {
  if (v === null || v === undefined) return "";
  if (typeof v !== "string") return { error: `${field} must be a string or null` };
  const value = v.trim();
  const length = units === "utf16" ? value.length : charCount(value);
  if (length > max) return { error: `${field} is too long (${length} > ${max})` };
  return value;
}

/** מספר השקופיות או הסצנות: 3–12, כמו בנתיבים; null — ברירת המחדל של הטופס (6) */
function count(v: unknown): number | { error: string } {
  if (v === null || v === undefined) return 6;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 3 || v > 12) return { error: "count must be an integer between 3 and 12, or null" };
  return v;
}

const failed = (r: unknown): r is { error: string } => isRecord(r) && typeof r.error === "string";

/** ממפה שם שדה כפי שהמודל רואה אותו (key_message) לשדה של הבריף (message) — lib/projects/brief.ts, ‏BRIEF_MODEL_KEYS */
const BRIEF_ARG_KEYS: Readonly<Record<string, BriefField>> = {
  goal: "goal", audience: "audience", key_message: "message", tone: "tone", constraints: "constraints", rejected: "rejected",
};

/**
 * הפרמטרים של כל כלי, אחרי בדיקה: טיפוסים, טווחים ותקרות אורך — אותם גבולות של הנתיבים שהכלי מחליף (המסמכים, הבריף,
 * הסטודיו). הסכמה שהמודל מקבל (definitions.ts) כבר מגבילה את הצורה, אבל השרת לא נשען על ציות של המודל (הבריף: "הרשאות,
 * מכסות ואישורים נאכפים בשרת").
 */
export const PARSE: { [T in ProposalTool]: (raw: unknown) => ParseResult<ToolArgs[T]> } = {
  open_studio(raw) {
    if (!isRecord(raw)) return { ok: false, error: "arguments must be an object" };
    const studio = raw.studio;
    if (studio === "presentations") {
      const topic = text(raw.text, "text (the presentation topic)", 3000, "utf16");
      const n = count(raw.count);
      // נתיב המצגות חותך את הקהל ל-300 יחידות UTF-16 (app/api/presentations, ‏slice(0,300)) — כאן אותה יחידה, וסירוב: קהל ארוך
      // יותר חוזר למודל כשגיאה לתיקון, במקום שסופו ייחתך בשקט אחרי האישור
      const audience = optionalText(raw.audience, "audience", 300, "utf16");
      for (const r of [topic, n, audience]) if (failed(r)) return { ok: false, error: r.error };
      return { ok: true, args: { studio, topic: topic as string, count: n as number, audience: audience as string } };
    }
    if (studio === "storyboards") {
      const idea = text(raw.text, "text (the story idea)", 4000, "utf16");
      const n = count(raw.count);
      for (const r of [idea, n]) if (failed(r)) return { ok: false, error: r.error };
      const genre = raw.genre === null || raw.genre === undefined ? DEFAULT_STORY_GENRE : raw.genre;
      if (typeof genre !== "string" || !(STORY_GENRES as readonly string[]).includes(genre)) return { ok: false, error: `genre must be one of: ${STORY_GENRES.join(", ")}, or null` };
      return { ok: true, args: { studio, idea: idea as string, count: n as number, genre } };
    }
    if (studio === "images") {
      const description = text(raw.text, "text (the image description)", 4000, "utf16");
      if (failed(description)) return { ok: false, error: description.error };
      const style = raw.style === null || raw.style === undefined ? "natural" : raw.style;
      const ratio = raw.ratio === null || raw.ratio === undefined ? "square" : raw.ratio;
      if (typeof style !== "string" || !Object.hasOwn(IMAGE_STYLES, style)) return { ok: false, error: `style must be one of: ${Object.keys(IMAGE_STYLES).join(", ")}, or null` };
      if (typeof ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, ratio)) return { ok: false, error: `ratio must be one of: ${Object.keys(IMAGE_SIZES).join(", ")}, or null` };
      return { ok: true, args: { studio, description, style: style as ImageStyle, ratio: ratio as ImageRatio } };
    }
    return { ok: false, error: `studio must be one of: ${STUDIOS.join(", ")}` };
  },
  save_document(raw) {
    if (!isRecord(raw)) return { ok: false, error: "arguments must be an object" };
    const title = text(raw.title, "title", MAX_TITLE_CHARS);
    if (failed(title)) return { ok: false, error: title.error };
    if (typeof raw.content !== "string" || !raw.content.trim()) return { ok: false, error: "content is required" };
    if (charCount(raw.content) > MAX_CONTENT_CHARS) return { ok: false, error: `content is too long (${charCount(raw.content)} > ${MAX_CONTENT_CHARS})` };
    return { ok: true, args: { title, content: raw.content } };
  },
  update_brief(raw) {
    if (!isRecord(raw)) return { ok: false, error: "arguments must be an object" };
    const fields: Partial<Record<BriefField, string>> = {};
    for (const [key, field] of Object.entries(BRIEF_ARG_KEYS)) {
      const v = raw[key];
      if (v === null || v === undefined) continue;
      if (typeof v !== "string") return { ok: false, error: `${key} must be a string or null` };
      const value = v.trim();
      if (charCount(value) > MAX_BRIEF_FIELD_CHARS) return { ok: false, error: `${key} is too long (${charCount(value)} > ${MAX_BRIEF_FIELD_CHARS})` };
      fields[field] = value;
    }
    if (!Object.keys(fields).length) return { ok: false, error: "set at least one field to a new value; leave the others null" };
    return { ok: true, args: { fields } };
  },
  generate_image(raw) {
    if (!isRecord(raw)) return { ok: false, error: "arguments must be an object" };
    // הנתיב של התמונות סופר את התיאור ביחידות UTF-16 מול 4,000 (app/api/images) — אותו גבול כאן
    const description = text(raw.description, "description", 4000, "utf16");
    if (failed(description)) return { ok: false, error: description.error };
    if (typeof raw.style !== "string" || !Object.hasOwn(IMAGE_STYLES, raw.style)) return { ok: false, error: `style must be one of: ${Object.keys(IMAGE_STYLES).join(", ")}` };
    if (typeof raw.ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, raw.ratio)) return { ok: false, error: `ratio must be one of: ${Object.keys(IMAGE_SIZES).join(", ")}` };
    return { ok: true, args: { description, style: raw.style as ImageStyle, ratio: raw.ratio as ImageRatio } };
  },
  propose_plan(raw) {
    if (!isRecord(raw)) return { ok: false, error: "arguments must be an object" };
    // המטרה כפי שה-Copilot ניסח אותה, עד 2,000 תווים — אותה תקרה של goal בתוכנית (lib/runs/plan.ts)
    const goal = text(raw.goal, "goal", 2000);
    if (failed(goal)) return { ok: false, error: goal.error };
    return { ok: true, args: { goal } };
  },
  run_workflow(raw) {
    const r = parsePlan(raw);
    return r.ok ? { ok: true, args: r.value } : { ok: false, error: r.error };
  },
};

/**
 * הפרמטרים בצורה קנונית — מפתחות ממוינים בכל רמה — כדי שה-hash של אותם פרמטרים יהיה זהה תמיד. האישור נקשר ל-hash הזה
 * (action_proposals.args_hash): "אישור פעולה נקשר ... לגרסת הפרמטרים" (Copilot-Master-Specification, סעיף 6)
 */
export function canonicalArgs(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalArgs).join(",")}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalArgs(value[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** תחילת טקסט ארוך, בתווים (לא ביחידות UTF-16 — עברית ואמוג'י לא נחתכים באמצע תו) */
function preview(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("") + "…" : value;
}

/** הכותרת של הכרטיס */
export function proposalLabel<T extends ProposalTool>(tool: T, args: ToolArgs[T]): string {
  switch (tool) {
    case "open_studio": return `פתיחת ${STUDIO_LABELS[(args as StudioPrefill).studio]} עם הפרטים מהשיחה`;
    case "save_document": return `שמירת מסמך חדש: ${(args as ToolArgs["save_document"]).title}`;
    case "update_brief": return `עדכון הבריף: ${Object.keys((args as ToolArgs["update_brief"]).fields).map((f) => BRIEF_LABELS[f as BriefField].label).join(", ")}`;
    case "generate_image": return "יצירת תמונה";
    case "propose_plan": return "הכנת תוכנית עבודה";
    case "run_workflow": return `הפעלת התוכנית: ${TEMPLATE_LABELS[(args as WorkPlan).template]}`;
  }
  return tool;
}

/** הפרטים שהכרטיס מציג לפני האישור — מה שיקרה בדיוק, בלי מונחים טכניים */
export function proposalDetails<T extends ProposalTool>(tool: T, args: ToolArgs[T]): { label: string; value: string }[] {
  switch (tool) {
    case "open_studio": {
      const a = args as StudioPrefill;
      if (a.studio === "presentations") return [{ label: "נושא", value: preview(a.topic, 300) }, { label: "שקופיות", value: String(a.count) }, ...(a.audience ? [{ label: "קהל", value: a.audience }] : [])];
      if (a.studio === "storyboards") return [{ label: "רעיון", value: preview(a.idea, 300) }, { label: "סצנות", value: String(a.count) }, { label: "ז׳אנר", value: a.genre }];
      return [{ label: "תיאור", value: preview(a.description, 300) }, { label: "סגנון", value: IMAGE_STYLES[a.style] }, { label: "יחס", value: IMAGE_RATIO_LABELS[a.ratio] }];
    }
    case "save_document": {
      const a = args as ToolArgs["save_document"];
      return [{ label: "שם", value: a.title }, { label: "תחילת התוכן", value: preview(a.content.trim(), 240) }];
    }
    case "update_brief": {
      const a = args as ToolArgs["update_brief"];
      return BRIEF_FIELDS.filter((f) => f in a.fields).map((f) => ({ label: BRIEF_LABELS[f].label, value: a.fields[f] ? preview(a.fields[f] as string, 300) : "(ריק)" }));
    }
    case "generate_image": {
      const a = args as ToolArgs["generate_image"];
      return [{ label: "תיאור", value: preview(a.description, 300) }, { label: "סגנון", value: IMAGE_STYLES[a.style] }, { label: "יחס", value: IMAGE_RATIO_LABELS[a.ratio] }];
    }
    case "propose_plan": {
      const a = args as ToolArgs["propose_plan"];
      return [{ label: "מטרה", value: preview(a.goal, 400) }, { label: "מה יקרה", value: "ה-Creative Director יבנה תוכנית מהבריף של הפרויקט. היא תוצג עם הערכת עלות, ושום דבר לא ירוץ לפני שתאשרו אותה." }];
    }
    case "run_workflow":
      return planDetails(args as WorkPlan).map((d) => ({ label: d.label, value: preview(d.value, 400) }));
  }
  return [];
}

/**
 * ההודעה למשתמש לכל קוד כשל של ביצוע (action_proposals.error_code; lib/ai/tools/execute.ts) — כאן, כדי שהכרטיס בדפדפן יציג
 * אותה הודעה מיד אחרי האישור וגם כשהשיחה נטענת מחדש. internal — תקלה במסד או בספק בזמן הביצוע
 */
export const PROPOSAL_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  invalid_args: "הפרטים של ההצעה לא תקינים, ולכן היא לא בוצעה. בקשו מהעוזר שוב.",
  project_missing: "הפרויקט של ההצעה כבר לא קיים.",
  brief_changed: "הבריף השתנה מאז שההצעה נוצרה, ולכן היא לא בוצעה. בקשו מהעוזר הצעה חדשה.",
  internal: "הביצוע נכשל. נסו שוב בעוד רגע.",
  plan_invalid: "ה-Creative Director לא החזיר תוכנית תקינה. אפשר לבקש מהעוזר שוב.",
  document_missing: "המסמך שהתוכנית נשענת עליו כבר לא נמצא בפרויקט.",
  document_too_long: `המסמך שהתוכנית נשענת עליו ארוך מדי למצגת (יותר מ-${MAX_SOURCE_DOCUMENT_CHARS.toLocaleString("en-US")} תווים).`,
  ...IMAGE_FAILURE_MESSAGES,
};

/** ההודעה לקוד כשל; קוד שהדף לא מכיר (גרסה חדשה של השרת) — ההודעה הכללית */
export function proposalFailureMessage(code: string | null): string {
  return (code && Object.hasOwn(PROPOSAL_FAILURE_MESSAGES, code) ? PROPOSAL_FAILURE_MESSAGES[code] : PROPOSAL_FAILURE_MESSAGES.internal) as string;
}
