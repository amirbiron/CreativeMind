/**
 * העמודות שיוצאות ללקוח — במפורש, ולא שורה שלמה מהמסד (K6). קובץ בלי תלויות: נתיבי ה-API (דרך lib/documents/server.ts)
 * ויצירת מסמך משותפת (lib/documents/create.ts, גם מהכלים של ה-Copilot) מייבאים מכאן.
 */
export const DOCUMENT_LIST_COLUMNS = "id, title, project_id, created_at, updated_at";
export const DOCUMENT_COLUMNS = "id, title, content, project_id, revision, created_at, updated_at";
export const VERSION_LIST_COLUMNS = "id, title, reason, created_at";
