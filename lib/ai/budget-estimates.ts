/**
 * הסוגים וההערכות של התקציב היומי (lib/ai/budget.ts) — קובץ טהור בלי תלויות, כי גם הדפדפן צריך אותם: כרטיס התוכנית של ריצה
 * מציג הערכת עלות כאחוז מהתקציב היומי (lib/runs/plan.ts).
 */

/** סוגי הקריאות — זהים ל-check של העמודה kind בטבלה ai_cost_events */
export const BUDGET_KINDS = ["chat", "document", "presentation", "storyboard", "image", "workflow", "director", "writer", "review"] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];

/**
 * ההערכה שנשמרת בצד לפני הקריאה, במיליוניות דולר. בערך פי 1.5 מהעלות הגבוהה ביותר שנמדדה לכל סוג בריצות של ערכת הבדיקות
 * (evals/runs/2026-12-09-*, לפי המחירון ב-cost.ts): עוזר — 0.0149$ (תור עם סבבי כלים, סכום הסבבים); מצגת — 0.0155$; לוח סיפור —
 * 0.0457$; פעולת עורך — 0.0049$; תמונה — מוח 0.0037$ ועוד תמונה 1536x1024 ב-medium, ‏0.034$ (נמדד מול ה-API). ההערכה לא
 * חוסמת קריאה יקרה ממנה: אחרי הקריאה נרשמת העלות האמיתית, גם אם היא גבוהה יותר.
 *
 * **בלי מדידה עדיין (הנחה):** סוכני היצירה הישנים (workflow), ה-Director, הכותב בזרימה וה-Reviewer — כמו עוזר. לעדכן אחרי
 * הריצות שלהם בערכת הבדיקות.
 */
export const BUDGET_ESTIMATES: Readonly<Record<BudgetKind, number>> = {
  chat: 25_000,
  document: 10_000,
  presentation: 25_000,
  storyboard: 70_000,
  image: 60_000,
  workflow: 25_000,
  director: 25_000,
  writer: 25_000,
  review: 25_000,
};

/**
 * התקציב היומי של משתמש, במיליוניות דולר ($1, החלטה של אמיר, 9.12.2026). האכיפה במסד (reserve_ai_budget ב-supabase/schema.sql,
 * שם המספר כתוב בפונקציה); כאן — רק לתצוגה של הערכה כאחוז. tests/ai/cost.test.ts בודקת שהשניים זהים
 */
export const DAILY_BUDGET_MICROS = 1_000_000;
