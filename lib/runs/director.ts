import type { SupabaseClient } from "@supabase/supabase-js";
import { logAiError } from "../ai/model.ts";
import { briefOrEmpty } from "../projects/brief-db.ts";
import { loadOwnedProject, projectForModel } from "../projects/context.ts";
import { DIRECTOR_ANSWER_TOKENS, directorMessages, parseDirectorReply, type DirectorDocument, type DirectorReply } from "./director-prompt.ts";
import { callJsonModel } from "./model-call.ts";

/**
 * הקריאה ל-Creative Director (שלב 7): מתוך ביצוע של הצעת propose_plan שהמשתמש אישר. קוד שרת.
 *
 * הסדר: הפרויקט (של המשתמש), הבריף, מסמכי הפרויקט (כדי שהתבנית "מצגת ממסמך" תבחר רק מהם), הקריאה עם התקציב היומי (סוג director,
 * ‏callJsonModel), והבדיקה של התוכנית בקוד (parseDirectorReply). ערוצי הכשל: פרויקט שלא קיים ותקציב — ok: false עם קוד, לכל אחד הודעה משלו;
 * תשובה לא תקינה של המודל — reply עם status invalid (והסיבה בלוג); תקלה במסד או במודל — נזרקת.
 */

/** כמה מסמכים ה-Director רואה: האחרונים שעודכנו. עשרים — הרבה מעבר למה שפרויקט מחזיק היום, ובלי תוכן (רק מזהה ושם) */
export const DIRECTOR_DOCUMENTS = 20;

export type DirectorOutcome = { ok: true; reply: DirectorReply; documents: DirectorDocument[] } | { ok: false; code: "project_missing" | "budget" | "global_quota" };

export async function runDirector(db: SupabaseClient, userId: string, input: { goal: string; projectId: string | null }, route: string): Promise<DirectorOutcome> {
  const project = input.projectId ? await loadOwnedProject(db, userId, input.projectId) : null;
  if (!project) return { ok: false, code: "project_missing" };
  const brief = await briefOrEmpty(db, userId, project.id, (err) => logAiError("brief", route, err));
  // רק מסמכים של המשתמש בפרויקט הזה (K12), החדשים קודם, עם שובר שוויון לפי id
  const { data, error } = await db.from("documents").select("id, title")
    .eq("user_id", userId).eq("project_id", project.id)
    .order("updated_at", { ascending: false }).order("id", { ascending: false }).limit(DIRECTOR_DOCUMENTS);
  if (error) throw error;
  const documents: DirectorDocument[] = (data ?? []).map((d) => ({ id: String((d as { id: unknown }).id), title: String((d as { title: unknown }).title) }));

  const called = await callJsonModel(db, userId, {
    kind: "director", answerTokens: DIRECTOR_ANSWER_TOKENS, route,
    messages: directorMessages({ goal: input.goal, project: projectForModel(project, brief), documents }),
  });
  if (!called.ok) return { ok: false, code: called.reason === "user" ? "budget" : "global_quota" };
  const reply = parseDirectorReply(called.content, called.finishReason, { goal: input.goal, documents });
  // תוכנית שלא עברה בדיקה — נרשמת בלוג עם הסיבה הטכנית בלבד, בלי התוכן (K7)
  if (reply.status === "invalid") console.error(`[runs] ${route}: התוכנית של ה-Director לא תקינה (${reply.error})`);
  return { ok: true, reply, documents };
}
