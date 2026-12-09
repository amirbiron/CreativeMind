import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCUMENT_COLUMNS } from "./columns.ts";

/**
 * יצירת מסמך במסד — מקום אחד לנתיב המסמכים (app/api/documents) ולכלי save_document של ה-Copilot (lib/ai/tools), כדי
 * ששניהם ייצרו מסמך באותה צורה ("השתמש בשירותי הדומיין הקיימים, לא בקריאות HTTP פנימיות" — Copilot-Master-Specification,
 * סעיף 6). הקלט כבר נבדק אצל הקורא: שם ותוכן בתוך התקרות (lib/documents/limits.ts), ופרויקט של המשתמש או null. הבעלות
 * נאכפת גם במסד (RLS על documents: ‏user_id של המשתמש המחובר, ופרויקט שלו). שגיאת מסד נזרקת.
 */
export async function createDocument(db: SupabaseClient, userId: string, input: { title: string; content: string; projectId: string | null }) {
  const { data, error } = await db.from("documents")
    .insert({ user_id: userId, project_id: input.projectId, title: input.title, content: input.content })
    .select(DOCUMENT_COLUMNS)
    .single();
  if (error) throw error;
  return data as { id: string } & Record<string, unknown>;
}
