import { NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { IDEA_COLUMNS, ideaView, type IdeaView } from "@/lib/inspiration/ideas";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** כמה רעיונות שמורים נטענים למדף — האחרונים שנשמרו */
const SHELF_LIMIT = 200;

/**
 * המדף: הרעיונות שהמשתמש שמר, מהאחרון שנשמר. לכל אחד — שם הפרויקט שממנו הגיע, אם יש (מאותה קריאה על הפרויקטים של
 * המשתמש, K12). רעיון מפרויקט שנמחק מוצג בלי שם פרויקט.
 */
export async function GET() {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const { data, error } = await db.from("ideas").select(`${IDEA_COLUMNS}, project_id`).eq("user_id", user.id).not("saved_at", "is", null)
      .order("saved_at", { ascending: false }).order("id").limit(SHELF_LIMIT);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    const projectIds = [...new Set(rows.map((r) => r.project_id).filter((v): v is string => typeof v === "string"))];
    const titles = new Map<string, string>();
    if (projectIds.length) {
      const { data: projects, error: pError } = await db.from("projects").select("id, title").eq("user_id", user.id).neq("status", "deleted").in("id", projectIds);
      if (pError) throw pError;
      for (const p of projects ?? []) titles.set(String(p.id), String(p.title));
    }
    const ideas = rows.flatMap((r) => {
      const v = ideaView(r);
      if (!v) return [];
      const projectId = typeof r.project_id === "string" && titles.has(r.project_id) ? r.project_id : null;
      return [{ ...v, project: projectId ? { id: projectId, title: titles.get(projectId)! } : null }];
    }) satisfies (IdeaView & { project: { id: string; title: string } | null })[];
    return NextResponse.json({ ideas });
  } catch (err) {
    logAiError("ai", "GET /api/ideas", err);
    return NextResponse.json({ error: "טעינת המדף נכשלה." }, { status: 500 });
  }
}
