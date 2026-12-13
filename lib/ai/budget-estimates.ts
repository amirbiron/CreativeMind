/**
 * הסוגים וההערכות של התקציב היומי (lib/ai/budget.ts) — קובץ טהור בלי תלויות, כי גם הדפדפן צריך אותם: כרטיס התוכנית של ריצה
 * מציג הערכת עלות כאחוז מהתקציב היומי (lib/runs/plan.ts).
 */

/** סוגי הקריאות — זהים ל-check של העמודה kind בטבלה ai_cost_events */
export const BUDGET_KINDS = ["chat", "document", "presentation", "storyboard", "image", "workflow", "director", "writer", "review", "inspiration", "art_direction", "slide_design"] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];

/**
 * ההערכה שנשמרת בצד לפני הקריאה, במיליוניות דולר. בערך פי 1.5 מהעלות הגבוהה ביותר שנמדדה לכל סוג בריצות של ערכת הבדיקות
 * (evals/runs/2026-12-09-*, לפי המחירון ב-cost.ts): עוזר — 0.0149$ (תור עם סבבי כלים, סכום הסבבים); מצגת — 0.0155$; לוח סיפור —
 * 0.0457$; פעולת עורך — 0.0049$; תמונה — מוח 0.0037$ ועוד תמונה 1536x1024 ב-medium, ‏0.034$ (נמדד מול ה-API). ההערכה לא
 * חוסמת קריאה יקרה ממנה: אחרי הקריאה נרשמת העלות האמיתית, גם אם היא גבוהה יותר.
 *
 * תפקידי הריצות (שלב 7), מהריצה evals/runs/2026-12-09-stage7-roles: ה-Director — 0.0119$ (תוכנית השקה מלאה, dir-001); הכותב
 * בזרימה — 0.0106$ (שישה שמות, wri-001); ה-Reviewer — 0.0125$ (rev-003). פי 1.5 ומעוגל למעלה — 20,000 לכל אחד. מצגת ממסמך מקור
 * וסבב תיקון (pres-006, ‏pres-007) עלו פחות ממצגת רגילה, ונשארים בהערכה של המצגות.
 *
 * workflow — סוכני היצירה הישנים, שהוסרו בשלב 7. הסוג נשאר ברשימה כי הוא ב-check של הטבלה (supabase/schema.sql), והגרסה הקודמת של
 * האתר שולחת אותו עד שהחדשה עולה.
 */
export const BUDGET_ESTIMATES: Readonly<Record<BudgetKind, number>> = {
  chat: 25_000,
  document: 10_000,
  // מצגת (Presentation Studio V2, ‏presentation@4): ה-Architect מחזיר מבנה של בלוקים, ארוך מהמבנה הקודם. הכי יקרה שנמדדה בניסוי
  // 0.049$ (מצגת המשקיעים, 8 שקופיות; out/full/costs.md בענף של PR #27), פי 1.5 ומעוגל למעלה. ניסיון חוזר, כשנדרש, נספר באותה הזמנה
  presentation: 75_000,
  storyboard: 70_000,
  image: 60_000,
  workflow: 25_000,
  director: 20_000,
  writer: 20_000,
  review: 20_000,
  // השראה — הכי יקרה שנמדדה 0.0103$ (insp-006, ‏evals/runs/2026-12-10-stage-inspiration; ממוצע 0.0073$), פי 1.5 ומעוגל למעלה
  inspiration: 16_000,
  // Presentation Studio V2, שלב 2ב — מהמדידה בניסוי (out/full/costs.md בענף של PR #27), פי 1.5 ומעוגל למעלה: ה-Art Director — הכי יקר
  // שנמדד 0.028$ (בית הקפה, עם מסמך המותג); ה-Slide Designer — 0.056$ (8 שקופיות, קריאה אחת לכל המצגת)
  art_direction: 45_000,
  slide_design: 85_000,
};

/**
 * התקציב היומי של משתמש, במיליוניות דולר ($1, החלטה של אמיר, 9.12.2026). האכיפה במסד (reserve_ai_budget ב-supabase/schema.sql,
 * שם המספר כתוב בפונקציה); כאן — רק לתצוגה של הערכה כאחוז. tests/ai/cost.test.ts בודקת שהשניים זהים
 */
export const DAILY_BUDGET_MICROS = 1_000_000;
