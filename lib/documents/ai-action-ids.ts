/**
 * הפעולות הקבועות של כלי ה-AI בעורך — מקור אחד לכפתורים (components/documents/AiTools.tsx), לשרת (lib/documents/ai-actions.ts,
 * ‏app/api/documents/ai) ולערכת הבדיקות. קובץ נפרד ובלי תלויות, כי הכפתורים רצים בדפדפן, ו-ai-actions.ts מגיע לשכבת
 * הפרומפטים — ולפי tests/prompts/client-boundary.test.ts קובץ של הדפדפן לא מייבא משם, גם לא טיפוס.
 *
 * ארבע הראשונות קיימות מאז שהעורך נבנה. שלוש האחרונות נוספו בשלב 5, מתוך 9.12 בספריית הפרומפטים ("מ-9.12 נלקחות רק
 * הפעולות שחסרות בו", המפרט V2): סיכום, פישוט וקליל יותר — לפי בחירה של אמיר (9.12.2026), בלי "רשמי יותר".
 */
export const DOCUMENT_ACTION_IDS = ["improve", "shorten", "expand", "fix", "summarize", "simplify", "casual"] as const;
export type DocumentAction = (typeof DOCUMENT_ACTION_IDS)[number];

/** האם זו אחת הפעולות הקבועות. השוואה מול הרשימה, ולא `in`, כדי ש-"toString" לא ייחשב פעולה */
export function isDocumentAction(value: unknown): value is DocumentAction {
  return typeof value === "string" && (DOCUMENT_ACTION_IDS as readonly string[]).includes(value);
}
