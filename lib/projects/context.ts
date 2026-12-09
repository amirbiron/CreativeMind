import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../uuid.ts";
import { briefForModel, type ProjectBrief } from "./brief.ts";

/**
 * הקשר הפרויקט שנתיבי ה-AI שולחים למודל: כותרת ותיאור. פונקציה אחת לכל מי שעובד בתוך פרויקט — העוזר של הפרויקט
 * (app/api/workspace/[id]), המצגות ולוחות הסיפור (גם ביצירה וגם בשמירה), ובהמשך בריף הפרויקט — כדי שבדיקת
 * הבעלות לא תהיה מועתקת לכל נתיב, ושאף נתיב לא ישכח אותה.
 *
 * הבעלות נבדקת בשאילתה עצמה (K12): ‏`user_id` של המשתמש המחובר, ו-`status` שאינו `deleted`. על הטבלה יש גם RLS,
 * אבל הבדיקה כאן לא נשענת עליו: פרויקט מחוק לוגית עדיין עובר את ה-RLS של הבעלים.
 */
export type ProjectContext = { id: string; title: string; description: string };

/** העמודות שנטענות. הסדר קובע גם את הסדר ב-JSON שהעוזר של הפרויקט שולח (id, ‏title, ‏description) */
const COLUMNS = "id,title,description";

/**
 * הפרויקט של המשתמש, או `null` כשאין כזה: מזהה שאינו UUID, פרויקט שלא קיים, של משתמש אחר, או מחוק. הנתיב מחזיר
 * על `null` שגיאת 404, בלי להבדיל בין המקרים, כדי לא לגלות שפרויקט של מישהו אחר קיים.
 * שגיאה של המסד נזרקת (ולא הופכת ל-`null`), כדי שתקלה לא תוצג כ"פרויקט לא נמצא".
 */
export async function loadOwnedProject(db: SupabaseClient, userId: string, projectId: unknown): Promise<ProjectContext | null> {
  if (!isUuid(projectId)) return null;
  const { data, error } = await db.from("projects").select(COLUMNS)
    .eq("id", projectId).eq("user_id", userId).neq("status", "deleted").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title : "",
    description: typeof row.description === "string" ? row.description : "",
  };
}

/**
 * הפרויקט כפי שנתיבי ה-AI שולחים אותו למודל, כנתון: הכותרת, התיאור אם יש, והשדות של הבריף שמולאו (briefForModel). בלי
 * המזהה, שלא אומר למודל כלום. מקום אחד ל-Copilot (lib/ai/context.ts), לסטודיו ולמוח התמונות, כדי שכל נתיב יראה את
 * הפרויקט באותה צורה. עד שלב 5 הסטודיו קיבלו רק כותרת ותיאור, גם כשהתיאור ריק.
 */
export type ProjectForModel = { title: string; description?: string; brief?: Record<string, string> };

export function projectForModel(project: { title: string; description: string }, brief: ProjectBrief): ProjectForModel {
  const filled = briefForModel(brief);
  return {
    title: project.title,
    ...(project.description.trim() ? { description: project.description } : {}),
    ...(Object.keys(filled).length ? { brief: filled } : {}),
  };
}
