import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../uuid.ts";
import { isAdmin } from "./admin.ts";
import { BUDGET_MESSAGES } from "./budget-messages.ts";

/**
 * התקציב היומי של ה-AI, לפי עלות (שלב 7). מחליף את המכסה הכללית שספרה קריאות (reserve_global_ai: ‏50 למשתמש ביום, 500 לכולם).
 * קוד שרת. החישוב של העלות — lib/ai/cost.ts; הספירה והאכיפה — במסד (reserve_ai_budget ב-supabase/schema.sql), כי שם
 * הבדיקה וההוספה קורות תחת נעילה אחת (U1).
 *
 * הסדר בכל נתיב: reserveBudget לפני הקריאה למודל (נשמרת בצד הערכה), הקריאה, ואז settleBudget עם העלות שחושבה מהשימוש
 * בפועל ("שריין מכסה אטומית לפני קריאה; חשב שימוש בפועל אחרי תשובה" — מפרט התשתית, סעיף 11).
 *
 * התקרות (אמיר, 9.12.2026): ‏$1 למשתמש ב-24 השעות האחרונות, ו-$10 לכל המשתמשים יחד. הן כתובות בפונקציה במסד ולא כאן: מספר
 * שהשרת היה מעביר — גם הדפדפן יכול להעביר, כי הפונקציה פתוחה למשתמש מחובר. אדמין (lib/ai/admin.ts) לא עובר דרך התקציב בכלל.
 *
 * מזהה ההזמנה הוא היכולת לסגור אותה: הוא לא נשלח לדפדפן, והטבלה סגורה לקריאה מהלקוח, ולכן משתמש לא יכול "לסגור" הזמנה
 * של השרת בסכום נמוך. קריאה ישירה מהדפדפן ל-reserve_ai_budget רק מנצלת לו תקציב.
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

export type BudgetRefusal = keyof typeof BUDGET_MESSAGES;
export { BUDGET_MESSAGES };

/** הזמנה: של משתמש רגיל (עם מזהה שורה), או של אדמין (בלי שורה) */
export type BudgetTicket = { admin: true; kind: BudgetKind } | { admin: false; kind: BudgetKind; id: string };

export type ReserveResult = { ok: true; ticket: BudgetTicket } | { ok: false; reason: BudgetRefusal };

/**
 * שומר בצד הערכה לפני קריאה למודל. ערוץ הכשל: סירוב (התקציב נוצל) חוזר כ-ok: false; תקלה במסד או תשובה בצורה לא צפויה —
 * נזרקות, והנתיב עונה 500 כמו בכל תקלת מסד.
 */
export async function reserveBudget(db: SupabaseClient, userId: string, kind: BudgetKind): Promise<ReserveResult> {
  if (isAdmin(userId)) return { ok: true, ticket: { admin: true, kind } };
  const { data, error } = await db.rpc("reserve_ai_budget", { p_kind: kind, p_estimate: BUDGET_ESTIMATES[kind] });
  if (error) throw error;
  const d = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
  if (d?.ok === true && isUuid(d.id)) return { ok: true, ticket: { admin: false, kind, id: d.id } };
  if (d?.ok === false && (d.reason === "user" || d.reason === "global")) return { ok: false, reason: d.reason };
  throw new Error("reserve_ai_budget: תשובה בצורה לא צפויה");
}

/**
 * סוגר הזמנה לפי העלות שחושבה (cost.ts), במיליוניות דולר. null — העלות לא ידועה (מודל בלי מחיר, זרם שנקטע, קריאה שנכשלה):
 * ההזמנה נשארת בהערכה שנשמרה, כלומר נספרת ההערכה ולא אפס (נכשל סגור).
 *
 * לא זורקת: התשובה כבר הגיעה למשתמש, וכשל בסגירה רק משאיר את ההערכה (K11 — הבליעה כאן מכוונת, ונרשמת בלוג). כל סגירה
 * נרשמת בשורת [ai-cost], גם של אדמין — בשבילו זה המקום היחיד שבו ההוצאה נראית.
 */
export async function settleBudget(db: SupabaseClient, ticket: BudgetTicket, cost: number | null, route: string): Promise<void> {
  const line = { route, kind: ticket.kind, admin: ticket.admin, micros: cost };
  if (ticket.admin || cost === null) {
    // אזהרה ולא שגיאה: עלות לא ידועה היא גם המצב הצפוי בתור שהדפדפן ביטל או שנכשל — לא רק תקלה (מודל בלי מחיר)
    if (cost === null && !ticket.admin) console.warn("[ai-cost]", JSON.stringify(line), "העלות לא חושבה — נשארת ההערכה");
    else console.info("[ai-cost]", JSON.stringify(line));
    return;
  }
  try {
    const { data, error } = await db.rpc("settle_ai_budget", { p_id: ticket.id, p_actual: cost });
    if (error) throw error;
    if (data !== true) console.error("[ai-cost]", JSON.stringify(line), "הסגירה לא עדכנה שורה — נשארת ההערכה");
    else console.info("[ai-cost]", JSON.stringify(line));
  } catch (err) {
    console.error("[ai-cost]", JSON.stringify(line), "הסגירה נכשלה — נשארת ההערכה:", err instanceof Error ? err.message : String(err));
  }
}
