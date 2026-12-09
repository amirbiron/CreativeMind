import { charCount } from "../documents/limits.ts";

/**
 * בריף הפרויקט (המפרט V2, "בריף הפרויקט"): שדות קבועים שהמשתמש עורך בעמוד הפרויקט, ושה-Copilot מקבל כנתון מאומת בכל
 * בקשה בתוך הפרויקט (lib/ai/context.ts). הקובץ הזה הוא ההגדרה המשותפת לדפדפן, לשרת ולמסד: השדות, התוויות, התקרה
 * והבדיקה. קוד טהור בלי תלויות, כדי שגם הטופס יוכל לייבא אותו.
 *
 * במסד: עמודה לכל שדה בטבלת projects (‏brief_goal וכו'), ועוד brief_version — המונה שמונע משתי לשוניות לדרוס זו את זו
 * (supabase/schema.sql, ‏save_project_brief). המפרט השאיר את צורת השמירה לפי הסכמה הקיימת; עמודות ולא jsonb, כדי
 * שהתקרה תיאכף גם במסד, לכל שדה.
 *
 * השדה "מה נדחה" מונע מהמודל להציע שוב דברים שכבר ירדו מהפרק (כרטיס ה-Copilot: "Never re-propose something listed as
 * rejected").
 */

export const BRIEF_FIELDS = ["goal", "audience", "message", "tone", "constraints", "rejected"] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];
export type ProjectBrief = Record<BriefField, string>;

/** התוויות והדוגמאות — מהטבלה במפרט */
export const BRIEF_LABELS: Readonly<Record<BriefField, { label: string; example: string }>> = {
  goal: { label: "מטרה", example: "להשיק בית קפה שכונתי בחיפה" },
  audience: { label: "קהל", example: "תושבי השכונה, גילאי 25–40" },
  message: { label: "מסר מרכזי", example: "המקום הקבוע שלך בדרך לעבודה" },
  tone: { label: "טון", example: "חם, לא מתאמץ" },
  constraints: { label: "אילוצים", example: "תקציב צנוע, בלי צבע שחור" },
  rejected: { label: "מה נדחה", example: "שם באנגלית; עיצוב תעשייתי" },
};

/**
 * התקרה לכל שדה, בתווים. אין עדיין נתונים אמיתיים למדוד מהם (השדות חדשים), ולכן 1,000 — כשתיים-שלוש פסקאות, פי כמה
 * מהדוגמאות במפרט, וחצי מתקרת התיאור של פרויקט (2,000). כשיהיו בריפים אמיתיים, למדוד ולעדכן כאן ובמסד יחד. מעל
 * התקרה — סירוב עם הודעה, לא חיתוך (U3).
 */
export const MAX_BRIEF_FIELD_CHARS = 1000;

export const EMPTY_BRIEF: ProjectBrief = { goal: "", audience: "", message: "", tone: "", constraints: "", rejected: "" };

/** בריף ריק: אף שדה לא מולא (אחרי trim) */
export function isEmptyBrief(brief: ProjectBrief): boolean {
  return BRIEF_FIELDS.every((f) => !brief[f].trim());
}

export type BriefParseResult = { ok: true; brief: ProjectBrief } | { ok: false; field: BriefField | null; error: string };

/**
 * הבריף מתוך בקשה. כל ששת השדות חובה (הטופס שולח את כולם יחד, עם הגרסה שנטענה), כל אחד מחרוזת עד התקרה. ערכים
 * נשמרים אחרי trim. שדה לא מוכר — שגיאה, כדי שטעות בשם שדה לא תיבלע.
 */
export function parseBrief(value: unknown): BriefParseResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, field: null, error: "בקשה לא תקינה." };
  const obj = value as Record<string, unknown>;
  const extra = Object.keys(obj).filter((k) => !(BRIEF_FIELDS as readonly string[]).includes(k));
  if (extra.length) return { ok: false, field: null, error: "בקשה לא תקינה." };
  const brief = { ...EMPTY_BRIEF };
  for (const f of BRIEF_FIELDS) {
    const v = obj[f];
    if (typeof v !== "string") return { ok: false, field: f, error: `השדה "${BRIEF_LABELS[f].label}" חסר.` };
    const trimmed = v.trim();
    if (charCount(trimmed) > MAX_BRIEF_FIELD_CHARS) {
      return { ok: false, field: f, error: `השדה "${BRIEF_LABELS[f].label}" ארוך מדי (עד ${MAX_BRIEF_FIELD_CHARS.toLocaleString("he-IL")} תווים).` };
    }
    brief[f] = trimmed;
  }
  return { ok: true, brief };
}

/** שמות העמודות במסד, לפי הסדר */
export const BRIEF_COLUMNS: Readonly<Record<BriefField, string>> = {
  goal: "brief_goal",
  audience: "brief_audience",
  message: "brief_message",
  tone: "brief_tone",
  constraints: "brief_constraints",
  rejected: "brief_rejected",
};

/** בריף מתוך שורה של המסד. עמודה חסרה או שאינה מחרוזת — ריקה */
export function briefFromRow(row: Record<string, unknown>): ProjectBrief {
  const brief = { ...EMPTY_BRIEF };
  for (const f of BRIEF_FIELDS) {
    const v = row[BRIEF_COLUMNS[f]];
    brief[f] = typeof v === "string" ? v : "";
  }
  return brief;
}

/**
 * שמות השדות כפי שהמודל רואה אותם. "message" לבד היה דו-משמעי (הודעה?), ולכן key_message. עד שלב 5 ההגדרה ישבה בהודעת
 * ההקשר של ה-Copilot (lib/ai/context.ts); היא עברה לכאן כשגם הסטודיו והעורך התחילו לקבל את הבריף, כדי שכל נתיב יקרא לשדה
 * באותו שם.
 */
export const BRIEF_MODEL_KEYS: Readonly<Record<BriefField, string>> = {
  goal: "goal", audience: "audience", message: "key_message", tone: "tone", constraints: "constraints", rejected: "rejected",
};

/** הבריף כפי שהמודל מקבל אותו: רק השדות שמולאו, בשמות של BRIEF_MODEL_KEYS. בריף ריק — אובייקט ריק */
export function briefForModel(brief: ProjectBrief): Record<string, string> {
  return Object.fromEntries(BRIEF_FIELDS.filter((f) => brief[f].trim()).map((f) => [BRIEF_MODEL_KEYS[f], brief[f]]));
}
