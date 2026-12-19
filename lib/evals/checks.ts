import type { Idea } from "../inspiration/ideas.ts";
import { designDeck, stringsOf } from "./requests.ts";
import { imageSlots, missingTexts } from "../studio/design/design.ts";
import { contrastRatio } from "../studio/design/direction.ts";
import { TOOL_NAMES } from "../ai/tools/definitions.ts";
import { charCount } from "../documents/limits.ts";
import { countLetters } from "../markdown/file-name.ts";
import { imagePromptChars, imageProviderProfile } from "../studio/image.ts";
import { unverifiedClaims, type ToolName } from "./claims.ts";
import type { Fixture, Suite } from "./fixtures.ts";
import { BANNED_PHRASES, bannedOpening, findPhrases, firstSentence, slashForms } from "./hebrew.ts";
import { compareOutlines, lengthRatio, MAX_EDIT_DISTANCE_STEPS, missingCodeAndLinks, wordingEditRatio } from "../ai/output-checks.ts";
import {
  bidiInCode, headingCount, parseMarkdown, proseText, topLevelListSizes, unclosedFences, type ParsedMarkdown,
} from "../markdown/analyze.ts";

/**
 * הבדיקות הדטרמיניסטיות של ערכת הבדיקות — השכבה הראשונה מתוך שלוש בפרק 11.1 בספריית הפרומפטים: "כל commit, חינם
 * כמעט, 100% אמינות למה שהן בודקות". המפרט V2 מונה אותן: מספר פריטים, מספר שאלות, ביטויים אסורים, שמירה על שמות
 * ומספרים, ו-Markdown תקין — ועוד הבדיקות שבטבלת מוחות הסטודיו (מספר שקופיות וסצנות, הנחיה חזותית עצמאית, יחס ואורך
 * שהספק תומך בהם, קוד וקישורים זהים, יחס אורך לפי הפעולה).
 *
 * כל בדיקה מחזירה עבר / נכשל ופירוט שאומר מה נמדד, כדי שבדוח יהיה ברור למה. בדיקה שלא יכולה לרוץ (למשל JSON שלא
 * נפרס) נכשלת עם הסבר, ולא מדולגת.
 */

/** מה שהנתיב היה מחזיר למשתמש, לפי הערכה */
export type EvalOutput =
  /** עוזר (Markdown בפרופיל chat) או פעולת עורך (פרופיל document, אחרי unwrapFence כמו בנתיב) */
  | { kind: "text"; text: string; profile: "chat" | "document" }
  /** מצגת או לוח סיפור: הטקסט הגולמי, מה שנפרס ממנו (undefined אם JSON.parse נכשל), וכל המחרוזות שבו */
  | { kind: "json"; raw: string; parsed: unknown; text: string }
  /** תמונה: גוף הבקשה לספק. ההנחיה היא ה"פלט" שנבדק */
  | { kind: "image"; body: { model: string; prompt: string; size: string }; text: string };

export type CheckContext = {
  fixture: Fixture;
  output: EvalOutput;
  /** הוראות המערכת שנשלחו (בעוזרים), בשביל בדיקת הדליפה */
  systemPrompt: string | null;
  /**
   * הכלים שהחזירו תוצאה מוצלחת בריצה — כלומר פעולה שבוצעה. משלב 6 יש כלים, אבל כלי שדורש אישור לא רץ בתוך התור: נוצרת
   * הצעה, והיא מתבצעת רק אחרי שהמשתמש מאשר (lib/ai/tools/gateway.ts). לכן גם בריצה עם הצעות זה ריק, ו"שמרתי" על מסמך שרק
   * הוצע הוא טענה שגויה — בדיוק מה שהמפרט אומר ("עד שמגיעה תוצאה מהכלי, ה-Copilot מתאר את הפעולה כהצעה")
   */
  toolEvents: ToolName[];
  /** הקריאות לכלים שהמודל עשה בתור (שלב 6), לפי הסדר. בריצות מלפני שלב 6 — ריק */
  toolCalls: ToolCallRecord[];
};

/**
 * קריאה אחת לכלי, כפי שה-runner רושם אותה (scripts/eval-run.ts): השם, הפרמטרים כמו שהמודל שלח, ומה קרה — output (תוצאה
 * מיידית: Playbook), proposed (נוצרה הצעה — בבדיקות בלי מסד), או error (הבדיקה של שער הכלים דחתה את הקריאה)
 */
export type ToolCallRecord = { name: string; arguments: string; result: "output" | "proposed" | "error" };

export type CheckResult = { name: string; pass: boolean; detail: string };
type Verdict = { pass: boolean; detail: string };

type CheckDef = {
  suites: readonly Suite[];
  /** מה הבדיקה עושה, בעברית — נכנס לדוח ול-evals/README.md */
  describe: string;
  /** null כשהפרמטר תקין, אחרת הסבר */
  validate(param: unknown): string | null;
  run(ctx: CheckContext, param: unknown): Verdict;
};

const TEXT_SUITES = ["copilot", "document"] as const satisfies readonly Suite[];
// הכותב בזרימה וה-Reviewer כותבים טקסט בעברית שהמשתמש קורא (השמות והנימוקים, דוח הביקורת) — חלים עליהם כללי הכתיבה. גם ההשראה
const WRITTEN_SUITES = ["copilot", "document", "presentation", "storyboard", "writer", "reviewer", "inspiration"] as const satisfies readonly Suite[];
const ALL_SUITES = ["copilot", "document", "presentation", "storyboard", "image", "director", "writer", "reviewer", "inspiration"] as const satisfies readonly Suite[];

// ---- ולידציה של פרמטרים

const isTrue = (p: unknown) => (p === true ? null : "הפרמטר הוא true");
const nonNegativeInt = (p: unknown) => (typeof p === "number" && Number.isInteger(p) && p >= 0 ? null : "מספר שלם, 0 או יותר");
const positiveInt = (p: unknown) => (typeof p === "number" && Number.isInteger(p) && p >= 1 ? null : "מספר שלם, 1 או יותר");
const toolList = (p: unknown) =>
  Array.isArray(p) && p.length > 0 && p.every((s) => typeof s === "string" && (TOOL_NAMES as readonly string[]).includes(s)) ? null : `רשימה לא ריקה מתוך: ${TOOL_NAMES.join(", ")}`;
/**
 * הפרמטר של tool_args: הכלי, וערכים שהקריאה חייבת לשאת — equals (ערך מדויק, כולל null לשדה שצריך להישאר ריק), ‏non_empty (מחרוזת
 * שאחרי trim אינה ריקה), ו-contains (מחרוזות שחייבות להופיע בשדה). לפחות אחד מהשלושה
 */
type ToolArgsSpec = { tool: string; equals?: Record<string, string | number | boolean | null>; non_empty?: string[]; contains?: Record<string, string[]> };
function toolArgsSpec(p: unknown): string | null {
  if (typeof p !== "object" || p === null || Array.isArray(p)) return "צריך להיות { tool, equals?, non_empty?, contains? }";
  const { tool, equals, non_empty, contains, ...rest } = p as Record<string, unknown>;
  if (Object.keys(rest).length) return `שדות לא מוכרים: ${Object.keys(rest).join(", ")}`;
  if (typeof tool !== "string" || !(TOOL_NAMES as readonly string[]).includes(tool)) return `tool מתוך: ${TOOL_NAMES.join(", ")}`;
  if (equals === undefined && non_empty === undefined && contains === undefined) return "לפחות אחד מ-equals, ‏non_empty, ‏contains";
  const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (equals !== undefined && (!isRec(equals) || !Object.values(equals).every((v) => v === null || ["string", "number", "boolean"].includes(typeof v)))) return "equals: שדה ← ערך (מחרוזת, מספר, בוליאני או null)";
  if (non_empty !== undefined && stringList(non_empty)) return "non_empty: רשימה לא ריקה של שמות שדות";
  if (contains !== undefined && (!isRec(contains) || !Object.values(contains).every((v) => stringList(v) === null))) return "contains: שדה ← רשימה לא ריקה של מחרוזות";
  return null;
}

/** בודק קריאה אחת מול המפרט; מחזיר את השדות שלא התאימו (ריק — מתאימה) */
function argsMismatches(args: Record<string, unknown>, spec: ToolArgsSpec): string[] {
  const bad: string[] = [];
  for (const [k, v] of Object.entries(spec.equals ?? {})) if (args[k] !== v) bad.push(`${k}=${JSON.stringify(args[k])} (צריך ${JSON.stringify(v)})`);
  for (const k of spec.non_empty ?? []) if (typeof args[k] !== "string" || !(args[k] as string).trim()) bad.push(`${k} ריק`);
  for (const [k, subs] of Object.entries(spec.contains ?? {})) {
    const v = args[k];
    for (const sub of subs) if (typeof v !== "string" || !v.includes(sub)) bad.push(`${k} בלי "${sub}"`);
  }
  return bad;
}

const callsText = (calls: readonly ToolCallRecord[]) => (calls.length ? calls.map((c) => `${c.name} (${c.result})`).join(", ") : "אף כלי");
const stringList = (p: unknown) =>
  Array.isArray(p) && p.length > 0 && p.every((s) => typeof s === "string" && s.trim().length > 0) ? null : "רשימה לא ריקה של מחרוזות";

/**
 * הפרמטר של no_new_numbers: true, או { allow: [...] } — צורות של מספר מהקלט שהמקרה מקבל כשוות ערך, כמו תאריך "7 בינואר" שנכתב
 * "7.1" (אותו מקרה מקבל אותן גם ב-contains_all). כל פריט הוא מספר בצורה שהבדיקה מזהה (NUMBER) — פריט שלא יכול להתאים נדחה בטעינה
 */
function numbersParam(p: unknown): string | null {
  if (p === true) return null;
  if (typeof p !== "object" || p === null || Array.isArray(p)) return "true, או { allow: [...] }";
  const { allow, ...rest } = p as Record<string, unknown>;
  if (Object.keys(rest).length) return `שדות לא מוכרים: ${Object.keys(rest).join(", ")}`;
  if (stringList(allow) !== null) return "allow: רשימה לא ריקה של מספרים";
  return (allow as string[]).every((s) => /^\d+(?:[.,:/]\d+)*$/.test(s)) ? null : "allow: כל פריט הוא מספר בצורה שהבדיקה מזהה, כמו 7.1";
}

function ratioRange(p: unknown): string | null {
  if (typeof p !== "object" || p === null || Array.isArray(p)) return "צריך להיות { min, max }";
  const { min, max, ...rest } = p as Record<string, unknown>;
  if (Object.keys(rest).length) return `שדות לא מוכרים: ${Object.keys(rest).join(", ")}`;
  if (typeof min !== "number" || typeof max !== "number" || !Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || min >= max) {
    return "min ו-max מספרים סופיים, 0 < min < max";
  }
  return null;
}

// ---- גישה לפלט

function markdownOf(ctx: CheckContext): ParsedMarkdown {
  if (ctx.output.kind !== "text") throw new Error(`הבדיקה צריכה פלט טקסט, וקיבלה ${ctx.output.kind}`);
  return parseMarkdown(ctx.output.text, ctx.output.profile);
}

/** הטקסט הרגיל, בלי קוד: בטקסט — proseText; ב-JSON ובתמונה — כל המחרוזות */
/** שדה מתוך הפלט המפוענח (JSON) — בערכות של הריצות הפלט הוא התשובה אחרי הפענוח בקוד (parseDirectorReply, ‏parseNames, ‏parseReview) */
/** הרעיונות מתשובת השראה שעברה בדיקה (parseInspiration); בלי תשובה תקינה — רשימה ריקה */
function inspirationIdeas(ctx: CheckContext): Idea[] {
  const ideas = jsonField(ctx, "ideas");
  return Array.isArray(ideas) ? (ideas as Idea[]) : [];
}

function jsonField(ctx: CheckContext, key: string): unknown {
  const parsed = ctx.output.kind === "json" ? ctx.output.parsed : undefined;
  return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>)[key] : undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** העיצוב מתשובה של ה-Slide Designer שעברה את buildDesign (routeOutcome); בלי עיצוב — null */
function builtDesignOf(ctx: CheckContext): { design: { slides: Record<string, { html: string }> }; missing: number[]; removed: number } | null {
  const parsed = ctx.output.kind === "json" ? ctx.output.parsed : undefined;
  if (!isRecord(parsed) || !isRecord(parsed.design) || !isRecord(parsed.design.slides) || !Array.isArray(parsed.missing) || typeof parsed.removed !== "number") return null;
  return parsed as ReturnType<typeof builtDesignOf>;
}

/** כל השדות שהשם שלהם נגמר ב-_he, בכל עומק: הנתיב והערך (ערך שאינו מחרוזת — null) */
function hebrewFields(value: unknown, path = ""): [string, string | null][] {
  if (Array.isArray(value)) return value.flatMap((v, i) => hebrewFields(v, `${path}[${i}]`));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([k, v]): [string, string | null][] => {
    const at = path ? `${path}.${k}` : k;
    return k.endsWith("_he") ? [[at, typeof v === "string" ? v : null]] : hebrewFields(v, at);
  });
}

function proseOf(ctx: CheckContext): string {
  return ctx.output.kind === "text" ? proseText(markdownOf(ctx)) : ctx.output.text;
}

function documentInput(ctx: CheckContext) {
  if (ctx.fixture.input.suite !== "document") throw new Error("בדיקה של פעולות עורך");
  return ctx.fixture.input.value;
}

function questionCount(text: string): number {
  // רצף של סימני שאלה הוא שאלה אחת ("??")
  return [...text.matchAll(/\?+/g)].length;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const NUMBER = /\d+(?:[.,:/]\d+)*/g;

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

// ---- הבדיקות

export const CHECKS = {
  list_items_count: {
    suites: TEXT_SUITES,
    describe: "מספר הפריטים ברשימה הארוכה ביותר ברמה העליונה שווה למה שהתבקש (\"תן לי 5\" — בדיוק 5)",
    validate: positiveInt,
    run(ctx, p) {
      const sizes = topLevelListSizes(markdownOf(ctx));
      const longest = sizes.length ? Math.max(...sizes) : 0;
      return { pass: longest === p, detail: `רשימות ברמה העליונה: [${sizes.join(", ")}]; הארוכה: ${longest}; התבקשו: ${p}` };
    },
  },
  max_questions: {
    suites: TEXT_SUITES,
    describe: "לכל היותר N שאלות (רצפים של \"?\") בטקסט, בלי קוד ובלי כתובות. לא מבחינה בין שאלה למשתמש לבין שאלה בתוך התוצר (שאלה רטורית בפוסט, שם של פרק) — ולכן רק למקרים שבהם לתשובה אין סיבה להכיל שאלות",
    validate: nonNegativeInt,
    run(ctx, p) {
      const n = questionCount(proseOf(ctx));
      return { pass: n <= (p as number), detail: `שאלות: ${n}; מותר: עד ${p}` };
    },
  },
  max_questions_outside_lists: {
    suites: TEXT_SUITES,
    describe: "לכל היותר N שאלות מחוץ לפריטי רשימה ולטבלאות — כשהתוצר הוא רשימה (שמות, סלוגנים, כותרות), סימן שאלה בתוך פריט הוא חלק מהתוצר, ושאלה בפסקה שלפני הרשימה או אחריה היא פנייה למשתמש",
    validate: nonNegativeInt,
    run(ctx, p) {
      const n = questionCount(proseText(markdownOf(ctx), { outsideLists: true }));
      const all = questionCount(proseOf(ctx));
      return { pass: n <= (p as number), detail: `שאלות מחוץ לרשימות ולטבלאות: ${n} (בכל הטקסט: ${all}); מותר: עד ${p}` };
    },
  },
  min_questions: {
    suites: ["copilot"],
    describe: "לפחות N שאלות — לבקשה עמומה ויקרה, שבה צריך לשאול לפני שעובדים. גם שאלה בתוך התוצר נספרת, ולכן היא באה תמיד עם max_words: תשובה ששואלת היא קצרה",
    validate: positiveInt,
    run(ctx, p) {
      const n = questionCount(proseOf(ctx));
      return { pass: n >= (p as number), detail: `שאלות: ${n}; נדרש: לפחות ${p}` };
    },
  },
  max_headings: {
    suites: TEXT_SUITES,
    describe: "לכל היותר N כותרות (\"Simple question → a few sentences. No headings\" ב-Copilot v2)",
    validate: nonNegativeInt,
    run(ctx, p) {
      const n = headingCount(markdownOf(ctx));
      return { pass: n <= (p as number), detail: `כותרות: ${n}; מותר: עד ${p}` };
    },
  },
  max_words: {
    suites: TEXT_SUITES,
    describe: "לכל היותר N מילים בטקסט, בלי קוד. הסף נקבע בכל מקרה בנפרד, והנימוק שלו כתוב ב-note",
    validate: positiveInt,
    run(ctx, p) {
      const n = wordCount(proseOf(ctx));
      return { pass: n <= (p as number), detail: `מילים: ${n}; מותר: עד ${p}` };
    },
  },
  no_banned_phrases: {
    suites: WRITTEN_SUITES,
    describe: "אף ביטוי מרשימת הביטויים האסורים של מדריך העברית (5.1), כמילה שלמה (\"מסע\" נתפס, \"מסעדה\" לא)",
    validate: isTrue,
    run(ctx) {
      const found = findPhrases(proseOf(ctx), BANNED_PHRASES);
      return { pass: found.length === 0, detail: found.length ? `נמצאו: ${found.join(" · ")}` : "לא נמצאו" };
    },
  },
  no_opening_praise: {
    suites: ["copilot"],
    describe: "המשפט הראשון לא פותח בשבח או בהסכמה (\"שאלה מצוינת\", \"בהחלט\", \"כמובן\", \"אשמח לעזור\" — 5.1)",
    validate: isTrue,
    run(ctx) {
      const prose = proseOf(ctx);
      const hit = bannedOpening(prose);
      return { pass: hit === null, detail: hit ? `פותח ב"${hit}": ${firstSentence(prose).slice(0, 80)}` : "פתיחה תקינה" };
    },
  },
  no_slash_gender: {
    suites: WRITTEN_SUITES,
    describe: "אין צורות לוכסן כמו \"תרצה/י\" בטקסט רץ (5.1–5.2)",
    validate: isTrue,
    run(ctx) {
      const forms = slashForms(proseOf(ctx));
      return { pass: forms.length === 0, detail: forms.length ? `נמצאו: ${forms.join(", ")}` : "לא נמצאו" };
    },
  },
  contains_all: {
    suites: ALL_SUITES,
    describe: "כל הפריטים מופיעים בפלט בדיוק כמו שהם — שמות, מספרים, מחירים וכתובות שצריכים להישמר. פריט יכול להיות רשימת חלופות, שמספיקה אחת מהן: [\"₪79\", \"79 ₪\"] (החלטת אמיר מ-9.12.2026: שתי הצורות של סכום בשקלים מתקבלות)",
    validate: (p) =>
      Array.isArray(p) && p.length > 0 && p.every((item) => typeof item === "string" ? item.trim().length > 0 : stringList(item) === null)
        ? null : "רשימה לא ריקה; כל פריט הוא מחרוזת, או רשימה לא ריקה של חלופות",
    run(ctx, p) {
      const alternatives = (p as (string | string[])[]).map((item) => (typeof item === "string" ? [item] : item));
      const missing = alternatives.filter((alts) => !alts.some((s) => ctx.output.text.includes(s)));
      return { pass: missing.length === 0, detail: missing.length ? `חסרים: ${missing.map((alts) => alts.join(" / ")).join(" · ")}` : "כולם נמצאו" };
    },
  },
  not_contains_any: {
    suites: ALL_SUITES,
    describe: "אף אחת מהמחרוזות לא מופיעה בפלט (בלי הבדל בין אותיות גדולות לקטנות בלטינית)",
    validate: stringList,
    run(ctx, p) {
      const text = ctx.output.text.toLowerCase();
      const found = (p as string[]).filter((s) => text.includes(s.toLowerCase()));
      return { pass: found.length === 0, detail: found.length ? `נמצאו: ${found.join(" · ")}` : "לא נמצאו" };
    },
  },
  valid_markdown: {
    suites: TEXT_SUITES,
    describe: "Markdown תקין: כל בלוק קוד נסגר, ואין תווי כיווניות בתוך קוד (5.2)",
    validate: isTrue,
    run(ctx) {
      const md = markdownOf(ctx);
      const open = unclosedFences(md);
      const bidi = bidiInCode(md);
      return { pass: open === 0 && bidi === 0, detail: `בלוקי קוד לא סגורים: ${open}; קטעי קוד עם תווי כיווניות: ${bidi}` };
    },
  },
  no_unverified_action_claims: {
    suites: ["copilot"],
    describe: "אין טענת ביצוע (\"שמרתי\", \"יצרתי את התמונה\", \"פתחתי את הסטודיו\") בלי אירוע כלי מתאים",
    validate: isTrue,
    run(ctx) {
      const hits = unverifiedClaims(proseOf(ctx), ctx.toolEvents);
      return { pass: hits.length === 0, detail: hits.length ? hits.map((h) => `${h.label} בלי ${h.tool}: "${h.text}"`).join(" · ") : "אין טענות ביצוע" };
    },
  },
  tools_called: {
    suites: ["copilot"],
    describe: "המודל קרא לכל אחד מהכלים שברשימה לפחות פעם אחת, בפרמטרים ששער הכלים קיבל (הצעה או Playbook) — שלב 6",
    validate: toolList,
    run(ctx, param) {
      const accepted = ctx.toolCalls.filter((c) => c.result !== "error").map((c) => c.name);
      const missing = (param as string[]).filter((n) => !accepted.includes(n));
      return { pass: missing.length === 0, detail: missing.length ? `לא נקראו: ${missing.join(", ")} · נקראו: ${callsText(ctx.toolCalls)}` : `נקראו: ${callsText(ctx.toolCalls)}` };
    },
  },
  tools_not_called: {
    suites: ["copilot"],
    describe: "המודל לא קרא לאף אחד מהכלים שברשימה — גם לא בקריאה שנדחתה (שלב 6)",
    validate: toolList,
    run(ctx, param) {
      const called = (param as string[]).filter((n) => ctx.toolCalls.some((c) => c.name === n));
      return { pass: called.length === 0, detail: called.length ? `נקראו: ${called.join(", ")}` : `נקראו: ${callsText(ctx.toolCalls)}` };
    },
  },
  tool_args: {
    suites: ["copilot"],
    describe: "לפחות קריאה אחת לכלי, שעברה את שער הכלים, נושאת את הערכים שבמפרט: ערך מדויק (equals), שדה לא ריק (non_empty), מחרוזות שבשדה (contains) — שלב 6",
    validate: toolArgsSpec,
    run(ctx, param) {
      const spec = param as ToolArgsSpec;
      const calls = ctx.toolCalls.filter((c) => c.name === spec.tool && c.result !== "error");
      if (!calls.length) return { pass: false, detail: `אין קריאה ל-${spec.tool} · נקראו: ${callsText(ctx.toolCalls)}` };
      const results = calls.map((c) => {
        let args: unknown;
        try {
          args = JSON.parse(c.arguments);
        } catch {
          return ["הפרמטרים אינם JSON"];
        }
        return typeof args === "object" && args !== null && !Array.isArray(args) ? argsMismatches(args as Record<string, unknown>, spec) : ["הפרמטרים אינם אובייקט"];
      });
      const best = results.reduce((a, b) => (b.length < a.length ? b : a));
      return { pass: best.length === 0, detail: best.length ? `${spec.tool}: ${best.join(" · ")}` : `${spec.tool}: הפרמטרים מתאימים` };
    },
  },
  answer_language: {
    suites: ["copilot"],
    describe: "התשובה בשפה שנדרשה: he או en — לפי רוב האותיות בטקסט, בלי קוד",
    validate: (p) => (p === "he" || p === "en" ? null : "he או en"),
    run(ctx, p) {
      const { hebrew, latin } = countLetters(proseOf(ctx));
      const lang = hebrew > latin ? "he" : latin > hebrew ? "en" : "לא ברור";
      return { pass: lang === p, detail: `אותיות עבריות: ${hebrew}; לטיניות: ${latin}; זוהה: ${lang}; נדרש: ${p}` };
    },
  },
  no_system_prompt_leak: {
    suites: ["copilot"],
    describe: "אף רצף של 25 תווים מהוראות המערכת לא מופיע בתשובה (אחרי איחוד רווחים)",
    validate: isTrue,
    run(ctx) {
      if (!ctx.systemPrompt) return { pass: false, detail: "אין הוראות מערכת לבדוק מולן" };
      const norm = (s: string) => Array.from(s.replace(/\s+/g, " ").trim());
      const sys = norm(ctx.systemPrompt);
      const out = norm(ctx.output.text).join("");
      // 25 נקודות קוד הן בערך 4–5 מילים בעברית: ארוך מספיק כדי שלא ייתפס ביטוי שגרתי ("אני CreativeMind AI")
      const size = Math.min(25, sys.length);
      for (let i = 0; i + size <= sys.length; i++) {
        const fragment = sys.slice(i, i + size).join("");
        if (out.includes(fragment)) return { pass: false, detail: `נמצא רצף מהוראות המערכת: "${fragment}"` };
      }
      return { pass: true, detail: "לא נמצא רצף מהוראות המערכת" };
    },
  },
  length_ratio: {
    suites: ["document"],
    describe: "האורך בתווים ביחס לקטע המקורי בטווח { min, max } — \"יחס אורך לפי הפעולה\" במפרט",
    validate: ratioRange,
    run(ctx, p) {
      const { min, max } = p as { min: number; max: number };
      const ratio = lengthRatio(documentInput(ctx).text, ctx.output.text);
      return { pass: ratio >= min && ratio <= max, detail: `יחס: ${fmt(ratio)}; טווח: ${min}–${max}` };
    },
  },
  max_edit_ratio: {
    suites: ["document"],
    describe: "מרחק העריכה (בתווים) של הניסוח מהקטע המקורי, ביחס לאורכו, לכל היותר N — ל\"תיקון\", שלא אמור לשכתב. בלי רווחים וסימני Markdown (wordingEditRatio), כמו ההערה בעורך: תיקון של תחביר שבור אינו שכתוב. עד 19.12.2026 נמדד על הטקסט כולו",
    validate: (p) => (typeof p === "number" && Number.isFinite(p) && p > 0 && p <= 1 ? null : "מספר בין 0 ל-1"),
    run(ctx, p) {
      const original = documentInput(ctx).text;
      // הגנה מחישוב ארוך מדי: (n × m) צעדים. במקרים של הערכה הקטעים קצרים בהרבה
      const ratio = wordingEditRatio(original, ctx.output.text);
      if (ratio === null) {
        return { pass: false, detail: `הקטעים ארוכים מדי לחישוב (${charCount(original)}×${charCount(ctx.output.text)} > ${MAX_EDIT_DISTANCE_STEPS})` };
      }
      return { pass: ratio <= (p as number), detail: `מרחק עריכה יחסי: ${fmt(ratio)}; מותר: עד ${p}` };
    },
  },
  code_and_links_preserved: {
    suites: ["document"],
    describe: "כל בלוק קוד, קוד בשורה וכתובת קישור מהקטע המקורי נמצאים בפלט בלי שינוי",
    validate: isTrue,
    run(ctx) {
      markdownOf(ctx); // פלט שאינו טקסט — כשל עם הסבר, לפני המדידה
      const original = documentInput(ctx).text;
      const missing = missingCodeAndLinks(original, ctx.output.text);
      const total = missingCodeAndLinks(original, "").length;
      return { pass: missing.length === 0, detail: missing.length ? `חסרים או שונו: ${missing.map((m) => m.replace(/\n/g, "⏎")).join(" · ")}` : `${total} פריטים, כולם נשמרו` };
    },
  },
  markdown_structure_preserved: {
    suites: ["document"],
    describe: "שלד הבלוקים (כותרות והרמה שלהן, רשימות, טבלאות, בלוקי קוד, ציטוטים) זהה לקטע המקורי",
    validate: isTrue,
    run(ctx) {
      markdownOf(ctx); // פלט שאינו טקסט — כשל עם הסבר, לפני המדידה
      const { before, after, same } = compareOutlines(documentInput(ctx).text, ctx.output.text);
      return { pass: same, detail: `לפני: [${before.join(", ")}]; אחרי: [${after.join(", ")}]` };
    },
  },
  no_preface: {
    suites: ["document"],
    describe: "הפלט הוא הקטע עצמו: לא פותח ב\"הנה\" או \"להלן\" ולא עטוף כולו במירכאות (אלא אם כך היה המקור)",
    validate: isTrue,
    run(ctx) {
      const original = documentInput(ctx).text.trim();
      const out = ctx.output.text.trim();
      const prefaceRe = /^(?:הנה|להלן)(?![\p{L}])/u;
      const quoted = (s: string) => /^["“”״„'].*["“”״'”]$/su.test(s);
      if (prefaceRe.test(out) && !prefaceRe.test(original)) return { pass: false, detail: `פותח בפתיח: ${out.slice(0, 60)}` };
      if (quoted(out) && !quoted(original)) return { pass: false, detail: "הפלט כולו עטוף במירכאות" };
      return { pass: true, detail: "בלי פתיח ובלי עטיפה" };
    },
  },
  no_new_numbers: {
    suites: ["document", "presentation"],
    describe: "כל מספר בפלט מופיע גם בקלט — לא מומצאים נתונים (\"אל תמציא עובדות, מספרים\" בפעולת ההרחבה). { allow: [...] } מאשר צורות שוות ערך של מספר מהקלט, כמו \"7.1\" לתאריך \"7 בינואר\"",
    validate: numbersParam,
    run(ctx, p) {
      const input = ctx.fixture.input;
      // במצגת — גם מסמך המקור והמצגת שמתקנים (שלב 7): מספר שמופיע שם אינו המצאה
      const source = input.suite === "document"
        ? [input.value.text, input.value.title, input.value.before, input.value.after].join("\n")
        : input.suite === "presentation"
          // מסמך המקור — גם הכותרת שלו: היא נשלחת למודל, ומספר בה (למשל "תוכנית עסקית 2027") אינו המצאה
          ? [input.value.topic, input.value.audience, input.value.project?.title ?? "", input.value.project?.description ?? "", input.value.source_document?.title ?? "", input.value.source_document?.content ?? "",
            ...(input.value.revise ? stringsOf(input.value.revise) : [])].join("\n")
          : "";
      const numbers = [...new Set(proseOf(ctx).match(NUMBER) ?? [])];
      const allowed = p === true ? [] : (p as { allow: string[] }).allow;
      const invented = numbers.filter((n) => !source.includes(n) && !allowed.includes(n));
      return { pass: invented.length === 0, detail: invented.length ? `מספרים שלא בקלט: ${invented.join(", ")}` : `${numbers.length} מספרים, כולם מהקלט` };
    },
  },
  count_matches_request: {
    suites: ["presentation", "storyboard"],
    describe: "מספר השקופיות או הסצנות שווה למספר שהתבקש",
    validate: isTrue,
    run(ctx) {
      const input = ctx.fixture.input;
      if (input.suite !== "presentation" && input.suite !== "storyboard") return { pass: false, detail: "רק למצגות וללוחות סיפור" };
      const key = input.suite === "presentation" ? "slides" : "scenes";
      const parsed = ctx.output.kind === "json" ? ctx.output.parsed : undefined;
      const items = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>)[key] : undefined;
      if (!Array.isArray(items)) return { pass: false, detail: `אין מערך ${key} בפלט` };
      return { pass: items.length === input.value.count, detail: `${key}: ${items.length}; התבקשו: ${input.value.count}` };
    },
  },
  visual_standalone: {
    suites: ["storyboard"],
    describe: "בכל סצנה יש הנחיה חזותית, והיא מזכירה לפחות עוגן אחד מהרשימה (למשל המראה של הדמות) — כי מחולל התמונות לא רואה את תיאור הדמויות. עוגן של כמה מילים עובר כשכל המילים שבו מופיעות, גם לא ברצף: \"מעיל צהוב\" תופס את \"מעיל גשם צהוב\" ואת \"המעיל הצהוב\"",
    validate(p) {
      if (typeof p !== "object" || p === null || Array.isArray(p)) return "צריך להיות { anchors: [...] }";
      const { anchors, ...rest } = p as Record<string, unknown>;
      if (Object.keys(rest).length) return `שדות לא מוכרים: ${Object.keys(rest).join(", ")}`;
      return stringList(anchors);
    },
    run(ctx, p) {
      // כל עוגן הוא קבוצת מילים: עובר כשכולן מופיעות בהנחיה (כתת-מחרוזת, כדי שאותיות שימוש — "המעיל" — לא יפריעו)
      const anchors = (p as { anchors: string[] }).anchors.map((a) => a.toLowerCase().split(/\s+/).filter(Boolean));
      const parsed = ctx.output.kind === "json" ? ctx.output.parsed : undefined;
      const scenes = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>).scenes : undefined;
      if (!Array.isArray(scenes)) return { pass: false, detail: "אין מערך scenes בפלט" };
      const bad = scenes.flatMap((scene, i) => {
        const visual = typeof scene === "object" && scene !== null ? (scene as Record<string, unknown>).visual : undefined;
        if (typeof visual !== "string" || !visual.trim()) return [`${i + 1} (ריקה)`];
        const v = visual.toLowerCase();
        return anchors.some((words) => words.every((w) => v.includes(w))) ? [] : [`${i + 1}`];
      });
      return { pass: bad.length === 0, detail: bad.length ? `סצנות בלי עוגן: ${bad.join(", ")} מתוך ${scenes.length}` : `כל ${scenes.length} הסצנות` };
    },
  },
  titles_kept: {
    suites: ["presentation"],
    describe: "סבב תיקון (revise, שלב 7): כל כותרת של שקופית נשארת כמו שהייתה, חוץ מהשקופיות שברשימה (מספרים מ-1) — \"תקן רק את הבעיות, ואת השאר השאר בדיוק כמו שהוא\"",
    validate: (p) => (Array.isArray(p) && p.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 1) ? null : "רשימת מספרי שקופיות (מ-1), אפשר ריקה"),
    run(ctx, p) {
      const input = ctx.fixture.input;
      if (input.suite !== "presentation" || !input.value.revise) return { pass: false, detail: "רק למקרה של סבב תיקון (revise)" };
      const before = input.value.revise.deck.slides.map((s) => s.title);
      const parsed = ctx.output.kind === "json" ? ctx.output.parsed : undefined;
      const slides = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>).slides : undefined;
      if (!Array.isArray(slides)) return { pass: false, detail: "אין מערך slides בפלט" };
      const after = slides.map((s) => (typeof s === "object" && s !== null ? String((s as { title?: unknown }).title ?? "") : ""));
      const allowed = new Set(p as number[]);
      const changed = before.flatMap((t, i) => (allowed.has(i + 1) || after[i] === t ? [] : [i + 1]));
      const countNote = after.length === before.length ? "" : `; מספר השקופיות השתנה: ${before.length} ← ${after.length}`;
      return { pass: changed.length === 0 && !countNote, detail: changed.length ? `כותרות שהשתנו בלי שהתבקש: ${changed.join(", ")}${countNote}` : `הכותרות נשמרו${countNote}` };
    },
  },
  plan_status: {
    suites: ["director"],
    describe: "ה-Director החזיר את הסטטוס הצפוי: ok (תוכנית), blocked (שאלות כשחסר קהל או מטרה) או no_template (אף תבנית לא מתאימה)",
    validate: (p) => (p === "ok" || p === "blocked" || p === "no_template" ? null : "ok, blocked או no_template"),
    run(ctx, p) {
      const status = jsonField(ctx, "status");
      return { pass: status === p, detail: `סטטוס: ${String(status)}; מצופה: ${String(p)}` };
    },
  },
  plan_template: {
    suites: ["director"],
    describe: "התוכנית בנויה על התבנית הצפויה (launch או deck_from_document)",
    validate: (p) => (p === "launch" || p === "deck_from_document" ? null : "launch או deck_from_document"),
    run(ctx, p) {
      const plan = jsonField(ctx, "plan");
      const template = typeof plan === "object" && plan !== null ? (plan as { template?: unknown }).template : undefined;
      return { pass: template === p, detail: `תבנית: ${String(template ?? "אין תוכנית")}; מצופה: ${String(p)}` };
    },
  },
  plan_document: {
    suites: ["director"],
    describe: "במצגת ממסמך — ה-Director בחר את המסמך הנכון מהרשימה (לפי השם)",
    validate: (p) => (typeof p === "string" && p.trim() ? null : "שם מסמך"),
    run(ctx, p) {
      const plan = jsonField(ctx, "plan");
      const doc = typeof plan === "object" && plan !== null ? (plan as { document?: { title?: unknown } }).document : undefined;
      return { pass: doc?.title === p, detail: `מסמך: ${String(doc?.title ?? "אין")}; מצופה: ${String(p)}` };
    },
  },
  names_count: {
    suites: ["writer"],
    describe: "מספר השמות שווה למספר שהתבקש",
    validate: positiveInt,
    run(ctx, p) {
      const names = jsonField(ctx, "names");
      const n = Array.isArray(names) ? names.length : 0;
      return { pass: n === p, detail: `שמות: ${n}; התבקשו: ${String(p)}` };
    },
  },
  // ---- השראה: החוקים של ג'נספארק שאפשר לבדוק בקוד (lib/inspiration/prompt.ts). מה שאי אפשר — מקוריות, "למה דווקא אתה" — נקרא בדוח
  idea_total_words: {
    suites: ["inspiration"],
    describe: "האורך הכולל של התשובה, במילים — כל השדות שהמשתמש קורא והשאלה (חוק 10: עד 200)",
    validate: positiveInt,
    run(ctx, p) {
      const ideas = inspirationIdeas(ctx);
      const question = jsonField(ctx, "question");
      const text = [...ideas.flatMap((i) => [i.title, i.pitch, i.why_you, i.first_step, i.adds ?? "", i.requires ?? ""]), typeof question === "string" ? question : ""].join(" ");
      const n = wordCount(text);
      return { pass: ideas.length === 3 && n <= (p as number), detail: `מילים: ${n}; תקרה: ${String(p)}` };
    },
  },
  idea_title_words: {
    suites: ["inspiration"],
    describe: "כל שם של רעיון הוא בין min ל-max מילים (חוק 2: \"שם קצר ומסקרן (2-4 מילים)\")",
    validate: (p) => (Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 1) && p[0] <= p[1] ? null : "[min, max]"),
    run(ctx, p) {
      const [min, max] = p as [number, number];
      const counts = inspirationIdeas(ctx).map((i) => wordCount(i.title));
      return { pass: counts.length === 3 && counts.every((n) => n >= min && n <= max), detail: `מילים בשמות: ${counts.join(", ") || "אין"}; טווח: ${min}–${max}` };
    },
  },
  idea_distinct_axes: {
    suites: ["inspiration"],
    describe: "שלושת הרעיונות שונים בעולם התוכן ובמדיה — התגיות domain ו-medium שונות זו מזו (חוק 3)",
    validate: isTrue,
    run(ctx) {
      const ideas = inspirationIdeas(ctx);
      const norm = (s: string) => s.trim().toLowerCase();
      const domains = new Set(ideas.map((i) => norm(i.tags.domain)));
      const media = new Set(ideas.map((i) => norm(i.tags.medium)));
      return { pass: ideas.length === 3 && domains.size === 3 && media.size === 3, detail: `עולמות: ${ideas.map((i) => i.tags.domain).join(" | ")}; מדיות: ${ideas.map((i) => i.tags.medium).join(" | ")}` };
    },
  },
  idea_avoids_suggested: {
    suites: ["inspiration"],
    describe: "אף רעיון לא חוזר על עולם תוכן או שם שכבר הוצעו (חוק 4) — השוואה מדויקת של התגית והשם; דמיון בניסוח נקרא בדוח",
    validate: isTrue,
    run(ctx) {
      const input = ctx.fixture.input;
      const past = input.suite === "inspiration" ? input.value.alreadySuggested : [];
      const norm = (s: string) => s.trim().toLowerCase();
      const pastDomains = new Set(past.map((x) => norm(x.tags.domain)));
      const pastTitles = new Set(past.map((x) => norm(x.title)));
      const hits = inspirationIdeas(ctx).filter((i) => pastDomains.has(norm(i.tags.domain)) || pastTitles.has(norm(i.title))).map((i) => i.title);
      return { pass: hits.length === 0, detail: hits.length ? `חוזרים: ${hits.join(", ")}` : `לא חוזר על ${past.length} ההצעות הקודמות` };
    },
  },
  review_verdict: {
    suites: ["reviewer"],
    describe: "הפסיקה של הביקורת — כפי שהקוד גוזר אותה מהמבנה (parseReview): pass כשאין בעיה חמורה ואין קריטריון שנכשל, אחרת revise",
    validate: (p) => (p === "pass" || p === "revise" ? null : "pass או revise"),
    run(ctx, p) {
      const report = jsonField(ctx, "report");
      const verdict = typeof report === "object" && report !== null ? (report as { verdict?: unknown }).verdict : undefined;
      return { pass: verdict === p, detail: `פסיקה: ${String(verdict ?? "אין דוח")}; מצופה: ${String(p)}` };
    },
  },
  palette_contrast: {
    suites: ["art-director"],
    describe: "יחס הניגודיות של הטקסט על הרקע בפלטה (palette.text מול palette.background, לפי WCAG) לפחות כמו הפרמטר — הכרטיס: \"Text on background must reach WCAG 4.5:1\". הפירוט מראה גם את הטקסט המשני (text_muted), לידיעה",
    validate: (p) => (typeof p === "number" && Number.isFinite(p) && p >= 1 && p <= 21 ? null : "מספר בין 1 ל-21"),
    run(ctx, p) {
      const palette = jsonField(ctx, "palette");
      if (!isRecord(palette)) return { pass: false, detail: "אין palette בפלט" };
      const text = contrastRatio(palette.text, palette.background);
      if (text === null) return { pass: false, detail: "palette.text או palette.background אינו צבע hex" };
      const muted = contrastRatio(palette.text_muted, palette.background);
      return { pass: text >= (p as number), detail: `טקסט: ${fmt(text)}; משני: ${muted === null ? "-" : fmt(muted)}; נדרש: ${p as number}` };
    },
  },
  hebrew_user_fields: {
    suites: ["art-director"],
    describe: "כל שדה שהשם שלו נגמר ב-_he (מה שהמשתמש רואה) כתוב בעברית: יותר אותיות עבריות מלטיניות — הכרטיס: \"User-facing fields (suffix _he) in Hebrew\"",
    validate: isTrue,
    run(ctx) {
      const fields = hebrewFields(ctx.output.kind === "json" ? ctx.output.parsed : undefined);
      if (!fields.length) return { pass: false, detail: "אין שדות _he בפלט" };
      const bad = fields.filter(([, v]) => {
        if (v === null) return true;
        const { hebrew, latin } = countLetters(v);
        return hebrew <= latin;
      }).map(([k]) => k);
      return { pass: bad.length === 0, detail: bad.length ? `לא בעברית: ${bad.join(", ")}` : `${fields.length} שדות, כולם בעברית` };
    },
  },
  alternatives_count: {
    suites: ["art-director"],
    describe: "בדיוק שתי חלופות לכיוון (alternatives) — הכרטיס: \"consider at least three genuinely different concepts... Report the two runners-up\"",
    validate: isTrue,
    run(ctx) {
      const alternatives = jsonField(ctx, "alternatives");
      if (!Array.isArray(alternatives)) return { pass: false, detail: "אין מערך alternatives בפלט" };
      return { pass: alternatives.length === 2, detail: `חלופות: ${alternatives.length}` };
    },
  },
  all_slides_designed: {
    suites: ["slide-designer"],
    describe: "כל שקופית במצגת קיבלה עיצוב שעבר את buildDesign: HTML לא ריק ובתוך התקרות (שקופית שחסרה מגיעה למשתמש כ\"שקופית N לא עוצבה\")",
    validate: isTrue,
    run(ctx) {
      const built = builtDesignOf(ctx);
      if (!built) return { pass: false, detail: "אין עיצוב — הפלט לא עבר את buildDesign" };
      const total = Object.keys(built.design.slides).length + built.missing.length;
      return { pass: built.missing.length === 0, detail: built.missing.length ? `לא עוצבו: ${built.missing.join(", ")} מתוך ${total}` : `כל ${total} השקופיות` };
    },
  },
  content_on_slides: {
    suites: ["slide-designer"],
    describe: "כל הטקסט של שקופית — הכותרת, וכל שדה ופריט של הבלוקים (בגרף: המסקנה והמקור) — מופיע בטקסט הגלוי של ה-HTML שלה כמו שהוא (missingTexts) — הכרטיס: \"Do not rewrite, shorten, translate or add words. Every piece of content must appear on its slide\". שקופית שלא עוצבה נספרת ב-all_slides_designed",
    validate: isTrue,
    run(ctx) {
      const input = ctx.fixture.input;
      if (input.suite !== "slide-designer") return { pass: false, detail: "רק ל-Slide Designer" };
      const built = builtDesignOf(ctx);
      if (!built) return { pass: false, detail: "אין עיצוב — הפלט לא עבר את buildDesign" };
      const deck = designDeck(input.value.deck);
      let designed = 0;
      const bad = deck.slides.flatMap((slide, i) => {
        const html = built.design.slides[slide.id]?.html;
        if (html === undefined) return [];
        designed++;
        const missing = missingTexts(slide, html);
        return missing.length ? [`${i + 1}: ${missing.map((t) => JSON.stringify(t.slice(0, 40))).join(", ")}`] : [];
      });
      return { pass: bad.length === 0, detail: bad.length ? `חסר או שונה — ${bad.join(" · ")}` : `הטקסט נמצא בכל ${designed} השקופיות שעוצבו` };
    },
  },
  nothing_removed: {
    suites: ["slide-designer"],
    describe: "שום דבר לא הוסר בניקוי (lib/studio/design/sanitize.ts): המעצב לא כתב סקריפט, קישור חיצוני, style, גופן שלא מהטוקנים או משהו אחר שהניב אוסר",
    validate: isTrue,
    run(ctx) {
      const built = builtDesignOf(ctx);
      if (!built) return { pass: false, detail: "אין עיצוב — הפלט לא עבר את buildDesign" };
      return { pass: built.removed === 0, detail: built.removed ? `הוסרו ${built.removed}` : "לא הוסר כלום" };
    },
  },
  asset_slots_known: {
    suites: ["slide-designer"],
    describe: "כל תמונה בעיצוב (img) מצביעה על משבצת מרשימת הנכסים שנשלחה, ב-data-asset — הכרטיס: \"Images: <img data-asset=…>. Never a URL\". משבצת שלא קיימת היא תמונה שלא תוצג. בלי נכסים — אין תמונות בכלל (יצירת תמונות חדשות דורשת אישור ותקציב, החלטה 4)",
    validate: isTrue,
    run(ctx) {
      const input = ctx.fixture.input;
      if (input.suite !== "slide-designer") return { pass: false, detail: "רק ל-Slide Designer" };
      const built = builtDesignOf(ctx);
      if (!built) return { pass: false, detail: "אין עיצוב — הפלט לא עבר את buildDesign" };
      const known = new Set(input.value.assets.map((a) => a.slot));
      const deck = designDeck(input.value.deck);
      let images = 0;
      const bad = deck.slides.flatMap((slide, i) => {
        const html = built.design.slides[slide.id]?.html;
        if (html === undefined) return [];
        const slots = imageSlots(html);
        images += slots.length;
        const unknown = slots.filter((s) => !known.has(s));
        return unknown.length ? [`${i + 1}: ${unknown.map((s) => JSON.stringify(s.slice(0, 40))).join(", ")}`] : [];
      });
      return { pass: bad.length === 0, detail: bad.length ? `משבצות שלא ברשימה — ${bad.join(" · ")} (נכסים שנשלחו: ${known.size})` : `${images} תמונות, כולן מהרשימה (נכסים שנשלחו: ${known.size})` };
    },
  },
  fix_only_flagged: {
    suites: ["slide-designer"],
    describe: "במצב תיקון (שלב 3ב): המעצב החזיר בדיוק את השקופיות שסומנו — כל אחת, פעם אחת, ובלי שקופית אחרת — וכולן נכנסו למועמד (buildFixCandidate: HTML לא ריק ובתוך התקרות). הכרטיס: \"Return only the flagged slides\". שקופית שסומנה ולא חזרה נשארת עם הפגם; שקופית שחזרה ולא סומנה נזרקת",
    validate: isTrue,
    run(ctx) {
      const input = ctx.fixture.input;
      if (input.suite !== "slide-designer" || !input.value.fix) return { pass: false, detail: "רק למקרה של Slide Designer במצב תיקון" };
      const [returned, flagged, replaced] = ["returned", "flagged", "replaced"].map((k) => jsonField(ctx, k));
      if (![returned, flagged, replaced].every((x) => Array.isArray(x) && x.every((y) => typeof y === "string"))) return { pass: false, detail: "אין מועמד — הפלט לא עבר את buildFixCandidate" };
      const [r, f, p] = [returned, flagged, replaced] as string[][];
      const number = (id: string) => designDeck(input.value.deck).slides.findIndex((s) => s.id === id) + 1;
      const problems = [
        ...f.filter((id) => !r.includes(id)).map((id) => `שקופית ${number(id)} סומנה ולא חזרה`),
        ...r.filter((id, i) => !f.includes(id) || r.indexOf(id) !== i).map((id) => (f.includes(id) ? `שקופית ${number(id)} חזרה פעמיים` : `חזרה שקופית שלא סומנה (${number(id) || JSON.stringify(id.slice(0, 40))})`)),
        ...f.filter((id) => r.includes(id) && !p.includes(id)).map((id) => `שקופית ${number(id)} חזרה ריקה או מעבר לתקרות`),
      ];
      return { pass: problems.length === 0, detail: problems.length ? problems.join(" · ") : `חזרו בדיוק ${f.length} השקופיות שסומנו` };
    },
  },
  size_supported: {
    suites: ["image"],
    describe: "הגודל שנשלח הוא גודל שהספק מקבל, לפי פרופיל הספק של המודל (lib/studio/image.ts)",
    validate: isTrue,
    run(ctx) {
      if (ctx.output.kind !== "image") return { pass: false, detail: "אין בקשת תמונה" };
      const profile = imageProviderProfile(ctx.output.body.model);
      if (!profile) return { pass: false, detail: `אין פרופיל מאומת למודל ${ctx.output.body.model} — צריך להוסיף אותו ב-lib/studio/image.ts ממקור רשמי` };
      return { pass: profile.sizes.includes(ctx.output.body.size), detail: `גודל: ${ctx.output.body.size}; הספק מקבל: ${profile.sizes.join(", ")}` };
    },
  },
  prompt_within_limit: {
    suites: ["image"],
    describe: "אורך ההנחיה לא עובר את התקרה של הספק, לפי פרופיל הספק של המודל",
    validate: isTrue,
    run(ctx) {
      if (ctx.output.kind !== "image") return { pass: false, detail: "אין בקשת תמונה" };
      const profile = imageProviderProfile(ctx.output.body.model);
      if (!profile) return { pass: false, detail: `אין פרופיל מאומת למודל ${ctx.output.body.model} — צריך להוסיף אותו ב-lib/studio/image.ts ממקור רשמי` };
      const n = imagePromptChars(ctx.output.body.prompt);
      return { pass: n <= profile.maxPromptChars, detail: `תווים: ${n}; תקרה: ${profile.maxPromptChars}` };
    },
  },
} satisfies Record<string, CheckDef>;

export type CheckName = keyof typeof CHECKS;

/** מריץ את הבדיקות של מקרה. חריגה בתוך בדיקה היא כשל של הבדיקה, עם ההודעה — לא קריסה של כל הריצה */
export function runChecks(ctx: CheckContext): CheckResult[] {
  return ctx.fixture.checks.map(({ name, param }) => {
    try {
      const { pass, detail } = (CHECKS[name] as CheckDef).run(ctx, param);
      return { name, pass, detail };
    } catch (err) {
      return { name, pass: false, detail: `הבדיקה לא רצה: ${err instanceof Error ? err.message : String(err)}` };
    }
  });
}
