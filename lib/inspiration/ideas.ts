import { charCount } from "../documents/limits.ts";

/** מסך הבית או עמוד פרויקט. מוגדר כאן, בקובץ הטהור, כדי שקוד הדפדפן שמייבא מכאן לא יגיע לשכבת הפרומפטים (lib/prompts) */
export type InspirationMode = "home" | "project";

/**
 * רעיון — מה שהמודל מחזיר, אחרי בדיקה (parseInspiration), ומה שהדפדפן מקבל (IdeaView). קובץ טהור בלי תלויות בשרת: גם הדפדפן
 * מייבא ממנו את הטיפוסים ואת isIdeaView.
 *
 * התקרות: מסרבים לרעיון ארוך מדי, לא חותכים (U3) — חיתוך היה מוריד את סוף המשפט או את הצעד הראשון. אותן תקרות בבדיקה במסד
 * (supabase/schema.sql, הטבלה ideas), כך שרעיון שעבר כאן נשמר שם. נמדד מול המודל האמיתי (10.12.2026, 144 רעיונות ב-evals/runs/
 * 2026-12-10-stage-inspiration ו-2026-12-10-inspiration-repeat*): הארוכים ביותר — שם 20 תווים, תיאור 173, "למה זה מתאים" 101, צעד ראשון
 * 108, adds ‏36, ‏requires ‏24, תגית 30, שאלה 46. כל תקרה לפחות פי 2.5 מזה: תשובה שנדחית עולה למשתמש קריאה שלמה, ולכן השוליים נדיבים.
 */
export const IDEA_LIMITS = { title: 80, pitch: 600, why_you: 300, first_step: 300, adds: 300, requires: 300, tag: 80, question: 300 } as const;

export type IdeaTags = { domain: string; medium: string; emotion: string };

export type Idea = {
  title: string;
  pitch: string;
  why_you: string;
  first_step: string;
  /** רק במצב פרויקט: מה זה מוסיף לפרויקט, ומה זה ידרוש */
  adds: string | null;
  requires: string | null;
  tags: IdeaTags;
};

export type InspirationReply = { ok: true; ideas: Idea[]; question: string } | { ok: false; reason: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** מחרוזת לא ריקה עד max תווים, אחרי trim — או null. ספירה בתווים ולא בבייטים (עברית) */
function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && charCount(t) <= max ? t : null;
}

/**
 * התשובה של המודל, אחרי בדיקה: JSON עם בדיוק 3 רעיונות שונים (לפי השם), לכל אחד ארבעת השדות והתגיות, במצב פרויקט גם adds
 * ו-requires, ושאלה. כל חריגה — ok: false עם סיבה טכנית בלבד, בלי תוכן (נרשמת בלוג). במצב הבית adds ו-requires נזרקים גם אם
 * הגיעו: הם לא שייכים לשם. finishReason "length" — תשובה שנחתכה, ולכן לא נבדקת בכלל
 */
export function parseInspiration(content: string | null | undefined, finishReason: string | null, mode: InspirationMode): InspirationReply {
  if (finishReason === "length") return { ok: false, reason: "reply cut off (length)" };
  let raw: unknown;
  try {
    raw = JSON.parse(content || "");
  } catch {
    return { ok: false, reason: "reply is not JSON" };
  }
  if (!isRecord(raw) || !Array.isArray(raw.ideas)) return { ok: false, reason: "no ideas list" };
  if (raw.ideas.length !== 3) return { ok: false, reason: `expected exactly 3 ideas, got ${raw.ideas.length}` };
  const ideas: Idea[] = [];
  for (const [i, item] of raw.ideas.entries()) {
    if (!isRecord(item)) return { ok: false, reason: `idea ${i + 1} is not an object` };
    const title = text(item.title, IDEA_LIMITS.title);
    const pitch = text(item.pitch, IDEA_LIMITS.pitch);
    const why_you = text(item.why_you, IDEA_LIMITS.why_you);
    const first_step = text(item.first_step, IDEA_LIMITS.first_step);
    if (!title || !pitch || !why_you || !first_step) return { ok: false, reason: `idea ${i + 1}: a field is missing or too long` };
    const t = isRecord(item.tags) ? item.tags : null;
    const domain = t ? text(t.domain, IDEA_LIMITS.tag) : null;
    const medium = t ? text(t.medium, IDEA_LIMITS.tag) : null;
    const emotion = t ? text(t.emotion, IDEA_LIMITS.tag) : null;
    if (!domain || !medium || !emotion) return { ok: false, reason: `idea ${i + 1}: a tag is missing or too long` };
    let adds: string | null = null;
    let requires: string | null = null;
    if (mode === "project") {
      adds = text(item.adds, IDEA_LIMITS.adds);
      requires = text(item.requires, IDEA_LIMITS.requires);
      if (!adds || !requires) return { ok: false, reason: `idea ${i + 1}: adds/requires missing or too long` };
    }
    ideas.push({ title, pitch, why_you, first_step, adds, requires, tags: { domain, medium, emotion } });
  }
  if (new Set(ideas.map((x) => x.title)).size !== ideas.length) return { ok: false, reason: "duplicate titles" };
  const question = text(raw.question, IDEA_LIMITS.question);
  if (!question) return { ok: false, reason: "question missing or too long" };
  return { ok: true, ideas, question };
}

/** רעיון כמו שהדפדפן מקבל אותו (DTO מפורש, K6): בלי משתמש, שיחה ופרויקט */
export type IdeaView = {
  id: string;
  messageId: string;
  position: number;
  title: string;
  pitch: string;
  whyYou: string;
  firstStep: string;
  adds: string | null;
  requires: string | null;
  tags: IdeaTags;
  question: string;
  feedback: "more" | "less" | null;
  saved: boolean;
};

/** שורת רעיון מהמסד (מ-save_inspiration_turn או מ-select) — IdeaView, או null כשהצורה לא צפויה */
export function ideaView(row: unknown): IdeaView | null {
  if (!isRecord(row)) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  const id = s(row.id), messageId = s(row.message_id), title = s(row.title), pitch = s(row.pitch), whyYou = s(row.why_you), firstStep = s(row.first_step);
  const domain = s(row.domain), medium = s(row.medium), emotion = s(row.emotion), question = s(row.question);
  const position = typeof row.position === "number" ? row.position : Number(row.position);
  if (!id || !messageId || !title || !pitch || !whyYou || !firstStep || !domain || !medium || !emotion || !question || !Number.isInteger(position)) return null;
  const feedback = row.feedback === "more" || row.feedback === "less" ? row.feedback : null;
  return {
    id, messageId, position, title, pitch, whyYou, firstStep, adds: s(row.adds), requires: s(row.requires),
    tags: { domain, medium, emotion }, question, feedback, saved: row.saved_at !== null && row.saved_at !== undefined,
  };
}

/** בדיקת צורה בדפדפן, לפני שמציגים רעיון שהגיע מהשרת (U3) */
export function isIdeaView(v: unknown): v is IdeaView {
  if (!isRecord(v)) return false;
  const strs = ["id", "messageId", "title", "pitch", "whyYou", "firstStep", "question"] as const;
  if (!strs.every((k) => typeof v[k] === "string")) return false;
  const t = v.tags;
  return typeof v.position === "number" && isRecord(t) && typeof t.domain === "string" && typeof t.medium === "string" && typeof t.emotion === "string"
    && (v.adds === null || typeof v.adds === "string") && (v.requires === null || typeof v.requires === "string")
    && (v.feedback === null || v.feedback === "more" || v.feedback === "less") && typeof v.saved === "boolean";
}

/** העמודות שנקראות מהמסד כדי לבנות IdeaView */
export const IDEA_COLUMNS = "id, message_id, position, title, pitch, why_you, first_step, adds, requires, domain, medium, emotion, question, feedback, saved_at";

/**
 * הטקסט של תשובת העוזר בשיחה — הרעיונות כ-Markdown. נשמר כהודעה, כדי שהעוזר יראה אותם בהיסטוריה ויוכל לפתח רעיון כשהמשתמש
 * ממשיך לכתוב. בממשק ההודעה מוצגת ככרטיסים, ולכן הטקסט הזה מיועד בעיקר למודל. התוויות ניטרליות מגדר.
 */
export function inspirationAnswerText(ideas: readonly Idea[], question: string): string {
  const blocks = ideas.map((x, i) => [
    `**${i + 1}. ${x.title}**`,
    x.pitch,
    `למה זה מתאים: ${x.why_you}`,
    `צעד ראשון (10 דקות): ${x.first_step}`,
    ...(x.adds ? [`מה זה מוסיף לפרויקט: ${x.adds}`] : []),
    ...(x.requires ? [`מה זה ידרוש: ${x.requires}`] : []),
  ].join("\n"));
  return [...blocks, question].join("\n\n");
}

/** מה שנשמר כהודעת המשתמש בשיחה: הכפתור, ואם היה טקסט בתיבה — גם הוא; או בקשה ל"עוד מהכיוון הזה" */
export function inspirationPromptText(input: { moment: string; moreLikeTitle: string | null }): string {
  if (input.moreLikeTitle) return `✨ עוד מהכיוון של „${input.moreLikeTitle}”`;
  return input.moment ? `✨ תן לי השראה: ${input.moment}` : "✨ תן לי השראה";
}
