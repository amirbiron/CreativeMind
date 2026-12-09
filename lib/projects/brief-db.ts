import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../uuid.ts";
import { BRIEF_COLUMNS, BRIEF_FIELDS, EMPTY_BRIEF, briefFromRow, type ProjectBrief } from "./brief.ts";

/**
 * קריאה ושמירה של בריף הפרויקט במסד (supabase/schema.sql: העמודות brief_* והפונקציה save_project_brief). קוד שרת.
 * הבעלות נבדקת בשאילתה עצמה (K12): ‏user_id של המשתמש המחובר, ופרויקט שאינו מחוק — כמו ב-loadOwnedProject.
 */

const SELECT = ["id", ...BRIEF_FIELDS.map((f) => BRIEF_COLUMNS[f]), "brief_version"].join(",");

export type StoredBrief = { brief: ProjectBrief; version: number };

/** הבריף והגרסה, או null כשהפרויקט לא של המשתמש, מחוק, או שהמזהה לא תקין. שגיאת מסד נזרקת */
export async function loadProjectBrief(db: SupabaseClient, userId: string, projectId: unknown): Promise<StoredBrief | null> {
  if (!isUuid(projectId)) return null;
  const { data, error } = await db.from("projects").select(SELECT)
    .eq("id", projectId).eq("user_id", userId).neq("status", "deleted").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Record<string, unknown>;
  const version = row.brief_version;
  if (typeof version !== "number" || !Number.isInteger(version)) throw new Error("brief_version לא תקין במסד");
  return { brief: briefFromRow(row), version };
}

/**
 * הבריף בשביל נתיב AI (ה-Copilot של הפרויקט, הסטודיו, מוח התמונות והעורך). **כשל בקריאה לא מפיל את הנתיב:** הוא עובר
 * ל-onError (הלוג של הנתיב), והנתיב ממשיך בלי הבריף — עם הכותרת והתיאור. הבריף הוא הקשר שמשפר את התוצר, ותקלה בו (למשל
 * לפני שהעמודות נוספו במסד) לא צריכה לעצור את העבודה. בעמוד הפרויקט הבריף נטען בנתיב משלו (app/api/projects/[id]/brief),
 * ושם כשל הוא שגיאה גלויה. הבעלות כבר נבדקה אצל הקורא (loadOwnedProject), ונבדקת כאן שוב בשאילתה (K12): פרויקט שלא נמצא
 * מחזיר בריף ריק.
 */
export async function briefOrEmpty(db: SupabaseClient, userId: string, projectId: string, onError: (err: unknown) => void): Promise<ProjectBrief> {
  return (await storedBriefOrNull(db, userId, projectId, onError))?.brief ?? EMPTY_BRIEF;
}

/**
 * כמו briefOrEmpty, עם הגרסה — בשביל ה-Copilot של הפרויקט (שלב 6): הצעה לעדכן את הבריף נקשרת לגרסה שהעוזר ראה בהקשר של
 * התור (lib/ai/tools/gateway.ts), ולא לגרסה שבמסד ברגע שהמודל קרא לכלי. null — כשל בקריאה (עבר ל-onError) או פרויקט שלא
 * נמצא; אז העוזר עובד בלי הבריף, וקריאה שלו ל-update_brief מחזירה לו שגיאה במקום ליצור הצעה.
 */
export async function storedBriefOrNull(db: SupabaseClient, userId: string, projectId: string, onError: (err: unknown) => void): Promise<StoredBrief | null> {
  try {
    return await loadProjectBrief(db, userId, projectId);
  } catch (err) {
    onError(err);
    return null;
  }
}

export type SaveBriefResult = { kind: "saved"; version: number } | { kind: "conflict"; version: number } | { kind: "not_found" };

/**
 * שומר את הבריף אם baseVersion היא הגרסה העדכנית (השוואה ועדכון באותה פעולה, תחת נעילת שורה, בתוך save_project_brief).
 * כשל המסד נזרק; תשובה בצורה לא צפויה נזרקת גם היא, ולא מתפרשת כהצלחה.
 */
export async function saveProjectBrief(db: SupabaseClient, projectId: string, baseVersion: number, brief: ProjectBrief): Promise<SaveBriefResult> {
  const { data, error } = await db.rpc("save_project_brief", {
    p_project_id: projectId, p_base_version: baseVersion,
    p_goal: brief.goal, p_audience: brief.audience, p_message: brief.message,
    p_tone: brief.tone, p_constraints: brief.constraints, p_rejected: brief.rejected,
  });
  if (error) throw error;
  if (data === null) return { kind: "not_found" };
  if (typeof data !== "object" || Array.isArray(data)) throw new Error("save_project_brief החזירה תשובה לא צפויה");
  const r = data as Record<string, unknown>;
  if (typeof r.version !== "number" || !Number.isInteger(r.version) || typeof r.conflict !== "boolean") {
    throw new Error("save_project_brief החזירה תשובה לא צפויה");
  }
  return r.conflict ? { kind: "conflict", version: r.version } : { kind: "saved", version: r.version };
}
