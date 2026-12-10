/**
 * תקרות של מסמך — משותפות לדפדפן, לשרת ולמסד (ה-CHECK ב-supabase/schema.sql), כדי שכולם יסרבו באותה נקודה.
 *
 * התקרה נגזרת ממדידה: המסמך האמיתי הארוך ביותר שנמדד (מדריך-תצוגת-Markdown-RTL.md ב-Ck) הוא 37,085 תווים,
 * ו-200,000 הם בערך פי 5 ממנו. תקרה היא **סירוב עם הודעה**, ולא חיתוך: חיתוך של מסמך הוא אובדן תוכן.
 *
 * "תו" כאן הוא נקודת קוד — כמו `char_length` ב-Postgres — ולא יחידת UTF-16 של `String.length`. אמוג'י הוא תו אחד.
 */
export const MAX_TITLE_CHARS = 200;
export const MAX_CONTENT_CHARS = 200_000;

/** טקסט לפעולת AI: אותה תקרה כמו הודעה בשיחה בפרויקט (app/api/workspace/[id]/route.ts) */
export const MAX_AI_TEXT_CHARS = 12_000;
export const MAX_AI_INSTRUCTION_CHARS = 500;

export const VERSION_REASONS = ["manual", "before_ai", "before_restore", "before_overwrite", "conflict_copy", "auto"] as const;
export type VersionReason = (typeof VERSION_REASONS)[number];

/**
 * כמה גרסאות נשמרות לכל מסמך (prune_document_versions ב-supabase/schema.sql): 50 האחרונות, ובנפרד 20 הגרסאות האוטומטיות
 * האחרונות — כדי שגרסאות אוטומטיות לא ידחקו החוצה גרסאות שנשמרו ביד (החלטת אמיר, 10.12). רשימת הגרסאות מציגה את כולן.
 */
export const MAX_VERSIONS = 50;
export const MAX_AUTO_VERSIONS = 20;

/** גרסה אוטומטית אחרי פרק הזמן הזה בלי עריכה (וגם ביציאה מהעורך) — החלטה של אמיר (9.12, סעיף 0.4 במסמך הארכיטקטורה) */
export const AUTO_VERSION_IDLE_MS = 10 * 60 * 1000;

/** מספר התווים (נקודות קוד) בטקסט */
export function charCount(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    // חצי ראשון של זוג surrogate: התו הבא הוא החצי השני של אותה נקודת קוד
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

export const VERSION_REASON_LABELS: Readonly<Record<VersionReason, string>> = {
  manual: "נשמרה ביד",
  before_ai: "לפני שינוי של AI",
  before_restore: "לפני שחזור",
  before_overwrite: "לפני דריסה מלשונית אחרת",
  conflict_copy: "עותק מקומי מהתנגשות",
  auto: "שמירה אוטומטית",
};
