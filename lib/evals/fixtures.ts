import { parse as parseYaml } from "yaml";
import { MAX_CHAT_PROMPT_CHARS } from "../ai/chat-config.ts";
import type { HomeTask } from "../ai/assistants.ts";
import type { AddressForm, ChosenIdea } from "../ai/context.ts";
import { WORK_PROFILES, type WorkProfile } from "../ai/work-profiles.ts";
import { BRIEF_FIELDS, EMPTY_BRIEF, MAX_BRIEF_FIELD_CHARS, type ProjectBrief } from "../projects/brief.ts";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "../documents/limits.ts";
import { DOCUMENT_ACTION_IDS, isDocumentAction, type DocumentAction } from "../documents/ai-action-ids.ts";
import { IMAGE_SIZES, IMAGE_STYLES, type ImageRatio, type ImageStyle } from "../studio/image.ts";
import { isDeckOutline, type DeckOutlineInput } from "../studio/deck-outline.ts";
import { validateDirection } from "../studio/design/direction.ts";
import type { Direction as ArtDirection, FixIssue } from "../studio/design/types.ts";
import { DESIGN_LIMITS, parseFixIssues } from "../studio/design/design.ts";
import type { CreativeBrief } from "../runs/plan.ts";
import { MAX_SOURCE_DOCUMENT_CHARS } from "../runs/steps.ts";
import { DIRECTION_PAIRS, type Direction } from "../inspiration/directions.ts";
import { IDEA_LIMITS, type IdeaTags } from "../inspiration/ideas.ts";
import { CREATIVE_PROFILE_MAX } from "../profile/creative.ts";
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

// director, ‏writer ו-reviewer — התפקידים של הריצות (שלב 7, lib/runs): ה-Creative Director, הכותב בזרימה (שלב השמות) וה-Quality Reviewer
// inspiration — פיצ'ר ההשראה ("תן לי השראה", lib/inspiration)
// art-director ו-slide-designer — שני התפקידים של העיצוב ב-Presentation Studio V2 (שלב 2ב, lib/studio/design)
export const SUITES = ["copilot", "presentation", "storyboard", "image", "document", "director", "writer", "reviewer", "inspiration", "art-director", "slide-designer"] as const;
export type Suite = (typeof SUITES)[number];

/** הקידומת של המזהה בכל ערכה. המזהה הוא גם שם הקובץ */
export const SUITE_PREFIX: Record<Suite, string> = {
  copilot: "cop",
  presentation: "pres",
  storyboard: "story",
  image: "img",
  document: "doc",
  director: "dir",
  writer: "wri",
  reviewer: "rev",
  inspiration: "insp",
  "art-director": "ad",
  "slide-designer": "sd",
};

/**
 * פרויקט של מקרה: כותרת, תיאור, ובריף (שדה שלא נכתב במקרה — ריק). משלב 5 גם לסטודיו, כי הבריף נשלח לכל נתיב שעובד בתוך
 * פרויקט (המפרט V2), והבקשה נבנית מאותה פונקציה של הנתיבים (lib/projects/context.ts, projectForModel).
 */
export type ProjectInput = { title: string; description: string; brief: ProjectBrief };
export type ChatTurn = { role: "user" | "assistant"; content: string };

export type CopilotInput = {
  message: string;
  /** פרויקט: העוזר של הפרויקט. ‏null: העוזר של עמוד הבית, עם הכלי שב-task */
  project: ProjectInput | null;
  task: HomeTask | null;
  /** השיחה עד עכשיו, מהישנה לחדשה */
  history: ChatTurn[];
  /**
   * הכלים שהמקרה תלוי בהם. לא נשלח למודל כמו שהוא: מה שנשלח הוא מה שמחובר באמת — משלב 6 הכלים של עמוד הבית או של פרויקט
   * (capabilitiesText ו-copilotTools). נשמר כדי שהתלות של מקרה בכלי תהיה מסומנת בקובץ שלו; מה שנבדק — ב-tools_called
   */
  capabilities: string[];
  /** פרופיל העבודה שנבחר. ‏null — אוטומטי (ברירת המחדל) */
  profile: WorkProfile | null;
  /** צורת הפנייה מהפרופיל של המשתמש. ‏null — לא נבחרה */
  addressForm: AddressForm | null;
  /**
   * "בוא נתחיל" על רעיון מכרטיסי ההשראה (החלטה של אמיר, 15.12.2026): מה שהנתיב טוען מהמסד ושולח כ-<chosen_idea> בהודעת ההקשר.
   * אופציונלי ולא null, כמו source_document במצגות: כך הקלט השמור של המקרים הקיימים לא משתנה, ו---recheck של ריצות קודמות ממשיך לעבוד
   */
  chosenIdea?: ChosenIdea;
};
/**
 * source_document ו-revise — שני השימושים של המצגות בריצות (שלב 7, ‏presentation@3): מצגת ממסמך של הפרויקט, וסבב התיקון אחרי ביקורת.
 * בלי השדות — הבקשה של הסטודיו, כמו שהייתה. אופציונליים ולא null: כך הקלט השמור של המקרים הקיימים לא משתנה, ו---recheck של
 * ריצות קודמות ממשיך לעבוד (הוא מסרב כשהקלט של מקרה השתנה)
 */
export type PresentationInput = {
  topic: string; count: number; audience: string; project: ProjectInput | null;
  source_document?: { title: string; content: string };
  revise?: { deck: DeckOutlineInput; issues: Record<string, string>[] };
};
export type StoryboardInput = { idea: string; count: number; genre: string; project: ProjectInput | null };
export type DocumentInput = { action: DocumentAction | "custom"; instruction: string | null; text: string; title: string; before: string; after: string };
export type ImageInput = { prompt: string; style: ImageStyle; ratio: ImageRatio; project: ProjectInput | null };
/** ה-Director: המטרה כפי שה-Copilot ניסח אותה, הפרויקט, ושמות המסמכים בפרויקט (המזהים נגזרים בבניית הבקשה — documentId) */
export type DirectorInput = { goal: string; project: ProjectInput; documents: string[] };
/** שלב השמות: המטרה, הבריף מה-Director, כמה שמות, קריטריוני הקבלה ושם הפרויקט */
export type WriterInput = { goal: string; brief: CreativeBrief; count: number; acceptance: string[]; projectTitle: string };
/** הביקורת: הבקשה, הקריטריונים, הבריף, המצגת, ומספר השקופיות שהתבקש (לבדיקות בקוד שה-Reviewer מקבל — deckWarnings) */
export type ReviewerInput = { goal: string; task: string; acceptance: string[]; brief: CreativeBrief; deck: DeckOutlineInput; count: number };

/**
 * לחיצת השראה: המצב (בית או פרויקט), והקשר שהשירות היה אוסף — הפרופיל היצירתי, הפרויקט עם הפריטים האחרונים, מה שכבר הוצע,
 * "לא בכיוון", "אהבתי", והטקסט שבתיבה. האילוץ האקראי קבוע במקרה (direction), כדי שהבקשה תהיה זהה בכל ריצה ובדיקה חוזרת
 */
export type PastIdeaInput = { title: string; tags: IdeaTags };
export type InspirationInput = {
  mode: "home" | "project";
  profile: string;
  project: ProjectInput | null;
  recentItems: { type: string; title: string }[];
  alreadySuggested: PastIdeaInput[];
  notInterested: PastIdeaInput[];
  liked: PastIdeaInput | null;
  moment: string;
  addressForm: AddressForm | null;
  direction: Direction;
};

/**
 * ה-Art Director וה-Slide Designer (Presentation Studio V2, שלב 2ב): המצגת במבנה DeckOutline, הקהל, הפרויקט, והנכסים הזמינים (תמונות
 * הפרויקט, החלטה 4) — ולמעצב גם הכיוון האמנותי, שנבדק בטעינה כמו בנתיב (validateDirection)
 */
export type DesignAssetInput = { slot: string; subject_he: string };
export type ArtDirectorInput = { deck: DeckOutlineInput; audience: string; project: ProjectInput | null; assets: DesignAssetInput[] };
/**
 * מצב התיקון של ה-Slide Designer (שלב 3ב): הגליון המשותף (נעול), העיצוב הקודם של השקופיות שסומנו, והבדיקות שנכשלו בכל אחת — כמו
 * שהעורך שולח (fixIssues). השקופיות לפי מספר (מ-1), כי המזהים נקבעים רק כשהמצגת נטענת (designDeck). בלי השדה — עיצוב רגיל. אופציונלי
 * ולא null, כמו source_document ו-revise במצגות: כך הקלט השמור של המקרים הקיימים לא משתנה, ו---recheck של ריצות קודמות ממשיך לעבוד
 */
export type SlideDesignerFix = {
  css: string;
  slides: { slide: number; html: string; css: string; intent_he?: string }[];
  issues: { slide: number; checks: FixIssue["checks"] }[];
};
export type SlideDesignerInput = { deck: DeckOutlineInput; direction: ArtDirection; audience: string; assets: DesignAssetInput[]; fix?: SlideDesignerFix };

export type FixtureInput =
  | { suite: "copilot"; value: CopilotInput }
  | { suite: "presentation"; value: PresentationInput }
  | { suite: "storyboard"; value: StoryboardInput }
  | { suite: "document"; value: DocumentInput }
  | { suite: "image"; value: ImageInput }
  | { suite: "director"; value: DirectorInput }
  | { suite: "writer"; value: WriterInput }
  | { suite: "reviewer"; value: ReviewerInput }
  | { suite: "inspiration"; value: InspirationInput }
  | { suite: "art-director"; value: ArtDirectorInput }
  | { suite: "slide-designer"; value: SlideDesignerInput };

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
  if (!isRecord(v)) fail(where, "צריך להיות { title, description, brief } או null");
  onlyKeys(where, v, ["title", "description", "brief"]);
  const brief = { ...EMPTY_BRIEF };
  if (v.brief !== undefined) {
    if (!isRecord(v.brief)) fail(`${where}.brief`, "צריך להיות אובייקט");
    onlyKeys(`${where}.brief`, v.brief, BRIEF_FIELDS);
    for (const f of BRIEF_FIELDS) brief[f] = optionalStr(`${where}.brief.${f}`, v.brief[f], MAX_BRIEF_FIELD_CHARS);
  }
  return { title: str(`${where}.title`, v.title, { max: 200 }), description: str(`${where}.description`, v.description, { max: 4000, allowEmpty: true }), brief };
}

/** הבריף היצירתי של ה-Director (lib/runs/plan.ts): אותם שדות ואותן תקרות של parsePlan — עד 600 תווים לשדה */
function creativeBrief(where: string, v: unknown): CreativeBrief {
  if (!isRecord(v)) fail(where, "צריך להיות { objective, audience, message, tone, constraints, success }");
  onlyKeys(where, v, ["objective", "audience", "message", "tone", "constraints", "success"]);
  return {
    objective: str(`${where}.objective`, v.objective, { max: 600 }),
    audience: str(`${where}.audience`, v.audience, { max: 600 }),
    message: str(`${where}.message`, v.message, { max: 600 }),
    tone: optionalStr(`${where}.tone`, v.tone, 600),
    constraints: optionalStr(`${where}.constraints`, v.constraints, 600),
    success: str(`${where}.success`, v.success, { max: 600 }),
  };
}

/** 2–4 קריטריוני קבלה, כל אחד עד 300 תווים — כמו בתוכנית */
function acceptance(where: string, v: unknown): string[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > 4) fail(where, "2–4 קריטריונים");
  return v.map((c, i) => str(`${where}[${i}]`, c, { max: 300 }));
}

function deck(where: string, v: unknown): DeckOutlineInput {
  if (!isDeckOutline(v)) fail(where, "צריך להיות מצגת תקינה במבנה DeckOutline v2 (lib/studio/deck-outline.ts, כמו isDeckOutline)");
  return v;
}

/**
 * מצב התיקון (שלב 3ב): הגליון והשקופיות הקודמות בתוך התקרות של העיצוב (DESIGN_LIMITS), והבעיות — באותה בדיקה של הנתיב (parseFixIssues),
 * כשמספר השקופית עומד במקום המזהה. לכל בעיה — גרסה קודמת, אלא אם השקופית לא עוצבה (not-designed)
 */
function slideDesignerFix(where: string, v: unknown, count: number): SlideDesignerFix {
  if (!isRecord(v)) fail(where, "צריך להיות { css, slides, issues }");
  onlyKeys(where, v, ["css", "slides", "issues"]);
  // התקרות של העיצוב נמדדות ב-length של JavaScript (יחידות UTF-16), כמו בנתיב
  const css = str(`${where}.css`, v.css, { max: DESIGN_LIMITS.sharedCssChars, allowEmpty: true, units: "utf16" });
  const number = (at: string, n: unknown) => { if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > count) fail(at, `מספר שקופית בין 1 ל-${count}`); return n; };
  if (!Array.isArray(v.slides)) fail(`${where}.slides`, "רשימה של { slide, html, css }");
  const slides = v.slides.map((s, i) => {
    const at = `${where}.slides[${i}]`;
    if (!isRecord(s)) fail(at, "צריך להיות { slide, html, css }");
    onlyKeys(at, s, ["slide", "html", "css", "intent_he"]);
    return { slide: number(`${at}.slide`, s.slide), html: str(`${at}.html`, s.html, { max: DESIGN_LIMITS.slideHtmlChars, units: "utf16" }), css: str(`${at}.css`, s.css, { max: DESIGN_LIMITS.slideCssChars, allowEmpty: true, units: "utf16" }),
      ...(s.intent_he === undefined ? {} : { intent_he: str(`${at}.intent_he`, s.intent_he, { max: DESIGN_LIMITS.intentChars, units: "utf16" }) }) };
  });
  if (!Array.isArray(v.issues)) fail(`${where}.issues`, "רשימה של { slide, checks }");
  const raw = v.issues.map((x, i) => (isRecord(x) ? { slide_id: String(number(`${where}.issues[${i}].slide`, x.slide)), checks: x.checks } : fail(`${where}.issues[${i}]`, "צריך להיות { slide, checks }")));
  const parsed = parseFixIssues(raw, Array.from({ length: count }, (_, i) => String(i + 1)));
  if (!parsed) fail(`${where}.issues`, "בעיות כמו שהנתיב מקבל (parseFixIssues): כל שקופית פעם אחת, בדיקות מהרשימה הסגורה ובתוך התקרות");
  const issues = parsed.map((x) => ({ slide: Number(x.slide_id), checks: x.checks }));
  for (const x of issues) if (!slides.some((s) => s.slide === x.slide) && !x.checks.some((c) => c.check === "not-designed")) fail(`${where}.issues`, `לשקופית ${x.slide} אין גרסה קודמת`);
  return { css, slides, issues };
}

/** הנכסים הזמינים: רשימה (אפשר ריקה, או בלי השדה) של { slot, subject_he } — כמו projectAssets ב-lib/studio/design/design-service.ts */
function designAssets(where: string, v: unknown): DesignAssetInput[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 20) fail(where, "רשימה של עד 20 נכסים");
  return v.map((a, i) => {
    if (!isRecord(a)) fail(`${where}[${i}]`, "צריך להיות { slot, subject_he }");
    onlyKeys(`${where}[${i}]`, a, ["slot", "subject_he"]);
    return { slot: str(`${where}[${i}].slot`, a.slot, { max: 100 }), subject_he: str(`${where}[${i}].subject_he`, a.subject_he, { max: 300 }) };
  });
}

function pastIdea(where: string, v: unknown): PastIdeaInput {
  if (!isRecord(v)) fail(where, "צריך להיות { title, tags: { domain, medium, emotion } }");
  onlyKeys(where, v, ["title", "tags"]);
  if (!isRecord(v.tags)) fail(`${where}.tags`, "צריך להיות { domain, medium, emotion }");
  onlyKeys(`${where}.tags`, v.tags, ["domain", "medium", "emotion"]);
  return {
    title: str(`${where}.title`, v.title, { max: IDEA_LIMITS.title }),
    tags: {
      domain: str(`${where}.tags.domain`, v.tags.domain, { max: IDEA_LIMITS.tag }),
      medium: str(`${where}.tags.medium`, v.tags.medium, { max: IDEA_LIMITS.tag }),
      emotion: str(`${where}.tags.emotion`, v.tags.emotion, { max: IDEA_LIMITS.tag }),
    },
  };
}

function pastIdeas(where: string, v: unknown, max: number): PastIdeaInput[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) fail(where, `רשימה של עד ${max} רעיונות (כמו שהשירות שולח)`);
  return v.map((x, i) => pastIdea(`${where}[${i}]`, x));
}

function inspirationInput(where: string, v: Record<string, unknown>): InspirationInput {
  onlyKeys(where, v, ["mode", "profile", "project", "recent_items", "already_suggested", "not_interested", "liked", "moment", "address", "direction"]);
  if (v.mode !== "home" && v.mode !== "project") fail(`${where}.mode`, "home או project");
  const proj = project(`${where}.project`, v.project);
  if (v.mode === "project" && !proj) fail(`${where}.project`, "במצב פרויקט צריך פרויקט");
  if (v.mode === "home" && proj) fail(`${where}.project`, "במסך הבית אין פרויקט");
  const items = v.recent_items ?? [];
  if (!Array.isArray(items) || items.length > 5 || (items.length && v.mode !== "project")) fail(`${where}.recent_items`, "עד 5 פריטים, רק בפרויקט");
  const recentItems = items.map((it, i) => {
    const w = `${where}.recent_items[${i}]`;
    if (!isRecord(it)) fail(w, "צריך להיות { type, title }");
    onlyKeys(w, it, ["type", "title"]);
    if (!["document", "presentation", "storyboard", "image"].includes(String(it.type))) fail(`${w}.type`, "document, presentation, storyboard או image");
    return { type: String(it.type), title: str(`${w}.title`, it.title, { max: 200 }) };
  });
  let addressForm: AddressForm | null = null;
  if (v.address !== undefined) {
    if (v.address !== "male" && v.address !== "female") fail(`${where}.address`, "male או female (בלי השדה — לא נבחרה)");
    addressForm = v.address;
  }
  if (!isRecord(v.direction)) fail(`${where}.direction`, "צריך להיות { medium, constraint } מהרשימות שב-lib/inspiration/directions.ts");
  onlyKeys(`${where}.direction`, v.direction, ["medium", "constraint"]);
  const dir = v.direction;
  const direction = DIRECTION_PAIRS.find((d) => d.medium === dir.medium && d.constraint === dir.constraint);
  if (!direction) fail(`${where}.direction`, "צירוף שהשירות יכול לבחור (DIRECTION_PAIRS)");
  return {
    mode: v.mode, profile: optionalStr(`${where}.profile`, v.profile, CREATIVE_PROFILE_MAX), project: proj, recentItems,
    alreadySuggested: pastIdeas(`${where}.already_suggested`, v.already_suggested, 5),
    notInterested: pastIdeas(`${where}.not_interested`, v.not_interested, 5),
    liked: v.liked === undefined ? null : pastIdea(`${where}.liked`, v.liked),
    moment: optionalStr(`${where}.moment`, v.moment, MAX_CHAT_PROMPT_CHARS),
    addressForm, direction,
  };
}

function copilotInput(where: string, v: Record<string, unknown>): CopilotInput {
  onlyKeys(where, v, ["message", "context"]);
  const message = str(`${where}.message`, v.message, { max: MAX_CHAT_PROMPT_CHARS });
  const ctx = v.context === undefined ? {} : v.context;
  if (!isRecord(ctx)) fail(`${where}.context`, "צריך להיות אובייקט");
  onlyKeys(`${where}.context`, ctx, ["project", "task", "history", "capabilities", "profile", "address", "chosen_idea"]);
  const proj = project(`${where}.context.project`, ctx.project);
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
    if (ctx.task !== "writing" && ctx.task !== "chat") fail(`${where}.context.task`, "writing או chat");
    task = ctx.task;
  } else if (!proj) {
    fail(`${where}.context.task`, "בלי project צריך לבחור כלי של עמוד הבית: writing או chat");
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
  let chosenIdea: ChosenIdea | undefined;
  if (ctx.chosen_idea !== undefined) {
    // אותן תקרות כמו ברעיון שנשמר (IDEA_LIMITS — מה ש-parseInspiration מקבל, והבדיקות במסד)
    const w = `${where}.context.chosen_idea`;
    if (!isRecord(ctx.chosen_idea)) fail(w, "צריך להיות { title, pitch, why_you, first_step }");
    const ci = ctx.chosen_idea;
    onlyKeys(w, ci, ["title", "pitch", "why_you", "first_step"]);
    chosenIdea = {
      title: str(`${w}.title`, ci.title, { max: IDEA_LIMITS.title }),
      pitch: str(`${w}.pitch`, ci.pitch, { max: IDEA_LIMITS.pitch }),
      whyYou: str(`${w}.why_you`, ci.why_you, { max: IDEA_LIMITS.why_you }),
      firstStep: str(`${w}.first_step`, ci.first_step, { max: IDEA_LIMITS.first_step }),
    };
  }
  return { message, project: proj, task, history, capabilities: caps as string[], profile, addressForm, ...(chosenIdea ? { chosenIdea } : {}) };
}

function parseInput(where: string, suite: Suite, v: unknown): FixtureInput {
  if (!isRecord(v)) fail(where, "צריך להיות אובייקט");
  switch (suite) {
    case "copilot":
      return { suite, value: copilotInput(where, v) };
    case "presentation": {
      onlyKeys(where, v, ["topic", "count", "audience", "project", "source_document", "revise"]);
      let source: PresentationInput["source_document"];
      if (v.source_document !== undefined) {
        const sd = v.source_document;
        if (!isRecord(sd)) fail(`${where}.source_document`, "צריך להיות { title, content }");
        onlyKeys(`${where}.source_document`, sd, ["title", "content"]);
        // אותה תקרה של שלב המצגת בריצה (lib/runs/steps.ts) — מעליה הריצה מסרבת
        source = { title: str(`${where}.source_document.title`, sd.title, { max: 200 }), content: str(`${where}.source_document.content`, sd.content, { max: MAX_SOURCE_DOCUMENT_CHARS }) };
      }
      let revise: PresentationInput["revise"];
      if (v.revise !== undefined) {
        const rv = v.revise;
        if (!isRecord(rv)) fail(`${where}.revise`, "צריך להיות { deck, issues }");
        onlyKeys(`${where}.revise`, rv, ["deck", "issues"]);
        if (!Array.isArray(rv.issues) || rv.issues.length === 0) fail(`${where}.revise.issues`, "רשימה לא ריקה");
        const issues = rv.issues.map((issue, i) => {
          if (!isRecord(issue) || !Object.values(issue).every((x) => typeof x === "string")) fail(`${where}.revise.issues[${i}]`, "אובייקט של מחרוזות (כמו fixList ב-lib/runs/steps.ts)");
          return issue as Record<string, string>;
        });
        revise = { deck: deck(`${where}.revise.deck`, rv.deck), issues };
      }
      // התקרות של הנתיב: נושא עד 3,000 (‏topic.length), קהל נקטע ב-300 — כאן סירוב, כדי שהמקרה לא ייקטע בשקט
      return { suite, value: {
        topic: str(`${where}.topic`, v.topic, { max: 3000, units: "utf16" }),
        count: count(`${where}.count`, v.count),
        audience: optionalStr(`${where}.audience`, v.audience, 300),
        project: project(`${where}.project`, v.project),
        ...(source ? { source_document: source } : {}),
        ...(revise ? { revise } : {}),
      } };
    }
    case "director": {
      onlyKeys(where, v, ["goal", "project", "documents"]);
      const proj = project(`${where}.project`, v.project);
      if (!proj) fail(`${where}.project`, "ה-Director רץ רק בפרויקט");
      const docs = v.documents ?? [];
      if (!Array.isArray(docs) || docs.length > 20) fail(`${where}.documents`, "רשימה של עד 20 שמות מסמכים (DIRECTOR_DOCUMENTS)");
      return { suite, value: { goal: str(`${where}.goal`, v.goal, { max: 2000 }), project: proj, documents: docs.map((d, i) => str(`${where}.documents[${i}]`, d, { max: 200 })) } };
    }
    case "writer": {
      onlyKeys(where, v, ["goal", "brief", "count", "acceptance", "project_title"]);
      if (typeof v.count !== "number" || !Number.isInteger(v.count) || v.count < 4 || v.count > 10) fail(`${where}.count`, "מספר שלם בין 4 ל-10 (כמו names.count בתוכנית)");
      return { suite, value: {
        goal: str(`${where}.goal`, v.goal, { max: 2000 }), brief: creativeBrief(`${where}.brief`, v.brief), count: v.count,
        acceptance: acceptance(`${where}.acceptance`, v.acceptance), projectTitle: str(`${where}.project_title`, v.project_title, { max: 200 }),
      } };
    }
    case "reviewer": {
      onlyKeys(where, v, ["goal", "task", "acceptance", "brief", "deck", "count"]);
      return { suite, value: {
        goal: str(`${where}.goal`, v.goal, { max: 2000 }), task: str(`${where}.task`, v.task, { max: 500 }),
        acceptance: acceptance(`${where}.acceptance`, v.acceptance), brief: creativeBrief(`${where}.brief`, v.brief),
        deck: deck(`${where}.deck`, v.deck), count: count(`${where}.count`, v.count),
      } };
    }
    case "inspiration":
      return { suite, value: inspirationInput(where, v) };
    case "art-director":
      onlyKeys(where, v, ["deck", "audience", "project", "assets"]);
      return { suite, value: { deck: deck(`${where}.deck`, v.deck), audience: optionalStr(`${where}.audience`, v.audience, 300), project: project(`${where}.project`, v.project), assets: designAssets(`${where}.assets`, v.assets) } };
    case "slide-designer": {
      onlyKeys(where, v, ["deck", "direction", "audience", "assets", "fix"]);
      const direction = validateDirection(v.direction);
      if (!direction.ok) fail(`${where}.direction`, `כיוון אמנותי תקין, כמו validateDirection (${direction.problems.slice(0, 3).join("; ")})`);
      const d = deck(`${where}.deck`, v.deck);
      return { suite, value: { deck: d, direction: direction.direction, audience: optionalStr(`${where}.audience`, v.audience, 300), assets: designAssets(`${where}.assets`, v.assets),
        ...(v.fix === undefined ? {} : { fix: slideDesignerFix(`${where}.fix`, v.fix, d.slides.length) }) } };
    }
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
      if (action !== "custom" && !isDocumentAction(action)) fail(`${where}.action`, `${DOCUMENT_ACTION_IDS.join(", ")} או custom`);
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
      onlyKeys(where, v, ["prompt", "style", "ratio", "project"]);
      if (typeof v.style !== "string" || !Object.hasOwn(IMAGE_STYLES, v.style)) fail(`${where}.style`, Object.keys(IMAGE_STYLES).join(", "));
      if (typeof v.ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, v.ratio)) fail(`${where}.ratio`, Object.keys(IMAGE_SIZES).join(", "));
      // הנתיב בודק prompt.length (יחידות UTF-16) מול 4,000, אחרי trim
      const prompt = str(`${where}.prompt`, v.prompt, { max: 4000, units: "utf16" }).trim();
      return { suite, value: { prompt, style: v.style as ImageStyle, ratio: v.ratio as ImageRatio, project: project(`${where}.project`, v.project) } };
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
